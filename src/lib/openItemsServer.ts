/**
 * The daily "Portal open items" email — reading the data and sending. The
 * rules and the wording are in src/lib/openItems.ts. Used by
 * /api/cron/open-items (daily) and /api/admin/open-items (the admin page).
 * Service-role client only.
 *
 * Every read throws on an error. A half-read list must never go out looking
 * like a short one.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingColumn } from "@/lib/books/invoices";
import { addDaysToKey, dayKeyET } from "@/lib/datetime";
import { readDemoAccountRows } from "@/lib/demoServer";
import { logEmail } from "@/lib/logEmail";
import { OWNER_EMAIL, OWNER_NOTICE_FROM } from "@/lib/ownerNotice";
import {
  buildOpenItems, DELIVERY_EMAIL_TYPES, isRaisedInvoice, OPEN_ITEMS_EMAIL_TYPE, OPEN_ITEMS_SINCE, openItemsCounts, openItemsEmail,
  openItemsErrorEmail, UNPAID_AFTER_DAYS,
  type OpenItems, type OpenItemsCounts, type OpenItemsDelivery, type OpenItemsInvoice, type OpenItemsListing, type OpenItemsPhoto,
} from "@/lib/openItems";

const PAGE = 1000; // Supabase returns at most this many rows per request
const ID_CHUNK = 100; // ids per .in() filter, to keep the URL short
const PHOTO_BATCH = 10; // one-row photo lookups in flight at once

type Res = { data: unknown; error: { message: string } | null };

/** Every row of a query, page by page. The query must have a unique order. */
async function readAll<T>(what: string, query: (from: number, to: number) => PromiseLike<Res>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(`${what}: ${error.message}`);
    const rows = (data ?? []) as T[];
    rows.forEach((r) => out.push(r));
    if (rows.length < PAGE) return out;
  }
}

/** The same, for a list of ids, in chunks. */
async function readByIds<T>(what: string, ids: string[], query: (ids: string[], from: number, to: number) => PromiseLike<Res>): Promise<T[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
  const parts = await Promise.all(chunks.map((c) => readAll<T>(what, (a, b) => query(c, a, b))));
  return parts.reduce<T[]>((all, p) => all.concat(p), []);
}

const uniq = (xs: (string | null)[]) => Array.from(new Set(xs.filter((x): x is string => !!x)));

const INVOICE_COLS = "id, owner_id, brand, number, status, client_id, listing_id, boat_name, due_date, balance_due, sent_at, voided_at, is_test";

export async function loadOpenItems(svc: SupabaseClient, now: Date = new Date()): Promise<OpenItems> {
  const today = dayKeyET(now);

  const { data: owner, error: ownerErr } = await svc.from("billing_staff").select("profile_id").eq("is_owner", true).maybeSingle();
  if (ownerErr) throw new Error(`billing_staff: ${ownerErr.message}`);
  if (!owner) throw new Error("billing_staff: no owner row");
  const ownerId = owner.profile_id as string;

  const [listings, demoRows, unpaid] = await Promise.all([
    // Midnight UTC is a few hours before midnight Eastern; buildOpenItems makes the exact cut.
    readAll<OpenItemsListing>("listings", (a, b) =>
      svc.from("listings").select("id, broker_id, vessel_name, make, model, year, created_at")
        .gte("created_at", `${OPEN_ITEMS_SINCE}T00:00:00Z`).order("id").range(a, b)),
    readDemoAccountRows(svc),
    readAll<OpenItemsInvoice>("billing_invoices", (a, b) =>
      svc.from("billing_invoices").select(INVOICE_COLS)
        .eq("owner_id", ownerId).not("status", "in", "(draft,void)").gt("balance_due", 0)
        .lt("due_date", addDaysToKey(today, -UNPAID_AFTER_DAYS)).order("id").range(a, b)),
  ]);
  const ids = listings.map((l) => l.id);

  const [deliveries, linked, marked] = await Promise.all([
    readByIds<OpenItemsDelivery>("email_log", ids, (c, a, b) =>
      svc.from("email_log").select("listing_id, email_type, status, sent_at")
        .in("listing_id", c).in("email_type", DELIVERY_EMAIL_TYPES).eq("status", "sent").order("id").range(a, b)),
    readByIds<OpenItemsInvoice>("billing_invoices", ids, (c, a, b) =>
      svc.from("billing_invoices").select(INVOICE_COLS).in("listing_id", c).order("id").range(a, b)),
    readNoInvoiceNeeded(svc),
  ]);

  // Boats that are already settled can't be in either boat group, so their
  // photos are never looked up. That keeps this to the few still open.
  const settled = new Set(linked.filter(isRaisedInvoice).map((i) => i.listing_id as string));
  const emailed = new Set(deliveries.map((e) => e.listing_id as string));
  marked.forEach((id) => { if (emailed.has(id)) settled.add(id); });
  const open = ids.filter((id) => !settled.has(id));

  // The owner's first upload on each: one row per boat, not every photo.
  const photos: OpenItemsPhoto[] = [];
  for (let i = 0; i < open.length; i += PHOTO_BATCH) {
    const found = await Promise.all(open.slice(i, i + PHOTO_BATCH).map((id) =>
      svc.from("photos").select("listing_id, uploaded_by, created_at")
        .eq("listing_id", id).eq("uploaded_by", ownerId).order("created_at", { ascending: true }).limit(1)));
    found.forEach((r) => {
      if (r.error) throw new Error(`photos: ${r.error.message}`);
      ((r.data ?? []) as OpenItemsPhoto[]).forEach((p) => photos.push(p));
    });
  }

  const openOwned = new Set(photos.map((p) => p.listing_id));
  const [profiles, clients] = await Promise.all([
    readByIds<{ id: string; first_name: string | null; last_name: string | null; display_email: string | null }>(
      "profiles", uniq(listings.filter((l) => openOwned.has(l.id)).map((l) => l.broker_id)), (c, a, b) =>
        svc.from("profiles").select("id, first_name, last_name, display_email").in("id", c).order("id").range(a, b)),
    readByIds<{ id: string; display_name: string | null; company_name: string | null }>(
      "billing_clients", uniq(unpaid.map((i) => i.client_id)), (c, a, b) =>
        svc.from("billing_clients").select("id, display_name, company_name").in("id", c).order("id").range(a, b)),
  ]);
  const brokerNames: Record<string, string> = {};
  profiles.forEach((p) => { brokerNames[p.id] = p.first_name ? `${p.first_name} ${p.last_name ?? ""}`.trim() : p.display_email ?? ""; });
  const clientNames: Record<string, string> = {};
  clients.forEach((c) => { clientNames[c.id] = c.display_name || c.company_name || ""; });

  // An unpaid invoice on a recent boat comes back from both reads: keep one.
  const seen = new Set(linked.map((i) => i.id));
  return buildOpenItems({
    ownerId, today, listings, photos, deliveries, brokerNames, clientNames,
    demoUserIds: (demoRows ?? []).map((r) => r.user_id),
    invoices: linked.concat(unpaid.filter((i) => !seen.has(i.id))),
    noInvoiceNeeded: marked,
  });
}

/** Boats marked "No invoice needed". None until migration 20261228 is applied. */
async function readNoInvoiceNeeded(svc: SupabaseClient): Promise<string[]> {
  const probe = await svc.from("listings").select("no_invoice_needed_at").limit(1);
  if (probe.error) {
    if (isMissingColumn(probe.error)) return [];
    throw new Error(`listings.no_invoice_needed_at: ${probe.error.message}`);
  }
  const rows = await readAll<{ id: string }>("listings.no_invoice_needed_at", (a, b) =>
    svc.from("listings").select("id").not("no_invoice_needed_at", "is", null).order("id").range(a, b));
  return rows.map((r) => r.id);
}

/** When the last digest went out (daily or by hand), or null. Throws on a read error. */
export async function lastOpenItemsSentAt(svc: SupabaseClient, opts?: { dailyOnly?: boolean }): Promise<string | null> {
  let q = svc.from("email_log").select("sent_at").eq("email_type", OPEN_ITEMS_EMAIL_TYPE).eq("status", "sent");
  // The 6:30 run only yields to an earlier 6:30 run: a "Send it to me now" after
  // midnight must not cancel the morning email.
  if (opts?.dailyOnly) q = q.eq("metadata->>trigger", "daily");
  const { data, error } = await q.order("sent_at", { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { sent_at: string }[])[0]?.sent_at ?? null;
}

async function send(mail: { subject: string; text: string; html: string }): Promise<string | null> {
  if (!process.env.RESEND_API_KEY) return "RESEND_API_KEY not set";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      cache: "no-store",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: OWNER_NOTICE_FROM, to: OWNER_EMAIL, subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    return data.message ?? `Resend error ${res.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export type OpenItemsSendResult = {
  /** The real digest went out. */
  ok: boolean;
  subject: string;
  counts: OpenItemsCounts | null;
  /** The data couldn't be read; the "could not be read" email was tried instead. */
  loadError: string | null;
  emailError: string | null;
};

/**
 * Reads, builds, sends and logs — always one email, whatever is open. When
 * the data can't be read, the "could not be read" email goes instead; it is
 * logged as failed, so a later run the same day can still send the real one.
 */
export async function sendOpenItems(svc: SupabaseClient, opts: { trigger: "daily" | "manual"; sentBy?: string | null }): Promise<OpenItemsSendResult> {
  let counts: OpenItemsCounts | null = null;
  let loadError: string | null = null;
  let mail: { subject: string; text: string; html: string };
  try {
    const items = await loadOpenItems(svc);
    counts = openItemsCounts(items);
    mail = openItemsEmail(items);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
    mail = openItemsErrorEmail(loadError);
  }

  const emailError = await send(mail);
  const ok = !loadError && !emailError;
  await logEmail({
    emailType: OPEN_ITEMS_EMAIL_TYPE,
    recipientEmail: OWNER_EMAIL,
    subject: mail.subject,
    status: ok ? "sent" : "failed",
    error: [loadError, emailError].filter(Boolean).join(" | ") || null,
    sentBy: opts.sentBy ?? null,
    metadata: { ...(counts ?? {}), trigger: opts.trigger },
  });
  return { ok, subject: mail.subject, counts, loadError, emailError };
}
