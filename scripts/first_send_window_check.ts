/**
 * Offline checks for the first-send window (src/lib/firstSend*.ts, Dec 23
 * 2026). No network, no database (an in-memory stand-in), sends nothing.
 *
 *   npx tsx scripts/first_send_window_check.ts           checks
 *   npx tsx scripts/first_send_window_check.ts --write   also writes both emails to /tmp/first-send-emails
 */
import { mkdirSync, writeFileSync } from "fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FIRST_SEND_NOTICE_DAY, FIRST_SEND_WINDOW_DAYS, FIRST_SEND_WINDOW_ON } from "../src/lib/firstSendConfig";
import { firstSendDeliveryHtml, firstSendEndingEmail, firstSendNumbers } from "../src/lib/firstSendEmail";
import {
  firstSendAdminLine, firstSendAllows, firstSendDaysLeft, firstSendEnd, firstSendEndLabel, firstSendLive, firstSendNoticeDue,
  firstSendRefusal, type FirstSendNoticeFacts, type FirstSendStartFacts,
} from "../src/lib/firstSendWindow";

let failures = 0;
let passed = 0;
function check(label: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; console.log(`ok   ${label}`); return; }
  failures++;
  console.log(`FAIL ${label}\n     got:  ${JSON.stringify(got)}\n     want: ${JSON.stringify(want)}`);
}
const at = (iso: string) => Date.parse(iso);

check("settings", [FIRST_SEND_WINDOW_ON, FIRST_SEND_WINDOW_DAYS, FIRST_SEND_NOTICE_DAY], [true, 7, 5]);

// ── when it ends: the last second of day 7, Eastern ──
const until = firstSendEnd(at("2026-12-23T20:00:00Z"));
check("delivered Dec 23, 3 PM ET → end of Dec 30 ET", until, "2026-12-31T04:59:59.000Z");
check("delivered Dec 23, 11:30 PM ET is still Dec 23", firstSendEnd(at("2026-12-24T04:30:00Z")), until);
check("summer time", firstSendEnd(at("2026-07-01T16:00:00Z")), "2026-07-09T03:59:59.000Z");
check("across the spring clock change", firstSendEnd(at("2027-03-10T17:00:00Z")), "2027-03-18T03:59:59.000Z");
check("across the fall clock change", firstSendEnd(at("2026-10-28T16:00:00Z")), "2026-11-05T04:59:59.000Z");
check("end date reads in Eastern time", firstSendEndLabel(until), "Wednesday, December 30");
const L = { first_send_until: until };
check("live a second before the end", firstSendLive(L, at(until) - 1000), true);
check("closed on the end second and after", [firstSendLive(L, at(until)), firstSendLive(L, at(until) + 1000)], [false, false]);
check("no window / bad date / switched off", [firstSendLive({ first_send_until: null }), firstSendLive(null), firstSendLive({ first_send_until: "x" }), firstSendLive(L, at(until) - 1000, false)], [false, false, false, false]);
const inside = at("2026-12-25T12:00:00Z");
check("access OR window", [
  firstSendAllows(true, L, inside), firstSendAllows(true, null, inside), firstSendAllows(false, L, inside), firstSendAllows(false, null, inside), firstSendAllows(false, L, at(until)),
], [true, true, true, false, false]);
check("admin line", [firstSendAdminLine(until, inside), firstSendAdminLine(until, at(until)), firstSendAdminLine(null), firstSendAdminLine(until, inside, false)],
  ["First-send window: live through Dec 30", "First-send window: ended Dec 30", "First-send window: none", "First-send window: switched off"]);

// ── who gets one ──
const start: FirstSendStartFacts = {
  firstSendUntil: null, listingStatus: "active", listingCreatedAt: "2026-12-28T12:00:00Z", ownerRole: "broker",
  isDemo: false, hasSignedIn: true, hasAccess: false, hasYachtPicsPhotos: true, deliveredBefore: false,
};
check("new boat, no plan → starts", firstSendRefusal(start), null);
check("with access → no", firstSendRefusal({ ...start, hasAccess: true }), "has access");
check("never signed in (trial still ahead) → no", firstSendRefusal({ ...start, hasSignedIn: false }), "trial still ahead");
check("broker's own upload → no", firstSendRefusal({ ...start, hasYachtPicsPhotos: false }), "not our photos");
check("demo / filming / Meta review → no", firstSendRefusal({ ...start, isDemo: true }), "demo");
check("had one, live or ended → never again", firstSendRefusal({ ...start, firstSendUntil: "2026-01-01T00:00:00Z" }), "had one");
check("delivered before → no", firstSendRefusal({ ...start, deliveredBefore: true }), "delivered before");
check("listing from before launch → no", firstSendRefusal({ ...start, listingCreatedAt: "2026-12-23T04:59:59Z" }), "before launch");
check("sold / no date / not a broker / off", [
  firstSendRefusal({ ...start, listingStatus: "sold" }), firstSendRefusal({ ...start, listingCreatedAt: null }),
  firstSendRefusal({ ...start, ownerRole: "admin" }), firstSendRefusal(start, false),
], ["not active", "before launch", "not a broker", "off"]);

// ── the day-5 email: when ──
const notice: FirstSendNoticeFacts = {
  firstSendUntil: until, noticeAt: null, listingStatus: "active", slideshowPublished: true, hasAccess: false, isDemo: false,
  email: "pat@example.com", emailOptOut: false, bounced: false,
};
const run = (day: number) => at(`2026-12-${day}T13:00:00Z`); // the daily job
check("due only on day 5, or day 6 if a run was missed", [24, 26, 27, 28, 29, 30, 31].map((d) => firstSendNoticeDue(notice, run(d))), [null, null, null, 2, 1, null, null]);
check("days left are calendar days", [firstSendDaysLeft(until, run(23)), firstSendDaysLeft(until, run(28)), firstSendDaysLeft(until, run(30))], [7, 2, 0]);
const skip = (over: Partial<FirstSendNoticeFacts>) => firstSendNoticeDue({ ...notice, ...over }, run(28));
check("skipped: sent, access, opt-out, bounced, demo, no email, unpublished, sold", [
  skip({ noticeAt: "2026-12-28T13:00:00Z" }), skip({ hasAccess: true }), skip({ emailOptOut: true }), skip({ bounced: true }),
  skip({ isDemo: true }), skip({ email: null }), skip({ slideshowPublished: false }), skip({ listingStatus: "sold" }),
], [null, null, null, null, null, null, null, null]);
check("skipped: ended / switched off", [firstSendNoticeDue(notice, at(until)), firstSendNoticeDue(notice, run(28), false)], [null, null]);

// ── the emails: what they say ──
const numbers = firstSendNumbers(
  [{ source: "send", session_id: "a" }, { source: "send", session_id: "a" }, { source: "link", session_id: "b" }, { source: null, session_id: null }, { source: "yp_site", session_id: "c" }],
  [{ open_count: 2 }, { open_count: 0 }, { open_count: null }], 1);
check("numbers: YachtPics' own link left out", numbers, { opens: 4, visitors: 3, sent: 3, sentOpened: 1, inquiries: 1 });
const none = firstSendNumbers([{ source: "yp_social", session_id: "z" }], [], 0);
const email = (over: Partial<Parameters<typeof firstSendEndingEmail>[0]> = {}) => firstSendEndingEmail({
  vesselName: "Sea Dream", listingId: "11111111-1111-4111-8111-111111111111", firstName: "Pat", until, daysLeft: 2, numbers, unsubToken: "tok", ...over,
});
const a = email();
const b = email({ numbers: none });
check("subject", [a.subject, email({ daysLeft: 1 }).subject], ["Sea Dream: her slideshow is live for two more days", "Sea Dream: her slideshow is live for one more day"]);
check("numbers version", ["Opened 4 times, by 3 visitors", "Sent to 3 buyers; 1 has opened it", "1 inquiry", "two more days, through Wednesday, December 30", "Charlie &amp; Samantha"].filter((t) => a.html.indexOf(t) < 0), []);
check("numbers version never says it wasn't sent", a.html.indexOf("been sent yet") >= 0, false);
check("not-sent version", ["Her slideshow is ready and hasn&rsquo;t been sent yet. It is live for two more days", "December 30"].filter((t) => b.html.indexOf(t) < 0), []);
check("not-sent version shows no numbers", /Opened \d|inquir/.test(b.html), false);
check("sent but unopened is honest", ["Not opened yet", "Sent to 1 buyer; none have opened it"].filter((t) => email({ numbers: firstSendNumbers([], [{ open_count: 0 }], 0) }).html.indexOf(t) < 0), []);
const deliveries = [
  firstSendDeliveryHtml({ until, started: true, slideshowPublished: true }),
  firstSendDeliveryHtml({ until, started: false, slideshowPublished: true }),
  firstSendDeliveryHtml({ until, started: true, slideshowPublished: false }),
];
check("delivery email: new window", deliveries[0].indexOf("For the next 7 days, through Wednesday, December 30, you can send it to buyers from the Portal and see who opens it") > 0 && deliveries[0].indexOf("your link stays live with a plan. Your photos are always free to download.") > 0, true);
check("delivery email: sent again mid-window keeps the date, not '7 days'", [deliveries[1].indexOf("7 days"), deliveries[1].indexOf("Through Wednesday, December 30, you can send it") > 0], [-1, true]);
check("delivery email: no window → nothing added", firstSendDeliveryHtml(null), "");
[a.html, b.html].forEach((h, i) => {
  check(`email ${i + 1}: one button, one billing link`, [h.split("font-weight:700;text-decoration:none").length - 1, h.split("/dashboard/billing").length - 1], [1, 1]);
});
const everything = [a.html, b.html].concat(deliveries).join(" ");
check("no price, no exclamation mark, no social posting", [/\$\s?\d/.test(everything), /!(?!DOCTYPE)/.test(everything), /instagram|facebook|next.day/i.test(everything)], [false, false, false]);
check("American spelling", /colour|labelled|favourite|enquir|organis/i.test(everything), false);
check("names are escaped", email({ vesselName: "<b>X</b>", firstName: "<i>" }).html.indexOf("<b>X") >= 0, false);

// ── the database side, against an in-memory stand-in ──
type Row = Record<string, unknown>;
function fake(tables: Record<string, Row[]>, fail: string[] = [], authMeta: Row = {}): SupabaseClient {
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let patch: Row | null = null;
    const run = () => {
      if (fail.indexOf(table) >= 0) return { data: null, error: { message: `${table} unavailable` } };
      const hit = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      if (patch) hit.forEach((r) => Object.assign(r, patch));
      return { data: hit.map((r) => ({ ...r })), error: null };
    };
    const one = async () => { const r = run(); return r.error ? r : { data: r.data?.[0] ?? null, error: null }; };
    const add = (f: (r: Row) => boolean) => { filters.push(f); return q; };
    const q: Record<string, unknown> = {
      select: () => q, order: () => q, limit: () => q,
      update: (p: Row) => { patch = p; return q; },
      eq: (k: string, v: unknown) => add((r) => r[k] === v),
      neq: (k: string, v: unknown) => add((r) => r[k] !== v),
      is: (k: string, v: unknown) => add((r) => (r[k] ?? null) === v),
      not: (k: string) => add((r) => (r[k] ?? null) !== null),
      in: (k: string, vs: unknown[]) => add((r) => vs.indexOf(r[k]) >= 0),
      gt: (k: string, v: string) => add((r) => !!r[k] && Date.parse(String(r[k])) > Date.parse(v)),
      lt: (k: string, v: string) => add((r) => !!r[k] && Date.parse(String(r[k])) < Date.parse(v)),
      maybeSingle: one, single: one,
      then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };
  const auth = { admin: { getUserById: async (id: string) => ({ data: { user: { id, app_metadata: authMeta, last_sign_in_at: "2026-06-01T00:00:00Z" } }, error: null }) } };
  return { from, auth } as unknown as SupabaseClient;
}
const world = (listing: Row = {}, sub: Row = {}, more: Record<string, Row[]> = {}) => ({
  profiles: [{ id: "bk", role: "broker", brokerage_id: null }, { id: "yp", role: "admin" }] as Row[],
  subscriptions: [{ broker_id: "bk", status: "trialing", stripe_subscription_id: null, trial_ends_at: "2026-06-01T00:00:00Z", ...sub }] as Row[],
  listings: [{ id: "boat", broker_id: "bk", status: "active", created_at: new Date(Math.max(Date.now(), at("2026-12-24T00:00:00Z"))).toISOString(), slideshow_slug: null, slideshow_published: false, ...listing }] as Row[],
  photos: [{ listing_id: "boat", is_visible: true, uploaded_by: "yp" }] as Row[],
  email_log: [] as Row[],
  ...more,
});

async function main() {
  process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_offline_never_used";
  const { claimFirstSendTool, firstSendAtDelivery, firstSendUntil } = await import("../src/lib/firstSendServer");
  const { claimListingTool } = await import("../src/lib/officeCoverSlots");
  console.warn = () => undefined;
  const boat = (t: { listings: Row[] }) => t.listings[0];
  const deliver = (t: Record<string, Row[]>, fail: string[] = [], meta: Row = {}) => firstSendAtDelivery(fake(t, fail, meta), "boat", "yp");

  let t = world();
  const both = await Promise.all([deliver(t), deliver(t)]); // broker + assistant routes side by side
  const end = boat(t).first_send_until as string;
  check("delivery: window written, one start, both emails get the same date", [both.map((x) => x?.until), both.filter((x) => x?.started).length], [[end, end], 1]);
  check("delivery: slideshow published and marked as prepared by YachtPics", [boat(t).slideshow_published, !!boat(t).slideshow_slug, boat(t).slideshow_prepared_by], [true, true, "yp"]);
  const again = await deliver(t);
  check("sent again: same end, not restarted", [again?.until, again?.started, boat(t).first_send_until], [end, false, end]);
  check("send + report open during the window; other paid tools stay closed", [
    (await claimFirstSendTool(fake(t), "boat", "bk")).allowed, (await claimListingTool(fake(t), "boat", "bk")).allowed,
  ], [true, false]);
  boat(t).first_send_until = "2026-12-01T00:00:00Z";
  check("ended: closed again, and a re-send never restarts it", [
    (await claimFirstSendTool(fake(t), "boat", "bk")).allowed, await deliver(t), boat(t).first_send_until,
  ], [false, null, "2026-12-01T00:00:00Z"]);

  const refused = async (label: string, w: ReturnType<typeof world>, fail: string[] = [], meta: Row = {}) => {
    const r = await deliver(w, fail, meta);
    check(`no window: ${label}`, [r, boat(w).first_send_until ?? null, boat(w).slideshow_published], [null, null, false]);
  };
  await refused("paying broker", world({}, { status: "active", stripe_subscription_id: "sub" }));
  await refused("comped broker", world({}, { status: "active" }));
  await refused("running trial", world({}, { trial_ends_at: new Date(Date.now() + 9 * 86400000).toISOString() }));
  await refused("Office plan", world({}, {}, {
    profiles: [{ id: "bk", role: "broker", brokerage_id: "o" }, { id: "yp", role: "admin" }], brokerages: [{ id: "o", name: "O", subscription_status: "active" }],
  }));
  await refused("photos the broker uploaded", world({}, {}, { photos: [{ listing_id: "boat", is_visible: true, uploaded_by: "bk" }] }));
  await refused("no photos yet", world({}, {}, { photos: [] }));
  await refused("ready email already went out before", world({}, {}, { email_log: [{ id: "e", listing_id: "boat", email_type: "photos_ready", status: "sent", sent_at: "2026-12-20T00:00:00Z" }] }));
  await refused("demo account (auth flag)", world(), [], { demo: true });
  await refused("subscription can't be read", world(), ["subscriptions"]);
  await refused("email log can't be read", world(), ["email_log"]);

  t = world({ slideshow_slug: "abc", slideshow_published: false });
  const kept = await deliver(t);
  check("a slideshow unpublished on purpose stays unpublished", [kept?.started, kept?.slideshowPublished, boat(t).slideshow_published], [true, false, false]);
  check("listing can't be read → no window", await firstSendUntil(fake(t, ["listings"]), "boat"), null);

  if (process.argv.indexOf("--write") >= 0) {
    mkdirSync("/tmp/first-send-emails", { recursive: true });
    writeFileSync("/tmp/first-send-emails/numbers.html", a.html);
    writeFileSync("/tmp/first-send-emails/not-sent.html", b.html);
  }
  console.log(failures ? `\n${failures} FAILED` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
}
void main();
