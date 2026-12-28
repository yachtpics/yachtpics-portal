/**
 * The daily "Portal open items" email — the rules and the wording, no
 * database (Dec 28, 2026). Loading and sending: src/lib/openItemsServer.ts.
 * Checks: npx tsx scripts/open_items_check.ts
 *
 * Three groups, the owner's boats and invoices only:
 *   unsent   — photos are up, nothing has gone to the broker
 *   unbilled — sent to the broker, no invoice raised
 *   unpaid   — invoiced (either brand) and more than 12 days past due
 *
 * The owner's morning brief reads the SUBJECT line, so its wording is a
 * contract: don't change it without telling him.
 */
import { BUSINESS_TZ, dayKeyET, formatDayKey } from "@/lib/datetime";

/** The day the owner moved to Portal billing. Older boats are left out of groups 1 and 2. */
export const OPEN_ITEMS_SINCE = "2026-11-29";
/** The first-reminder mark: listed when MORE than this many days past due. */
export const UNPAID_AFTER_DAYS = 12;
export const OPEN_ITEMS_EMAIL_TYPE = "open_items_digest";
export const OPEN_ITEMS_ERROR_SUBJECT = "Portal open items: could not be read";
/** The Eastern hour the daily email goes out in (two UTC schedules, one per clock). */
export const OPEN_ITEMS_HOUR_ET = 6;

/** email_log types that put a boat in front of its broker. */
export const DELIVERY_EMAIL_TYPES = ["photos_ready", "media_ready", "video_ready", "broker_invite", "assistant_invite"];

export type OpenItemsListing = {
  id: string;
  broker_id: string | null;
  vessel_name: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  created_at: string;
};
export type OpenItemsPhoto = { listing_id: string; uploaded_by: string | null; created_at: string };
export type OpenItemsDelivery = { listing_id: string | null; email_type: string; status: string; sent_at: string };
export type OpenItemsInvoice = {
  id: string;
  owner_id: string;
  brand: string;
  number: string | null;
  status: string;
  client_id: string | null;
  listing_id: string | null;
  boat_name: string | null;
  due_date: string | null;
  balance_due: number | string | null;
  sent_at: string | null;
  voided_at: string | null;
  is_test: boolean | null;
};

export type OpenItemsData = {
  ownerId: string;
  /** Today's Eastern date, YYYY-MM-DD. */
  today: string;
  listings: OpenItemsListing[];
  demoUserIds: string[];
  photos: OpenItemsPhoto[];
  deliveries: OpenItemsDelivery[];
  invoices: OpenItemsInvoice[];
  /** Listing ids marked "No invoice needed". */
  noInvoiceNeeded: string[];
  /** Broker profile id → name. */
  brokerNames: Record<string, string>;
  /** billing_clients id → name. */
  clientNames: Record<string, string>;
};

export type OpenBoat = { listingId: string; boat: string; broker: string; days: number; draftStarted: boolean };
export type OpenInvoice = { invoiceId: string; brand: string; boat: string; client: string; number: string; days: number };
export type OpenItems = { today: string; unsent: OpenBoat[]; unbilled: OpenBoat[]; unpaid: OpenInvoice[] };
export type OpenItemsCounts = { unsent: number; unbilled: number; unpaid: number };

/** Whole calendar days from one YYYY-MM-DD to another, never negative. */
export function daysBetweenKeys(from: string, to: string): number {
  const n = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
  return n > 0 ? n : 0;
}

/** The hour (0–23) on the clock in Eastern time. */
export function hourET(now: Date): number {
  return Number(now.toLocaleString("en-US", { hour: "2-digit", hourCycle: "h23", timeZone: BUSINESS_TZ }));
}

/** One line of plain text: names are typed by people, so no stray line breaks. */
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

export function boatLabel(l: Pick<OpenItemsListing, "vessel_name" | "make" | "model" | "year">): string {
  return clean(l.vessel_name) || clean([l.year, l.make, l.model].filter(Boolean).join(" ")) || "Untitled listing";
}

const isVoid = (i: OpenItemsInvoice) => i.status === "void" || !!i.voided_at;
/** A real invoice that has gone out (sent, part paid or paid). */
export const isRaisedInvoice = (i: OpenItemsInvoice) => !i.is_test && !isVoid(i) && i.status !== "draft";

const byDays = (a: { days: number; boat: string }, b: { days: number; boat: string }) => b.days - a.days || a.boat.localeCompare(b.boat);

export function buildOpenItems(d: OpenItemsData): OpenItems {
  // The owner's first photo upload per boat. No entry = not the owner's boat.
  const firstUpload: Record<string, string> = {};
  d.photos.forEach((p) => {
    if (p.uploaded_by !== d.ownerId) return;
    const cur = firstUpload[p.listing_id];
    if (!cur || Date.parse(p.created_at) < Date.parse(cur)) firstUpload[p.listing_id] = p.created_at;
  });

  // The first time each boat went to its broker by email.
  const firstEmail: Record<string, string> = {};
  d.deliveries.forEach((e) => {
    if (!e.listing_id || e.status !== "sent" || DELIVERY_EMAIL_TYPES.indexOf(e.email_type) === -1) return;
    const cur = firstEmail[e.listing_id];
    if (!cur || Date.parse(e.sent_at) < Date.parse(cur)) firstEmail[e.listing_id] = e.sent_at;
  });

  // A raised invoice makes a boat both sent and billed, so it is in neither group.
  const billed: Record<string, boolean> = {};
  const drafted: Record<string, boolean> = {};
  d.invoices.forEach((i) => {
    if (!i.listing_id) return;
    // Only a YachtPics invoice bills a shoot: a YPDesigns order linked to the same boat does not.
    if (isRaisedInvoice(i) && i.brand === "yachtpics") billed[i.listing_id] = true;
    else if (i.status === "draft" && !i.is_test && !isVoid(i) && i.owner_id === d.ownerId) drafted[i.listing_id] = true;
  });

  const unsent: OpenBoat[] = [];
  const unbilled: OpenBoat[] = [];
  d.listings.forEach((l) => {
    if (dayKeyET(l.created_at) < OPEN_ITEMS_SINCE) return;
    if (l.broker_id && d.demoUserIds.indexOf(l.broker_id) !== -1) return;
    const uploaded = firstUpload[l.id];
    if (!uploaded || billed[l.id]) return;
    const sent = firstEmail[l.id];
    if (sent && d.noInvoiceNeeded.indexOf(l.id) !== -1) return;
    (sent ? unbilled : unsent).push({
      listingId: l.id,
      boat: boatLabel(l),
      broker: clean(l.broker_id ? d.brokerNames[l.broker_id] : "") || "No broker name",
      days: daysBetweenKeys(dayKeyET(sent ?? uploaded), d.today),
      draftStarted: !!sent && !!drafted[l.id],
    });
  });

  const unpaid: OpenInvoice[] = [];
  d.invoices.forEach((i) => {
    if (i.owner_id !== d.ownerId || !isRaisedInvoice(i) || !(Number(i.balance_due) > 0) || !i.due_date) return;
    const days = daysBetweenKeys(i.due_date, d.today);
    if (days <= UNPAID_AFTER_DAYS) return;
    unpaid.push({
      invoiceId: i.id,
      brand: i.brand,
      boat: clean(i.boat_name) || (i.brand === "ypdesigns" ? "YPDesigns order" : "YachtPics"),
      client: clean(i.client_id ? d.clientNames[i.client_id] : "") || "No client",
      number: i.number ?? "No number",
      days,
    });
  });

  return { today: d.today, unsent: unsent.sort(byDays), unbilled: unbilled.sort(byDays), unpaid: unpaid.sort(byDays) };
}

// ── Wording ────────────────────────────────────────────────────────────────

export function openItemsCounts(o: OpenItems): OpenItemsCounts {
  return { unsent: o.unsent.length, unbilled: o.unbilled.length, unpaid: o.unpaid.length };
}

export function openItemsSubject(c: OpenItemsCounts): string {
  if (!c.unsent && !c.unbilled && !c.unpaid) return "Portal open items: nothing open";
  return `Portal open items: ${c.unsent} unsent · ${c.unbilled} unbilled · ${c.unpaid} unpaid`;
}

const dayWord = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export function boatLine(b: OpenBoat): string {
  return `${b.boat} · ${b.broker} · ${dayWord(b.days)}${b.draftStarted ? " (draft started)" : ""}`;
}
export function invoiceLine(i: OpenInvoice): string {
  return `${i.brand === "ypdesigns" ? "YPDesigns: " : ""}${i.boat} · ${i.client} · ${i.number} · ${dayWord(i.days)} past due`;
}

export type OpenItemsSection = { heading: string; lines: { text: string; listingId: string | null }[] };
export type OpenItemsEmail = {
  subject: string;
  title: string;
  /** Empty when nothing is open: the email then says only "Nothing open." */
  sections: OpenItemsSection[];
  footer: string;
  text: string;
  html: string;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const wrapHtml = (inner: string) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111827;">${inner}</body></html>`;

/** The whole email — also what /admin/open-items shows. */
export function openItemsEmail(o: OpenItems): OpenItemsEmail {
  const c = openItemsCounts(o);
  const subject = openItemsSubject(c);
  const title = `Portal open items · ${formatDayKey(o.today, { weekday: "long", month: "long", day: "numeric" })}`;
  const footer = `Your boats and your invoices only. Boats added to the Portal since ${formatDayKey(OPEN_ITEMS_SINCE, { month: "long", day: "numeric", year: "numeric" })}.`;

  if (!c.unsent && !c.unbilled && !c.unpaid) {
    return {
      subject, title, footer, sections: [],
      text: `Nothing open.\n\n${footer}\n`,
      html: wrapHtml(`<p>Nothing open.</p><p>${esc(footer)}</p>`),
    };
  }

  const boats = (list: OpenBoat[]) => list.map((b) => ({ text: boatLine(b), listingId: b.listingId }));
  const sections: OpenItemsSection[] = [
    { heading: `NOT SENT TO THE BROKER (${c.unsent})`, lines: boats(o.unsent) },
    { heading: `SENT, NO INVOICE (${c.unbilled})`, lines: boats(o.unbilled) },
    { heading: `UNPAID MORE THAN ${UNPAID_AFTER_DAYS} DAYS PAST DUE (${c.unpaid})`, lines: o.unpaid.map((i) => ({ text: invoiceLine(i), listingId: null })) },
  ];
  const text = [title]
    .concat(sections.map((s) => [s.heading].concat(s.lines.length ? s.lines.map((l) => `- ${l.text}`) : ["None."]).join("\n")))
    .concat([footer])
    .join("\n\n") + "\n";
  const html = wrapHtml(
    `<p>${esc(title)}</p>` +
    sections.map((s) => `<p><strong>${esc(s.heading)}</strong></p>` +
      (s.lines.length ? `<ul>${s.lines.map((l) => `<li>${esc(l.text)}</li>`).join("")}</ul>` : "<p>None.</p>")).join("") +
    `<p>${esc(footer)}</p>`
  );
  return { subject, title, sections, footer, text, html };
}

/** Sent instead when the Portal couldn't read its own data: silence only ever means the job didn't run. */
export function openItemsErrorEmail(message: string): { subject: string; text: string; html: string } {
  const line = `The open items could not be read: ${clean(message) || "unknown error"}`;
  return { subject: OPEN_ITEMS_ERROR_SUBJECT, text: `${line}\n`, html: wrapHtml(`<p>${esc(line)}</p>`) };
}
