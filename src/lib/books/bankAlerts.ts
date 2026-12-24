/**
 * Payments to match — the database half (migration 20261224). Every function
 * is scoped to one login's own book. Alerts only ever wait here: a payment is
 * recorded solely by confirmBankAlert, which runs when a person presses
 * Confirm, through the same insertPayments / manualReceipt as Record payment.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingBillingTable, type BillingStaff } from "./staff";
import { loadInvoice, normInvoice, recalcInvoice } from "./invoices";
import { insertPayments, manualReceipt, type InsertedPayment } from "./manualPayments";
import { fromCents, isOpenInvoice, isOwnTransfer, matchAlert, planConfirm, senderKey, toCents, type MatchInvoice, type MatchResult, type ParsedAlert } from "./bankMatch";
import type { BillingInvoice } from "./types";

type DbErr = { code?: string; message?: string };

export const BANK_ALERTS_NOT_READY =
  "Payments to match isn't switched on yet — the 20261224 billing migration hasn't been added to the database.";

export type AlertStatus = "pending" | "confirmed" | "dismissed" | "skipped" | "unparsed";

type AlertRow = {
  id: string;
  owner_id: string;
  confirmation: string | null;
  sender_name: string | null;
  amount: number | null;
  alert_date: string | null;
  memo: string | null;
  raw_text: string | null;
  received_at: string;
  status: AlertStatus;
  skip_reason: string | null;
  dismissed_note: string | null;
};
const ALERT_COLS = "id, owner_id, confirmation, sender_name, amount, alert_date, memo, raw_text, received_at, status, skip_reason, dismissed_note";

// ─── Settings ──────────────────────────────────────────────────────────────

export type BankSettings = { profileId: string; enabled: boolean; token: string; skipPrefixes: string[] };
const SETTINGS_COLS = "profile_id, enabled, bank_alert_token, bank_alert_skip_prefixes";

function normSettings(r: Record<string, unknown>): BankSettings {
  return {
    profileId: String(r.profile_id),
    enabled: r.enabled === true,
    token: String(r.bank_alert_token ?? ""),
    skipPrefixes: Array.isArray(r.bank_alert_skip_prefixes) ? (r.bank_alert_skip_prefixes as unknown[]).map(String) : [],
  };
}

/** This login's settings; null when it has none or the migration isn't applied. */
export async function loadBankSettings(admin: SupabaseClient, ownerId: string): Promise<BankSettings | null> {
  const { data, error } = await admin.from("billing_bank_alert_settings").select(SETTINGS_COLS).eq("profile_id", ownerId).maybeSingle();
  return error || !data ? null : normSettings(data as Record<string, unknown>);
}

/** The login a forwarding address belongs to. Null: no such address, switched off, or the login is inactive. */
export async function settingsByToken(admin: SupabaseClient, token: string): Promise<BankSettings | null> {
  const { data, error } = await admin.from("billing_bank_alert_settings").select(SETTINGS_COLS).eq("bank_alert_token", token).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const s = normSettings(data as Record<string, unknown>);
  if (!s.enabled) return null;
  const { data: staff } = await admin.from("billing_staff").select("active").eq("profile_id", s.profileId).maybeSingle();
  return (staff as { active: boolean } | null)?.active ? s : null;
}

/** pay-<token>@<domain>, or null until RESEND_INBOUND_DOMAIN is set. */
export function forwardingAddress(token: string): string | null {
  const domain = (process.env.RESEND_INBOUND_DOMAIN ?? "").trim().replace(/^@/, "");
  return domain && token ? `pay-${token}@${domain}` : null;
}

// ─── Adding alerts ─────────────────────────────────────────────────────────

export type StoreResult = { result: "pending" | "skipped" } | { result: "duplicate"; status: AlertStatus | null } | { result: "error"; error: DbErr };

/** Save one alert that was read. The same confirmation code a second time changes nothing. */
export async function storeAlert(admin: SupabaseClient, s: BankSettings, a: ParsedAlert, text: string, emailId: string | null): Promise<StoreResult> {
  const own = isOwnTransfer(a.confirmation, s.skipPrefixes);
  const { error } = await admin.from("billing_bank_alerts").insert({
    owner_id: s.profileId,
    kind: "zelle",
    confirmation: a.confirmation,
    sender_name: a.sender,
    amount: fromCents(a.cents),
    alert_date: a.date,
    memo: a.memo,
    dest_last4: a.last4,
    raw_text: text.slice(0, 10000),
    inbound_email_id: emailId,
    status: own ? "skipped" : "pending",
    skip_reason: own ? "own transfer" : null,
  });
  if (!error) return { result: own ? "skipped" : "pending" };
  if (error.code !== "23505") return { result: "error", error };
  const { data } = await admin.from("billing_bank_alerts").select("status").eq("owner_id", s.profileId).eq("kind", "zelle").eq("confirmation", a.confirmation).maybeSingle();
  return { result: "duplicate", status: (data as { status: AlertStatus } | null)?.status ?? null };
}

/** Save an alert email that couldn't be read, so it shows up instead of vanishing. Returns an error message or null. */
export async function storeUnreadable(admin: SupabaseClient, ownerId: string, text: string, emailId: string | null): Promise<string | null> {
  const { error } = await admin.from("billing_bank_alerts").insert({
    owner_id: ownerId, kind: "zelle", raw_text: text.slice(0, 10000), inbound_email_id: emailId, status: "unparsed",
  });
  return error && error.code !== "23505" ? error.message : null;
}

// ─── The screen ────────────────────────────────────────────────────────────

export type AlertView = {
  id: string;
  sender: string | null;
  amount: number | null;
  date: string | null;
  memo: string | null;
  confirmation: string | null;
  skipReason: string | null;
  note: string | null;
  receivedAt: string;
};
export type PendingAlert = AlertView & { match: MatchResult };
export type ConfirmedAlert = AlertView & { invoices: { id: string; number: string | null }[] };
export type BankMatchView = {
  pending: PendingAlert[];
  skipped: AlertView[];
  dismissed: AlertView[];
  confirmed: ConfirmedAlert[];
  unread: (AlertView & { text: string })[];
  open: MatchInvoice[];
  address: string | null;
  skipPrefixes: string[];
};

function toView(r: AlertRow): AlertView {
  return {
    id: r.id, sender: r.sender_name, amount: r.amount == null ? null : Number(r.amount), date: r.alert_date, memo: r.memo,
    confirmation: r.confirmation, skipReason: r.skip_reason, note: r.dismissed_note, receivedAt: r.received_at,
  };
}

function toMatchInvoice(i: BillingInvoice, clientName: string | null): MatchInvoice {
  return {
    id: i.id, number: i.number, status: i.status, client_id: i.client_id, client_name: clientName,
    boat_name: i.boat_name, boat_make: i.boat_make ?? null, boat_model: i.boat_model ?? null, boat_year: i.boat_year ?? null,
    boat_length_ft: i.boat_length_ft, stock_number: i.stock_number ?? null,
    total: i.total, card_fee_total: i.card_fee_total, card_fee_waived: i.card_fee_waived, amount_paid: i.amount_paid, balance_due: i.balance_due,
    is_test: i.is_test, voided_at: i.voided_at,
  };
}

async function loadOpenInvoices(admin: SupabaseClient, staff: BillingStaff): Promise<MatchInvoice[]> {
  const { data, error } = await admin.from("billing_invoices").select("*")
    .eq("owner_id", staff.profileId).in("brand", staff.brands).in("status", ["sent", "partial"]).gt("balance_due", 0)
    .order("issue_date", { ascending: false }).range(0, 4999);
  if (error) throw new Error(error.message);
  const invs = (data ?? []).map((r) => normInvoice(r as Record<string, unknown>));
  const ids: string[] = [];
  invs.forEach((i) => { if (i.client_id && ids.indexOf(i.client_id) === -1) ids.push(i.client_id); });
  const names: Record<string, string> = {};
  for (let n = 0; n < ids.length; n += 150) {
    const { data: cs } = await admin.from("billing_clients").select("id, display_name").in("id", ids.slice(n, n + 150));
    ((cs ?? []) as { id: string; display_name: string }[]).forEach((c) => { names[c.id] = c.display_name; });
  }
  return invs.map((i) => toMatchInvoice(i, i.client_id ? names[i.client_id] ?? null : null)).filter(isOpenInvoice);
}

/** How many alerts are waiting (the tab's badge). 0 on any error. */
export async function countPendingAlerts(admin: SupabaseClient, ownerId: string): Promise<number> {
  const { count, error } = await admin.from("billing_bank_alerts").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).eq("status", "pending");
  return error ? 0 : count ?? 0;
}

export async function loadBankMatchView(admin: SupabaseClient, staff: BillingStaff, settings: BankSettings): Promise<BankMatchView> {
  const byStatus = async (status: AlertStatus, max: number, orderBy = "received_at"): Promise<AlertRow[]> => {
    const { data, error } = await admin.from("billing_bank_alerts").select(ALERT_COLS).eq("owner_id", staff.profileId).eq("status", status)
      .order(orderBy, { ascending: false }).limit(max);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as AlertRow[];
  };
  const [pending, skipped, dismissed, confirmed, unread, open, aliasRes] = await Promise.all([
    byStatus("pending", 200), byStatus("skipped", 50), byStatus("dismissed", 50), byStatus("confirmed", 20, "confirmed_at"), byStatus("unparsed", 50),
    loadOpenInvoices(admin, staff),
    admin.from("billing_sender_aliases").select("sender_key, client_id").eq("owner_id", staff.profileId).eq("kind", "zelle").range(0, 4999),
  ]);
  const aliases = (aliasRes.data ?? []) as { sender_key: string; client_id: string }[];

  const invoicesOf: Record<string, { id: string; number: string | null }[]> = {};
  if (confirmed.length) {
    const { data: links } = await admin.from("billing_bank_alert_payments").select("alert_id, invoice_id").in("alert_id", confirmed.map((a) => a.id));
    const rows = (links ?? []) as { alert_id: string; invoice_id: string }[];
    if (rows.length) {
      const { data: invs } = await admin.from("billing_invoices").select("id, number").eq("owner_id", staff.profileId).in("id", rows.map((l) => l.invoice_id));
      rows.forEach((l) => {
        const inv = ((invs ?? []) as { id: string; number: string | null }[]).filter((x) => x.id === l.invoice_id)[0];
        if (inv) (invoicesOf[l.alert_id] = invoicesOf[l.alert_id] ?? []).push(inv);
      });
    }
  }

  return {
    pending: pending.map((r) => {
      const key = senderKey(r.sender_name ?? "");
      return { ...toView(r), match: matchAlert({ cents: toCents(r.amount), memo: r.memo }, open, aliases.filter((a) => a.sender_key === key).map((a) => a.client_id)) };
    }),
    skipped: skipped.map(toView),
    dismissed: dismissed.map(toView),
    confirmed: confirmed.map((r) => ({ ...toView(r), invoices: invoicesOf[r.id] ?? [] })),
    unread: unread.map((r) => ({ ...toView(r), text: r.raw_text ?? "" })),
    open,
    address: forwardingAddress(settings.token),
    skipPrefixes: settings.skipPrefixes,
  };
}

// ─── Dismiss / restore ─────────────────────────────────────────────────────

type Refusal = { error: string; status: number };
const refuse = (error: string, status = 400): Refusal => ({ error, status });
const dbRefuse = (e: DbErr): Refusal => (isMissingBillingTable(e) ? refuse(BANK_ALERTS_NOT_READY, 503) : refuse(e.message ?? "Database error", 500));

export async function moveAlert(admin: SupabaseClient, staff: BillingStaff, id: string, action: "dismiss" | "restore", note: string | null): Promise<{ ok: true } | Refusal> {
  const { data, error } = await admin.from("billing_bank_alerts").select("id, status, confirmation").eq("id", id).eq("owner_id", staff.profileId).maybeSingle();
  if (error) return dbRefuse(error);
  if (!data) return refuse("That payment alert wasn't found.", 404);
  const row = data as { status: AlertStatus; confirmation: string | null };
  const from: AlertStatus[] = action === "dismiss" ? ["pending", "unparsed"] : ["dismissed", "skipped"];
  if (from.indexOf(row.status) === -1) return refuse("This alert has already moved. Refresh to see where it is.", 409);
  const fields = action === "dismiss"
    ? { status: "dismissed", dismissed_note: note }
    : { status: row.confirmation ? "pending" : "unparsed", dismissed_note: null, skip_reason: null };
  const { data: moved, error: uErr } = await admin.from("billing_bank_alerts").update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", id).eq("owner_id", staff.profileId).eq("status", row.status).select("id");
  if (uErr) return dbRefuse(uErr);
  if (!(moved ?? []).length) return refuse("This alert has already moved. Refresh to see where it is.", 409);
  return { ok: true };
}

// ─── Confirm ───────────────────────────────────────────────────────────────

export const MAX_INVOICES_PER_ALERT = 20;

/** The payment rows' external ids: the code itself, then ":2", ":3"… */
const paymentKey = (confirmation: string, n: number) => (n === 0 ? confirmation : `${confirmation}:${n + 1}`);

export type ConfirmResult = { ok: true; already: boolean; receipt_failed: boolean; message: string };

/**
 * Record the payment(s) this alert stands for. Pressing twice is safe: the
 * unique (source, external_id) index on billing_payments lets the first
 * payment for a confirmation code in once, whatever invoice it's for, and all
 * rows go in as one statement. If an earlier press was cut off after the
 * payment was saved, this finishes the job instead of paying again.
 */
export async function confirmBankAlert(
  admin: SupabaseClient,
  staff: BillingStaff,
  alertId: string,
  o: { invoiceIds: string[]; partPayment: boolean; emailReceipt: boolean; note: string | null }
): Promise<ConfirmResult | Refusal> {
  const already: ConfirmResult = { ok: true, already: true, receipt_failed: false, message: "This payment was already recorded. Nothing was added." };
  const { data, error } = await admin.from("billing_bank_alerts").select(ALERT_COLS).eq("id", alertId).eq("owner_id", staff.profileId).maybeSingle();
  if (error) return dbRefuse(error);
  if (!data) return refuse("That payment alert wasn't found.", 404);
  const alert = data as unknown as AlertRow;
  if (alert.status === "confirmed") return already;
  if (alert.status !== "pending" || !alert.confirmation || !alert.alert_date || alert.amount == null) {
    return refuse("This alert isn't waiting to be matched. Restore it first.", 409);
  }
  const code = alert.confirmation;

  const recorded = async (): Promise<InsertedPayment[]> => {
    const keys: string[] = [];
    for (let n = 0; n < MAX_INVOICES_PER_ALERT; n++) keys.push(paymentKey(code, n));
    const { data: rows, error: pErr } = await admin.from("billing_payments").select("id, invoice_id").eq("owner_id", staff.profileId).eq("source", "bank_alert").in("external_id", keys);
    if (pErr) throw new Error(pErr.message);
    return (rows ?? []) as InsertedPayment[];
  };
  const finishEarlier = async (rows: InsertedPayment[]): Promise<ConfirmResult | Refusal> => {
    for (let i = 0; i < rows.length; i++) {
      const rc = await recalcInvoice(admin, rows[i].invoice_id);
      if (rc) return refuse(rc, 500);
    }
    const e = await markConfirmed(admin, staff, alert, rows);
    return e ? refuse(e, 500) : already;
  };

  const before = await recorded();
  if (before.length) return finishEarlier(before);

  const ids = o.invoiceIds.filter((x, i) => o.invoiceIds.indexOf(x) === i);
  if (!ids.length) return refuse("Pick an invoice first.");
  if (ids.length > MAX_INVOICES_PER_ALERT) return refuse(`Up to ${MAX_INVOICES_PER_ALERT} invoices at a time.`);
  // Read again now: the invoice may have been paid, edited or voided since the page loaded.
  const invs: MatchInvoice[] = [];
  for (let i = 0; i < ids.length; i++) {
    const r = await loadInvoice(admin, staff, ids[i]);
    if ("notReady" in r) return refuse(BANK_ALERTS_NOT_READY, 503);
    if ("notFound" in r) return refuse("Invoice not found.", 404);
    if ("error" in r) return refuse(r.error, 500);
    invs.push(toMatchInvoice(r.bundle.invoice, r.bundle.client?.display_name ?? null));
  }
  const plan = planConfirm(toCents(alert.amount), invs, o.partPayment);
  if (!plan.ok) return refuse(plan.error, 409);

  const paidOn = alert.alert_date.slice(0, 10);
  const ins = await insertPayments(admin, staff, plan.applied.map((a, n) => ({
    invoiceId: a.invoiceId, method: "zelle" as const, amount: fromCents(a.cents), paidOn,
    reference: code, note: o.note, source: "bank_alert" as const, externalId: paymentKey(code, n),
  })));
  if (ins.error) {
    if (ins.error.code !== "23505") return dbRefuse(ins.error);
    const rows = await recorded();
    return rows.length ? finishEarlier(rows) : refuse("A payment with this confirmation code is already recorded.", 409);
  }
  if (ins.recalcError) return refuse(`The payment was saved but the invoice total didn't update. Press Confirm again to finish. (${ins.recalcError})`, 500);

  // Another payment (a card, a second tab) can land between the check and the
  // insert. If that overpaid an invoice, take this one back out.
  const { data: after } = await admin.from("billing_invoices").select("id, balance_due").in("id", ids);
  if (((after ?? []) as { balance_due: number }[]).some((x) => toCents(x.balance_due) < 0)) {
    const { error: undoErr } = await admin.from("billing_payments").delete().in("id", ins.rows.map((p) => p.id)).eq("owner_id", staff.profileId);
    if (undoErr) return refuse("Another payment arrived on this invoice at the same moment, so it is now overpaid. Open the invoice and remove one.", 500);
    for (let i = 0; i < ids.length; i++) await recalcInvoice(admin, ids[i]);
    return refuse("Another payment was recorded on this invoice at the same moment. Refresh and pick again.", 409);
  }

  const e = await markConfirmed(admin, staff, alert, ins.rows);
  if (e) return refuse(`The payment was recorded, but this alert couldn't be closed. Press Confirm again to finish; it won't be recorded twice. (${e})`, 500);

  const label = invs.map((i) => i.number ?? "invoice").join(", ");
  if (!o.emailReceipt) return { ok: true, already: false, receipt_failed: false, message: `Payment recorded on ${label}.` };
  let failed = false;
  const lines: string[] = [];
  for (let i = 0; i < plan.applied.length; i++) {
    const a = plan.applied[i];
    const r = await manualReceipt(admin, staff, a.invoiceId, { amount: fromCents(a.cents), paidOn, method: "zelle" });
    failed = failed || r.receipt_failed;
    lines.push(`${invs[i].number ?? "Invoice"}: ${r.receipt_message}`);
  }
  return { ok: true, already: false, receipt_failed: failed, message: lines.join(" ") };
}

async function clientsOf(admin: SupabaseClient, invoiceIds: string[]): Promise<string[]> {
  const { data } = await admin.from("billing_invoices").select("client_id").in("id", invoiceIds);
  const out: string[] = [];
  ((data ?? []) as { client_id: string | null }[]).forEach((r) => { if (r.client_id && out.indexOf(r.client_id) === -1) out.push(r.client_id); });
  return out;
}

/** Link the payments, close the alert, remember the sender's name (once). Returns an error message or null. */
async function markConfirmed(admin: SupabaseClient, staff: BillingStaff, alert: AlertRow, payments: InsertedPayment[]): Promise<string | null> {
  const { error: lErr } = await admin.from("billing_bank_alert_payments")
    .upsert(payments.map((p) => ({ alert_id: alert.id, payment_id: p.id, invoice_id: p.invoice_id })), { onConflict: "alert_id,payment_id", ignoreDuplicates: true });
  if (lErr) return lErr.message;
  const now = new Date().toISOString();
  const { data: flipped, error } = await admin.from("billing_bank_alerts")
    .update({ status: "confirmed", confirmed_at: now, confirmed_by: staff.profileId, dismissed_note: null, updated_at: now })
    .eq("id", alert.id).eq("owner_id", staff.profileId).neq("status", "confirmed").select("id");
  if (error) return error.message;
  if ((flipped ?? []).length) {
    const clients = await clientsOf(admin, payments.map((p) => p.invoice_id));
    for (let i = 0; i < clients.length; i++) await bumpAlias(admin, staff.profileId, alert.sender_name ?? "", clients[i], 1);
  }
  return null;
}

/** +1 when a payment from this name is confirmed for a client, -1 when it's undone. Only a hint for next time, so never fails the caller. */
async function bumpAlias(admin: SupabaseClient, ownerId: string, sender: string, clientId: string, by: 1 | -1): Promise<void> {
  try {
    const key = senderKey(sender);
    if (!key) return;
    const { data, error } = await admin.from("billing_sender_aliases").select("id, times_confirmed").eq("owner_id", ownerId).eq("kind", "zelle").eq("sender_key", key).eq("client_id", clientId).maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as { id: string; times_confirmed: number } | null;
    const now = new Date().toISOString();
    let res: { error: DbErr | null } = { error: null };
    if (!row) {
      if (by > 0) res = await admin.from("billing_sender_aliases").insert({ owner_id: ownerId, kind: "zelle", sender_key: key, sender_name: sender, client_id: clientId, times_confirmed: 1, last_confirmed_at: now });
    } else if (row.times_confirmed + by <= 0) {
      res = await admin.from("billing_sender_aliases").delete().eq("id", row.id);
    } else {
      const fields: Record<string, unknown> = { times_confirmed: row.times_confirmed + by };
      if (by > 0) { fields.sender_name = sender; fields.last_confirmed_at = now; }
      res = await admin.from("billing_sender_aliases").update(fields).eq("id", row.id);
    }
    if (res.error) throw new Error(res.error.message);
  } catch (e) {
    console.warn(`[bank-alerts] sender name not remembered: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ─── A payment removed on the invoice ──────────────────────────────────────

/** The alert a payment came from. Call BEFORE deleting the payment (the link goes with it). */
export async function alertOfPayment(admin: SupabaseClient, staff: BillingStaff, paymentId: string): Promise<string | null> {
  const { data: link } = await admin.from("billing_bank_alert_payments").select("alert_id").eq("payment_id", paymentId).maybeSingle();
  const id = (link as { alert_id: string } | null)?.alert_id;
  if (!id) return null;
  const { data } = await admin.from("billing_bank_alerts").select("id").eq("id", id).eq("owner_id", staff.profileId).maybeSingle();
  return data ? id : null;
}

/**
 * After a payment is removed: the alert goes back to waiting once NONE of its
 * payments are left (one that covered three invoices stays confirmed until
 * all three are removed). Best effort: the payment is already gone.
 */
export async function releaseAlert(admin: SupabaseClient, staff: BillingStaff, alertId: string, clientId: string | null): Promise<void> {
  try {
    const { data: left, error } = await admin.from("billing_bank_alert_payments").select("payment_id").eq("alert_id", alertId);
    if (error) throw new Error(error.message);
    if ((left ?? []).length) return;
    const { data: rows, error: uErr } = await admin.from("billing_bank_alerts")
      .update({ status: "pending", confirmed_at: null, confirmed_by: null, updated_at: new Date().toISOString() })
      .eq("id", alertId).eq("owner_id", staff.profileId).eq("status", "confirmed").select("sender_name");
    if (uErr) throw new Error(uErr.message);
    const row = ((rows ?? []) as { sender_name: string | null }[])[0];
    if (row && clientId) await bumpAlias(admin, staff.profileId, row.sender_name ?? "", clientId, -1);
  } catch (e) {
    console.warn(`[bank-alerts] alert ${alertId} not reopened: ${e instanceof Error ? e.message : String(e)}`);
  }
}
