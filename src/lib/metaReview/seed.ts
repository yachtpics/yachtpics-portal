/**
 * Seed (or re-assert) a REVIEW account — the login an outside reviewer uses:
 *   kind "meta"    Meta's App Review: connect a Facebook Page, publish a sample reel
 *   kind "google"  Google's OAuth verification: connect a YouTube channel, upload it
 * One implementation for both; only the names, the email and the claim differ
 * (REVIEW_ACCOUNTS in src/lib/demo.ts). See docs/meta-setup.md, "Meta review
 * account" and "Google review account".
 *
 * SERVER ONLY, service role. Two callers:
 *   POST /api/admin/meta-review/seed   the /admin/meta-review page (the normal way)
 *   scripts/meta_review_seed.ts        by hand, with the keys in the environment
 *
 * What it does (each step re-asserts, so a re-run repairs anything changed and
 * duplicates nothing):
 *   1. the auth user (the account's email), app_metadata { demo: true, <its claim>: true }
 *      (demo_rw and the other review claim forced false), email confirmed, MFA factors removed;
 *   2. its profile: a broker, no office, out of every email audience, already
 *      "welcomed"; broker details; a comped subscription;
 *   3. its demo_accounts row (writable = false), so every "leave the demo
 *      out" rule (counts, audiences, showcase, website, emails) applies;
 *   4. one private listing "Sample Yacht" with copies of the first few photos
 *      of the read-only demo's boat, in the account's own folder;
 *   5. one DELIVERED Reel Service reel on that listing pointing at the R2 key.
 * It never writes to the read-only demo, the filming account, the other review
 * account or anyone else.
 *
 * The password goes to Supabase Auth only (which stores a hash). Never put it
 * in a step, an error message, a log line or a table.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { CopyObjectCommand } from "@aws-sdk/client-s3";
import {
  REVIEW_ACCOUNTS, REVIEW_CLAIM, REVIEW_KINDS, REVIEW_LISTING_NAME, isDemoUser, reviewKindOf, type ReviewKind,
} from "@/lib/demo";
import { readDemoAccountRows, reviewKindOfRow } from "@/lib/demoServer";
import { allRows, findUserByEmail } from "@/lib/jobs/demoSeed";
import { ensureDerivatives } from "@/lib/photoDerivatives";
import { PHOTO_BUCKET, R2_PHOTO_BUCKET, r2PhotoKey, r2PhotosConfigured, noteR2PhotoExists } from "@/lib/photoStore";
import { r2, r2VideoConfigured, r2VideoSize } from "@/lib/r2";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REEL_CAPTION = `${REVIEW_LISTING_NAME}. A sample reel, posted from the YachtPics Portal.`;

export const REVIEW_DEFAULT_PHOTOS = 6;
/** Before the Reel Service existed, so the reel never shows on a current month of Admin → Reel Service. */
export const REVIEW_DEFAULT_PERIOD = "2025-01";

export type ReviewInputs = { password: string; reelKey: string; photos: number; period: string };

/** What each input is called in the messages (the script names its variables and flags). */
export type ReviewInputWords = { noPassword: string; password: string; noReel: string; photos: string; period: string };
const PORTAL_WORDS: ReviewInputWords = {
  noPassword: "Type a password for the reviewers.",
  password: "The password",
  noReel: "Type the sample reel file.",
  photos: "The number of photos",
  period: "The month",
};

/** Every problem with the inputs (empty = fine). Never echoes the password. */
export function inputProblems(i: ReviewInputs, words: ReviewInputWords = PORTAL_WORDS): string[] {
  const out: string[] = [];
  if (!i.password) out.push(words.noPassword);
  else if (i.password.length < 12) out.push(`${words.password} must be at least 12 characters.`);
  const key = i.reelKey;
  if (!key) out.push(words.noReel);
  else if (key.startsWith("/") || key.indexOf("..") >= 0 || key.indexOf("//") >= 0 || !/\.mp4$/i.test(key) || key.length > 400) {
    out.push("The reel key must be a plain key in the video bucket ending in .mp4 (no leading slash, no '..').");
  }
  if (!(Number.isInteger(i.photos) && i.photos >= 1 && i.photos <= 12)) out.push(`${words.photos} must be a whole number from 1 to 12.`);
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(i.period)) out.push(`${words.period} must look like 2025-01.`);
  return out;
}

type Step = (m: string) => void;
function fail(m: string): never {
  throw new Error(m);
}

// ─── 1. identity ────────────────────────────────────────────────────────────

async function ensureUser(svc: SupabaseClient, kind: ReviewKind, password: string, step: Step): Promise<User> {
  const who = REVIEW_ACCOUNTS[kind];
  const claim = REVIEW_CLAIM[kind];
  const rows = await readDemoAccountRows(svc);
  if (rows === null) fail("demo_accounts is missing — apply migration 20261110_demo_link.sql first.");
  const mine = rows.filter((r) => reviewKindOfRow(r) === kind)[0];
  let user: User | null = null;
  if (mine) {
    const { data } = await svc.auth.admin.getUserById(mine.user_id);
    user = data?.user ?? null;
  }
  if (!user) user = await findUserByEmail(svc, who.email);
  if (user && reviewKindOf(user) !== kind) {
    // An existing login that isn't this review account: never take it over.
    fail(`${who.email} belongs to a login without the ${claim} claim — not touching it. Check it by hand.`);
  }
  // Never the read-only demo's, the filming account's or the other review account's login.
  if (user && rows.some((r) => r.user_id === user!.id && reviewKindOfRow(r) !== kind)) fail("That login is another demo account — refusing.");

  const appMeta: Record<string, boolean> = { demo: true, demo_rw: false };
  REVIEW_KINDS.forEach((k) => { appMeta[REVIEW_CLAIM[k]] = k === kind; });
  const userMeta = { role: "broker", first_name: who.firstName, last_name: who.lastName };
  if (!user) {
    const { data, error } = await svc.auth.admin.createUser({
      email: who.email, password, email_confirm: true, app_metadata: appMeta, user_metadata: userMeta,
    });
    if (error || !data?.user) fail(`createUser: ${error?.message ?? "no user returned"}`);
    user = data.user;
    step("Login created.");
  } else {
    step("Found the existing login.");
  }
  const { data: upd, error: upErr } = await svc.auth.admin.updateUserById(user.id, {
    email: who.email,
    email_confirm: true,
    password,
    app_metadata: { ...(user.app_metadata ?? {}), ...appMeta },
    user_metadata: userMeta,
    ban_duration: "none",
  });
  if (upErr || !upd?.user) fail(`updateUserById: ${upErr?.message ?? "no user returned"}`);
  if (reviewKindOf(upd.user) !== kind || !isDemoUser(upd.user)) fail("The login didn't keep the claims — stopping.");
  try {
    const { data: factors } = await svc.auth.admin.mfa.listFactors({ userId: user.id });
    for (const f of factors?.factors ?? []) {
      await svc.auth.admin.mfa.deleteFactor({ id: f.id, userId: user.id }).catch(() => undefined);
      step("Removed an MFA factor someone added.");
    }
  } catch { /* MFA not enabled on the project */ }
  step(`Email, password and claims set (demo, ${claim}; not demo_rw).`);
  return upd.user;
}

// ─── 2–3. profile, subscription, demo_accounts ──────────────────────────────

async function ensureProfile(svc: SupabaseClient, kind: ReviewKind, userId: string, sourceListingId: string, step: Step): Promise<void> {
  const who = REVIEW_ACCOUNTS[kind];
  const { data: prof } = await svc.from("profiles").select("welcomed_at").eq("id", userId).maybeSingle();
  const { error: pErr } = await svc.from("profiles").upsert({
    id: userId,
    role: "broker",
    first_name: who.firstName,
    last_name: who.lastName,
    display_email: who.email,
    email_opt_out: true,
    notify_on_view: false,
    // No office: the Publish panel would otherwise offer office Pages.
    brokerage_id: null,
    is_brokerage_admin: false,
    // Already "welcomed": the dashboard emails a welcome when this is null.
    welcomed_at: (prof?.welcomed_at as string | null) ?? new Date().toISOString(),
  }, { onConflict: "id" });
  if (pErr) fail(`profiles: ${pErr.message}`);
  const { error: bdErr } = await svc.from("broker_details").upsert({ id: userId, brokerage_name: who.company }, { onConflict: "id" });
  if (bdErr) step(`broker_details not saved (${bdErr.message}) — the account shows no company.`);
  // Comped: active with no Stripe subscription (isComped) — no trial banner, no billing.
  const { error: sErr } = await svc.from("subscriptions")
    .upsert({ broker_id: userId, status: "active", stripe_subscription_id: null, stripe_price_id: null, current_period_end: null }, { onConflict: "broker_id" });
  if (sErr) fail(`subscriptions: ${sErr.message}`);

  const row = { user_id: userId, email: who.email, writable: false, source_listing_id: sourceListingId, updated_at: new Date().toISOString() };
  let { error: aErr } = await svc.from("demo_accounts").upsert(row, { onConflict: "user_id" });
  if (aErr && /writable/i.test(aErr.message)) {
    const { writable: _w, ...rest } = row; void _w;
    ({ error: aErr } = await svc.from("demo_accounts").upsert(rest, { onConflict: "user_id" }));
  }
  if (aErr) fail(`demo_accounts: ${aErr.message}`);
  step("Profile (broker, no office, no emails), comped subscription and demo_accounts row set.");
}

// ─── 4. the listing and its photos ──────────────────────────────────────────

const LISTING_COPY_KEYS = ["vessel_type", "year", "length_ft", "beam_ft", "draft_ft", "staterooms", "heads", "engines", "fuel_type", "hero_fit"];

async function ensureListing(svc: SupabaseClient, userId: string, sourceId: string, step: Step): Promise<string> {
  const { data: own } = await svc.from("listings").select("id").eq("broker_id", userId).eq("vessel_name", REVIEW_LISTING_NAME)
    .order("created_at", { ascending: true }).limit(1);
  let listingId = ((own ?? []) as { id: string }[])[0]?.id ?? null;
  const privateFlags: Record<string, unknown> = {
    status: "active",
    // Private: never on yachtpics.com, the showcase or a public slideshow.
    showcase_opt_out: true, showcase_opt_out_by: userId, showcase_opt_out_at: new Date().toISOString(),
    in_showcase: false, publish_to_site: false, is_shared: false, site_hidden: true, slideshow_published: false,
  };
  if (!listingId) {
    const { data: src, error } = await svc.from("listings").select("*").eq("id", sourceId).maybeSingle();
    if (error || !src) fail(`The read-only demo's boat (${sourceId}) wasn't found — run demo_seed first.`);
    const copy: Record<string, unknown> = {};
    LISTING_COPY_KEYS.forEach((k) => { if (Object.prototype.hasOwnProperty.call(src, k)) copy[k] = (src as Record<string, unknown>)[k]; });
    let attempt: Record<string, unknown> = { ...copy, ...privateFlags, broker_id: userId, vessel_name: REVIEW_LISTING_NAME };
    for (let i = 0; i < 10 && !listingId; i++) {
      const { data, error: insErr } = await svc.from("listings").insert(attempt).select("id").single();
      if (!insErr && data) { listingId = data.id as string; break; }
      const msg = insErr?.message ?? "";
      const col = /column "?([a-z_]+)"? of relation|Could not find the '([a-z_]+)' column/i.exec(msg);
      const name = col ? col[1] || col[2] : null;
      if (name && name in attempt && ["broker_id", "vessel_name", "status", "showcase_opt_out", "publish_to_site"].indexOf(name) < 0) {
        const next = { ...attempt };
        delete next[name];
        attempt = next;
        continue;
      }
      fail(`listing: ${msg}`);
    }
    if (!listingId) fail("listing: too many retries");
    step(`Listing "${REVIEW_LISTING_NAME}" created.`);
  } else {
    // Re-assert private (drop columns this database doesn't have).
    let patch = { ...privateFlags };
    for (let i = 0; i < 10; i++) {
      const { error } = await svc.from("listings").update(patch).eq("id", listingId).eq("broker_id", userId);
      if (!error) break;
      const col = /column "?([a-z_]+)"? of relation|Could not find the '([a-z_]+)' column/i.exec(error.message);
      const name = col ? col[1] || col[2] : null;
      if (!name || !(name in patch)) fail(`listing: ${error.message}`);
      const next = { ...patch };
      delete next[name];
      patch = next;
    }
    step(`Listing "${REVIEW_LISTING_NAME}" found; kept private.`);
  }
  await svc.from("demo_accounts").update({ listing_id: listingId, updated_at: new Date().toISOString() }).eq("user_id", userId);
  return listingId;
}

function baseName(path: string): string {
  return ((path.split("/").pop() || "photo").replace(/[^A-Za-z0-9._-]/g, "_")).slice(-120) || "photo";
}

async function ensurePhotos(svc: SupabaseClient, userId: string, listingId: string, sourceId: string, want: number, step: Step): Promise<void> {
  const folder = `${userId}/${listingId}/`;
  if (!UUID.test(userId) || !UUID.test(listingId)) fail("ids are malformed — refusing to touch files.");
  const mine = await allRows<{ id: string; storage_path: string }>((a, b) =>
    svc.from("photos").select("id, storage_path").eq("listing_id", listingId).range(a, b));
  const copied = new Set<string>();
  mine.forEach((p) => {
    const m = p.storage_path.startsWith(folder) ? /^([0-9a-f-]{36})-/i.exec(p.storage_path.slice(folder.length)) : null;
    if (m) copied.add(m[1].toLowerCase());
  });
  const { data: srcRows, error } = await svc.from("photos").select("*").eq("listing_id", sourceId)
    .order("display_order", { ascending: true }).order("id", { ascending: true }).limit(60);
  if (error) fail(`source photos: ${error.message}`);
  const src = ((srcRows ?? []) as (Record<string, unknown> & { id: string; storage_path: string; storage_backend?: string | null; is_visible?: boolean | null })[])
    .filter((p) => p.is_visible !== false).slice(0, want);
  const todo = src.filter((p) => !copied.has(p.id.toLowerCase()));
  if (todo.some((p) => p.storage_backend === "r2") && !r2PhotosConfigured()) fail("The demo's photos are on R2, but R2 isn't configured in this environment.");
  let made = 0;
  for (const p of todo) {
    const dst = `${folder}${p.id}-${baseName(p.storage_path)}`;
    if (!dst.startsWith(folder) || dst.indexOf("..") >= 0) fail(`Refusing to write ${dst}.`);
    const backend = p.storage_backend === "r2" ? "r2" : "supabase";
    // File first, row second: a row never points at a missing file.
    if (backend === "r2") {
      const fromKey = r2PhotoKey(p.storage_path);
      await r2().send(new CopyObjectCommand({
        Bucket: R2_PHOTO_BUCKET, Key: r2PhotoKey(dst),
        CopySource: `${R2_PHOTO_BUCKET}/${fromKey.split("/").map(encodeURIComponent).join("/")}`,
      }));
      noteR2PhotoExists();
    } else {
      const { error: cErr } = await svc.storage.from(PHOTO_BUCKET).copy(p.storage_path, dst);
      if (cErr && !/exist|duplicate/i.test(cErr.message)) fail(`photo copy: ${cErr.message}`);
    }
    const row: Record<string, unknown> = { listing_id: listingId, storage_path: dst, storage_backend: backend, uploaded_by: userId };
    ["filename", "category", "category_source", "display_order", "is_visible", "original_bytes"].forEach((k) => { if (k in p) row[k] = p[k]; });
    const { error: iErr } = await svc.from("photos").insert(row);
    if (iErr) fail(`photo row: ${iErr.message}`);
    made++;
  }
  step(`${made} photo${made === 1 ? "" : "s"} copied (${copied.size} already there).`);
  // Grid / slide sizes through the normal code path (best effort).
  const { data: pending } = await svc.from("photos").select("id").eq("listing_id", listingId).is("derivatives_at", null).limit(24);
  const ids = ((pending ?? []) as { id: string }[]).map((r) => r.id);
  if (ids.length) {
    const r = await ensureDerivatives(ids, { svc, concurrency: 3, deadline: Date.now() + 90_000 });
    step(`Thumbnails: ${r.done.length} made${r.failed.length ? `, ${r.failed.length} not (the daily backfill keeps trying)` : ""}.`);
  }
}

// ─── 5. the reel ────────────────────────────────────────────────────────────

async function ensureReel(svc: SupabaseClient, userId: string, listingId: string, reelKey: string, period: string, step: Step): Promise<{ id: string; bytes: number | null }> {
  let bytes: number | null = null;
  if (r2VideoConfigured()) {
    const size = await r2VideoSize(reelKey);
    if (!size) fail(`The reel ${reelKey} isn't in the R2 video bucket.`);
    bytes = size;
    step(`Reel file found (${(size / 1024 / 1024).toFixed(1)} MB).`);
  } else {
    step("R2 isn't configured here — the reel file was NOT checked. Make sure the key exists in the video bucket.");
  }
  const now = new Date().toISOString();
  const fields = { video_path: reelKey, storage_host: "r2", status: "delivered", caption: REEL_CAPTION, error: null, rendered_at: now, delivered_at: now };
  const { data: existing } = await svc.from("reel_service_jobs").select("id").eq("broker_id", userId).eq("listing_id", listingId)
    .order("created_at", { ascending: true }).limit(1);
  const id = ((existing ?? []) as { id: string }[])[0]?.id;
  if (id) {
    const { error } = await svc.from("reel_service_jobs").update(fields).eq("id", id).eq("broker_id", userId);
    if (error) fail(`reel: ${error.message}`);
    step("Sample reel updated (delivered).");
    return { id, bytes };
  }
  const { data, error } = await svc.from("reel_service_jobs").insert({
    broker_id: userId, listing_id: listingId, period, slot: 1, angle: "full_tour", look: "underway", settings: {}, ...fields,
  }).select("id").single();
  if (error || !data) fail(`reel: ${error?.message ?? "no row"}`);
  step("Sample reel created (delivered).");
  return { id: data.id as string, bytes };
}

// ─── all five steps ─────────────────────────────────────────────────────────

export type ReviewSeedResult = { userId: string; listingId: string; reelJobId: string; steps: string[]; reelBytes: number | null };

/** Runs every step. Throws an Error with a plain message when it has to stop. */
export async function seedReviewAccount(opts: {
  kind: ReviewKind;
  svc: SupabaseClient;
  password: string;
  reelKey: string;
  photos?: number;
  period?: string;
  /** Also end every session of this account. */
  signOut?: boolean;
  /** Called with each step as it finishes. */
  log?: (step: string) => void;
}): Promise<ReviewSeedResult> {
  const { kind, svc, password, reelKey } = opts;
  const photos = opts.photos ?? REVIEW_DEFAULT_PHOTOS;
  const period = opts.period ?? REVIEW_DEFAULT_PERIOD;
  const problems = inputProblems({ password, reelKey, photos, period });
  if (problems.length) fail(problems.join(" "));

  const steps: string[] = [];
  const step: Step = (m) => { steps.push(m); if (opts.log) opts.log(m); };

  const rows = await readDemoAccountRows(svc);
  if (rows === null) fail("demo_accounts is missing — apply migration 20261110_demo_link.sql first.");
  const demo = rows.filter((r) => !r.writable && !reviewKindOfRow(r))[0];
  if (!demo?.listing_id) fail("The read-only demo has no sample boat — run demo_seed first (its photos are copied from there).");

  const user = await ensureUser(svc, kind, password, step);
  await ensureProfile(svc, kind, user.id, demo.listing_id, step);
  const listingId = await ensureListing(svc, user.id, demo.listing_id, step);
  await ensurePhotos(svc, user.id, listingId, demo.listing_id, photos, step);
  const reel = await ensureReel(svc, user.id, listingId, reelKey, period, step);

  if (opts.signOut) {
    const { data, error } = await svc.rpc("demo_revoke_sessions_for", { p_user_id: user.id });
    step(error ? `Sessions NOT ended (${error.message.slice(0, 160)}).` : `Signed out everywhere (${Number(data) || 0} session(s)).`);
  }
  return { userId: user.id, listingId, reelJobId: reel.id, steps, reelBytes: reel.bytes };
}

// ─── what's there now (read only) ───────────────────────────────────────────

export type ReviewState = { exists: boolean; email: string; hasListing: boolean; hasReel: boolean; reelKey: string | null };

/** Looks the account up the way the seed does. Reads only; throws on a database error. */
export async function readReviewState(svc: SupabaseClient, kind: ReviewKind): Promise<ReviewState> {
  const who = REVIEW_ACCOUNTS[kind];
  const state: ReviewState = { exists: false, email: who.email, hasListing: false, hasReel: false, reelKey: null };
  const mine = ((await readDemoAccountRows(svc)) ?? []).filter((r) => reviewKindOfRow(r) === kind)[0];
  let user: User | null = null;
  if (mine) user = (await svc.auth.admin.getUserById(mine.user_id)).data?.user ?? null;
  if (!user) user = await findUserByEmail(svc, who.email);
  if (!user || reviewKindOf(user) !== kind) return state;
  state.exists = true;

  const { data: listings, error: lErr } = await svc.from("listings").select("id").eq("broker_id", user.id)
    .eq("vessel_name", REVIEW_LISTING_NAME).order("created_at", { ascending: true }).limit(1);
  if (lErr) fail(`listing: ${lErr.message}`);
  const listingId = ((listings ?? []) as { id: string }[])[0]?.id;
  if (!listingId) return state;
  state.hasListing = true;

  const { data: jobs, error: jErr } = await svc.from("reel_service_jobs").select("video_path, status")
    .eq("broker_id", user.id).eq("listing_id", listingId).order("created_at", { ascending: true }).limit(1);
  if (jErr) fail(`reel: ${jErr.message}`);
  const job = ((jobs ?? []) as { video_path: string | null; status: string | null }[])[0];
  state.reelKey = job?.video_path ?? null;
  state.hasReel = !!state.reelKey && job?.status === "delivered";
  return state;
}
