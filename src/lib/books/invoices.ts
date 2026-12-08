/**
 * Billing phase 2 — server helpers for invoices. Every read is scoped to the
 * login's own book (owner_id); the public /inv page reads by token instead.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingBillingTable, type BillingStaff } from "./staff";
import { loadProcessor, type ProcessorRow } from "./processor";
import { boatOneLine, type BillingBrand, type BillingClient, type BillingInvoice, type BillingPayment, type BrandKey, type InvoiceLine } from "./types";

export const INVOICE_COLS = "*";

export type InvoiceSettings = {
  displayName: string;
  fromName: string | null;
  replyTo: string | null;
  phone: string | null;
  address: string | null;
  paymentInstructions: string | null;
  /**
   * The invoice login's online-payment processor row (null: none, table not
   * there yet, or unreadable). Loaded with the bundle so the PDF can draw its
   * "Pay online" link with the same rule as /inv (onlinePayState).
   */
  processor: ProcessorRow | null;
};

export type InvoiceBundle = {
  invoice: BillingInvoice;
  lines: InvoiceLine[];
  payments: BillingPayment[];
  client: BillingClient | null;
  brand: BillingBrand;
  settings: InvoiceSettings;
};

const num = (v: unknown) => (v == null ? 0 : Number(v));

export function normInvoice(r: Record<string, unknown>): BillingInvoice {
  const i = r as unknown as BillingInvoice;
  return {
    ...i,
    boat_length_ft: r.boat_length_ft == null ? null : Number(r.boat_length_ft),
    boat_make: typeof r.boat_make === "string" ? r.boat_make : null,
    boat_model: typeof r.boat_model === "string" ? r.boat_model : null,
    boat_year: r.boat_year == null || !isFinite(Number(r.boat_year)) ? null : Number(r.boat_year),
    // Null until 20261207_hin_stock_number (select("*") just doesn't return them).
    hin: typeof r.hin === "string" ? r.hin : null,
    stock_number: typeof r.stock_number === "string" ? r.stock_number : null,
    subtotal: num(r.subtotal),
    discount_total: num(r.discount_total),
    tax_rate: num(r.tax_rate),
    tax_total: num(r.tax_total),
    card_fee_rate: num(r.card_fee_rate),
    card_fee_total: num(r.card_fee_total),
    card_fee_waived: num(r.card_fee_waived),
    total: num(r.total),
    amount_paid: num(r.amount_paid),
    balance_due: num(r.balance_due),
    view_count: num(r.view_count),
    due_date_manual: r.due_date_manual === true,
    is_test: r.is_test === true,
    reminders_paused: r.reminders_paused === true,
    online_pay: r.online_pay !== false,
    sent_to_all: Array.isArray(r.sent_to_all) ? (r.sent_to_all as unknown[]).map((x) => String(x)) : null,
  };
}

/** Columns added by 20261107b — written only once that migration is applied. */
export const TERMS_MIGRATION_COLS = ["due_date_manual", "is_test"];
/** Columns added by 20261108 (payment reminders). */
export const REMINDERS_MIGRATION_COLS = ["reminders_paused"];
/** Columns added by 20261108c (contact persons). */
export const CONTACTS_MIGRATION_COLS = ["sent_to_all"];
/** Columns added by 20261109 (online payment switch). */
export const ONLINE_PAY_MIGRATION_COLS = ["online_pay"];
/** Columns added by 20261112_billing_boat_details (boat make / model / year). */
export const BOAT_DETAILS_MIGRATION_COLS = ["boat_make", "boat_model", "boat_year"];
/** Columns added by 20261207_hin_stock_number (HIN / stock number snapshot). */
export const HIN_STOCK_MIGRATION_COLS = ["hin", "stock_number"];

/** Every invoice column a not-yet-applied migration may be missing. */
const OPTIONAL_INVOICE_COLS = TERMS_MIGRATION_COLS.concat(REMINDERS_MIGRATION_COLS, CONTACTS_MIGRATION_COLS, ONLINE_PAY_MIGRATION_COLS, BOAT_DETAILS_MIGRATION_COLS, HIN_STOCK_MIGRATION_COLS);

/** Unknown column (PostgREST schema cache or Postgres): the migration isn't applied yet. */
export function isMissingColumn(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /column .* (does not exist|could not find)|could not find the .* column/i.test(err.message ?? "");
}

/** The column a missing-column error names ("Could not find the 'hin' column…" / 'column "hin" … does not exist'), if any. */
function missingColumnName(err: { message?: string } | null | undefined): string | null {
  const m = /could not find the '([a-z0-9_]+)' column|column "?(?:[a-z0-9_]+\.)?([a-z0-9_]+)"? (?:of relation .* )?does not exist/i.exec(err?.message ?? "");
  return m ? (m[1] || m[2] || null) : null;
}

/**
 * Write `fields` with `attempt`, dropping optional columns this database
 * doesn't have yet. When the error names the column, only that one is
 * dropped and the write retried — so a migration that IS applied keeps
 * saving even while an older one isn't (e.g. hin with 20261207 applied but
 * not 20261112). When it doesn't name one, every optional column is dropped
 * at once (the old behaviour).
 */
async function writeDroppingMissing<T extends { error: { code?: string; message?: string } | null }>(
  fields: Record<string, unknown>,
  attempt: (f: Record<string, unknown>) => PromiseLike<T>
): Promise<{ res: T; dropped: string[] }> {
  let cur = fields;
  const dropped: string[] = [];
  let res = await attempt(cur);
  for (let i = 0; i <= OPTIONAL_INVOICE_COLS.length && res.error && isMissingColumn(res.error); i++) {
    const named = missingColumnName(res.error);
    const drop = named && named in cur && OPTIONAL_INVOICE_COLS.indexOf(named) !== -1
      ? [named]
      : named ? [] : Object.keys(cur).filter((k) => OPTIONAL_INVOICE_COLS.indexOf(k) !== -1);
    if (!drop.length) break;
    const next: Record<string, unknown> = {};
    Object.keys(cur).forEach((k) => { if (drop.indexOf(k) === -1) next[k] = cur[k]; });
    drop.forEach((k) => dropped.push(k));
    cur = next;
    res = await attempt(cur);
  }
  return { res, dropped };
}

/**
 * Update one invoice row. If 20261107b / 20261108 / 20261108c / 20261109 /
 * 20261112_billing_boat_details / 20261207_hin_stock_number aren't applied
 * yet, their columns (due_date_manual / is_test / reminders_paused /
 * sent_to_all / online_pay / boat_make / boat_model / boat_year / hin /
 * stock_number) are dropped and the rest is saved, so the editor keeps
 * working. Returns the error, if any, and which columns were dropped.
 */
export async function updateInvoiceRow(
  admin: SupabaseClient,
  id: string,
  ownerId: string,
  fields: Record<string, unknown>
): Promise<{ error: { code?: string; message?: string } | null; dropped: string[] }> {
  const { res, dropped } = await writeDroppingMissing(fields, (f) => admin.from("billing_invoices").update(f).eq("id", id).eq("owner_id", ownerId));
  return { error: res.error, dropped };
}

/** Insert one invoice row the same way (optional columns this database lacks are dropped). */
export async function insertInvoiceRow(
  admin: SupabaseClient,
  fields: Record<string, unknown>
): Promise<{ id: string | null; error: { code?: string; message?: string } | null; dropped: string[] }> {
  const { res, dropped } = await writeDroppingMissing(fields, (f) => admin.from("billing_invoices").insert(f).select("id").single());
  return { id: res.error ? null : ((res.data as { id: string } | null)?.id ?? null), error: res.error, dropped };
}

function normLine(r: Record<string, unknown>): InvoiceLine {
  return {
    ...(r as unknown as InvoiceLine),
    quantity: num(r.quantity),
    unit_price: num(r.unit_price),
    discount_value: r.discount_value == null ? null : Number(r.discount_value),
    line_subtotal: num(r.line_subtotal),
    line_discount: num(r.line_discount),
    line_total: num(r.line_total),
  };
}

/** Can this login touch this invoice? Own book AND a brand they bill under. */
export function ownsInvoice(staff: BillingStaff, inv: { owner_id: string; brand: string }): boolean {
  return inv.owner_id === staff.profileId && staff.brands.indexOf(inv.brand as BrandKey) !== -1;
}

/** The per-login, per-brand details printed on an invoice (falls back to the brand). */
export async function loadSettings(admin: SupabaseClient, ownerId: string, brand: BillingBrand): Promise<InvoiceSettings> {
  const [{ data: s }, { data: sb }] = await Promise.all([
    admin.from("billing_staff").select("*").eq("profile_id", ownerId).maybeSingle(),
    admin.from("billing_staff_brands").select("*").eq("profile_id", ownerId).eq("brand", brand.key).maybeSingle(),
  ]);
  const row = (sb ?? {}) as Record<string, string | null>;
  return {
    displayName: ((s as Record<string, string> | null)?.display_name as string) ?? brand.display_name,
    fromName: row.from_name ?? null,
    replyTo: row.reply_to_email ?? brand.email ?? null,
    phone: row.phone ?? brand.phone ?? null,
    address: row.address || brand.address || null,
    paymentInstructions: row.payment_instructions ?? null,
    processor: null,
  };
}

type Loaded = { bundle: InvoiceBundle } | { notReady: true } | { notFound: true } | { error: string };

async function finish(admin: SupabaseClient, inv: BillingInvoice): Promise<Loaded> {
  const [lines, payments, client, brand] = await Promise.all([
    admin.from("billing_invoice_lines").select("*").eq("invoice_id", inv.id).order("position"),
    admin.from("billing_payments").select("*").eq("invoice_id", inv.id).order("paid_on").order("created_at"),
    inv.client_id ? admin.from("billing_clients").select("*").eq("id", inv.client_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    admin.from("billing_brands").select("*").eq("key", inv.brand).maybeSingle(),
  ]);
  if (lines.error) return { error: lines.error.message };
  if (!brand.data) return { error: "Brand missing." };
  const [settings, proc] = await Promise.all([
    loadSettings(admin, inv.owner_id, brand.data as BillingBrand),
    loadProcessor(admin, inv.owner_id).catch(() => null),
  ]);
  settings.processor = proc && proc.state === "ok" ? proc.row : null;
  return {
    bundle: {
      invoice: inv,
      lines: (lines.data ?? []).map((l) => normLine(l as Record<string, unknown>)),
      payments: ((payments.data ?? []) as BillingPayment[]).map((p) => ({ ...p, amount: Number(p.amount) })),
      client: (client.data as BillingClient | null) ?? null,
      brand: brand.data as BillingBrand,
      settings,
    },
  };
}

export async function loadInvoice(admin: SupabaseClient, staff: BillingStaff, id: string): Promise<Loaded> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { notFound: true };
  const { data, error } = await admin.from("billing_invoices").select(INVOICE_COLS).eq("id", id).maybeSingle();
  if (error) return isMissingBillingTable(error) ? { notReady: true } : { error: error.message };
  if (!data) return { notFound: true };
  const inv = normInvoice(data as Record<string, unknown>);
  if (!ownsInvoice(staff, inv)) return { notFound: true };
  return finish(admin, inv);
}

/** One invoice by id with NO login check — for the Stripe webhook / PayPal return only. */
export async function loadInvoiceById(admin: SupabaseClient, id: string): Promise<Loaded> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { notFound: true };
  const { data, error } = await admin.from("billing_invoices").select(INVOICE_COLS).eq("id", id).maybeSingle();
  if (error) return isMissingBillingTable(error) ? { notReady: true } : { error: error.message };
  if (!data) return { notFound: true };
  return finish(admin, normInvoice(data as Record<string, unknown>));
}

export async function loadInvoiceByToken(admin: SupabaseClient, token: string): Promise<Loaded> {
  if (!/^[0-9a-f]{20,64}$/i.test(token)) return { notFound: true };
  const { data, error } = await admin.from("billing_invoices").select(INVOICE_COLS).eq("public_token", token).maybeSingle();
  if (error) return isMissingBillingTable(error) ? { notReady: true } : { error: error.message };
  if (!data || (data as { status: string }).status === "draft") return { notFound: true };
  return finish(admin, normInvoice(data as Record<string, unknown>));
}

export async function recalcInvoice(admin: SupabaseClient, id: string): Promise<string | null> {
  const { error } = await admin.rpc("billing_recalc_invoice", { inv: id });
  return error ? error.message : null;
}

export const PORTAL_ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL || "https://portal.yachtpics.com").replace(/\/+$/, "");

export function publicInvoiceUrl(token: string): string {
  return `${PORTAL_ORIGIN}/inv/${token}`;
}

/** PDF file name: "YP-1001 YachtPics.pdf" (drafts: "Draft …", tests: "TEST …"). */
export function pdfFileName(inv: BillingInvoice, brand: BillingBrand): string {
  const label = inv.is_test ? "TEST invoice" : inv.number ?? "Draft invoice";
  const base = `${label} ${brand.display_name}`.replace(/[^A-Za-z0-9 ._-]+/g, "").trim();
  return `${base || "Invoice"}.pdf`;
}

/** Who the invoice is for, in one short phrase (boat first, else client). */
export function invoiceSubjectLine(b: InvoiceBundle): string {
  return boatOneLine(b.invoice) || b.client?.company_name || b.client?.display_name || "";
}
