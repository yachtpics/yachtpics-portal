/**
 * Offline checks for Billing → Payments to match (Dec 24, 2026). No network,
 * no database (an in-memory stand-in whose recalc copies the rules of
 * billing_recalc_invoice), sends nothing.
 *
 *   npx tsx scripts/bank_alert_check.ts
 */
import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanSkipPrefixes, countAlerts, isOwnTransfer, matchAlert, parseAlertText, planConfirm, readAlertEmail, senderKey, toCents, type MatchInvoice } from "../src/lib/books/bankMatch";
import { alertOfPayment, confirmBankAlert, loadBankMatchView, moveAlert, releaseAlert, storeAlert, type BankSettings } from "../src/lib/books/bankAlerts";
import { addressTokens, handleInboundEmail, type InboundEmail } from "../src/lib/books/bankInbound";
import { verifyResendSignature } from "../src/lib/resendSignature";
import type { BillingStaff } from "../src/lib/books/staff";

let failures = 0;
let passed = 0;
function check(label: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; console.log(`ok   ${label}`); return; }
  failures++;
  console.log(`FAIL ${label}\n     got:  ${JSON.stringify(got)}\n     want: ${JSON.stringify(want)}`);
}

// Nothing may leave this machine.
let netCalls = 0;
globalThis.fetch = (async () => { netCalls++; throw new Error("network is off in this check"); }) as typeof fetch;

// ── reading alerts ──
const TAIL = "We deposited the money into your Wells Fargo account ending in ...3812.";
type S = { sender: string; amt: string; cents: number; us: string; iso: string; conf: string; memo: string | null };
const SAMPLES: S[] = [
  { sender: "ROBERTSON", amt: "410.00", cents: 41000, us: "12/24/2026", iso: "2026-12-24", conf: "BACwxqyjapoy", memo: "41 Intrepid photos" },
  { sender: "PATRICK M KELLY INC", amt: "700.00", cents: 70000, us: "12/19/2026", iso: "2026-12-19", conf: "BACpp5joypmc", memo: null },
  { sender: "Br Marine Group Llc", amt: "175.51", cents: 17551, us: "12/14/2026", iso: "2026-12-14", conf: "BBT445458958", memo: null },
  { sender: "WATERS YACHTING LLC", amt: "135.00", cents: 13500, us: "12/07/2026", iso: "2026-12-07", conf: "BACf6cjzom7h", memo: null },
  { sender: "ROBERTSON", amt: "200.00", cents: 20000, us: "12/02/2026", iso: "2026-12-02", conf: "BACs4os657v6", memo: "35 contender" },
];
const one = (s: S) => `${s.sender} sent you $${s.amt} Date: ${s.us} Confirmation: ${s.conf}${s.memo ? ` Memo: ${s.memo}` : ""} ${TAIL} Go to accounts  Have any questions?`;
const lines = (s: S) => [s.sender + " sent you $" + s.amt, "Date:", s.us, "Confirmation:", s.conf].concat(s.memo ? ["Memo:", s.memo] : [], [TAIL, "Go to accounts"]).join("\r\n\r\n");
const cells = (s: S) => `<html><head><title>You received money with Zelle</title><style>.a{color:red}</style></head><body><table><tr><td><h1>You received money with Zelle&reg;</h1></td></tr><tr><td><strong>${s.sender}</strong> sent you&nbsp;$${s.amt}</td></tr><tr><td>Date:</td><td>${s.us}</td></tr><tr><td>Confirmation:</td><td>${s.conf}</td></tr>${s.memo ? `<tr><td>Memo:</td><td>${s.memo}</td></tr>` : ""}<tr><td>${TAIL}</td></tr></table></body></html>`;
const SUBJ = "You received money with Zelle";
const HEAD = ["From: Wells Fargo Online <alerts@notify.wellsfargo.com>", "Sent: Thursday, December 24, 2026 9:12 AM", "To: Charlie <someone@example.com>", `Subject: ${SUBJ}`];
SAMPLES.forEach((s) => {
  const want = { sender: s.sender, cents: s.cents, date: s.iso, confirmation: s.conf, memo: s.memo, last4: "3812" };
  const n = `${s.sender} $${s.amt}`;
  check(`${n}: on one line`, parseAlertText(one(s)), want);
  check(`${n}: on separate lines`, parseAlertText(lines(s)), want);
  const read = (e: Parameters<typeof readAlertEmail>[0]) => { const r = readAlertEmail(e); return r.kind === "alert" ? r.alert : r.kind; };
  check(`${n}: redirected, HTML only`, read({ subject: SUBJ, html: cells(s) }), want);
  check(`${n}: forwarded, text`, read({ subject: `FW: ${SUBJ}`, text: HEAD.join("\n") + "\n\n" + lines(s) }), want);
  check(`${n}: forwarded, all on one line`, read({ subject: `FW: ${SUBJ}`, text: HEAD.join(" ") + " " + one(s) }), want);
  check(`${n}: forwarded, HTML`, read({ subject: `FW: ${SUBJ}`, html: `<div>${HEAD.map((h) => h.replace("<", "&lt;").replace(">", "&gt;")).join("<br>")}</div>` + cells(s) }), want);
  check(`${n}: quoted with >`, read({ subject: `Fwd: ${SUBJ}`, text: lines(s).split("\r\n").map((l) => "> " + l).join("\n") }), want);
});
const big = parseAlertText("O'Brien & Sons, L.L.C. sent you $1,417.28 Date: 1/5/2027 Confirmation: BACabc123xyz Memo: 4th quarter " + TAIL);
check("$1,417.28, short date, memo kept as written", big, { sender: "O'Brien & Sons, L.L.C.", cents: 141728, date: "2027-01-05", confirmation: "BACabc123xyz", memo: "4th quarter", last4: "3812" });
check("memo doesn't swallow the footer if the bank drops its sentence", parseAlertText("BOB sent you $5.00\nDate: 12/01/2026\nConfirmation: BACabc123\nMemo: 33 Grady\nHave any questions?")?.memo, "33 Grady");
check("text part broken, HTML good", readAlertEmail({ subject: SUBJ, text: "View this email in a browser", html: cells(SAMPLES[0]) }).kind, "alert");
check("some other email is ignored", readAlertEmail({ subject: "Your statement is ready", text: "Your balance is $410.00 on 12/24/2026" }).kind, "ignore");
check("alert subject, unreadable body", readAlertEmail({ subject: `FW: ${SUBJ}`, text: "Someone paid you. Sign in to see." }), { kind: "unreadable", text: "Someone paid you. Sign in to see." });
check("missing confirmation / impossible date → not read", [parseAlertText("BOB sent you $5.00 Date: 12/01/2026 " + TAIL), parseAlertText("BOB sent you $5.00 Date: 02/31/2026 Confirmation: BACabc123")], [null, null]);
check("two alerts pasted together are noticed", countAlerts(one(SAMPLES[0]) + "\n" + one(SAMPLES[1])), 2);
check("sender names collapse", [senderKey("Br Marine Group Llc"), senderKey("BR MARINE GROUP, L.L.C."), senderKey("PATRICK M KELLY INC"), senderKey("LLC")], ["BR MARINE GROUP", "BR MARINE GROUP", "PATRICK M KELLY", "LLC"]);
check("own transfers", [isOwnTransfer("TDP0Kabc123", ["TDP0K"]), isOwnTransfer("BACtdp0k", ["TDP0K"]), isOwnTransfer("TDP0Kabc", [])], [true, false, false]);
check("skip list tidied; too short refused", [cleanSkipPrefixes([" tdp0k ", "TDP0K", ""]), "error" in cleanSkipPrefixes(["BAC"])], [{ list: ["TDP0K"] }, true]);

// ── matching ──
let seq = 1000;
const inv = (o: Partial<MatchInvoice>): MatchInvoice => {
  seq++;
  const total = o.total ?? 250;
  return { id: `i${seq}`, number: `YP-${seq}`, status: "sent", client_id: `c${seq}`, client_name: null, boat_name: null, boat_make: null, boat_model: null, boat_year: null, boat_length_ft: null, stock_number: null, total, card_fee_total: 0, card_fee_waived: 0, amount_paid: 0, balance_due: total, ...o };
};
const run = (cents: number, memo: string | null, list: MatchInvoice[], alias: string[] = []) => matchAlert({ cents, memo }, list, alias);

const jack = inv({ client_id: "jack", total: 422.3, card_fee_total: 12.3, boat_make: "Intrepid", boat_length_ft: 41 });
let r = run(41000, "41 Intrepid photos", [jack, inv({ total: 700 })]);
check("$410.00 against $422.30 with a $12.30 fee", [r.outcome, r.proposed, r.candidates[0].feeOff, r.candidates[0].reasons], ["only", jack.id, true, ["only open invoice for $410.00", "memo: 41 Intrepid"]]);
r = run(17551, null, [inv({ id: "br", total: 175.51, card_fee_total: 5.11 })]);
check("$175.51 paid with the fee included", [r.outcome, r.proposed, r.candidates[0].feeOff], ["only", "br", false]);

const five = [
  inv({ id: "a", client_id: "ca", boat_make: "Grady-White", boat_length_ft: 33 }), inv({ id: "b", client_id: "cb", boat_name: "Reel Deal", boat_make: "Contender", boat_length_ft: 35 }),
  inv({ id: "c", client_id: "cc", boat_make: "Contender", boat_length_ft: 39 }), inv({ id: "d", client_id: "cd", boat_name: "4th Quarter", boat_make: "Viking", boat_length_ft: 52 }), inv({ id: "e", client_id: "ce", stock_number: "B-4471" }),
];
r = run(25000, "35 contender", five);
check("five $250 invoices, memo picks one", [r.outcome, r.proposed, r.candidates.length, r.candidates[0].reasons], ["resolved", "b", 5, ["memo: 35 contender"]]);
check("a boat called 4th Quarter", run(25000, "4th quarter", five).proposed, "d");
check("stock number in the memo", run(25000, "stock b 4471", five).proposed, "e");
r = run(25000, null, five);
check("five $250 invoices, no memo: he picks", [r.outcome, r.proposed, r.candidates.length], ["choose", null, 5]);
check("memo that fits two equally: he picks", run(25000, "contender photos", five).proposed, null);
check("name seen before picks one", [run(25000, null, five, ["cc"]).proposed, run(25000, null, five, ["cc"]).candidates[0].reasons], ["c", ["paid from this name before"]]);
check("name says one, memo says another: he picks", run(25000, "4th quarter", five, ["cc"]).proposed, null);

const two = [inv({ id: "forrest", client_id: "forrest", boat_make: "Contender", boat_length_ft: 35 }), inv({ id: "jack2", client_id: "jack", boat_make: "Intrepid", boat_length_ft: 41 })];
check("ROBERTSON = two clients: memo decides", run(25000, "41 Intrepid", two, ["forrest", "jack"]).proposed, "jack2");
check("ROBERTSON = two clients: amount decides", run(41000, null, [jack, two[0]], ["forrest", "jack"]).proposed, jack.id);
check("ROBERTSON = two clients, no memo: he picks", run(25000, null, two, ["forrest", "jack"]).proposed, null);

const setNoFee = [inv({ id: "m1", client_id: "m", total: 257.5, card_fee_total: 7.5 }), inv({ id: "m2", client_id: "m", total: 463.5, card_fee_total: 13.5 })];
r = run(70000, null, setNoFee);
check("one payment for both of a client's invoices, fees off", [r.outcome, r.candidates[0].invoiceIds, r.candidates[0].feeOff, r.candidates[0].reasons], ["only", ["m1", "m2"], true, ["covers these 2 invoices"]]);
check("same, fees included", [run(72100, null, setNoFee).candidates[0].feeOff, run(72100, null, setNoFee).outcome], [false, "only"]);
check("one with the fee and one without is not a match", run(70750, null, setNoFee).outcome, "none");
check("invoices of different clients never add up", run(50000, null, five).outcome, "none");
const partPaid = inv({ status: "partial", total: 422.3, card_fee_total: 12.3, amount_paid: 200, balance_due: 222.3 });
check("part-paid: balance matches, total less fee doesn't", [run(22230, null, [partPaid]).outcome, run(41000, null, [partPaid]).outcome], ["only", "none"]);
check("fee already waived: no second waiver", run(41000, null, [inv({ total: 422.3, card_fee_total: 12.3, card_fee_waived: 12.3, balance_due: 5 })]).outcome, "none");
check("nothing for this amount", run(12345, "35 contender", five), { outcome: "none", proposed: null, candidates: [] });
check("test, void, paid and draft never match", run(25000, null, [inv({ is_test: true }), inv({ status: "void" }), inv({ voided_at: "2026-12-01" }), inv({ status: "paid", balance_due: 0 }), inv({ status: "draft" })]).outcome, "none");
const drift = [0.1, 0.2, 1417.28, 19.99].map((n) => inv({ client_id: "drift", total: n }));
check("cents add up without drift", [run(143757, null, drift).outcome, toCents(1.005 * 100), toCents(4.35), toCents(1417.28)], ["only", 10050, 435, 141728]);

const P = (c: number, l: MatchInvoice[], part = false) => planConfirm(c, l, part);
const x = P(20000, [five[0]]);
check("too little needs an explicit part payment", [x.ok, !x.ok && x.canPart, P(20000, [five[0]], true)], [false, true, { ok: true, applied: [{ invoiceId: "a", cents: 20000, feeOff: false }], part: true, leavesCents: 5000 }]);
check("never more than is owed, even as part payment", [P(25001, [five[0]], true).ok, P(60000, setNoFee, true).ok], [false, false]);
check("two clients at once refused", P(50000, [five[0], five[1]]).ok, false);
check("part payment that reaches the total less the fee settles it", P(21000, [partPaid], true), { ok: true, applied: [{ invoiceId: partPaid.id, cents: 21000, feeOff: true }], part: true, leavesCents: 0 });

// ── signature and addresses ──
const secret = "whsec_" + Buffer.from("offline-check").toString("base64");
const sign = (b: string) => "v1," + crypto.createHmac("sha256", Buffer.from("offline-check")).update(`m1.123.${b}`).digest("base64");
const hs = (sig: string) => new Headers({ "svix-id": "m1", "svix-timestamp": "123", "svix-signature": sig });
check("signature: good, tampered, missing", [verifyResendSignature("{}", hs("v1,AAAA " + sign("{}")), secret), verifyResendSignature("{ }", hs(sign("{}")), secret), verifyResendSignature("{}", new Headers(), secret)], [true, false, false]);
const TOKEN = "0123456789abcdef0123456789abcdef";
check("private address found in any form", addressTokens([["Pay <PAY-" + TOKEN.toUpperCase() + "@in.example.com>"], { "delivered-to": `pay-${TOKEN}@in.example.com` }, "pay-short@x.com"]), [TOKEN]);

// ── the real store / confirm / undo code on an in-memory stand-in ──
type Row = Record<string, unknown>;
const UNIQUE: Record<string, string[][]> = {
  billing_bank_alerts: [["owner_id", "kind", "confirmation"], ["owner_id", "inbound_email_id"]],
  billing_payments: [["source", "external_id"]],
  billing_bank_alert_payments: [["alert_id", "payment_id"]],
  billing_sender_aliases: [["owner_id", "kind", "sender_key", "client_id"]],
};
class Fake {
  t: Record<string, Row[]> = {};
  n = 0;
  /** Runs once, just before the next payment insert (another payment landing first). */
  beforePay: (() => void) | null = null;
  failNext: string | null = null;
  rows(name: string) { return (this.t[name] = this.t[name] ?? []); }
  uuid() { this.n++; return "00000000-0000-4000-8000-" + ("000000000000" + this.n).slice(-12); }
  from(name: string) { return new Query(this, name); }
  async rpc(_fn: string, a: { inv: string }) { this.recalc(a.inv); return { data: null, error: null }; }
  /** The paid / part paid / fee-waived rules of billing_recalc_invoice, in cents. */
  recalc(id: string) {
    const i = this.rows("billing_invoices").filter((r) => r.id === id)[0];
    const total = toCents(i.total), fee = toCents(i.card_fee_total);
    const paid = this.rows("billing_payments").filter((p) => p.invoice_id === id).reduce((s, p) => s + toCents(p.amount), 0);
    let waived = 0;
    if (paid > 0 && paid >= total - fee) { i.status = "paid"; waived = Math.min(Math.max(total - paid, 0), fee); }
    else i.status = paid > 0 ? "partial" : "sent";
    i.amount_paid = paid / 100; i.card_fee_waived = waived / 100; i.balance_due = (total - paid - waived) / 100;
  }
}
class Query implements PromiseLike<{ data: unknown; error: { code?: string; message: string } | null; count?: number }> {
  private f: ((r: Row) => boolean)[] = [];
  private op = "select";
  private payload: Row[] = [];
  private ignoreDup = false;
  private single = false;
  constructor(private db: Fake, private name: string) {}
  select() { return this; }
  order() { return this; }
  range() { return this; }
  limit() { return this; }
  eq(k: string, v: unknown) { this.f.push((r) => r[k] === v); return this; }
  neq(k: string, v: unknown) { this.f.push((r) => r[k] !== v); return this; }
  gt(k: string, v: number) { this.f.push((r) => Number(r[k]) > v); return this; }
  in(k: string, v: unknown[]) { this.f.push((r) => v.indexOf(r[k]) !== -1); return this; }
  maybeSingle() { this.single = true; return this; }
  insert(p: Row | Row[]) { this.op = "insert"; this.payload = Array.isArray(p) ? p : [p]; return this; }
  upsert(p: Row[], o: { ignoreDuplicates?: boolean }) { this.op = "insert"; this.payload = p; this.ignoreDup = !!o.ignoreDuplicates; return this; }
  update(p: Row) { this.op = "update"; this.payload = [p]; return this; }
  delete() { this.op = "delete"; return this; }
  then<A, B>(ok?: ((v: { data: unknown; error: { code?: string; message: string } | null; count?: number }) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve().then(() => this.go()).then(ok, no);
  }
  private go() {
    const db = this.db;
    if (db.failNext === `${this.op}:${this.name}`) { db.failNext = null; return { data: null, error: { message: "pretend failure" } }; }
    if (this.op === "insert") {
      if (this.name === "billing_payments" && db.beforePay) { const fn = db.beforePay; db.beforePay = null; fn(); }
      const rows = db.rows(this.name);
      const add: Row[] = [];
      for (let i = 0; i < this.payload.length; i++) {
        const row: Row = { id: db.uuid(), ...this.payload[i] };
        const dup = (UNIQUE[this.name] ?? []).some((cols) => cols.every((c) => row[c] != null) && rows.concat(add).some((r) => cols.every((c) => r[c] === row[c])));
        if (dup && this.ignoreDup) continue;
        if (dup) return { data: null, error: { code: "23505", message: "duplicate key" } };
        add.push(row);
      }
      add.forEach((r) => rows.push(r));
      return { data: add, error: null };
    }
    const hit = db.rows(this.name).filter((r) => this.f.every((fn) => fn(r)));
    if (this.op === "update") hit.forEach((r) => Object.assign(r, this.payload[0]));
    if (this.op === "delete") {
      db.t[this.name] = db.rows(this.name).filter((r) => hit.indexOf(r) === -1);
      if (this.name === "billing_payments") db.t.billing_bank_alert_payments = db.rows("billing_bank_alert_payments").filter((l) => !hit.some((p) => p.id === l.payment_id));
    }
    return { data: this.single ? hit[0] ?? null : hit.map((r) => ({ ...r })), error: null, count: hit.length };
  }
}

const ME = "00000000-0000-4000-9000-000000000001";
const OTHER = "00000000-0000-4000-9000-000000000002";
const staff: BillingStaff = { profileId: ME, displayName: "Me", isOwner: true, brands: ["yachtpics"], cardFeeRate: 0.03 };
const settings: BankSettings = { profileId: ME, enabled: true, token: TOKEN, skipPrefixes: ["TDP0K"] };

async function flow() {
  const db = new Fake();
  const admin = db as unknown as SupabaseClient;
  db.rows("billing_brands").push({ key: "yachtpics", display_name: "YachtPics" });
  db.rows("billing_staff").push({ profile_id: ME, active: true });
  db.rows("billing_bank_alert_settings").push({ profile_id: ME, enabled: true, bank_alert_token: TOKEN, bank_alert_skip_prefixes: ["TDP0K"] });
  const addInv = (o: Row) => {
    const id = db.uuid();
    db.rows("billing_invoices").push({ id, owner_id: ME, brand: "yachtpics", number: `YP-${db.n}`, status: "sent", client_id: "c1", total: 250, card_fee_total: 0, card_fee_waived: 0, amount_paid: 0, balance_due: o.total ?? 250, ...o });
    return id;
  };
  const get = (table: string, id: string) => db.rows(table).filter((x2) => x2.id === id)[0];
  const alertByCode = (c: string) => db.rows("billing_bank_alerts").filter((a) => a.confirmation === c)[0];
  const addAlert = async (amt: string, conf: string, memo = "", sender = "ROBERTSON") => {
    const a = parseAlertText(`${sender} sent you $${amt} Date: 12/24/2026 Confirmation: ${conf}${memo ? ` Memo: ${memo}` : ""} ${TAIL}`)!;
    return storeAlert(admin, settings, a, "text", null);
  };
  const confirm = (alertId: string, ids: string[], part = false) => confirmBankAlert(admin, staff, alertId, { invoiceIds: ids, partPayment: part, emailReceipt: false, note: null });
  const pays = (id: string) => db.rows("billing_payments").filter((p) => p.invoice_id === id);

  check("alert saved, then ignored the second time", [(await addAlert("410.00", "BACone111")).result, await addAlert("410.00", "BACone111"), db.rows("billing_bank_alerts").length], ["pending", { result: "duplicate", status: "pending" }, 1]);
  await addAlert("900.00", "TDP0Kself1", "", "CLARK PHOTOGRAPHY");
  check("own transfer skipped", [alertByCode("TDP0Kself1").status, alertByCode("TDP0Kself1").skip_reason], ["skipped", "own transfer"]);

  const i1 = addInv({ total: 422.3, card_fee_total: 12.3 });
  const a1 = alertByCode("BACone111").id as string;
  const v = await loadBankMatchView(admin, staff, settings);
  check("screen: suggested, nothing recorded", [v.pending[0].match.proposed, db.rows("billing_payments").length, get("billing_invoices", i1).status], [i1, 0, "sent"]);
  const c1 = await confirm(a1, [i1]);
  const i1row = get("billing_invoices", i1);
  check("confirm: paid, fee waived, zero balance", ["ok" in c1, i1row.status, i1row.amount_paid, i1row.card_fee_waived, i1row.balance_due], [true, "paid", 410, 12.3, 0]);
  const p1 = pays(i1)[0];
  check("confirm: the payment row", [p1.method, p1.amount, p1.paid_on, p1.reference, p1.source, p1.external_id, p1.created_by], ["zelle", 410, "2026-12-24", "BACone111", "bank_alert", "BACone111", ME]);
  check("confirm: alert closed, name remembered", [alertByCode("BACone111").status, db.rows("billing_sender_aliases").map((a) => [a.sender_key, a.client_id, a.times_confirmed])], ["confirmed", [["ROBERTSON", "c1", 1]]]);
  const again = await confirm(a1, [i1]);
  check("confirm twice does nothing", ["already" in again && again.already, pays(i1).length], [true, 1]);

  // The payment is removed on the invoice, as the payments route does it.
  const from = await alertOfPayment(admin, staff, p1.id as string);
  await db.from("billing_payments").delete().eq("id", p1.id);
  db.recalc(i1);
  await releaseAlert(admin, staff, from as string, "c1");
  check("payment removed: alert waits again, name forgotten", [alertByCode("BACone111").status, get("billing_invoices", i1).status, db.rows("billing_sender_aliases").length], ["pending", "sent", 0]);

  db.failNext = "update:billing_bank_alerts";
  const cut = await confirm(a1, [i1]);
  check("cut off after the payment saved: says so", ["error" in cut, pays(i1).length, alertByCode("BACone111").status], [true, 1, "pending"]);
  const healed = await confirm(a1, [i1]);
  check("pressing again finishes without a second payment", ["already" in healed && healed.already, pays(i1).length, alertByCode("BACone111").status], [true, 1, "confirmed"]);

  const m1 = addInv({ total: 257.5, card_fee_total: 7.5, client_id: "c2" });
  const m2 = addInv({ total: 463.5, card_fee_total: 13.5, client_id: "c2" });
  await addAlert("700.00", "BACmulti22");
  await confirm(alertByCode("BACmulti22").id as string, [m1, m2]);
  check("one payment, two invoices", [[m1, m2].map((id) => [get("billing_invoices", id).status, pays(id)[0].amount, pays(id)[0].external_id]), db.rows("billing_bank_alert_payments").length], [[["paid", 250, "BACmulti22"], ["paid", 450, "BACmulti22:2"]], 3]);
  await db.from("billing_payments").delete().eq("id", pays(m1)[0].id);
  await releaseAlert(admin, staff, alertByCode("BACmulti22").id as string, "c2");
  check("removing one of the two keeps the alert confirmed", alertByCode("BACmulti22").status, "confirmed");

  const s1 = addInv({ client_id: "c3" });
  await addAlert("250.00", "BACrace33");
  const rid = alertByCode("BACrace33").id as string;
  get("billing_invoices", s1).status = "paid"; get("billing_invoices", s1).balance_due = 0;
  const late = await confirm(rid, [s1]);
  check("invoice paid since the page loaded: refused", ["error" in late, pays(s1).length], [true, 0]);
  get("billing_invoices", s1).status = "sent"; get("billing_invoices", s1).balance_due = 250;
  db.beforePay = () => { db.rows("billing_payments").push({ id: db.uuid(), invoice_id: s1, owner_id: ME, amount: 250, source: "stripe", external_id: "pi_1" }); };
  const race = await confirm(rid, [s1]);
  check("card payment lands at the same moment: ours is taken back", ["error" in race, pays(s1).map((p) => p.source), get("billing_invoices", s1).balance_due, alertByCode("BACrace33").status], [true, ["stripe"], 0, "pending"]);

  const s2 = addInv({ client_id: "c3" });
  await addAlert("100.00", "BACpart44");
  const pid = alertByCode("BACpart44").id as string;
  const refused = await confirm(pid, [s2]);
  await confirm(pid, [s2], true);
  check("part payment only when asked for", ["error" in refused, get("billing_invoices", s2).status, get("billing_invoices", s2).balance_due], [true, "partial", 150]);

  const theirs = addInv({ owner_id: OTHER });
  const notMine = await confirm(rid, [theirs]);
  const notMyAlert = await confirmBankAlert(admin, { ...staff, profileId: OTHER }, rid, { invoiceIds: [theirs], partPayment: false, emailReceipt: false, note: null });
  check("another login's invoice or alert: not found", ["status" in notMine && notMine.status, "status" in notMyAlert && notMyAlert.status, pays(theirs).length], [404, 404, 0]);

  await moveAlert(admin, staff, rid, "dismiss", "deposit");
  const st1 = [alertByCode("BACrace33").status, alertByCode("BACrace33").dismissed_note];
  const blocked = await confirm(rid, [s1]);
  await moveAlert(admin, staff, rid, "restore", null);
  await moveAlert(admin, staff, alertByCode("TDP0Kself1").id as string, "restore", null);
  check("dismiss, blocked while dismissed, restore", [st1, "error" in blocked, alertByCode("BACrace33").status, alertByCode("TDP0Kself1").status], [["dismissed", "deposit"], true, "pending", "pending"]);

  // Incoming email.
  const before = db.rows("billing_payments").length;
  const mail = (e: InboundEmail | null) => async () => e;
  const to = [`pay-${TOKEN}@in.example.com`];
  const s = SAMPLES[2];
  check("email: forwarded", await handleInboundEmail(admin, { email_id: "email-0001", to, subject: `FW: ${SUBJ}` }, mail({ subject: `FW: ${SUBJ}`, text: HEAD.join("\n") + "\n" + lines(s) })), "pending");
  check("email: same alert again", await handleInboundEmail(admin, { email_id: "email-0002", to, subject: SUBJ }, mail({ subject: SUBJ, html: cells(s) })), "duplicate");
  check("email: redirected, address only in the headers", await handleInboundEmail(admin, { email_id: "email-0003", to: ["someone@example.com"], subject: SUBJ }, mail({ to: ["someone@example.com"], headers: { "x-forwarded-to": to[0] }, subject: SUBJ, html: cells(SAMPLES[3]) })), "pending");
  let fetched = 0;
  const spy = async () => { fetched++; return null; };
  check("email: unknown address or unrelated mail, not even opened", [await handleInboundEmail(admin, { email_id: "email-0004", to: [`pay-${TOKEN.replace("0", "f")}@in.example.com`], subject: SUBJ }, spy), await handleInboundEmail(admin, { email_id: "email-0005", to: ["info@example.com"], subject: "Hello" }, spy), fetched], ["ignored: unknown address", "ignored: not for a billing address", 0]);
  check("email: something else sent to the address", await handleInboundEmail(admin, { email_id: "email-0006", to, subject: "Hello" }, mail({ subject: "Hello", text: "Lunch?" })), "ignored: not a bank alert");
  const odd = () => handleInboundEmail(admin, { email_id: "email-0007", to, subject: SUBJ }, mail({ subject: SUBJ, text: "New wording from the bank" }));
  check("email: unreadable alert kept once", [await odd(), await odd(), db.rows("billing_bank_alerts").filter((a) => a.status === "unparsed").map((a) => a.raw_text)], ["saved as unreadable", "saved as unreadable", ["New wording from the bank"]]);
  check("email: text couldn't be loaded, still shown", await handleInboundEmail(admin, { email_id: "email-0008", to, subject: SUBJ }, spy), "saved as unreadable (text not available)");
  check("email never records a payment", db.rows("billing_payments").length, before);
}

flow().then(() => {
  check("nothing was sent", netCalls, 0);
  console.log(`\n${passed} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}).catch((e) => { console.error(e); process.exit(1); });
