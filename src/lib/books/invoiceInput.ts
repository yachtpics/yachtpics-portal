import { cleanText } from "./staff";
import { isDate, isUuid } from "./api";
import { BOAT_ID_MAX, cleanBoatId, dateET, type InvoiceLine, type LineKind } from "./types";

const LINE_KINDS: LineKind[] = ["standard", "card_fee", "reimbursement", "discount", "deposit", "custom"];

/** Keys a PATCH may still change once the invoice is sent (void-only rule). */
export const AFTER_SEND_KEYS = ["internal_note", "due_date", "reminders_paused", "online_pay"];

/**
 * Extra keys a PATCH may change on a sent / part-paid invoice when it carries
 * an edit reason (20261109b). Brand and is_test never change after send.
 */
export const EDIT_WITH_REASON_KEYS = ["client_id", "listing_id", "boat_name", "boat_length_ft", "boat_make", "boat_model", "boat_year", "hin", "stock_number", "note", "issue_date"];

/** The edit envelope keys (not invoice columns) — stripped before headerFields. */
export const EDIT_ENVELOPE_KEYS = ["edit_reason", "edit_id"];

/**
 * Header fields from a PATCH body (only keys present). Terms are always 0
 * ("Due on receipt") — a terms_days in the body is ignored. Due date: a date
 * sets it by hand (due_date_manual = true); null resets it to the default —
 * blank on a draft (it becomes the sent date at first send), the sent date
 * (ET) on a sent invoice.
 */
export function headerFields(body: Record<string, unknown>, current: { status: string; sent_at: string | null }): { fields: Record<string, unknown>; error?: string } {
  const f: Record<string, unknown> = {};
  if ("client_id" in body) {
    if (body.client_id !== null && !isUuid(body.client_id)) return { fields: f, error: "Pick a client." };
    f.client_id = body.client_id;
  }
  if ("listing_id" in body) {
    if (body.listing_id !== null && !isUuid(body.listing_id)) return { fields: f, error: "Bad boat." };
    f.listing_id = body.listing_id;
  }
  if ("boat_name" in body) f.boat_name = cleanText(body.boat_name, 120);
  if ("boat_length_ft" in body) {
    const raw = body.boat_length_ft;
    if (raw === null || raw === "") f.boat_length_ft = null;
    else {
      const n = Number(raw);
      if (!isFinite(n) || n < 0 || n > 1000) return { fields: f, error: "Boat length must be a number of feet." };
      f.boat_length_ft = Math.round(n * 100) / 100;
    }
  }
  // Boat snapshot from the picked listing (20261112_billing_boat_details).
  if ("boat_make" in body) f.boat_make = cleanText(body.boat_make, 120);
  if ("boat_model" in body) f.boat_model = cleanText(body.boat_model, 120);
  if ("boat_year" in body) {
    const y = cleanBoatYear(body.boat_year);
    if (y === undefined) return { fields: f, error: "Boat year must be a year like 2019." };
    f.boat_year = y;
  }
  // HIN / stock number (20261207_hin_stock_number): trimmed, as typed, blank → null.
  if ("hin" in body) {
    const v = cleanBoatId(body.hin);
    if (v === undefined) return { fields: f, error: `HIN can be up to ${BOAT_ID_MAX} characters.` };
    f.hin = v;
  }
  if ("stock_number" in body) {
    const v = cleanBoatId(body.stock_number);
    if (v === undefined) return { fields: f, error: `Stock # can be up to ${BOAT_ID_MAX} characters.` };
    f.stock_number = v;
  }
  if ("note" in body) f.note = cleanText(body.note, 4000);
  if ("internal_note" in body) f.internal_note = cleanText(body.internal_note, 4000);
  if ("issue_date" in body) {
    if (!isDate(body.issue_date)) return { fields: f, error: "Invoice date isn't a date." };
    f.issue_date = body.issue_date;
  }
  if ("due_date" in body) {
    if (body.due_date === null || body.due_date === "") {
      f.due_date_manual = false;
      f.due_date = current.status === "draft" ? null : dateET(current.sent_at);
    } else {
      if (!isDate(body.due_date)) return { fields: f, error: "Due date isn't a date." };
      f.due_date = body.due_date;
      f.due_date_manual = true;
    }
  }
  if ("is_test" in body) f.is_test = body.is_test === true;
  if ("reminders_paused" in body) f.reminders_paused = body.reminders_paused === true;
  if ("online_pay" in body) {
    if (typeof body.online_pay !== "boolean") return { fields: f, error: "Offer Pay online must be on or off." };
    f.online_pay = body.online_pay;
  }
  return { fields: f };
}

/** A boat year: null for blank, a whole year 1900–2100, else undefined (invalid). */
export function cleanBoatYear(raw: unknown): number | null | undefined {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!isFinite(n) || Math.floor(n) !== n || n < 1900 || n > 2100) return undefined;
  return n;
}

/** Validated line rows (no ids, positions renumbered) from a PUT body. */
export function lineRows(raw: unknown): { lines: InvoiceLine[]; error?: string } {
  if (!Array.isArray(raw)) return { lines: [], error: "Lines missing." };
  if (raw.length > 200) return { lines: [], error: "Up to 200 lines per invoice." };
  const out: InvoiceLine[] = [];
  let fees = 0;
  for (let i = 0; i < raw.length; i++) {
    const r = (raw[i] ?? {}) as Record<string, unknown>;
    const kind = (LINE_KINDS.indexOf(r.kind as LineKind) !== -1 ? r.kind : "custom") as LineKind;
    if (kind === "card_fee") { fees++; if (fees > 1) continue; }
    const name = cleanText(r.name, 200);
    if (!name && kind !== "card_fee") return { lines: [], error: `Line ${i + 1} needs a description.` };
    const q = kind === "card_fee" ? 1 : Number(r.quantity);
    const p = kind === "card_fee" ? 0 : Number(String(r.unit_price ?? "").replace(/[$,\s]/g, ""));
    if (!isFinite(q) || Math.abs(q) > 1e6) return { lines: [], error: `Line ${i + 1}: quantity must be a number.` };
    if (!isFinite(p) || Math.abs(p) > 1e8) return { lines: [], error: `Line ${i + 1}: price must be a number.` };
    let dType: "amount" | "percent" | null = r.discount_type === "amount" || r.discount_type === "percent" ? r.discount_type : null;
    let dVal = dType ? Number(r.discount_value) : null;
    if (dType && (dVal === null || !isFinite(dVal) || dVal === 0)) { dType = null; dVal = null; }
    if (dType === "percent" && dVal !== null && (dVal < 0 || dVal > 100)) return { lines: [], error: `Line ${i + 1}: a percent discount is 0–100.` };
    out.push({
      position: out.length,
      item_id: isUuid(r.item_id) ? r.item_id : null,
      kind,
      name: name ?? "Credit card fee",
      description: cleanText(r.description, 2000),
      quantity: Math.round(q * 1000) / 1000,
      unit: r.unit === "ft" ? "ft" : "each",
      unit_price: Math.round(p * 10000) / 10000,
      discount_type: kind === "discount" || kind === "card_fee" ? null : dType,
      discount_value: kind === "discount" || kind === "card_fee" ? null : dVal,
      taxable: kind === "card_fee" ? false : r.taxable === true,
    });
  }
  return { lines: out };
}
