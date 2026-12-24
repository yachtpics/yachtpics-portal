/**
 * Payments to match — the pure half: reading a bank alert's text, and working
 * out which open invoice(s) an amount pays. No database, no network; used by
 * the server, the screen and scripts/bank_alert_check.ts. All money is whole
 * cents. Nothing here ever decides that an invoice IS paid — it only suggests.
 */
import { fmtMoney } from "./types";

export const toCents = (n: unknown): number => Math.round(Number(n ?? 0) * 100);
export const fromCents = (c: number): number => Math.round(c) / 100;
const money = (c: number) => fmtMoney(fromCents(c));

// ─── Reading an alert ──────────────────────────────────────────────────────

export type ParsedAlert = {
  sender: string;
  cents: number;
  /** YYYY-MM-DD */
  date: string;
  confirmation: string;
  /** As written, or null. Names a boat; never read as a date. */
  memo: string | null;
  last4: string | null;
};

const ENTITIES: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", reg: "®", trade: "™", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—", zwnj: "", amp: "&" };

/** Good enough for a bank's email: blocks and cells become line breaks, tags go, entities decode. */
export function htmlToText(html: string): string {
  return html
    .slice(0, 500000)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/<br\b[^>]*>|<\/(p|div|tr|td|th|table|li|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (whole, e: string) => {
      if (e.charAt(0) === "#") {
        const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n < 65536 ? String.fromCharCode(n) : " ";
      }
      const v = ENTITIES[e.toLowerCase()];
      return v === undefined ? whole : v;
    });
}

function tidyLines(text: string): string {
  return text
    .slice(0, 200000)
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
    .replace(/[\u00A0\t]/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^[>\s]+/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const ANCHOR = /\bsent\s+you\s+\$\s*(\d[\d,]*)(?:\.(\d{2}))?(?!\d)/i;

/** What's left of the line before "sent you", without a forwarded email's header block or the alert's title. */
function cleanSender(head: string): string {
  const lines = head.split("\n").filter((l) => l.trim());
  return (lines[lines.length - 1] ?? "")
    .replace(/^.*\bSubject:\s*/i, "")
    .replace(/^.*received money with Zelle(?:\s*(?:®|\(R\)))?[\s.:!-]*/i, "")
    .replace(/^\s*To:\s*(?:[^<>]*<[^>]*>|\S+@\S+)\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** One alert from its text — fields on separate lines or all on one. Null when any needed field is missing. */
export function parseAlertText(raw: string): ParsedAlert | null {
  const text = tidyLines(raw);
  const m = ANCHOR.exec(text);
  if (!m) return null;
  const cents = parseInt(m[1].replace(/,/g, ""), 10) * 100 + (m[2] ? parseInt(m[2], 10) : 0);
  const sender = cleanSender(text.slice(0, m.index));
  const tail = text.slice(m.index + m[0].length);

  const d = /\bDate:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(tail);
  const c = /\bConfirmation(?:\s+(?:number|code|#))?\s*:?\s*([A-Za-z0-9]{6,40})\b/i.exec(tail);
  if (!sender || !(cents > 0) || !d || !c) return null;
  const two = (s: string) => (s.length < 2 ? "0" + s : s);
  const date = `${d[3]}-${two(d[1])}-${two(d[2])}`;
  const check = new Date(date + "T12:00:00Z");
  if (isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== date) return null;

  // The memo runs to the "We deposited…" sentence. If the bank ever drops that
  // sentence, take the memo's own line instead of swallowing the footer.
  const rest = tail.slice(c.index + c[0].length);
  const mm = /^\s*Memo:?\s*([\s\S]*)$/i.exec(rest);
  let memo: string | null = null;
  if (mm) {
    const end = mm[1].search(/\bWe(?:['’]ve|\s+have)?\s+deposited\b/i);
    memo = (end >= 0 ? mm[1].slice(0, end) : mm[1].split("\n")[0].split(/\bGo to accounts\b/i)[0]).replace(/\s+/g, " ").trim().slice(0, 300) || null;
  }
  const l4 = /\bending\s+in\s*[^\dA-Za-z]*(\d{4})\b/i.exec(rest);
  return { sender, cents, date, confirmation: c[1], memo, last4: l4 ? l4[1] : null };
}

export const looksLikeAlertSubject = (s: string | null | undefined): boolean => /received money with\s+Zelle/i.test(s ?? "");

/** How many alerts a pasted text holds (the box takes one at a time). */
export function countAlerts(raw: string): number {
  return (raw.match(/\bsent\s+you\s+\$\s*\d/gi) ?? []).length;
}

export type EmailRead = { kind: "alert"; alert: ParsedAlert; text: string } | { kind: "unreadable"; text: string } | { kind: "ignore" };

/** An incoming email: an alert, an alert that couldn't be read (by its subject), or nothing to do with us. */
export function readAlertEmail(e: { subject?: string | null; text?: string | null; html?: string | null }): EmailRead {
  const tries = [e.text ?? "", e.html ? htmlToText(e.html) : ""].filter((t) => t.trim());
  for (let i = 0; i < tries.length; i++) {
    const alert = parseAlertText(tries[i]);
    if (alert) return { kind: "alert", alert, text: tidyLines(tries[i]) };
  }
  if (looksLikeAlertSubject(e.subject)) return { kind: "unreadable", text: tidyLines(tries[0] ?? "") || "(The email had no text.)" };
  return { kind: "ignore" };
}

/** The sender's name for "have we seen this name before": uppercase, no punctuation, no LLC / INC at the end. */
export function senderKey(name: string): string {
  const words = name.toUpperCase().replace(/[.'’]/g, "").replace(/[^A-Z0-9]+/g, " ").trim().split(" ");
  const noise = ["LLC", "INC", "INCORPORATED", "CORP", "CORPORATION", "LTD", "LP", "LLP", "PLLC"];
  while (words.length > 1 && noise.indexOf(words[words.length - 1]) !== -1) words.pop();
  return words.join(" ");
}

export function isOwnTransfer(confirmation: string, prefixes: string[]): boolean {
  const c = confirmation.toUpperCase();
  return prefixes.some((p) => !!p && c.indexOf(p.toUpperCase()) === 0);
}

export const SKIP_PREFIX_MIN = 4;
/** Tidy the skip list, or an error to show. Four characters at least: "BAC" alone would hide a whole bank's customers. */
export function cleanSkipPrefixes(raw: unknown): { list: string[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "The list couldn't be read." };
  const list: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = String(raw[i] ?? "").trim().toUpperCase();
    if (!p) continue;
    if (!/^[A-Z0-9]+$/.test(p) || p.length < SKIP_PREFIX_MIN || p.length > 20) return { error: `Use ${SKIP_PREFIX_MIN} to 20 letters and numbers, like TDP0K.` };
    if (list.indexOf(p) === -1) list.push(p);
  }
  if (list.length > 20) return { error: "Up to 20." };
  return { list };
}

// ─── Matching ──────────────────────────────────────────────────────────────

export type MatchInvoice = {
  id: string;
  number: string | null;
  status: string;
  client_id: string | null;
  client_name: string | null;
  boat_name: string | null;
  boat_make: string | null;
  boat_model: string | null;
  boat_year: number | null;
  boat_length_ft: number | null;
  stock_number: string | null;
  total: number;
  card_fee_total: number;
  card_fee_waived: number;
  amount_paid: number;
  balance_due: number;
  is_test?: boolean;
  voided_at?: string | null;
};

export type Candidate = {
  key: string;
  invoiceIds: string[];
  /** The card fee comes off (at least one invoice in it). */
  feeOff: boolean;
  /** Plain words, ready for the screen. */
  reasons: string[];
};

export type MatchResult = {
  outcome: "only" | "resolved" | "choose" | "none";
  /** Key of the suggested candidate (always candidates[0]), or null. */
  proposed: string | null;
  candidates: Candidate[];
};

export function isOpenInvoice(i: MatchInvoice): boolean {
  return (i.status === "sent" || i.status === "partial") && !i.is_test && !i.voided_at && toCents(i.balance_due) > 0;
}

/** What settles it without the card fee, or null when that doesn't apply (no fee, already waived, or part paid). */
export function feeOffCents(i: MatchInvoice): number | null {
  const fee = toCents(i.card_fee_total);
  if (fee <= 0 || toCents(i.card_fee_waived) !== 0 || toCents(i.amount_paid) !== 0) return null;
  return toCents(i.total) - fee;
}

type Applied = { invoiceId: string; cents: number; feeOff: boolean };

/** How `cents` settles these invoices exactly: each at its balance, or each without its card fee. */
function settleExactly(cents: number, invs: MatchInvoice[]): Applied[] | null {
  const full = invs.map((i): Applied => ({ invoiceId: i.id, cents: toCents(i.balance_due), feeOff: false }));
  const less = invs.map((i, n): Applied => {
    const f = feeOffCents(i);
    return f === null ? full[n] : { invoiceId: i.id, cents: f, feeOff: true };
  });
  const sum = (a: Applied[]) => a.reduce((s, x) => s + x.cents, 0);
  if (sum(full) === cents) return full;
  if (sum(less) === cents) return less;
  return null;
}

const STOP = ["the", "and", "for", "of", "photo", "photos", "pics", "pictures", "video", "videos", "drone", "shoot", "boat", "yacht", "listing", "invoice", "inv", "payment", "ft", "foot", "feet", "from", "with"];
const words = (s: string | null | undefined): string[] => (s ?? "").replace(/['’]/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
const norm = (w: string): string => w.toLowerCase().replace(/^(\d+)(ft|foot|feet)$/, "$1");

/** Is this whole code (an invoice or stock number) in the memo? Spaces and dashes don't matter. */
function hasCode(memo: string, code: string | null): boolean {
  const parts = words(code);
  if (parts.join("").length < 3) return false;
  return new RegExp(`(^|[^A-Za-z0-9])${parts.join("[^A-Za-z0-9]*")}(?![A-Za-z0-9])`, "i").test(memo);
}

/** How well the memo describes the invoice(s), and the memo's own words that did it. */
export function memoMatch(memo: string | null, invs: MatchInvoice[]): { score: number; words: string } {
  if (!memo) return { score: 0, words: "" };
  let score = 0;
  const hit: string[] = [];
  words(memo).forEach((w) => {
    const t = norm(w);
    if (t.length < 2 || STOP.indexOf(t) !== -1) return;
    let best = 0;
    invs.forEach((i) => {
      const has = (field: string | null) => words(field).map(norm).indexOf(t) !== -1;
      if (has(i.boat_name)) best = Math.max(best, 3);
      if (has(i.boat_make) || has(i.boat_model)) best = Math.max(best, 2);
      if (/^\d+$/.test(t)) {
        const n = parseInt(t, 10);
        const ft = Number(i.boat_length_ft) || 0;
        if (ft > 0 && (n === Math.floor(ft) || n === Math.round(ft))) best = Math.max(best, 1);
        if (i.boat_year && n === i.boat_year) best = Math.max(best, 1);
      }
    });
    if (best) { score += best; hit.push(w); }
  });
  const code = invs.map((i) => (hasCode(memo, i.number) ? i.number : hasCode(memo, i.stock_number) ? i.stock_number : null)).filter(Boolean)[0];
  if (code) {
    score += 6;
    if (!hit.length) hit.push(code as string);
  }
  return { score, words: hit.join(" ") };
}

/**
 * Which open invoices this payment could be for. `aliasClientIds` = clients
 * this sender's name has paid for before. Several with the same amount (six
 * $250 invoices is normal) are only narrowed to one when the name and the memo
 * don't point different ways; otherwise he picks.
 */
export function matchAlert(alert: { cents: number; memo: string | null }, invoices: MatchInvoice[], aliasClientIds: string[]): MatchResult {
  const open = invoices.filter(isOpenInvoice);
  const found: { c: Candidate; alias: boolean; score: number; label: string }[] = [];
  const add = (invs: MatchInvoice[]) => {
    const applied = settleExactly(alert.cents, invs);
    if (!applied) return;
    const alias = !!invs[0].client_id && aliasClientIds.indexOf(invs[0].client_id) !== -1;
    const mm = memoMatch(alert.memo, invs);
    const reasons: string[] = [];
    if (invs.length > 1) reasons.push(`covers these ${invs.length} invoices`);
    if (mm.score) reasons.push(`memo: ${mm.words}`);
    if (alias) reasons.push("paid from this name before");
    const ids = invs.map((i) => i.id);
    found.push({ c: { key: ids.join("+"), invoiceIds: ids, feeOff: applied.some((a) => a.feeOff), reasons }, alias, score: mm.score, label: invs[0].number ?? "" });
  };
  open.forEach((i) => add([i]));
  const byClient: Record<string, MatchInvoice[]> = {};
  open.forEach((i) => { if (i.client_id) (byClient[i.client_id] = byClient[i.client_id] ?? []).push(i); });
  Object.keys(byClient).forEach((k) => { if (byClient[k].length > 1) add(byClient[k]); });

  if (!found.length) return { outcome: "none", proposed: null, candidates: [] };
  if (found.length === 1) {
    const only = found[0].c;
    if (only.invoiceIds.length === 1) only.reasons.unshift(`only open invoice for ${money(alert.cents)}`);
    return { outcome: "only", proposed: only.key, candidates: [only] };
  }

  const known = found.filter((f) => f.alias);
  const pool = known.length ? known : found;
  const top = pool.reduce((s, f) => Math.max(s, f.score), 0);
  const best = pool.filter((f) => f.score === top);
  const overall = found.reduce((s, f) => Math.max(s, f.score), 0);
  // One left, backed by the name or the memo, and no other fits the memo better.
  const pick = best.length === 1 && (top > 0 || known.length > 0) && overall === top ? best[0] : null;

  found.sort((a, b) =>
    (b === pick ? 1 : 0) - (a === pick ? 1 : 0) || (b.alias ? 1 : 0) - (a.alias ? 1 : 0) || b.score - a.score || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
  );
  return { outcome: pick ? "resolved" : "choose", proposed: pick ? pick.c.key : null, candidates: found.map((f) => f.c) };
}

// ─── Confirming ────────────────────────────────────────────────────────────

export type ConfirmPlan =
  | { ok: true; applied: Applied[]; part: boolean; /** Still owed afterwards (a part payment). */ leavesCents: number }
  | { ok: false; error: string; /** He may still record it as a part payment. */ canPart: boolean };

/**
 * Does the amount fit the invoice(s) he chose, as they stand now? Used by the
 * screen and again by the server when he presses Confirm. Never plans more
 * than an invoice's balance.
 */
export function planConfirm(cents: number, invs: MatchInvoice[], partPayment: boolean): ConfirmPlan {
  const no = (error: string, canPart = false): ConfirmPlan => ({ ok: false, error, canPart });
  if (!invs.length) return no("Pick an invoice first.");
  const closed = invs.filter((i) => !isOpenInvoice(i))[0];
  if (closed) return no(`${closed.number ?? "That invoice"} isn't open anymore. Refresh and pick again.`);
  if (invs.length > 1 && invs.some((i) => !i.client_id || i.client_id !== invs[0].client_id)) return no("Pick invoices for one client at a time.");

  const exact = settleExactly(cents, invs);
  if (exact) return { ok: true, applied: exact, part: false, leavesCents: 0 };

  const due = invs.reduce((s, i) => s + toCents(i.balance_due), 0);
  if (invs.length > 1) return no(`These invoices come to ${money(due)}, not ${money(cents)}.`);
  const inv = invs[0];
  if (cents > due) return no(`The payment is ${money(cents)}, more than the ${money(due)} owed on ${inv.number ?? "this invoice"}.`);
  if (!partPayment) return no(`${money(cents)} doesn't settle ${inv.number ?? "this invoice"} (${money(due)} owed).`, true);
  // Same rule as billing_recalc_invoice: paid once payments reach the total less the card fee.
  const settled = toCents(inv.amount_paid) + cents >= toCents(inv.total) - toCents(inv.card_fee_total);
  return { ok: true, applied: [{ invoiceId: inv.id, cents, feeOff: settled }], part: true, leavesCents: settled ? 0 : due - cents };
}
