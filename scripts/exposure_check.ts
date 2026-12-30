/**
 * Offline checks for "eyes on their listings" (src/lib/exposure/, Dec 29
 * 2026): the switches, the boat page form and view count, the two public
 * endpoints, the "Seen …" numbers and words, and the weekly email. No network
 * and no database: `fetch` is a small in-memory stand-in for Supabase and
 * Resend, and nothing is sent.
 *
 *   npx tsx scripts/exposure_check.ts
 *   npx tsx scripts/exposure_check.ts --shots /tmp/dir   also writes the sample page and email as HTML
 */
import { createHash } from "crypto";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { NextRequest } from "next/server";
import { BROKER_DIGEST_ENABLED, EXPOSURE_FOR_BROKERS, WEBSITE_INQUIRY_ON_BOAT_PAGES } from "../src/lib/exposure/config";
import { DIGEST_CLOSING, DIGEST_OPENING, DIGEST_SCHEDULES, digestHtml, digestLabel, digestStep, digestSubject, digestUrl, nextSendDay, selectDigestBoats, type DigestCandidate } from "../src/lib/exposure/digest";
import { exposureHelp } from "../src/lib/exposure/helpText";
import { parseInquiry, refClass } from "../src/lib/exposure/siteWeb";
import { digestBoatOf } from "../src/lib/exposure/summary";
import { seenLine, seenWhere, type BoatExposure } from "../src/lib/exposure/words";
import { OWNER_EMAIL } from "../src/lib/ownerNotice";
import { boatPage, type BoatPageData } from "../src/lib/siteTemplates";

type Row = Record<string, unknown>;
let passed = 0, failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  process.stdout.write(`FAIL  ${name}\n      got:  ${JSON.stringify(got)}\n      want: ${JSON.stringify(want)}\n`);
}
const has = (s: string, t: string) => s.indexOf(t) >= 0;
const RealDate = Date;
function at<T>(iso: string, run: () => T): T {
  const ms = RealDate.parse(iso);
  class Fixed extends RealDate {
    constructor(...a: unknown[]) { super(...((a.length ? a : [ms]) as [number])); }
    static now() { return ms; }
  }
  globalThis.Date = Fixed as DateConstructor;
  try { return run(); } finally { globalThis.Date = RealDate; }
}

// ── the boat page ───────────────────────────────────────────────────────────
const photo = (n: number) => `https://media.example/harbor/65_viking_sea_glass/p${n}.jpg`;
const PAGE: BoatPageData = {
  label: '65 Viking "Sea Glass"', slug: "65_viking_sea_glass", sitePage: "harbor", brokerageName: "Harbor & Company", vesselName: "Sea Glass",
  year: 2019, make: "Viking", model: "65 Convertible", lengthFt: "65", vesselType: "Sportfish", location: "Palm Beach, FL",
  brokerName: "Eleanor Whitfield", brokerEmail: "eleanor@example.com", brokerPhone: "561-555-0100", photos: [1, 2, 3].map(photo),
  photoInfo: [{ category: "Profiles", filename: "a.jpg" }, null, { category: "Helm", filename: null }], videos: [], slideshowUrl: "https://portal.yachtpics.com/yp/abc123def4?via=site", photographedByUs: true,
};
const VIDEO_ONLY: BoatPageData = { ...PAGE, photos: [], photoInfo: [], slideshowUrl: null, brokerPhone: null, siteDescription: "One.\n\nTwo.", videos: [{ url: "https://media.example/v.mp4", poster: null, title: "Sea Trial", description: null, filename: "v.mp4" }] };
const page = (d: BoatPageData, ask: boolean) => at("2026-12-29T17:00:00Z", () => boatPage(d, { ask }));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
// Hashes of these two pages as the template made them at 7d97619, before any of this existed.
eq("form off: the page is byte for byte what it was", [sha(page(PAGE, false)), sha(page(VIDEO_ONLY, false))], ["d63517a7dbaaa3dc0d441bf38b4ffe2424e9c5f6d5865bff6c2919913eecc1a9", "e1bc478c13c25e2727293a427f7713faa0845adabbd7942507267c9c78913c68"]);
eq("the switch decides when nobody says", at("2026-12-29T17:00:00Z", () => boatPage(PAGE)) === page(PAGE, WEBSITE_INQUIRY_ON_BOAT_PAGES), true);
const on = page(PAGE, true);
eq("form on: heading, button, fields", ["Ask about this boat", ">Send to the listing broker</button>", 'name="name"', 'name="email"', 'name="phone"', 'name="message"'].map((t) => has(on, t)), [true, true, true, true, true, true]);
eq("form on: the broker's address is nowhere in the page", [has(on, "eleanor@example.com"), has(page(PAGE, false), "eleanor@example.com")], [false, true]);
eq("form on: the phone stays", has(on, "tel:561-555-0100"), true);
eq("form on: hidden until the script runs, with the plain line instead", [/<form id="ypAskForm" hidden>/.test(on), has(on, "Call or message the listing broker through the gallery link above.")], [true, true]);
eq("no gallery link: the line doesn't point to one", [has(page({ ...PAGE, slideshowUrl: null }, true), "gallery link above"), has(page({ ...PAGE, slideshowUrl: null }, true), "Call the listing broker at the number above.")], [false, true]);
eq("form on a video-only page too", has(page(VIDEO_ONLY, true), "Ask about this boat"), true);
const scripts = (on.match(/<script>[\s\S]*?<\/script>/g) ?? []).map((s) => s.replace(/<\/?script>/g, ""));
scripts.forEach((s, i) => { let ok = true; try { new Function(s); } catch { ok = false; } eq(`script ${i + 1} parses`, ok, true); });
const ask = scripts[scripts.length - 1];
eq("the script keeps nothing in the browser", /cookie|localStorage|sessionStorage|canvas|navigator\./.test(ask), false);
eq("no price in the page", /\$\d/.test(on), false);

// ── what the form may send ──────────────────────────────────────────────────
const GOOD = { page: "harbor", slug: "65_viking_sea_glass", ms: 9000, name: " Tom ", email: "tom@example.com", phone: "", message: "Is she still available?", company_website: "" };
eq("a good one", parseInquiry(GOOD), { ok: true, fields: { page: "harbor", slug: "65_viking_sea_glass", name: "Tom", email: "tom@example.com", phone: "", message: "Is she still available?" } });
eq("hidden field filled in", parseInquiry({ ...GOOD, company_website: "x" }), { ok: false, bot: true });
[0, 2999, "abc", undefined].forEach((ms) => eq(`too fast (${ms})`, parseInquiry({ ...GOOD, ms }).ok, false));
eq("3 seconds is enough", parseInquiry({ ...GOOD, ms: 3000 }).ok, true);
["", "tom", "tom@x", "a@b.example, c@d.example", "a b@c.example", '"><b>@c.example'].forEach((email) => eq(`address "${email}"`, parseInquiry({ ...GOOD, email }).ok, false));
eq("an apostrophe is a real address", parseInquiry({ ...GOOD, email: "o'brien@example.com" }).ok, true);
["../x", "a/b", "", 7].forEach((slug) => eq(`slug ${slug}`, parseInquiry({ ...GOOD, slug }).ok, false));
eq("a message is needed, and a name", [parseInquiry({ ...GOOD, message: " " }).ok, parseInquiry({ ...GOOD, name: "" }).ok], [false, false]);
const long = parseInquiry({ ...GOOD, name: "n".repeat(500), phone: "1".repeat(500), message: "m".repeat(5000) });
eq("length caps", long.ok ? [long.fields.name.length, long.fields.phone.length, long.fields.message.length] : null, [120, 40, 2000]);
const breaks = parseInquiry({ ...GOOD, name: "Tom\r\nBcc: all" });
eq("no line breaks in a name", breaks.ok ? breaks.fields.name : null, "Tom Bcc: all");

const REFS: [unknown, string][] = [
  ["", "direct"], [undefined, "direct"], ["www.google.com", "search"], ["google.co.uk", "search"], ["www.bing.com", "search"], ["duckduckgo.com", "search"],
  ["l.facebook.com", "social"], ["t.co", "social"], ["www.instagram.com", "social"], ["mail.google.com", "email"], ["outlook.office.com", "email"], ["com.google.android.gm", "email"],
  ["www.yachtpics.com", "other"], ["notgoogle.com", "other"], ["google.com.evil.example", "other"], ["mybing.com", "other"],
];
REFS.forEach(([h, want]) => eq(`came from "${h}"`, refClass(h), want));

// ── the words ───────────────────────────────────────────────────────────────
const E = (n: number, o: Partial<BoatExposure> = {}): BoatExposure => ({
  views: { slideshow: n, yachtPicsLink: 0, website: null, digest: 0, total: n },
  slideshowVisitors: 0, inquiries30: 0, inquiriesAll: 0, lastViewOn: n ? "2026-12-20" : null, onShow: true, ...o,
});
eq("words: many", seenLine(E(214, { inquiries30: 2, inquiriesAll: 2 })), "Seen 214 times in 30 days · 2 inquiries");
eq("words: one", seenLine(E(1, { inquiries30: 1, inquiriesAll: 1 })), "Seen once in 30 days · 1 inquiry");
eq("words: two, no inquiry", seenLine(E(2)), "Seen 2 times in 30 days");
eq("words: thousands", seenLine(E(1214)), "Seen 1,214 times in 30 days");
eq("words: never", seenLine(E(0)), "Not seen yet");
eq("words: only long ago", seenLine(E(0, { lastViewOn: "2026-09-01" })), "Not seen in the last 30 days");
eq("words: nothing to look at, or not read", [seenLine(E(5, { onShow: false })), seenLine(null), seenLine(undefined)], [null, null, null]);
eq("places, most first, none empty", seenWhere(E(0, { views: { slideshow: 3, yachtPicsLink: 0, website: 9, digest: 1, total: 13 } })).map((w) => w.views), [9, 3, 1]);

// ── the weekly email: which boats ───────────────────────────────────────────
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const cand = (n: number, over: Partial<DigestCandidate> = {}): DigestCandidate => ({
  listingId: uid(n), brokerId: "b1", vesselName: `Boat ${n}`, year: 2020, make: "Viking", model: "58", lengthFt: 58, addedAt: "2026-12-28T15:00:00Z",
  status: "active", inShowcase: true, optedOut: false, hasOurPhoto: true, broker: "Eleanor Whitfield", brokerage: "Harbor & Company", sitePage: null, siteSlug: null, ...over,
});
const pick = (all: DigestCandidate[], alreadySent: string[] = []) => selectDigestBoats(all, { today: "2026-12-30", demoBrokerIds: ["demo"], alreadySent }).map((c) => Number(c.listingId.slice(-4)));
eq("a plain boat", pick([cand(1)]), [1]);
eq("left out: pocket listing, not on the page, sold, only the broker's photos, a sample account's, no broker",
  pick([cand(1, { optedOut: true }), cand(2, { inShowcase: false }), cand(3, { status: "sold" }), cand(4, { hasOurPhoto: false }), cand(5, { brokerId: "demo" }), cand(6, { brokerId: null })]), []);
eq("7 days, Eastern: in at the start of Dec 23, out just before", pick([cand(1, { addedAt: "2026-12-23T05:00:00Z" }), cand(2, { addedAt: "2026-12-23T04:59:00Z" }), cand(3, { addedAt: null })]), [1]);
eq("newest first, at most 8", pick([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => cand(n, { addedAt: `2026-12-29T${10 + n}:00:00Z` }))), [10, 9, 8, 7, 6, 5, 4, 3]);
eq("never one that has already gone out", pick([cand(1), cand(2)], [uid(1)]), [2]);
eq("labels", [digestLabel(cand(1)), digestLabel(cand(1, { model: null, lengthFt: null })), digestLabel(cand(1, { make: null, model: null }))], ["2020 Viking 58, 58\u2032", "2020 Viking", "Boat 1, 58\u2032"]);
eq("link: her page, else Recently Photographed", [digestUrl(cand(1, { sitePage: "harbor", siteSlug: "x" })), digestUrl(cand(1))],
  [`https://www.yachtpics.com/harbor/x/index.html?src=broker_digest&boat=${uid(1)}`, `https://portal.yachtpics.com/dashboard/showcase?src=broker_digest&boat=${uid(1)}`]);
eq("a clicked link gives the boat back", [digestBoatOf(digestUrl(cand(7))), digestBoatOf("https://www.yachtpics.com/"), digestBoatOf(null)], [uid(7), null, null]);

// ── when ────────────────────────────────────────────────────────────────────
const steps = (days: string[]) => days.map((d) => digestStep(new Date(d)));
eq("winter: 13:00 UTC Thursday is 8 AM", steps(["2027-01-07T13:00:00Z", "2027-01-07T12:00:00Z"]), ["send", null]);
eq("summer: 12:00 UTC Thursday is 8 AM", steps(["2027-07-08T12:00:00Z", "2027-07-08T13:00:00Z"]), ["send", null]);
eq("Wednesday builds, both runs", steps(["2027-01-06T12:00:00Z", "2027-01-06T13:00:00Z", "2027-07-07T12:00:00Z"]), ["build", "build", "build"]);
eq("other days nothing", steps(["2027-01-04T13:00:00Z", "2027-01-08T13:00:00Z", "2027-01-10T13:00:00Z"]), [null, null, null]);
eq("the Thursday an issue is for", ["2027-01-06T13:00:00Z", "2027-01-07T12:59:00Z", "2027-01-07T13:00:00Z", "2027-01-08T13:00:00Z"].map((d) => nextSendDay(new Date(d))), ["2027-01-07", "2027-01-07", "2027-01-14", "2027-01-14"]);
const vercel = JSON.parse(readFileSync(join(__dirname, "..", "vercel.json"), "utf8")) as { schedules: Record<string, { schedule: string; path: string }> };
const crons = Object.keys(vercel.schedules).map((k) => vercel.schedules[k]);
const scheduled = Object.keys(DIGEST_SCHEDULES).map((k) => DIGEST_SCHEDULES[k]).filter((s) => crons.some((c) => c.path === s.path && c.schedule === s.schedule)).length;
eq("vercel.json has the two schedules exactly when the email is on", scheduled, BROKER_DIGEST_ENABLED ? 2 : 0);

// ── the email itself ────────────────────────────────────────────────────────
const sample = [
  { listingId: uid(1), label: "2019 Viking 65 Convertible, 65\u2032", broker: "Eleanor Whitfield", brokerage: "Harbor & Company", url: digestUrl(cand(1, { sitePage: "harbor", siteSlug: "x" })), image: { url: "https://media.example/1.jpg", width: 1200, height: 800 } },
  { listingId: uid(2), label: "2022 Hinckley Picnic Boat 40, 40\u2032", broker: "Marcus <Reed>", brokerage: null, url: digestUrl(cand(2)), image: { url: "https://media.example/2.jpg", width: 1200, height: 800 } },
];
const mail = digestHtml(sample, { unsubToken: "tok" });
eq("subject", [digestSubject(2), digestSubject(8)], ["Just photographed: 2 new listings this week", "Just photographed: 8 new listings this week"]);
eq("opening, closing, credit, unsubscribe", [DIGEST_OPENING, DIGEST_CLOSING, "Powered by the YachtPics Portal", "/unsubscribe?token=tok"].map((t) => has(mail, t)), [true, true, true, true]);
eq("one link and one photo per boat", sample.map((b) => [mail.split(`boat=${b.listingId}`).length - 1, mail.split(b.image.url).length - 1]), [[1, 1], [1, 1]]);
eq("names are escaped", [has(mail, "Marcus &lt;Reed&gt;"), has(mail, "Harbor &amp; Company")], [true, true]);
eq("no price, no MLS, no promise of leads", [/\$\d/.test(mail), /\bMLS\b/.test(mail), /\bleads?\b/i.test(mail)], [false, false, false]);

// ── Help waits for the switches ─────────────────────────────────────────────
const allHelp = exposureHelp({ seen: true, ask: true, digest: true });
eq("off: nothing added", exposureHelp({ seen: false, ask: false, digest: false }), { steps: [], quick: [] });
eq("on: added", [allHelp.steps.length, allHelp.quick.length], [4, 1]);
const helpPage = readFileSync(join(__dirname, "../src/app/dashboard/help/page.tsx"), "utf8");
allHelp.steps.forEach(([num]) => eq(`Help has section ${num}`, has(helpPage, `num: "${num}"`), true));

// ── a stand-in for Supabase and Resend, behind fetch ────────────────────────
const db: Record<string, Row[]> = {};
let missing: string[] = []; // tables that aren't there
let down = "";              // a table whose reads fail
let refuse = false;         // Resend says no
let calls: string[] = [];
let mails: { to: string; subject: string; html: string; reply_to?: string }[] = [];
let nextId = 1000;
function match(r: Row, key: string, cond: string): boolean {
  const not = cond.indexOf("not.") === 0;
  const c = not ? cond.slice(4) : cond;
  const op = c.slice(0, c.indexOf(".")), v = c.slice(c.indexOf(".") + 1);
  const val = r[key] === undefined ? null : r[key];
  let ok = false;
  if (op === "eq") ok = String(val) === v;
  else if (op === "is") ok = val === null;
  else if (op === "in") ok = v.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, "")).indexOf(String(val)) >= 0;
  else if (op === "gte") ok = val !== null && String(val) >= v;
  else if (op === "lt") ok = val !== null && String(val) < v;
  else if (op === "like") ok = has(String(val), v.replace(/^%|%$/g, ""));
  else throw new Error(`stand-in: ${key}=${cond}`);
  return not ? !ok : ok;
}
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input as RequestInfo, init);
  const url = new URL(req.url);
  const json = (b: unknown, status = 200, headers: Record<string, string> = {}) => new Response(req.method === "HEAD" ? null : JSON.stringify(b), { status, headers: { "Content-Type": "application/json", ...headers } });
  if (url.hostname === "api.resend.com") {
    const b = await req.json();
    const list = (Array.isArray(b) ? b : [b]).map((m) => ({ ...m, to: Array.isArray(m.to) ? m.to[0] : m.to }));
    if (refuse) return json({ message: "refused" }, 422);
    mails = mails.concat(list);
    return json({ data: list.map((_, i) => ({ id: `r${i}` })) });
  }
  if (url.hostname !== "stand-in.invalid") throw new Error(`stand-in: no network (${url.hostname})`);
  if (url.pathname.indexOf("/storage/v1/") === 0) {
    // The email pictures are already made: a list of them is all that is asked for.
    if (has(url.pathname, "/object/list/")) return json([{ name: `${((await req.json()) as { search: string }).search}1200x800.jpg` }]);
    throw new Error(`stand-in: storage ${url.pathname}`);
  }
  const table = url.pathname.replace("/rest/v1/", "");
  calls.push(`${req.method} ${table}`);
  if (missing.indexOf(table) >= 0) return json({ code: "PGRST205", message: `Could not find the table 'public.${table}' in the schema cache` }, 404);
  if (table === down) return json({ message: "down" }, 400);
  if (table === "rpc/showcase_listings") return json(db.showcase ?? []);
  const store = (db[table] = db[table] ?? []);
  const one = has(req.headers.get("accept") ?? "", "vnd.pgrst.object");
  if (req.method === "POST") {
    const b = (await req.json()) as Row | Row[];
    const rows = (Array.isArray(b) ? b : [b]).map((r) => ({ id: `n${nextId++}`, created_at: new Date().toISOString(), ...r }) as Row);
    if (table === "broker_digest_issues" && rows.some((r) => store.some((s) => s.send_on === r.send_on))) return json({ code: "23505", message: "duplicate key" }, 409);
    rows.forEach((r) => store.push(r));
    return new Response(null, { status: 201 });
  }
  // Read before choosing rows: an update picks and changes them in one step, as Postgres does.
  const patch = req.method === "PATCH" ? ((await req.json()) as Row) : {};
  let rows = store.slice();
  url.searchParams.forEach((v, k) => { if (["select", "order", "limit", "offset", "columns"].indexOf(k) < 0) rows = rows.filter((r) => match(r, k, v)); });
  if (req.method === "PATCH") {
    rows.forEach((r) => Object.assign(r, patch));
    return has(req.headers.get("prefer") ?? "", "return=representation") ? json(rows) : new Response(null, { status: 204 });
  }
  const total = rows.length;
  const [col, dir] = (url.searchParams.get("order") ?? "").split(",")[0].split(".");
  if (col) rows.sort((a, b) => (String(a[col] ?? "") < String(b[col] ?? "") ? -1 : String(a[col] ?? "") > String(b[col] ?? "") ? 1 : 0) * (dir === "desc" ? -1 : 1));
  const from = Number(url.searchParams.get("offset") ?? 0), lim = url.searchParams.get("limit");
  rows = rows.slice(from, lim ? from + Number(lim) : undefined);
  if (one && rows.length !== 1) return json({ code: "PGRST116", message: "no rows", details: `The result contains ${rows.length} rows` }, 406);
  return json(one ? rows[0] : rows, 200, { "Content-Range": `0-${rows.length}/${total}` });
}) as typeof fetch;

const LIVE = { status: "active", showcase_opt_out: false, publish_to_site: true, site_page: "harbor", published_at: "2026-12-01T00:00:00Z", in_showcase: true, slideshow_published: true, hero_photo_id: null, photo_order_manual: false };
const listing = (n: number, over: Row = {}): Row => ({ id: uid(n), broker_id: "b1", vessel_name: `Boat ${n}`, year: 2020, make: "Viking", model: "58", length_ft: 58, ...LIVE, site_slug: `boat_${n}`, photographed_at: `2027-01-05T1${n % 10}:00:00Z`, ...over });
const pic = (id: string, listing_id: string, uploaded_by: string | null, category = "Profiles"): Row => ({ id, listing_id, uploaded_by, category, storage_path: `b1/${listing_id}/${id}.jpg`, storage_backend: null, filename: `${id}.jpg`, display_order: 1, is_visible: true, derivatives_at: null });

async function main() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://stand-in.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stand-in";
  process.env.RESEND_API_KEY = "stand-in";
  process.env.CRON_SECRET = "s";
  ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "SITE_FTP_HOST"].forEach((k) => { delete process.env[k]; });
  console.warn = () => {}; console.error = () => {};
  const { siteInquire, siteOptions, siteView, INQUIRIES_PER_BOAT_HOUR, INQUIRIES_PER_IP_HOUR, VIEWS_PER_IP_BOAT_HOUR } = await import("../src/lib/exposure/siteEndpoints");
  const { loadExposure } = await import("../src/lib/exposure/summary");
  const { approveIssue, buildIssue, digestRecipients, previewIssue, readIssues, sendDigestTest, sendIssue } = await import("../src/lib/exposure/digestServer");
  const { createClient } = await import("@supabase/supabase-js");
  const svc = createClient("https://stand-in.invalid", "stand-in");

  const reset = () => {
    Object.keys(db).forEach((k) => { delete db[k]; });
    missing = []; down = ""; refuse = false; calls = []; mails = [];
    db.profiles = [
      { id: "admin", role: "admin", display_email: "admin@example.com", email_opt_out: false, unsubscribe_token: "ta" },
      { id: "b1", role: "broker", first_name: "Eleanor", display_email: "eleanor@example.com", email_opt_out: false, unsubscribe_token: "t1", email_bounced_at: null },
      { id: "b2", role: "broker", display_email: "out@example.com", email_opt_out: true, unsubscribe_token: "t2" },
      { id: "b3", role: "broker", display_email: "bounced@example.com", email_opt_out: false, unsubscribe_token: "t3", email_bounced_at: "2026-11-01T00:00:00Z" },
      { id: "a1", role: "assistant", display_email: "helper@example.com", email_opt_out: false, unsubscribe_token: "t4" },
      { id: "b4", role: "broker", display_email: "noweekly@example.com", email_opt_out: false, digest_opt_out: true, unsubscribe_token: "t6" },
      { id: "demo", role: "broker", display_email: "demo@example.com", email_opt_out: false, unsubscribe_token: "t5" },
    ];
    // The column is NOT NULL DEFAULT false in the database.
    db.profiles.forEach((r) => { if (r.digest_opt_out === undefined) r.digest_opt_out = false; });
    db.demo_accounts = [{ user_id: "demo", email: "demo@example.com", listing_id: uid(90), source_listing_id: null, writable: false, created_at: "2026-01-01" }];
    db.listings = [listing(1), listing(2, { photographed_at: "2027-01-04T12:00:00Z" }), listing(90, { broker_id: "demo" }), listing(3, { publish_to_site: false }), listing(4, { showcase_opt_out: true })];
  };

  // ── endpoints ──
  let visitor = 1;
  const post = (path: string, body: unknown, h: Record<string, string | null> = {}) => {
    const all: Record<string, string | null> = { origin: "https://www.yachtpics.com", "content-type": "application/json", "user-agent": "Mozilla/5.0 (iPhone)", "x-forwarded-for": `10.0.0.${visitor}`, ...h };
    const headers: Record<string, string> = {};
    Object.keys(all).forEach((k) => { const v = all[k]; if (v !== null) headers[k] = v; });
    return new NextRequest(`https://portal.yachtpics.com/api/site/${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  };
  const M = { ...GOOD, slug: "boat_1" };
  const ACAO = "access-control-allow-origin";

  reset();
  eq("switched off: 404 and nothing touched", [(await siteInquire(post("inquire", M), false)).status, (await siteView(post("view", M), false)).status, siteOptions(post("view", M), false).status, calls.length], [404, 404, 404, 0]);
  const inquireRoute = await import("../src/app/api/site/inquire/route"), viewRoute = await import("../src/app/api/site/view/route");
  if (!WEBSITE_INQUIRY_ON_BOAT_PAGES) eq("the real routes follow the switch", [(await inquireRoute.POST(post("inquire", M))).status, (await viewRoute.POST(post("view", M))).status, (await inquireRoute.OPTIONS(post("inquire", M))).status], [404, 404, 404]);

  for (const o of ["https://www.yachtpics.com", "https://yachtpics.com"]) {
    const r = siteOptions(post("inquire", {}, { origin: o }), true);
    eq(`preflight from ${o}`, [r.status, r.headers.get(ACAO), r.headers.get("access-control-allow-credentials")], [204, o, null]);
  }
  for (const o of ["http://www.yachtpics.com", "https://evil.example", "https://www.yachtpics.com.evil.example", "null", null]) {
    const a = siteOptions(post("inquire", {}, { origin: o }), true), b = await siteInquire(post("inquire", M, { origin: o }), true), c = await siteView(post("view", M, { origin: o }), true);
    eq(`refused from ${o}`, [a.status, a.headers.get(ACAO), b.status, b.headers.get(ACAO), c.status], [403, null, 403, null, 403]);
  }
  eq("refused origins read and wrote nothing", calls.length, 0);
  eq("JSON only", [(await siteInquire(post("inquire", M, { "content-type": "text/plain" }), true)).status, (await siteInquire(post("inquire", "{"), true)).status, (await siteInquire(post("inquire", "[1]"), true)).status], [415, 400, 400]);
  eq("too big", (await siteInquire(post("inquire", { ...M, message: "m".repeat(9000) }), true)).status, 413);

  const ok = await siteInquire(post("inquire", { ...M, broker_id: "b2", brokerEmail: "thief@example.com", listing_id: uid(2), source: "slideshow" }), true);
  eq("a message: accepted, readable by the page", [ok.status, await ok.json(), ok.headers.get(ACAO)], [200, { ok: true }, "https://www.yachtpics.com"]);
  const lead = (db.listing_leads ?? [])[0] ?? {};
  eq("stored for the boat's own broker, source website, whatever the page claimed", [lead.listing_id, lead.broker_id, lead.source, lead.name, lead.phone], [uid(1), "b1", "website", "Tom", null]);
  eq("the broker is emailed, answering goes to the buyer", mails.map((m) => [m.to, m.subject, m.reply_to]), [["eleanor@example.com", "New inquiry on Boat 1", "tom@example.com"]]);
  eq("the email says where from", has(mails[0]?.html ?? "", "Someone just reached out from this boat&rsquo;s page on yachtpics.com."), true);
  eq("logged as every inquiry is", (db.email_log ?? []).map((r) => [r.email_type, r.status, r.listing_id]), [["listing_inquiry", "sent", uid(1)]]);

  reset(); visitor = 2;
  eq("hidden field: looks accepted, nothing stored", [await (await siteInquire(post("inquire", { ...M, company_website: "http://x" }), true)).json(), calls.length, mails.length], [{ ok: true }, 0, 0]);
  eq("too fast: asked to try again, nothing stored", [(await siteInquire(post("inquire", { ...M, ms: 500 }), true)).status, calls.length], [400, 0]);
  eq("not on the site, a pocket listing, another page's", [(await siteInquire(post("inquire", { ...M, slug: "boat_3" }), true)).status, (await siteInquire(post("inquire", { ...M, slug: "boat_4" }), true)).status, (await siteInquire(post("inquire", { ...M, page: "other" }), true)).status], [404, 404, 404]);
  eq("a sample account's boat: thanks, nothing stored", [(await siteInquire(post("inquire", { ...M, slug: "boat_90" }), true)).status, (db.listing_leads ?? []).length, mails.length], [200, 0, 0]);

  reset(); visitor = 3;
  db.listings.push(listing(5, { site_page: null }));
  eq("a boat without a page of its own is found by its slug", (await siteInquire(post("inquire", { ...M, slug: "boat_5" }), true)).status, 200);
  const statuses: number[] = [];
  for (let i = 0; i < INQUIRIES_PER_IP_HOUR; i++) statuses.push((await siteInquire(post("inquire", M), true)).status);
  eq("per visitor", statuses, [200, 200, 200, 200, 429]);
  reset(); visitor = 4;
  db.listing_leads = Array.from({ length: INQUIRIES_PER_BOAT_HOUR }, () => ({ listing_id: uid(1), source: "website", created_at: new Date().toISOString() }));
  eq("per boat, whoever sends", [(await siteInquire(post("inquire", M), true)).status, mails.length], [429, 0]);
  db.listing_leads.forEach((l) => { l.created_at = "2026-01-01T00:00:00Z"; });
  eq("an hour later it opens again", (await siteInquire(post("inquire", M), true)).status, 200);
  reset(); visitor = 5; down = "listing_leads";
  eq("can't be stored: says so, nobody emailed", [(await siteInquire(post("inquire", M), true)).status, mails.length], [500, 0]);

  // ── the slideshow's own form, after moving its email into a shared file ──
  reset();
  db.listings[0].slideshow_slug = "sea-glass";
  const { POST: slideshowPost } = await import("../src/app/api/s/[slug]/inquire/route");
  const s = await slideshowPost(new NextRequest("https://portal.yachtpics.com/api/s/sea-glass/inquire", { method: "POST", body: JSON.stringify({ name: "Tom", email: "tom@example.com", source: "qr" }) }), { params: { slug: "sea-glass" } });
  eq("slideshow inquiry as before", [await s.json(), db.listing_leads[0].source, mails[0]?.to, has(mails[0]?.html ?? "", "Someone just reached out from your slideshow.")], [{ success: true }, "qr", "eleanor@example.com", true]);

  // ── views ──
  reset(); visitor = 6;
  const V = { page: "harbor", slug: "boat_1", ref: "www.google.com" };
  const v = await siteView(post("view", V), true);
  eq("a view", [v.status, (db.site_views ?? []).map((r) => [r.listing_id, r.ref_class, /^\d{4}-\d{2}-\d{2}$/.test(String(r.day))])], [204, [[uid(1), "search", true]]]);
  eq("only the boat, the day and one word are stored", Object.keys(db.site_views[0]).filter((k) => k !== "id" && k !== "created_at").sort(), ["day", "listing_id", "ref_class"]);
  for (const ua of ["Mozilla/5.0 (compatible; Googlebot/2.1)", "facebookexternalhit/1.1", "HeadlessChrome", "curl/8", "Chrome-Lighthouse", null]) await siteView(post("view", V, { "user-agent": ua }), true);
  eq("robots aren't counted", db.site_views.length, 1);
  await siteView(post("view", { ...V, slug: "boat_90" }), true);
  await siteView(post("view", { ...V, slug: "nope" }), true);
  eq("nor sample accounts' boats, nor unknown ones", db.site_views.length, 1);
  for (let i = 0; i < 20; i++) await siteView(post("view", V), true);
  eq("nor endless reloading", db.site_views.length, VIEWS_PER_IP_BOAT_HOUR);
  missing = ["site_views"];
  eq("table not there: the page never notices", (await siteView(post("view", { ...V, slug: "boat_2" }), true)).status, 204);

  // ── the numbers ──
  reset();
  const NOW = new Date("2027-01-06T17:00:00Z");
  const view = (n: number, source: string | null, session_id: string | null, viewed_at = "2027-01-02T12:00:00Z"): Row => ({ id: `v${nextId++}`, listing_id: uid(n), source, session_id, viewed_at });
  db.slideshow_views = [view(1, null, "a"), view(1, "send", "a"), view(1, "qr", "b"), view(1, "yp_site", "c"), view(1, "yp_card", null), view(1, null, "z", "2026-11-01T12:00:00Z"), view(3, null, "q", "2026-10-01T12:00:00Z"), view(77, null, "x")];
  db.site_views = [{ id: 1, listing_id: uid(1), day: "2027-01-05" }, { id: 2, listing_id: uid(1), day: "2026-12-08" }, { id: 3, listing_id: uid(1), day: "2026-12-07" }];
  db.email_events = [{ id: "e1", kind: "click", url: digestUrl(cand(1)), created_at: "2027-01-03T12:00:00Z" }, { id: "e2", kind: "click", url: "https://portal.yachtpics.com/dashboard", created_at: "2027-01-03T12:00:00Z" }, { id: "e3", kind: "open", url: digestUrl(cand(1)), created_at: "2027-01-03T12:00:00Z" }];
  db.listing_leads = [{ id: "l1", listing_id: uid(1), created_at: "2027-01-01T00:00:00Z" }, { id: "l2", listing_id: uid(1), created_at: "2026-06-01T00:00:00Z" }];
  calls = [];
  const all = await loadExposure(svc, [uid(1), uid(2), uid(3)], NOW, true);
  eq("boat 1", all?.get(uid(1)), { views: { slideshow: 3, yachtPicsLink: 2, website: 2, digest: 1, total: 8 }, slideshowVisitors: 4, inquiries30: 1, inquiriesAll: 2, lastViewOn: "2027-01-05", onShow: true });
  eq("in words", [1, 2, 3].map((n) => seenLine(all?.get(uid(n)))), ["Seen 8 times in 30 days · 1 inquiry", "Not seen yet", "Not seen in the last 30 days"]);
  const readsFor3 = calls.length;
  db.listings = db.listings.concat(Array.from({ length: 40 }, (_, i) => listing(200 + i)));
  calls = [];
  await loadExposure(svc, Array.from({ length: 40 }, (_, i) => uid(200 + i)), NOW, true);
  eq("as many reads for 40 boats as for 3", [readsFor3, calls.length], [7, 7]);
  missing = ["site_views"];
  const without = await loadExposure(svc, [uid(1)], NOW, true);
  eq("no website table: the rest still counts", [without?.get(uid(1))?.views.website, without?.get(uid(1))?.views.total], [null, 6]);
  missing = [];
  db.listings.push(listing(6, { slideshow_published: false }), listing(7, { slideshow_published: false, publish_to_site: false }));
  const shown = async (counts: boolean) => { const m = await loadExposure(svc, [uid(6), uid(7)], NOW, counts); return [seenLine(m?.get(uid(6))), seenLine(m?.get(uid(7)))]; };
  eq("only a website page: a line once those are counted; nothing public: no line", [await shown(true), await shown(false)], [["Not seen yet", null], [null, null]]);
  down = "slideshow_views";
  eq("can't be read: nothing, not zero", await loadExposure(svc, [uid(1)], NOW, true), null);

  // ── the weekly email, from Wednesday to Thursday ──
  const WED = new Date("2027-01-06T13:00:00Z"), THU = new Date("2027-01-07T13:00:00Z"), ON = "2027-01-07";
  const show = (ns: number[]) => { db.showcase = ns.map((n) => ({ listing_id: uid(n), broker_name: "Eleanor Whitfield", brokerage_name: "Harbor & Company", hero_storage_path: null })); };
  const week = () => {
    reset();
    db.listings = [listing(1), listing(2), listing(4, { showcase_opt_out: true }), listing(8), listing(90, { broker_id: "demo" })];
    db.photos = [pic("p1b", uid(1), "b1"), pic("p1", uid(1), "admin", "Helm"), pic("p2", uid(2), null), pic("p4", uid(4), "admin"), pic("p8", uid(8), "b1"), pic("p90", uid(90), "admin")];
    db.listings[0].hero_photo_id = "p1b";
    show([1, 2, 4, 8, 90]);
  };
  const issue = (): Row => (db.broker_digest_issues ?? [])[0] ?? {};
  const boatsIn = () => ((issue().boats ?? []) as { listingId: string }[]).map((b) => Number(b.listingId.slice(-4)));

  week();
  eq("built on Wednesday, waiting", [(await buildIssue(svc, ON, WED)).result, issue().status, boatsIn()], ["ready for approval", "ready", [2, 1]]);
  const stored = JSON.stringify(issue().boats);
  eq("her cover is the broker's own photo: ours is used", [has(stored, "/p1b"), /\/p1[^b]/.test(stored)], [false, true]);
  eq("the second run leaves it alone", (await buildIssue(svc, ON, WED)).result, "already built");
  eq("not approved: skipped and noted, nobody emailed", [(await sendIssue(svc, ON, THU)).result, issue().status, issue().note, mails.length], ["skipped: not approved", "skipped", "Not approved by Thursday 8:00 AM Eastern, so it was not sent.", 0]);
  eq("and it stays skipped", [await approveIssue(svc, ON, true, "admin", WED), (await sendIssue(svc, ON, THU)).result, mails.length], [false, "nothing to send", 0]);

  week(); await buildIssue(svc, ON, WED);
  eq("too late to approve at 8 AM Thursday; fine before", [await approveIssue(svc, ON, true, "admin", THU), await approveIssue(svc, ON, true, "admin", new Date("2027-01-07T12:59:00Z"))], [false, true]);
  eq("approval can be taken back", [await approveIssue(svc, ON, false, "admin", WED), issue().status, issue().approved_by], [true, "ready", null]);
  await approveIssue(svc, ON, true, "admin", WED);
  eq("approving sends nothing by itself", mails.length, 0);
  const run = await sendIssue(svc, ON, THU);
  eq("approved: sent", [run.result, run.sent, issue().status, issue().sent_count], ["sent", 2, "sent", 2]);
  eq("to brokers and assistants; not the unsubscribed, bounced, sample or admin", mails.map((m) => m.to).sort(), ["eleanor@example.com", "helper@example.com"]);
  eq("subject", mails[0]?.subject, "Just photographed: 2 new listings this week");
  eq("everyone's own unsubscribe link, for this email alone; clicks tracked", [has(mails[0]?.html ?? "", "/unsubscribe?token=t"), has(mails[0]?.html ?? "", "&list=weekly"), has(mails[0]?.html ?? "", "/api/e/c/")], [true, true, true]);
  eq("the listing broker's copy has her own boats", (mails.find((m) => m.to === "eleanor@example.com")?.html ?? "").split("Listed by").length - 1, 2);
  eq("logged per person", (db.email_log ?? []).map((r) => r.email_type), ["broker_digest:2027-01-07", "broker_digest:2027-01-07"]);
  eq("a second Thursday run sends nothing", [(await sendIssue(svc, ON, THU)).result, mails.length], ["nothing to send", 2]);
  eq("next week: the same boats are not used again, so it is skipped", [(await buildIssue(svc, "2027-01-14", new Date("2027-01-08T13:00:00Z"))).result, db.broker_digest_issues[1].note], ["skipped: too few boats", "No boats qualify this week, and an issue needs at least 2. Nothing will be sent."]);

  week(); await buildIssue(svc, ON, WED); await approveIssue(svc, ON, true, "admin", WED);
  const [r1, r2] = await Promise.all([sendIssue(svc, ON, THU), sendIssue(svc, ON, THU)]);
  eq("two runs at once: one sends", [[r1.result, r2.result].sort(), mails.length], [["nothing to send", "sent"], 2]);

  week(); await buildIssue(svc, ON, WED); await approveIssue(svc, ON, true, "admin", WED);
  db.listings[0].showcase_opt_out = true;
  eq("a pocket listing since Wednesday: dropped; one left is too few", [(await sendIssue(svc, ON, THU)).ok, issue().status, mails.length], [false, "skipped", 0]);

  for (const t of ["photos", "demo_accounts", "rpc/showcase_listings"]) {
    week(); await buildIssue(svc, ON, WED); await approveIssue(svc, ON, true, "admin", WED); down = t;
    eq(`${t} can't be read on Thursday: nothing goes`, [(await sendIssue(svc, ON, THU)).ok, issue().status, mails.length], [false, "skipped", 0]);
    week(); down = t;
    eq(`${t} can't be read on Wednesday: no issue`, [await buildIssue(svc, ON, WED).then(() => "built", () => "error"), (db.broker_digest_issues ?? []).length], ["error", 0]);
  }
  week(); show([]);
  eq("the page's list comes back empty though boats are switched on: an error, not a quiet week", await buildIssue(svc, ON, WED).then(() => false, (e: Error) => has(e.message, "came back empty")), true);
  week(); await buildIssue(svc, ON, WED); await approveIssue(svc, ON, true, "admin", WED); refuse = true;
  eq("every email refused: says so", [(await sendIssue(svc, ON, THU)).result, issue().status], ["failed", "failed"]);

  week(); missing = ["broker_digest_issues"];
  eq("no table yet: no issues, but a preview", [await readIssues(svc), (await previewIssue(svc, "email", WED)).length], [null, 2]);
  week();
  await sendDigestTest(svc, sample, "b1");
  eq("the test goes to the owner whoever asks, and isn't counted", [mails.map((m) => [m.to === OWNER_EMAIL, m.subject]), has(mails[0].html, "/api/e/c/")], [[[true, "[Test] Just photographed: 2 new listings this week"]], false]);
  eq("audience", (await digestRecipients(svc)).map((r) => r.id).sort(), ["a1", "b1"]);

  const { GET } = await import("../src/app/api/cron/broker-digest/route");
  const cron = (q: string) => GET(new NextRequest(`https://portal.yachtpics.com/api/cron/broker-digest${q}`));
  eq("the cron needs its secret", (await cron("")).status, 401);
  if (!BROKER_DIGEST_ENABLED) {
    calls = [];
    eq("switched off: the cron does nothing", [await (await cron("?secret=s")).json(), calls.length], [{ ok: true, skipped: "the broker digest is switched off" }, 0]);
  }

  const i = process.argv.indexOf("--shots");
  if (i > 0) {
    const dir = process.argv[i + 1];
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "boat-page-on.html"), on);
    writeFileSync(join(dir, "boat-page-off.html"), page(PAGE, false));
    writeFileSync(join(dir, "digest.html"), mail);
  }
  console.log(`switches: seen ${EXPOSURE_FOR_BROKERS}, ask ${WEBSITE_INQUIRY_ON_BOAT_PAGES}, digest ${BROKER_DIGEST_ENABLED}`);
  console.log(`${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => { process.stdout.write(`${e instanceof Error ? e.stack : e}\n`); process.exit(1); });
