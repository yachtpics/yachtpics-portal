/**
 * The GOOGLE REVIEW account's whole path, offline (Dec 28, 2026): the REAL
 * route handlers (/api/youtube/*, /api/publish*, /api/social/connections,
 * /api/meta/connect) run against an in-memory database and a stubbed Google.
 * Nothing leaves this process: global fetch is replaced, and any call to an
 * address that isn't stubbed fails the run.
 *
 * Covers: Connect sends the browser to Google with exactly the two scopes; the
 * callback saves the channel under the reviewer only, tokens sealed; one
 * channel at a time; the dialog offers YouTube only; the upload is queued as
 * Unlisted by default; other people's reels and channels are refused; the
 * status shows only its own uploads; the daily cap; Disconnect revokes and
 * deletes; the Meta review account, the read-only demo and a plain broker get
 * none of it. NOT covered: Google itself, the upload job, the screens.
 *
 *   npx tsx scripts/google_review_flow_check.ts
 */
export {};

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`ok    ${name}`); }
  else { failed++; console.log(`FAIL  ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`); }
}

// ─── environment (fake values only) ─────────────────────────────────────────

const ORIGIN = "https://portal.yachtpics.com";
process.env.NEXT_PUBLIC_SITE_URL = ORIGIN;
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
process.env.GOOGLE_OAUTH_CLIENT_ID = "fake-client-id";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "fake-client-secret";
process.env.META_APP_ID = "1";
process.env.META_APP_SECRET = "fake";
process.env.CRON_SECRET = "fake";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const REVIEWER = id(1), META = id(2), DEMO = id(3), BROKER = id(4), ADMIN = id(5);
const REEL = id(11), METAREEL = id(12), BROKERREEL = id(13);
const BOAT = id(21);
const HOUSE = id(31), BROKERCH = id(32);

// ─── in-memory database (the few PostgREST filters these routes use) ────────

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {
  profiles: [
    { id: REVIEWER, role: "broker", first_name: "Google", last_name: "Reviewer", brokerage_id: id(90), is_brokerage_admin: true },
    { id: META, role: "broker" }, { id: DEMO, role: "broker" }, { id: BROKER, role: "broker" }, { id: ADMIN, role: "admin" },
  ],
  listings: [{ id: BOAT, broker_id: REVIEWER, vessel_name: "Sample Yacht", year: 2021, length_ft: 80 }],
  reel_service_jobs: [
    { id: REEL, broker_id: REVIEWER, listing_id: BOAT, status: "delivered", video_path: "reel-service/samples/a.mp4", storage_host: "r2" },
    { id: METAREEL, broker_id: META, listing_id: null, status: "delivered", video_path: "reel-service/samples/a.mp4", storage_host: "r2" },
    { id: BROKERREEL, broker_id: BROKER, listing_id: null, status: "delivered", video_path: "reel-service/b.mp4", storage_host: "r2" },
  ],
  youtube_channels: [
    { id: HOUSE, channel_id: "UChouse", title: "YachtPics", handle: "@yachtpics", owner_id: null, brokerage_id: null, needs_reconnect: false, refresh_token_enc: "x", created_at: "1" },
    { id: BROKERCH, channel_id: "UCbroker", title: "Broker channel", handle: "@b", owner_id: BROKER, brokerage_id: null, needs_reconnect: false, refresh_token_enc: "x", created_at: "2" },
    // An office channel for the office the reviewer's profile is (wrongly) in here.
    { id: id(33), channel_id: "UCoffice", title: "Office channel", handle: "@o", owner_id: null, brokerage_id: id(90), needs_reconnect: false, refresh_token_enc: "x", created_at: "3" },
  ],
  // An admin sent the reviewer's own sample reel to the YachtPics channel: the reviewer must not see it.
  youtube_uploads: [{ id: id(41), listing_id: BOAT, channel_id: HOUSE, job_id: null, status: "done", source_kind: "reel_service_job", source_id: REEL, broker_id: REVIEWER, started_by: ADMIN, video_path: "reel-service/samples/a.mp4", youtube_url: "https://youtu.be/HOUSE", created_at: new Date().toISOString(), updated_at: new Date().toISOString() }],
  social_connections: [], social_posts: [], jobs: [], broker_assistants: [], broker_details: [], photos: [], videos: [], demo_accounts: [],
};
let nextId = 1000;

class Query implements PromiseLike<unknown> {
  private tests: ((r: Row) => boolean)[] = [];
  private op: "select" | "insert" | "update" | "delete" = "select";
  private values: Row[] = [];
  private max = Infinity;
  private headOnly = false;
  private one: "single" | "maybe" | null = null;
  constructor(private table: string) {
    if (!db[table]) db[table] = [];
  }
  select(_c?: string, o?: { head?: boolean }) { if (o?.head) this.headOnly = true; return this; }
  insert(v: Row | Row[]) { this.op = "insert"; this.values = Array.isArray(v) ? v : [v]; return this; }
  update(v: Row) { this.op = "update"; this.values = [v]; return this; }
  delete() { this.op = "delete"; return this; }
  eq(k: string, v: unknown) { this.tests.push((r) => r[k] === v); return this; }
  neq(k: string, v: unknown) { this.tests.push((r) => r[k] !== v); return this; }
  is(k: string, v: unknown) { this.tests.push((r) => (r[k] ?? null) === v); return this; }
  in(k: string, v: unknown[]) { this.tests.push((r) => v.indexOf(r[k]) >= 0); return this; }
  gte(k: string, v: string) { this.tests.push((r) => String(r[k] ?? "") >= v); return this; }
  contains(k: string, v: Row) { this.tests.push((r) => Object.keys(v).every((x) => (r[k] as Row | undefined)?.[x] === v[x])); return this; }
  filter(k: string, op: string, v: unknown) {
    if (op !== "eq") throw new Error(`fake db: filter ${op}`);
    const parts = k.split("->>");
    this.tests.push((r) => (parts.length === 2 ? (r[parts[0]] as Row | undefined)?.[parts[1]] : r[k]) === v);
    return this;
  }
  or(f: string) {
    const terms = f.split(",").map((t) => { const m = /^([a-z_]+)\.eq\.(.+)$/.exec(t); if (!m) throw new Error(`fake db: or ${t}`); return m; });
    this.tests.push((r) => terms.some((m) => r[m[1]] === m[2]));
    return this;
  }
  order() { return this; }
  range(a: number, b: number) { this.max = b - a + 1; return this; }
  limit(n: number) { this.max = n; return this; }
  single() { this.one = "single"; return this; }
  maybeSingle() { this.one = "maybe"; return this; }
  private run() {
    const rows = db[this.table];
    let hit: Row[];
    if (this.op === "insert") {
      const now = new Date().toISOString();
      hit = this.values.map((v) => ({ id: id(nextId++), created_at: now, updated_at: now, ...v }));
      hit.forEach((r) => rows.push(r));
    } else {
      hit = rows.filter((r) => this.tests.every((t) => t(r)));
      if (this.op === "update") hit.forEach((r) => Object.assign(r, this.values[0]));
      if (this.op === "delete") db[this.table] = rows.filter((r) => hit.indexOf(r) < 0);
    }
    const count = hit.length;
    hit = hit.slice(0, this.max);
    if (this.headOnly) return { data: null, count, error: null };
    if (this.one) return hit.length > 1 ? { data: null, error: { message: "more than one row" } } : { data: hit[0] ?? null, error: null };
    return { data: hit, count, error: null };
  }
  then<A, B>(ok?: ((v: unknown) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.run()).then(ok, bad);
  }
}
const svc = { from: (t: string) => new Query(t) };

// ─── stand-ins for Supabase (session + service client) and for the network ──

type TestUser = { id: string; app_metadata: Row } | null;
let current: TestUser = null;
const users: Record<string, TestUser> = {
  reviewer: { id: REVIEWER, app_metadata: { demo: true, demo_rw: false, google_review: true, meta_review: false } },
  meta: { id: META, app_metadata: { demo: true, demo_rw: false, meta_review: true, google_review: false } },
  demo: { id: DEMO, app_metadata: { demo: true } },
  broker: { id: BROKER, app_metadata: {} },
};
function stub(path: string, exports: unknown) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports, children: [], paths: [], path: "", parent: null, require, isPreloading: false } as unknown as NodeModule;
}
stub("@supabase/supabase-js", { createClient: () => svc });
stub("../src/lib/supabase/server", { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: current } }) } }) });

let googleChannel = { id: "UCreviewer", snippet: { title: "Reviewer channel", customUrl: "@reviewer" } };
let grantedScope = "";
const calls: { url: string; body: string }[] = [];
const unexpected: string[] = [];
global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  calls.push({ url, body: String(init?.body ?? "") });
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
  if (url === "https://oauth2.googleapis.com/token") return json({ access_token: "ACCESS-SECRET", refresh_token: "REFRESH-SECRET", expires_in: 3600, scope: grantedScope });
  if (url === "https://oauth2.googleapis.com/revoke") return json({});
  if (url.startsWith("https://www.googleapis.com/youtube/v3/channels?")) return json({ items: [googleChannel] });
  if (url.startsWith(ORIGIN + "/api/jobs/")) return json({});
  unexpected.push(url);
  throw new Error(`unexpected network call: ${url}`);
}) as typeof fetch;

// React's per-request cache() exists only in the server build of React.
const react = require("react") as { cache?: unknown };
if (!react.cache) react.cache = (f: unknown) => f;
const { NextRequest } = require("next/server") as typeof import("next/server");
const connect = require("../src/app/api/youtube/connect/route");
const callback = require("../src/app/api/youtube/callback/route");
const channels = require("../src/app/api/youtube/channels/route");
const publish = require("../src/app/api/publish/route");
const targets = require("../src/app/api/publish/targets/route");
const status = require("../src/app/api/publish/status/route");
const social = require("../src/app/api/social/connections/route");
const metaConnect = require("../src/app/api/meta/connect/route");

const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
  new NextRequest(ORIGIN + path, {
    method: init.method ?? "GET",
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    headers: init.cookie ? { cookie: init.cookie } : {},
  });
const sees = (o: unknown, s: string) => JSON.stringify(o).indexOf(s) >= 0;

async function startConnect(): Promise<{ google: URL | null; location: string; cookie: string }> {
  const res: Response = await connect.GET(req("/api/youtube/connect"));
  const location = res.headers.get("location") ?? "";
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  return { google: location.startsWith("https://accounts.google.com/") ? new URL(location) : null, location, cookie };
}
async function finishConnect(c: { google: URL | null; cookie: string }): Promise<string> {
  const res: Response = await callback.GET(req(`/api/youtube/callback?code=abc&state=${encodeURIComponent(c.google?.searchParams.get("state") ?? "")}`, { cookie: c.cookie }));
  return res.headers.get("location") ?? "";
}
const mine = () => db.youtube_channels.filter((c) => c.owner_id === REVIEWER);
const post = async (over: Row = {}): Promise<{ status: number; body: any }> => {
  const res: Response = await publish.POST(req("/api/publish", {
    method: "POST",
    body: { source: { kind: "reel_service_job", id: REEL }, caption: "A sample reel.", targets: [{ type: "youtube", connectionId: mine()[0]?.id ?? HOUSE }], ...over },
  }));
  return { status: res.status, body: await res.json() };
};

async function main() {
  // ── nobody else gets in ──
  for (const who of ["meta", "demo", "broker"]) {
    current = users[who];
    const c = await startConnect();
    check(`${who}: Connect never reaches Google`, !c.google, c.location);
    const list = await (await channels.GET()).json();
    check(`${who}: YouTube section is closed`, list.open === false && list.channels.length === 0, list);
    const del: Response = await channels.DELETE(req(`/api/youtube/channels?id=${BROKERCH}`, { method: "DELETE" }));
    check(`${who}: Disconnect is refused`, del.status === 403, del.status);
    const t = await (await targets.GET(req(`/api/publish/targets?kind=reel_service_job&id=${who === "meta" ? METAREEL : BROKERREEL}`))).json();
    check(`${who}: Publish offers no YouTube`, !((t.targets ?? []) as { type: string }[]).some((x) => x.type === "youtube"), t);
  }
  current = users.meta;
  const metaPost: Response = await publish.POST(req("/api/publish", { method: "POST", body: { source: { kind: "reel_service_job", id: METAREEL }, caption: "x", targets: [{ type: "youtube", connectionId: HOUSE }] } }));
  check("meta: publishing to a YouTube channel is refused", ((await metaPost.json()).results ?? []).every((r: { ok: boolean }) => !r.ok) && db.youtube_uploads.length === 1);
  current = null;
  check("signed out: Connect goes to the sign-in page", (await startConnect()).location === `${ORIGIN}/auth/login`);

  // ── connect ──
  current = users.reviewer;
  const before = await (await channels.GET()).json();
  check("reviewer: section open, no channel yet (not the office's either)", before.open === true && before.channels.length === 0 && before.oneAtATime === true, before);
  const none = await (await targets.GET(req(`/api/publish/targets?kind=reel_service_job&id=${REEL}`))).json();
  check("reviewer: dialog says to connect first", none.targets.length === 1 && none.targets[0].type === "youtube" && none.targets[0].reason === "No YouTube channel is connected yet." && none.targets[0].connectHref === "/dashboard/profile#social-accounts", none.targets);
  const c1 = await startConnect();
  check("connect: goes to Google's consent screen", !!c1.google, c1.location);
  const q = (c1.google as URL).searchParams;
  check("connect: exactly the two scopes", q.get("scope") === "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly", q.get("scope"));
  check("connect: the real client", q.get("client_id") === "fake-client-id" && q.get("access_type") === "offline");
  check("connect: the broker redirect URI", q.get("redirect_uri") === `${ORIGIN}/api/youtube/callback`, q.get("redirect_uri"));
  grantedScope = q.get("scope") as string;
  check("callback: without the state cookie → refused", (await finishConnect({ google: c1.google, cookie: "" })).indexOf("youtube_error=state") > 0 && mine().length === 0);
  const back = await finishConnect(c1);
  check("callback: back to Social accounts, connected", back === `${ORIGIN}/dashboard/profile?youtube=connected#social-accounts`, back);
  check("callback: saved under the reviewer only", mine().length === 1 && mine()[0].brokerage_id === null && mine()[0].connected_by === REVIEWER);
  check("callback: tokens are sealed", String(mine()[0].refresh_token_enc).startsWith("v1.") && !sees(mine()[0], "SECRET"));

  // ── one channel ──
  const listed = await (await channels.GET()).json();
  check("channels: shows its own channel and nothing else", listed.channels.length === 1 && listed.channels[0].title === "Reviewer channel" && listed.channels[0].scope === "mine", listed);
  check("channels: no token in the answer", !sees(listed, "SECRET") && !sees(listed, "v1.") && !sees(listed, "_enc"));
  check("connect again while one works → refused with one_channel", (await startConnect()).location === `${ORIGIN}/dashboard/profile?youtube_error=one_channel#social-accounts`);
  googleChannel = { id: "UCsecond", snippet: { title: "Second", customUrl: "@second" } };
  check("callback with a second channel → one_channel, nothing saved", (await finishConnect(c1)).indexOf("youtube_error=one_channel") > 0 && mine().length === 1);
  mine()[0].needs_reconnect = true;
  googleChannel = { id: "UCreviewer", snippet: { title: "Reviewer channel", customUrl: "@reviewer" } };
  const again = await startConnect();
  check("connect again is open when the channel stopped working", !!again.google);
  check("the same channel is updated, not doubled", (await finishConnect(again)).indexOf("youtube=connected") > 0 && mine().length === 1 && mine()[0].needs_reconnect === false);

  // ── the dialog ──
  const t = await (await targets.GET(req(`/api/publish/targets?kind=reel_service_job&id=${REEL}`))).json();
  check("dialog: one YouTube row, its own channel", t.open && t.targets.length === 1 && t.targets[0].type === "youtube" && t.targets[0].connectionId === mine()[0].id && !t.targets[0].reason, t.targets);
  check("dialog: YouTube only, no scheduling, title prefilled", t.youtubeOnly === true && t.canSchedule === false && !!t.youtube?.title, t);
  console.log(`      (prefilled title in this run: ${t.youtube?.title})`);
  const s0 = await (await status.GET(req(`/api/publish/status?kind=reel_service_job&id=${REEL}`))).json();
  check("status: an admin's upload of the same reel is not shown", s0.status.length === 0, s0);

  // ── refused uploads ──
  for (const [name, reel] of [["a broker's reel", BROKERREEL], ["the Meta account's reel", METAREEL]]) {
    check(`upload: ${name} → 404`, (await post({ source: { kind: "reel_service_job", id: reel } })).status === 404);
    const g: Response = await targets.GET(req(`/api/publish/targets?kind=reel_service_job&id=${reel}`));
    const s: Response = await status.GET(req(`/api/publish/status?kind=reel_service_job&id=${reel}`));
    check(`targets / status: ${name} → 404`, g.status === 404 && s.status === 404);
  }
  check("upload: a listing reel or video → 404", (await post({ source: { kind: "listing_reel", id: BOAT } })).status === 404 && (await post({ source: { kind: "listing_video", id: BOAT } })).status === 404);
  for (const [name, type, ch] of [["the YachtPics channel", "youtube", HOUSE], ["a broker's channel", "youtube", BROKERCH], ["an office channel", "youtube", id(33)], ["Facebook", "facebook", id(50)], ["Instagram", "instagram", id(50)]]) {
    const r = await post({ targets: [{ type, connectionId: ch }] });
    check(`upload: to ${name} → refused`, r.status === 200 && r.body.results.length === 1 && r.body.results[0].ok === false, r.body);
  }
  check("upload: scheduling → refused", (await post({ scheduledFor: "2027-01-05T15:00:00Z" })).status === 400);
  check("nothing was queued by the refused ones", db.youtube_uploads.length === 1 && db.jobs.length === 0);

  // ── the upload ──
  const up = await post({ youtube: { title: "My test", privacy: "private" } });
  const row = db.youtube_uploads[1] as Row;
  check("upload: accepted", up.status === 200 && up.body.results[0]?.ok === true, up.body);
  check("upload: row is the reviewer's, its channel, its reel", !!row && row.started_by === REVIEWER && row.broker_id === REVIEWER && row.channel_id === mine()[0].id && row.source_id === REEL && row.set_listing_link === false, row);
  check("upload: title and visibility as chosen, caption is the description", row?.title === "My test" && row?.privacy === "private" && row?.description === "A sample reel.");
  check("upload: one youtube_upload job queued", db.jobs.length === 1 && db.jobs[0].kind === "youtube_upload" && (db.jobs[0].params as Row).uploadId === row?.id);
  check("status: shows its own upload", up.body.status.length === 1 && up.body.status[0].label === "Reviewer channel" && up.body.status[0].state === "queued", up.body.status);
  check("upload: a second one while it runs → refused", (await post()).body.results[0].ok === false);
  Object.assign(row, { status: "done", youtube_url: "https://youtu.be/NEW", finished_at: new Date().toISOString() });
  const s1 = await (await status.GET(req(`/api/publish/status?kind=reel_service_job&id=${REEL}`))).json();
  check("status: posted, with the link", s1.status[0]?.state === "posted" && s1.status[0]?.link === "https://youtu.be/NEW", s1);
  await post();
  check("upload: no visibility given → Unlisted", db.youtube_uploads[2]?.privacy === "unlisted", db.youtube_uploads[2]);
  Object.assign(db.youtube_uploads[2], { status: "done" });
  while (db.youtube_uploads.filter((x) => x.started_by === REVIEWER).length < 10) db.youtube_uploads.push({ ...db.youtube_uploads[2], id: id(nextId++) });
  const capped = await post();
  check("upload: the daily cap holds", capped.body.results[0].ok === false && /enough for today/.test(capped.body.results[0].error), capped.body);

  // ── Facebook / Instagram stay shut ──
  const conn = await (await social.GET(req("/api/social/connections"))).json();
  check("reviewer: Facebook section closed", conn.allowed === false && conn.connections.length === 0, conn);
  const pick: Response = await social.POST(req("/api/social/connections", { method: "POST", body: { action: "choose", pageIds: ["1"] } }));
  const drop: Response = await social.DELETE(req(`/api/social/connections?id=${id(50)}`, { method: "DELETE" }));
  check("reviewer: saving / disconnecting a Page refused", pick.status === 403 && drop.status === 403, [pick.status, drop.status]);
  const fb: Response = await metaConnect.GET(req("/api/meta/connect"));
  check("reviewer: Facebook sign-in never starts", (fb.headers.get("location") ?? "").indexOf("facebook.com") < 0, fb.headers.get("location"));

  // ── disconnect ──
  for (const [name, ch] of [["the YachtPics channel", HOUSE], ["a broker's channel", BROKERCH], ["an office channel", id(33)]]) {
    const r: Response = await channels.DELETE(req(`/api/youtube/channels?id=${ch}`, { method: "DELETE" }));
    check(`disconnect: ${name} → 404, still there`, r.status === 404 && db.youtube_channels.some((x) => x.id === ch));
  }
  check("no token was revoked by those", !calls.some((x) => x.url.endsWith("/revoke")));
  const bye = await (await channels.DELETE(req(`/api/youtube/channels?id=${mine()[0].id}`, { method: "DELETE" }))).json();
  const revokes = calls.filter((x) => x.url === "https://oauth2.googleapis.com/revoke");
  check("disconnect: Google is told to revoke the refresh token, the row is gone", bye.ok && bye.revoked && revokes.length === 1 && revokes[0].body === "token=REFRESH-SECRET" && mine().length === 0, bye);
  check("everyone else's channels are untouched", db.youtube_channels.length === 3);
  check("after disconnecting, Connect works again", !!(await startConnect()).google);
  check("no unexpected network call", unexpected.length === 0, unexpected);
}

main().then(() => {
  console.log("");
  console.log(failed ? `${failed} check(s) FAILED` : `All ${passed} checks passed.`);
  process.exit(failed ? 1 : 0);
}, (e) => {
  console.error("Stopped:", e);
  process.exit(1);
});
