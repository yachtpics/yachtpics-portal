/**
 * Offline checks for "No broker only boats on yachtpics.com" (Dec 24, 2026):
 * the rule (src/lib/photoCredit.ts siteGate), the publisher
 * (src/lib/sitePublish.ts buildListingFiles) and the "Re-publish live boats"
 * job. No network, no database: `fetch` is replaced by a small in-memory
 * stand-in for Supabase, and nothing is uploaded.
 *
 *   npx tsx scripts/site_gate_check.ts
 */
import { SITE_BROKER_ONLY, SITE_BROKER_VIDEO_ONLY, SITE_UNCHECKED, siteGate, sitePhotosOf } from "../src/lib/photoCredit";

type Row = Record<string, unknown>;
let passed = 0, failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL  ${name}\n      got:  ${JSON.stringify(got)}\n      want: ${JSON.stringify(want)}`);
}

// ── the rule ────────────────────────────────────────────────────────────────
const m = (id: string, uploaded_by: string | null) => ({ id, uploaded_by });
const A = ["admin"];
eq("all ours", siteGate([m("1", null), m("2", "admin")], [m("v", null)], A), { ok: true, photoIds: ["1", "2"], videoIds: ["v"], mixed: false });
eq("mixed: only ours", siteGate([m("1", "broker"), m("2", null)], [m("v", "broker"), m("w", "admin")], A), { ok: true, photoIds: ["2"], videoIds: ["w"], mixed: true });
eq("the broker's only", siteGate([m("1", "broker"), m("2", "assistant")], [], A), { ok: false, why: "broker-only", message: SITE_BROKER_ONLY });
eq("the broker's photos, our video", siteGate([m("1", "broker")], [m("v", null)], A), { ok: false, why: "broker-only", message: SITE_BROKER_ONLY });
eq("no photos, our video", siteGate([], [m("v", null)], A), { ok: true, photoIds: [], videoIds: ["v"], mixed: false });
eq("no photos, the broker's video", siteGate([], [m("v", "broker")], A), { ok: false, why: "broker-only", message: SITE_BROKER_VIDEO_ONLY });
eq("lists of pages: ours; a broker-only page keeps its own", [sitePhotosOf([m("1", "broker"), m("2", null)], A).map((r) => r.id), sitePhotosOf([m("1", "broker")], A).map((r) => r.id)], [["2"], ["1"]]);

// ── a stand-in for Supabase, behind fetch ───────────────────────────────────
const boat = (id: string, over: Row = {}): Row => ({
  id, vessel_name: `Boat ${id}`, year: 2019, make: "Viking", model: "65", length_ft: 65, vessel_type: "Sportfish", location: null, site_description: null,
  status: "active", showcase_opt_out: false, publish_to_site: true, site_slug: `boat-${id}`, hero_photo_id: null, photo_order_manual: false, site_media: "photos",
  broker_id: "broker", site_page: "harbor", site_photos_backend: null, photographed_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z", published_at: null, ...over,
});
const photo = (listing_id: string, id: string, category: string, uploaded_by: string | null, n: number): Row => ({
  id, listing_id, storage_path: `broker/${listing_id}/${id}.jpg`, filename: `${id}.jpg`, category, display_order: n, is_visible: true, uploaded_by, storage_backend: "supabase", derivatives_at: null,
});
const db: Record<string, Row[]> = {
  profiles: [{ id: "admin", role: "admin" }, { id: "broker", role: "broker", first_name: "Eleanor", last_name: "Whitfield", display_email: "e@example.com", phone: null, brokerage_id: null }],
  site_pages: [{ label: "Harbor & Company", filename: "harbor", archive_checked_at: "2026-01-01", is_active: true, has_page: true }],
  brokerage_site_archive: [],
  videos: [],
  listings: [
    boat("ours"),
    // The chosen cover is the broker's own photo.
    boat("mixed", { hero_photo_id: "mb1", site_description: "Boat mixed is a 2019 Viking 65, photographed by YachtPics. The gallery moves from her profile to the helm and the salon." }),
    boat("theirs"),
    boat("none"),
  ],
  photos: [
    photo("ours", "o1", "Profiles", null, 1), photo("ours", "o2", "Helm", "admin", 2),
    photo("mixed", "mb1", "Profiles", "broker", 1), photo("mixed", "mo1", "Salon", "admin", 2), photo("mixed", "mo2", "Profiles", null, 3), photo("mixed", "mb2", "Helm", "broker", 4),
    photo("theirs", "t1", "Profiles", "broker", 1), photo("theirs", "t2", "Helm", "assistant", 2),
  ],
};
let down = "";          // a table whose reads fail
const copied: string[] = []; // files put in the public bucket
const writes: string[] = [];

function match(r: Row, key: string, cond: string): boolean {
  const not = cond.indexOf("not.") === 0;
  const c = not ? cond.slice(4) : cond;
  const op = c.slice(0, c.indexOf(".")), v = c.slice(c.indexOf(".") + 1);
  const val = r[key] === undefined ? null : r[key];
  let ok = false;
  if (op === "eq") ok = String(val) === v;
  else if (op === "is") ok = val === null;
  else if (op === "in") ok = v.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, "")).indexOf(String(val)) >= 0;
  else if (op === "gt") ok = String(val) > v;
  else throw new Error(`stand-in: ${key}=${cond}`);
  return not ? !ok : ok;
}
const RESERVED = ["select", "order", "limit", "offset", "columns"];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input as RequestInfo, init);
  const url = new URL(req.url);
  const json = (b: unknown, status = 200, headers: Record<string, string> = {}) => new Response(req.method === "HEAD" ? null : JSON.stringify(b), { status, headers: { "Content-Type": "application/json", ...headers } });
  if (url.hostname !== "stand-in.invalid") throw new Error(`stand-in: no network (${url.hostname})`);
  if (url.pathname.indexOf("/storage/v1/object/copy") === 0) {
    copied.push(((await req.json()) as { destinationKey: string }).destinationKey);
    return json({ Key: "x" });
  }
  const table = url.pathname.replace("/rest/v1/", "");
  if (table === down) return json({ message: "down" }, 500);
  let rows = (db[table] ?? []).slice();
  url.searchParams.forEach((v, k) => { if (RESERVED.indexOf(k) < 0) rows = rows.filter((r) => match(r, k, v)); });
  if (req.method === "PATCH") {
    const patch = (await req.json()) as Row;
    rows.forEach((r) => { Object.assign(r, patch); writes.push(`${table}:${String(r.id ?? r.filename)}:${Object.keys(patch).join(",")}`); });
    return new Response(null, { status: 204 });
  }
  const total = rows.length;
  const order = (url.searchParams.get("order") ?? "").split(",")[0].split(".")[0];
  if (order) rows.sort((a, b) => (String(a[order] ?? "") < String(b[order] ?? "") ? -1 : 1));
  const from = Number(url.searchParams.get("offset") ?? 0), lim = url.searchParams.get("limit");
  rows = rows.slice(from, lim ? from + Number(lim) : undefined);
  const one = (req.headers.get("accept") ?? "").indexOf("vnd.pgrst.object") >= 0;
  return json(one ? rows[0] : rows, 200, { "Content-Range": `0-${rows.length}/${total}` });
}) as typeof fetch;

async function main() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://stand-in.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stand-in";
  ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "SITE_FTP_HOST", "FTP_HOST"].forEach((k) => { delete process.env[k]; });
  const warn = console.warn;
  console.warn = () => {};
  const { buildListingFiles, renderLatestBoatsFeed, renderSitemap } = await import("../src/lib/sitePublish");

  type Built = Awaited<ReturnType<typeof buildListingFiles>>;
  const page = (b: Built) => ("error" in b ? "" : b.files[0].content);
  const idsIn = (html: string, of: string) => Array.from(new Set(html.match(new RegExp(`boat-${of}/([a-z0-9]+)\\.jpg`, "g")) ?? [])).map((x) => x.replace(/^.*\/|\.jpg$/g, ""));
  const CREDIT = /"creditText":\s*"YachtPics"/;

  const ours = await buildListingFiles("ours");
  eq("ours: goes up with every photo, credited", [idsIn(page(ours), "ours").sort(), CREDIT.test(page(ours)), /photographed for Harbor/.test(page(ours))], [["o1", "o2"], true, true]);

  const mixed = await buildListingFiles("mixed");
  eq("mixed: only ours on the page, ours leads", idsIn(page(mixed), "mixed"), ["mo2", "mo1"]);
  eq("mixed: the broker's files never reach the public bucket", copied.filter((k) => /\/mb\d/.test(k)), []);
  eq("mixed: credited, and her YachtPics text is used", [CREDIT.test(page(mixed)), /photographed by YachtPics/.test(page(mixed))], [true, true]);

  const wrote = writes.length, put = copied.length;
  const theirs = await buildListingFiles("theirs");
  eq("broker-only: refused, in plain words", theirs, { error: SITE_BROKER_ONLY, brokerOnly: true });
  eq("broker-only: nothing copied or written; still live", [copied.length - put, writes.length - wrote, db.listings[2].publish_to_site], [0, 0, true]);
  const none = await buildListingFiles("none");
  eq("no photos at all: the publisher's own reason", none, { error: "No visible photos to publish." });

  for (const t of ["profiles", "photos", "videos"]) {
    down = t;
    eq(`${t} unreadable: refused, not as broker-only`, await buildListingFiles("ours"), { error: SITE_UNCHECKED });
  }
  down = "";
  const admins = db.profiles.shift() as Row;
  eq("no admins returned: refused", await buildListingFiles("ours"), { error: SITE_UNCHECKED });
  db.profiles.unshift(admins);

  const feed = JSON.parse((await renderLatestBoatsFeed()).content) as { name: string; photo: string | null }[];
  const cover = (n: string) => (feed.filter((f) => f.name === `Boat ${n}`)[0]?.photo ?? "").replace(/^.*\//, "");
  eq("home page strip: covers", [cover("ours"), cover("mixed"), cover("theirs")], ["o1.jpg", "mo2.jpg", "t1.jpg"]);
  const map = (await renderSitemap()).content;
  eq("sitemap: a mixed boat lists ours; a broker-only page stays listed", [idsIn(map, "mixed").sort(), /boat-theirs\/index\.html/.test(map)], [["mo1", "mo2"], true]);

  // ── the job: only the broker-only boat is live, so nothing is ever uploaded ──
  ["SITE_FTP_HOST", "SITE_FTP_USER", "SITE_FTP_PASSWORD"].forEach((k) => { process.env[k] = "stand-in.invalid"; });
  db.listings.forEach((l) => { l.publish_to_site = l.id === "theirs"; });
  const { HANDLERS } = await import("../src/lib/jobs/runner");
  const { createClient } = await import("@supabase/supabase-js");
  const svc = createClient("https://stand-in.invalid", "stand-in");
  type Args = Parameters<typeof HANDLERS.republish_site>;
  const run = () => HANDLERS.republish_site({ params: {}, cursor: null, total: null, done: 0, failed: 0 } as unknown as Args[0], { svc, deadlineMs: Date.now() + 40_000 } as unknown as Args[1]);
  const job = await run();
  eq("job: skipped, not failed", [job.done, job.failed, job.cursor, job.finished], [0, 0, { lastId: "theirs", skipped: 1 }, true]);
  eq("job: says so in the log", job.log, [
    `Boat theirs \u2014 skipped, its live page was left as it is: ${SITE_BROKER_ONLY}`,
    "Finished \u2014 0 published, 1 skipped (only the broker\u2019s own photos; still live, for you to decide).",
  ]);
  eq("job: the boat is still live", db.listings[2].publish_to_site, true);
  down = "photos";
  const bad = await run();
  eq("job: unreadable counts as failed, page left alone", [bad.done, bad.failed, db.listings[2].publish_to_site], [0, 1, true]);
  down = "";
  console.warn = warn;

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
void main();
