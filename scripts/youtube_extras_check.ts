/**
 * Offline checks for the YouTube keywords and thumbnail: the pure pieces, the
 * photos offered, the JPEG sharp makes, and the real youtube_upload job run
 * from queued to done against an in-memory database and a stand-in for Google.
 * No network, no database, no Google.
 *
 *   npx tsx scripts/youtube_extras_check.ts
 */
process.env.GOOGLE_OAUTH_CLIENT_ID = "fake";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "fake-secret";
["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_VIDEO_BUCKET", "R2_BUCKET"].forEach((k) => { process.env[k] = "fake"; });
process.env.R2_PUBLIC_BASE_URL = "https://media.invalid";

import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { youtubeUpload } from "../src/lib/jobs/youtubeUpload";
import type { JobRow } from "../src/lib/jobs/types";
import { makeVideoThumbnail } from "../src/lib/photoSharp";
import { YOUTUBE_SCOPES, YOUTUBE_TAGS_MAX } from "../src/lib/youtube/config";
import { sealYouTubeToken } from "../src/lib/youtube/crypto";
import { parseTags, sanitizeTags, tagsLength, youtubeTags } from "../src/lib/youtube/metadata";
import { classifyGoogleError, classifyThumbnailAnswer } from "../src/lib/youtube/resumable";
import {
  THUMBNAIL_FAILED, THUMBNAIL_MAX_BYTES, THUMBNAIL_NOT_ALLOWED, THUMBNAIL_PHOTO_GONE, THUMBNAIL_SET, THUMBNAIL_UNKNOWN,
  shouldSetThumbnail, thumbnailCrop, thumbnailNote, thumbnailState, uploadExtras, uploadJobParams,
} from "../src/lib/youtube/thumbnail";
import { THUMBNAIL_CHOICES, canUseForThumbnail, thumbnailChoices } from "../src/lib/youtube/thumbnailImage";

let passed = 0;
let failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL  ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}
const ok = (name: string, cond: boolean) => eq(name, cond, true);

// ── keywords ────────────────────────────────────────────────────────────────
const STANDING = ["yacht for sale", "boat for sale", "yacht walkthrough", "yacht tour"];
const boat = { vessel_name: "Chaos", vessel_type: "Motor Yacht", year: 2024, make: "Westport", model: "135", length_ft: 135 };
eq("tags: everything", youtubeTags(boat), ["Westport", "135", "Westport 135", "2024 Westport 135", "Chaos", "Motor Yacht"].concat(STANDING, ["Westport for sale"]));
eq("tags: nothing known", youtubeTags({}), STANDING);
eq("tags: make only", youtubeTags({ make: "Hatteras" }), ["Hatteras"].concat(STANDING, ["Hatteras for sale"]));
eq("tags: no year", youtubeTags({ make: "Viking", model: "68 C" }), ["Viking", "68 C", "Viking 68 C"].concat(STANDING, ["Viking for sale"]));
eq("tags: a doubled make", youtubeTags({ make: "Everglades", model: "Everglades 365CC", year: 2021 }).slice(0, 3), ["Everglades", "Everglades 365CC", "2021 Everglades 365CC"]);
eq("tags: repeats, whatever the capitals", youtubeTags({ make: "Viking", vessel_name: "VIKING", vessel_type: "viking" }).filter((t) => /^viking$/i.test(t)), ["Viking"]);
eq("tags: <, > and commas", youtubeTags({ make: "Grady-White, Inc", vessel_name: "<Reel, Deal>" }).slice(0, 2), ["Grady-White Inc", "Reel Deal"]);
eq("tags: a word every object has is not a repeat", youtubeTags({ vessel_name: "constructor" })[0], "constructor");
const leaky = {
  ...boat, location: "Palm Beach", broker_name: "Kelly Sprigg", first_name: "Kelly", brokerage_name: "SYC Yachts", hin: "HIN123", stock_number: "STK9",
  asking_price: 1250000, description: "Call 561-555-0100", credit: "YachtPics",
};
ok("tags: nothing but the named facts", !/palm|beach|kelly|syc|hin123|stk9|1250000|561|yacht\s*pics/i.test(youtubeTags(leaky).join("|")));
ok("tags: YachtPics in a fact is dropped", !/yacht\s*pics/i.test(youtubeTags({ vessel_name: "YachtPics Demo", vessel_type: "Yacht Pics" }).join("|")));

eq("limit", YOUTUBE_TAGS_MAX, 500);
eq("length: commas, and two for a space", [tagsLength([]), tagsLength(["ab"]), tagsLength(["a b"]), tagsLength(["ab", "a b", "c"])], [0, 2, 5, 10]);
eq("limit: 500 exactly fits", parseTags("x".repeat(500)).tags.length, 1);
eq("limit: 501 doesn't", parseTags("x".repeat(501)), { tags: [], dropped: true });
eq("limit: the quotes count", [parseTags(`${"x".repeat(248)} ${"y".repeat(249)}`).dropped, parseTags(`${"x".repeat(248)} ${"y".repeat(250)}`).dropped], [false, true]);
const many = parseTags(Array.from({ length: 100 }, (_, i) => `tag ${i}`).join(","));
ok("limit: a long list stops under 500, in order", many.dropped && tagsLength(many.tags) <= 500 && many.tags.every((t, i) => t === `tag ${i}`) && tagsLength(many.tags.concat([`tag ${many.tags.length}`])) > 500);
ok("limit: the builder too", tagsLength(youtubeTags({ make: "M".repeat(200), model: "N".repeat(200), year: 2020, vessel_name: "V" })) <= 500);
eq("typed: cleaned, without repeats", parseTags(" Viking,, viking , <b>68</b> ,\"sport fish\"\nChaos "), { tags: ["Viking", "b68/b", "sport fish", "Chaos"], dropped: false });
eq("typed: nothing", parseTags(" , ,"), { tags: [], dropped: false });
eq("server: only a list of texts", [sanitizeTags("a,b"), sanitizeTags(null), sanitizeTags({ 0: "a" }), sanitizeTags([1, null, "a, b", ["x"], "A B"])], [[], [], [], ["a b"]]);
ok("server: capped like the browser", tagsLength(sanitizeTags(Array.from({ length: 5000 }, (_, i) => `k${i}`))) <= 500 && sanitizeTags(["x".repeat(9000)]).length === 0);
eq("server: what the browser cleaned goes through unchanged", sanitizeTags(many.tags), many.tags);

// ── crop ────────────────────────────────────────────────────────────────────
eq("crop: 3:2", thumbnailCrop(2000, 1333), { left: 0, top: 104, width: 2000, height: 1125 });
eq("crop: 16:9 is whole", thumbnailCrop(1920, 1080), { left: 0, top: 0, width: 1920, height: 1080 });
eq("crop: portrait", thumbnailCrop(1333, 2000), { left: 0, top: 625, width: 1333, height: 750 });
eq("crop: square", thumbnailCrop(1000, 1000), { left: 0, top: 218, width: 1000, height: 563 });
eq("crop: panorama", thumbnailCrop(4000, 900), { left: 1200, top: 0, width: 1600, height: 900 });
for (let w = 1; w < 4000; w += 97) for (let h = 1; h < 4000; h += 89) {
  const c = thumbnailCrop(w, h);
  if (c.left < 0 || c.top < 0 || c.width < 1 || c.height < 1 || c.left + c.width > w || c.top + c.height > h) eq(`crop: inside ${w} x ${h}`, c, "inside");
}

// ── params, cursor, answers ─────────────────────────────────────────────────
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = uid(7);
eq("params: without extras, as before", uploadJobParams("u", { tags: [], thumbnailPhotoId: null }), { uploadId: "u" });
const stored = JSON.parse(JSON.stringify(uploadJobParams("u", { tags: ["a b", "c"], thumbnailPhotoId: P })));
eq("params: there and back", [stored.uploadId, uploadExtras(stored)], ["u", { tags: ["a b", "c"], thumbnailPhotoId: P }]);
eq("params: an old job, or nonsense", [uploadExtras({ uploadId: "u" }), uploadExtras(null), uploadExtras({ tags: 4, thumbnailPhotoId: "x" })].map((e) => [e.tags.length, e.thumbnailPhotoId]), [[0, null], [0, null], [0, null]]);
eq("once: only a chosen photo with no attempt yet", [shouldSetThumbnail(P, null), shouldSetThumbnail(null, null), shouldSetThumbnail(P, "trying"), shouldSetThumbnail(P, "set"), shouldSetThumbnail(P, "failed"), shouldSetThumbnail(P, "not_allowed")], [true, false, false, false, false, false]);
eq("cursor: read back", [thumbnailState({ status: "x", thumbnail: "failed" }), thumbnailState({ status: "x" }), thumbnailState(null), thumbnailState({ thumbnail: "odd" })], ["failed", null, null, null]);
eq("note: nothing when it worked or wasn't asked for", [thumbnailNote("set"), thumbnailNote(null)], [null, null]);
eq("note: otherwise what to do", [thumbnailNote("not_allowed"), thumbnailNote("failed"), thumbnailNote("trying")], [THUMBNAIL_NOT_ALLOWED, THUMBNAIL_FAILED, THUMBNAIL_UNKNOWN]);
const err = (reason: string) => ({ error: { errors: [{ reason }] } });
eq("answers", [classifyThumbnailAnswer(200, {}), classifyThumbnailAnswer(401, null), classifyThumbnailAnswer(403, err("forbidden")), classifyThumbnailAnswer(403, err("quotaExceeded")), classifyThumbnailAnswer(403, err("insufficientPermissions")), classifyThumbnailAnswer(400, err("invalidImage")), classifyThumbnailAnswer(404, null), classifyThumbnailAnswer(429, null), classifyThumbnailAnswer(0, null)],
  ["set", "refresh", "not_allowed", "failed", "failed", "failed", "failed", "failed", "failed"]);
eq("upload answers unchanged: 403 forbidden still fails an upload", classifyGoogleError(403, err("forbidden"), false).message, "YouTube refused the upload for this channel.");
eq("no new permission", YOUTUBE_SCOPES, ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"]);
ok("plain words", [THUMBNAIL_SET, THUMBNAIL_NOT_ALLOWED, THUMBNAIL_FAILED, THUMBNAIL_UNKNOWN, THUMBNAIL_PHOTO_GONE].every((t) => t.indexOf("!") < 0));

// ─── stand-ins: database, storage, Google ───────────────────────────────────

type Row = Record<string, unknown>;
let db: Record<string, Row[]> = {};
class Query implements PromiseLike<unknown> {
  private tests: ((r: Row) => boolean)[] = [];
  private patch: Row | null = null;
  private one = false;
  constructor(private table: string) {}
  select() { return this; }
  order() { return this; }
  limit() { return this; }
  update(v: Row) { this.patch = v; return this; }
  eq(k: string, v: unknown) { this.tests.push((r) => r[k] === v); return this; }
  in(k: string, v: unknown[]) { this.tests.push((r) => v.indexOf(r[k]) >= 0); return this; }
  maybeSingle() { this.one = true; return this; }
  then<A, B>(good?: ((v: unknown) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => {
      const hit = (db[this.table] ?? []).filter((r) => this.tests.every((t) => t(r)));
      if (this.patch) hit.forEach((r) => Object.assign(r, this.patch));
      return { data: this.one ? hit[0] ?? null : hit, error: null };
    }).then(good, bad);
  }
}
const svc = {
  from: (t: string) => new Query(t),
  storage: { from: () => ({
    createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: `https://storage.invalid/${path}`, error: null })) }),
    download: async () => ({ data: null, error: { message: "no original here" } }),
  }) },
} as unknown as SupabaseClient;

const LISTING = uid(1), OTHER = uid(2), CHANNEL = uid(3), UPLOAD = uid(4), JOB = uid(5);
const made = "2026-12-01T00:00:00.000Z";
const photo = (n: number, over: Row = {}): Row => ({ id: uid(n), listing_id: LISTING, storage_path: `b/${LISTING}/${n}.jpg`, category: "Salon", filename: `${n}.jpg`, display_order: n, derivatives_at: made, thumb_at: null, storage_backend: "supabase", is_visible: true, ...over });

type Call = { what: string; body?: unknown };
let calls: Call[] = [];
/** thumbnails.set's answers, in order; the last one repeats. */
let thumbAnswers: [number, unknown][] = [];
let tagsRefused = false;
let picture: Buffer = Buffer.alloc(0);
const FILE = 1000;
global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (init?.cache !== "no-store") throw new Error(`fetched without no-store: ${url}`);
  const json = (status: number, o: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers });
  if (url.startsWith("https://storage.invalid/")) return new Response(new Uint8Array(picture));
  if (url.indexOf("r2.cloudflarestorage.com") > 0) {
    const m = /bytes=(\d+)-(\d+)/.exec(String((init?.headers as Record<string, string>).Range))!;
    return new Response(new Uint8Array(Number(m[2]) - Number(m[1]) + 1), { status: 206, headers: { "content-range": `bytes ${m[1]}-${m[2]}/${FILE}` } });
  }
  if (url === "https://oauth2.googleapis.com/token") { calls.push({ what: "token" }); return json(200, { access_token: "fresh", expires_in: 3600 }); }
  if (url === "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status") {
    const body = JSON.parse(String(init?.body));
    calls.push({ what: "insert", body });
    if (tagsRefused && body.snippet.tags) return json(400, err("invalidTags"));
    return new Response(null, { status: 200, headers: { location: "https://upload.invalid/session" } });
  }
  if (url === "https://upload.invalid/session") { calls.push({ what: "bytes" }); return json(200, { id: "VIDEO1" }); }
  if (url === "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=VIDEO1&uploadType=media") {
    const h = init?.headers as Record<string, string>;
    calls.push({ what: "thumbnail", body: { type: h["Content-Type"], auth: h.Authorization, bytes: init?.body, saved: thumbnailState(db.jobs[0].cursor) } });
    const [status, answer] = thumbAnswers.length > 1 ? thumbAnswers.shift()! : thumbAnswers[0];
    if (status === 0) throw new Error("network down");
    return json(status, answer);
  }
  if (url.startsWith("https://www.googleapis.com/youtube/v3/videos?")) { calls.push({ what: "check" }); return json(200, { items: [{ status: { uploadStatus: "processed" } }] }); }
  throw new Error(`unexpected network call: ${url}`);
}) as typeof fetch;

function reset(extras: { tags: string[]; thumbnailPhotoId: string | null }) {
  calls = [];
  thumbAnswers = [[200, {}]];
  tagsRefused = false;
  db = {
    photos: [photo(7)],
    youtube_channels: [{ id: CHANNEL, needs_reconnect: false, refresh_token_enc: sealYouTubeToken("r"), access_token_enc: sealYouTubeToken("first"), access_token_expires_at: new Date(Date.now() + 3600_000).toISOString() }],
    youtube_uploads: [{
      id: UPLOAD, listing_id: LISTING, video_id: null, channel_id: CHANNEL, job_id: JOB, title: "T", description: "D", privacy: "unlisted", set_listing_link: false, status: "queued",
      bytes_sent: 0, bytes_total: null, upload_session_url: null, consecutive_failures: 0, session_restarts: 0, source_kind: "listing_reel", source_id: LISTING, video_path: "social-uploads/a.mp4", storage_host: "r2",
      updated_at: new Date().toISOString(), uploaded_at: null,
    }],
    jobs: [{ id: JOB, kind: "youtube_upload", params: JSON.parse(JSON.stringify(uploadJobParams(UPLOAD, extras))), cursor: null, status: "running", steps: 1 }],
    listings: [{ id: LISTING, hero_photo_id: null, photo_order_manual: false }],
  };
}
/** One batch, saved the way the runner saves it. */
async function batch(roomMs = 40_000) {
  const job = db.jobs[0];
  const r = await youtubeUpload(job as unknown as JobRow, { svc, deadlineMs: Date.now() + roomMs });
  job.cursor = r.cursor;
  job.steps = (job.steps as number) + 1;
  return r;
}
const order = () => calls.map((c) => c.what).join(" ");
const done = (name: string, r: { finished: boolean; done: number; failed: number }) => {
  const u = db.youtube_uploads[0];
  eq(`${name}: the upload finishes as always`, [r.finished, r.done, r.failed, u.status, u.error, u.youtube_url], [true, 1, 0, "done", null, "https://youtu.be/VIDEO1"]);
};

async function main() {
  const src = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#336699" } });

  // ── the JPEG ──
  for (const [name, w, h] of [["3:2", 2000, 1333], ["portrait", 1333, 2000], ["square", 900, 900], ["panorama", 4000, 700], ["small", 300, 200]] as [string, number, number][]) {
    const out = await makeVideoThumbnail(new Uint8Array(await src(w, h).webp().toBuffer()));
    const m = await sharp(out).metadata();
    eq(`jpeg: ${name}`, [m.format, m.width, m.height, out.length <= THUMBNAIL_MAX_BYTES], ["jpeg", 1280, 720, true]);
  }
  // Stored sideways (EXIF 6): left half red, right half blue → upright, red is on top.
  const sideways = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#0000ff" } })
    .composite([{ input: { create: { width: 800, height: 900, channels: 3, background: "#ff0000" } }, left: 0, top: 0 }]).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const px = await sharp(await makeVideoThumbnail(new Uint8Array(sideways))).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => { const i = (y * px.info.width + x) * px.info.channels; return px.data[i] > px.data[i + 2] ? "red" : "blue"; };
  eq("jpeg: a sideways photo is stood up before the crop", [at(640, 40), at(640, 680), at(40, 40), at(1240, 680)], ["red", "blue", "red", "blue"]);
  const noise = await sharp({ create: { width: 1920, height: 1080, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 120 } } }).png().toBuffer();
  ok("jpeg: the busiest picture still fits under 2 MB", (await makeVideoThumbnail(new Uint8Array(noise))).length <= THUMBNAIL_MAX_BYTES);
  picture = await src(2000, 1333).webp().toBuffer();

  // ── which photos ──
  reset({ tags: [], thumbnailPhotoId: null });
  db.photos = [photo(10), photo(11, { category: "Profiles" }), photo(12, { is_visible: false }), photo(13, { listing_id: OTHER })];
  let c = await thumbnailChoices(svc, LISTING);
  eq("photos: visible ones of this boat, the first Profiles photo first", [c.defaultId, c.photos.map((p) => p.id)], [uid(11), [uid(11), uid(10)]]);
  ok("photos: the stored 600 px copies", c.photos.every((p) => /\/_d\/.*-600\.webp$/.test(p.url)));
  db.listings[0].hero_photo_id = uid(10);
  eq("photos: the chosen cover wins", (await thumbnailChoices(svc, LISTING)).defaultId, uid(10));
  db.listings[0].hero_photo_id = uid(12);
  eq("photos: a hidden cover is never used", (await thumbnailChoices(svc, LISTING)).defaultId, uid(11));
  db.photos = Array.from({ length: 90 }, (_, i) => photo(100 + i));
  db.listings[0].hero_photo_id = uid(185);
  c = await thumbnailChoices(svc, LISTING);
  eq("photos: capped, cover first", [c.photos.length, c.photos[0].id, c.photos[1].id], [THUMBNAIL_CHOICES, uid(185), uid(100)]);
  db.photos = [];
  eq("photos: none, no row", await thumbnailChoices(svc, LISTING), { photos: [], defaultId: null });
  eq("photos: a database problem never breaks the dialog", await thumbnailChoices({ from() { throw new Error("x"); } } as unknown as SupabaseClient, LISTING), { photos: [], defaultId: null });
  db.photos = [photo(10), photo(12, { is_visible: false }), photo(13, { listing_id: OTHER })];
  eq("publish: this boat's visible photo only", [await canUseForThumbnail(svc, LISTING, uid(10)), await canUseForThumbnail(svc, LISTING, uid(12)), await canUseForThumbnail(svc, LISTING, uid(13)), await canUseForThumbnail(svc, null, uid(10)), await canUseForThumbnail(svc, LISTING, "nope")], [true, false, false, false, false]);

  // ── the job, start to finish ──
  reset({ tags: ["Viking", "sport fish"], thumbnailPhotoId: P });
  let r = await batch();
  done("set", r);
  eq("set: the calls to Google, in order", order(), "insert bytes thumbnail check");
  eq("set: keywords are in the snippet", (calls[0].body as { snippet: Row }).snippet, { title: "T", description: "D", categoryId: "2", tags: ["Viking", "sport fish"] });
  const sent = calls[2].body as { type: string; auth: string; bytes: Buffer; saved: string };
  const sentAs = await sharp(Buffer.from(sent.bytes)).metadata();
  eq("set: a 1280 x 720 JPEG, with the channel's token, recorded first", [sent.type, sent.auth, sentAs.format, sentAs.width, sentAs.height, sent.saved], ["image/jpeg", "Bearer first", "jpeg", 1280, 720, "trying"]);
  eq("set: remembered, said in the log, no note", [thumbnailState(db.jobs[0].cursor), (r.log ?? []).indexOf(THUMBNAIL_SET) >= 0, thumbnailNote(thumbnailState(db.jobs[0].cursor))], ["set", true, null]);

  reset({ tags: [], thumbnailPhotoId: null });
  r = await batch();
  done("no extras", r);
  eq("no extras: exactly today's calls and details", [order(), Object.keys((calls[0].body as { snippet: Row }).snippet), db.jobs[0].cursor], ["insert bytes check", ["title", "description", "categoryId"], { status: "done", bytesSent: FILE }]);

  const outcomes: [string, [number, unknown][], string, string][] = [
    ["not verified", [[403, err("forbidden")]], "not_allowed", "insert bytes thumbnail check"],
    ["server error", [[500, {}]], "failed", "insert bytes thumbnail check"],
    ["daily pool used up", [[403, err("quotaExceeded")]], "failed", "insert bytes thumbnail check"],
    ["no answer", [[0, null]], "failed", "insert bytes thumbnail check"],
    ["token refused once", [[401, {}], [200, {}]], "set", "insert bytes thumbnail token thumbnail check"],
    ["token refused twice", [[401, {}]], "failed", "insert bytes thumbnail token thumbnail check"],
  ];
  for (const [name, answers, state, want] of outcomes) {
    reset({ tags: [], thumbnailPhotoId: P });
    thumbAnswers = answers.slice();
    r = await batch();
    done(name, r);
    eq(`${name}: outcome and calls`, [thumbnailState(db.jobs[0].cursor), order()], [state, want]);
  }

  reset({ tags: [], thumbnailPhotoId: P });
  db.photos[0].is_visible = false;
  done("photo hidden since", await batch());
  eq("photo hidden since: nothing sent", [order(), thumbnailState(db.jobs[0].cursor)], ["insert bytes check", "failed"]);

  reset({ tags: [], thumbnailPhotoId: P });
  picture = Buffer.from("not a picture");
  done("unreadable photo", await batch());
  eq("unreadable photo: nothing sent", [order(), thumbnailState(db.jobs[0].cursor)], ["insert bytes check", "failed"]);
  picture = await src(2000, 1333).webp().toBuffer();

  reset({ tags: ["a"], thumbnailPhotoId: null });
  tagsRefused = true;
  done("keywords refused", await batch());
  eq("keywords refused: sent again without them", [order(), calls.map((x) => !!(x.body as { snippet?: Row } | undefined)?.snippet?.tags).slice(0, 2)], ["insert insert bytes check", [true, false]]);

  // ── picked up again ──
  const uploaded = { status: "processing", youtube_video_id: "VIDEO1", youtube_url: "https://youtu.be/VIDEO1", uploaded_at: new Date().toISOString() };
  reset({ tags: [], thumbnailPhotoId: P });
  Object.assign(db.youtube_uploads[0], uploaded);
  done("a new batch after the upload", await batch());
  eq("a new batch after the upload: finds the choice in the params", order(), "thumbnail check");
  for (const was of ["trying", "set", "failed"]) {
    reset({ tags: [], thumbnailPhotoId: P });
    Object.assign(db.youtube_uploads[0], uploaded);
    db.jobs[0].cursor = { status: "processing", bytesSent: FILE, thumbnail: was };
    done(`resumed, ${was}`, await batch());
    eq(`resumed, ${was}: not sent again, still remembered`, [order(), thumbnailState(db.jobs[0].cursor)], ["check", was]);
  }
  reset({ tags: [], thumbnailPhotoId: P });
  db.youtube_uploads[0].status = "done";
  db.jobs[0].cursor = { status: "processing", thumbnail: "failed" };
  await batch();
  eq("finished but the job's last save was lost: the outcome is kept", [order(), thumbnailState(db.jobs[0].cursor)], ["", "failed"]);
  reset({ tags: [], thumbnailPhotoId: P });
  Object.assign(db.youtube_uploads[0], uploaded);
  db.jobs[0].status = "cancelled";
  await batch();
  eq("job cancelled meanwhile: no thumbnail", order(), "check");

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error("Stopped:", e); process.exit(1); });
