/**
 * Offline checks for the daily "Portal open items" email (src/lib/openItems.ts,
 * Dec 28 2026). No network, no database, sends nothing.
 *
 *   npx tsx scripts/open_items_check.ts
 */
import {
  boatLabel, buildOpenItems, daysBetweenKeys, hourET, openItemsCounts, openItemsEmail, openItemsErrorEmail, openItemsSubject,
  type OpenItemsData, type OpenItemsInvoice, type OpenItemsListing,
} from "../src/lib/openItems";

let failures = 0;
let passed = 0;
function check(label: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; console.log(`ok   ${label}`); return; }
  failures++;
  console.log(`FAIL ${label}\n     got:  ${JSON.stringify(got)}\n     want: ${JSON.stringify(want)}`);
}

const OWNER = "owner";
const SAM = "samantha";
const TODAY = "2026-12-28";
const boat = (id: string, over: Partial<OpenItemsListing> = {}): OpenItemsListing =>
  ({ id, broker_id: "b1", vessel_name: id, make: null, model: null, year: null, created_at: "2026-12-01T15:00:00Z", ...over });
const shot = (listing_id: string, created_at = "2026-12-10T15:00:00Z", uploaded_by: string | null = OWNER) => ({ listing_id, uploaded_by, created_at });
const mail = (listing_id: string, email_type = "photos_ready", sent_at = "2026-12-14T15:00:00Z", status = "sent") => ({ listing_id, email_type, status, sent_at });
const inv = (id: string, over: Partial<OpenItemsInvoice> = {}): OpenItemsInvoice => ({
  id, owner_id: OWNER, brand: "yachtpics", number: id, status: "sent", client_id: "c1", listing_id: null, boat_name: "Eddies Mink",
  due_date: "2026-12-07", balance_due: 100, sent_at: "2026-12-07T15:00:00Z", voided_at: null, is_test: false, ...over,
});
const run = (over: Partial<OpenItemsData>) => buildOpenItems({
  ownerId: OWNER, today: TODAY, listings: [], demoUserIds: ["demo"], photos: [], deliveries: [], invoices: [], noInvoiceNeeded: [],
  brokerNames: { b1: "Broker Name" }, clientNames: { c1: "Spencer Markatos" }, ...over,
});
/** [unsent, unbilled, unpaid] as boat names. */
const names = (over: Partial<OpenItemsData>) => {
  const r = run(over);
  return [r.unsent.map((x) => x.boat), r.unbilled.map((x) => x.boat), r.unpaid.map((x) => x.number)];
};
const A = [boat("A")];
const pA = [shot("A")];

// ── group 1: not sent ──
check("uploaded, never sent", names({ listings: A, photos: pA }), [["A"], [], []]);
check("days run from the owner's first upload", run({ listings: A, photos: [shot("A", "2026-12-20T15:00:00Z"), shot("A", "2026-12-18T15:00:00Z"), shot("A", "2026-12-02T15:00:00Z", SAM)] }).unsent[0].days, 10);
check("Samantha's boat is left out", names({ listings: A, photos: [shot("A", undefined, SAM)] }), [[], [], []]);
check("Samantha's sent boat is left out", names({ listings: A, photos: [shot("A", undefined, SAM)], deliveries: [mail("A")] }), [[], [], []]);
check("no photos / uploader unknown: left out", names({ listings: [boat("A"), boat("B")], photos: [shot("B", undefined, null)] }), [[], [], []]);
check("demo boat is left out", names({ listings: [boat("A", { broker_id: "demo" })], photos: pA }), [[], [], []]);
check("a failed email is not a send", names({ listings: A, photos: pA, deliveries: [mail("A", "photos_ready", undefined, "failed")] }), [["A"], [], []]);
check("another kind of email is not a send", names({ listings: A, photos: pA, deliveries: [mail("A", "client_send")] }), [["A"], [], []]);
check("not sent + 'no invoice needed' is still not sent", names({ listings: A, photos: pA, noInvoiceNeeded: ["A"] }), [["A"], [], []]);
check("added Nov 28, 11:30 PM ET: too old; Nov 29, 12:30 AM ET: in",
  names({ listings: [boat("A", { created_at: "2026-11-29T04:30:00Z" }), boat("B", { created_at: "2026-11-29T05:30:00Z" })], photos: [shot("A"), shot("B")] }), [["B"], [], []]);

// ── group 2: sent, no invoice ──
["photos_ready", "media_ready", "video_ready", "broker_invite", "assistant_invite"].forEach((t) =>
  check(`${t} counts as sent`, names({ listings: A, photos: pA, deliveries: [mail("A", t)] }), [[], ["A"], []]));
check("days run from the first send", run({ listings: A, photos: pA, deliveries: [mail("A", "media_ready", "2026-12-20T15:00:00Z"), mail("A")] }).unbilled[0].days, 14);
check("marked 'no invoice needed'", names({ listings: A, photos: pA, deliveries: [mail("A")], noInvoiceNeeded: ["A"] }), [[], [], []]);
const withInvoice = (over: Partial<OpenItemsInvoice>, deliveries = [mail("A")]) => names({ listings: A, photos: pA, deliveries, invoices: [inv("I", { listing_id: "A", due_date: TODAY, ...over })] });
check("sent / partial / paid invoice settles it", ["sent", "partial", "paid"].map((status) => withInvoice({ status })), [[[], [], []], [[], [], []], [[], [], []]]);
check("an invoice alone counts as sent", withInvoice({}, []), [[], [], []]);
check("void or test invoice doesn't settle it", [withInvoice({ status: "void", voided_at: "2026-12-15T00:00:00Z" }), withInvoice({ is_test: true })], [[[], ["A"], []], [[], ["A"], []]]);
check("void or test invoice alone isn't a send", [withInvoice({ status: "void" }, []), withInvoice({ is_test: true }, [])], [[["A"], [], []], [["A"], [], []]]);
const draft = run({ listings: A, photos: pA, deliveries: [mail("A")], invoices: [inv("I", { listing_id: "A", status: "draft", number: null })] });
check("a draft is still unbilled, with the note", openItemsEmail(draft).sections[1].lines[0].text, "A · Broker Name · 14 days (draft started)");
check("a draft alone isn't a send", withInvoice({ status: "draft" }, []), [["A"], [], []]);
check("a test draft gets no note", run({ listings: A, photos: pA, deliveries: [mail("A")], invoices: [inv("I", { listing_id: "A", status: "draft", is_test: true })] }).unbilled[0].draftStarted, false);

// ── group 3: unpaid ──
const unpaid = (over: Partial<OpenItemsInvoice>) => names({ invoices: [inv("I", over)] })[2];
check("12 days past due is not listed", unpaid({ due_date: "2026-12-16" }), []);
check("13 days past due is", unpaid({ due_date: "2026-12-15" }), ["I"]);
check("part paid with a balance is listed", unpaid({ status: "partial" }), ["I"]);
check("a balance that arrives as text still counts", unpaid({ balance_due: "100.00" }), ["I"]);
check("paid, void, voided, draft, test: not listed",
  [unpaid({ status: "paid", balance_due: 0 }), unpaid({ status: "void" }), unpaid({ voided_at: "2026-12-20T00:00:00Z" }), unpaid({ status: "draft" }), unpaid({ is_test: true })], [[], [], [], [], []]);
check("Samantha's invoice is not listed", unpaid({ owner_id: SAM }), []);
check("no due date: not listed", unpaid({ due_date: null }), []);
check("an old boat's invoice is listed", names({ listings: [boat("Old", { created_at: "2026-10-01T15:00:00Z" })], photos: [shot("Old")], invoices: [inv("I", { listing_id: "Old" })] }), [[], [], ["I"]]);
const lines = openItemsEmail(run({
  clientNames: { c1: "Spencer Markatos", c2: "Client Name" },
  invoices: [
    inv("YPD-1002", { brand: "ypdesigns", boat_name: null, client_id: "c2", due_date: "2026-12-15" }),
    inv("YP-1018"),
    inv("YPD-1003", { brand: "ypdesigns", boat_name: "Janie II", client_id: "c2", due_date: "2026-12-14" }),
    inv("YP-1019", { boat_name: "  ", client_id: null, due_date: "2026-12-13" }),
  ],
})).sections[2].lines.map((l) => l.text);
check("invoice lines, longest first", lines, [
  "Eddies Mink · Spencer Markatos · YP-1018 · 21 days past due",
  "YachtPics · No client · YP-1019 · 15 days past due",
  "YPDesigns: Janie II · Client Name · YPD-1003 · 14 days past due",
  "YPDesigns: YPDesigns order · Client Name · YPD-1002 · 13 days past due",
]);

// ── days, hours, names ──
check("whole Eastern days, never negative", [daysBetweenKeys("2026-12-28", "2026-12-28"), daysBetweenKeys("2026-12-30", "2026-12-28"), daysBetweenKeys("2026-10-31", "2026-11-02")], [0, 0, 2]);
check("sent 11:30 PM ET Dec 27 (already Dec 28 in UTC) is 1 day ago", run({ listings: A, photos: pA, deliveries: [mail("A", "photos_ready", "2026-12-28T04:30:00Z")] }).unbilled[0].days, 1);
check("sent 12:30 AM ET Dec 28 is 0 days ago", run({ listings: A, photos: pA, deliveries: [mail("A", "photos_ready", "2026-12-28T05:30:00Z")] }).unbilled[0].days, 0);
check("winter: only the 11:30 UTC call is in the 6 AM hour", [hourET(new Date("2026-12-28T10:30:00Z")), hourET(new Date("2026-12-28T11:30:00Z"))], [5, 6]);
check("summer: only the 10:30 UTC call is", [hourET(new Date("2027-07-01T10:30:00Z")), hourET(new Date("2027-07-01T11:30:00Z"))], [6, 7]);
check("boat label", [boatLabel(boat("x", { vessel_name: " Dunia \n" })), boatLabel(boat("x", { vessel_name: "", year: 2019, make: "Viking", model: "72" })), boatLabel(boat("x", { vessel_name: null, make: "Viking" })), boatLabel(boat("x", { vessel_name: null }))],
  ["Dunia", "2019 Viking 72", "Viking", "Untitled listing"]);

// ── the email ──
check("subject, mixed", openItemsSubject({ unsent: 2, unbilled: 1, unpaid: 3 }), "Portal open items: 2 unsent · 1 unbilled · 3 unpaid");
check("subject keeps the zeros", openItemsSubject({ unsent: 0, unbilled: 1, unpaid: 0 }), "Portal open items: 0 unsent · 1 unbilled · 0 unpaid");
const empty = openItemsEmail(run({}));
const FOOT = "Your boats and your invoices only. Boats added to the Portal since November 29, 2026.";
check("nothing open: subject and body", [empty.subject, empty.text], ["Portal open items: nothing open", `Nothing open.\n\n${FOOT}\n`]);
const full = run({
  listings: [boat("Boat Name"), boat("New One")], photos: [shot("Boat Name"), shot("New One", "2026-12-27T15:00:00Z")],
  deliveries: [mail("Boat Name"), mail("New One", "photos_ready", "2026-12-27T18:00:00Z")], invoices: [inv("YP-1018")],
});
check("counts", openItemsCounts(full), { unsent: 0, unbilled: 2, unpaid: 1 });
check("whole plain-text body, with a singular day", openItemsEmail(full).text, `Portal open items · Monday, December 28

NOT SENT TO THE BROKER (0)
None.

SENT, NO INVOICE (2)
- Boat Name · Broker Name · 14 days
- New One · Broker Name · 1 day

UNPAID MORE THAN 12 DAYS PAST DUE (1)
- Eddies Mink · Spencer Markatos · YP-1018 · 21 days past due

${FOOT}
`);
const html = openItemsEmail(run({ listings: [boat("A", { vessel_name: "Reel <b>& Co" })], photos: pA })).html;
check("HTML: names escaped, no tables", [html.indexOf("Reel &lt;b&gt;&amp; Co") !== -1, /<table|<pre/.test(html)], [true, false]);
const err = openItemsErrorEmail("listings: <timeout>\nretry");
check("could-not-be-read email", [err.subject, err.text, err.html.indexOf("&lt;timeout&gt;") !== -1], ["Portal open items: could not be read", "The open items could not be read: listings: <timeout> retry\n", true]);

console.log(`\n${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
