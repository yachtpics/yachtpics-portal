/**
 * Seed (or re-assert) the META REVIEW account — the login Meta's App Review
 * reviewers use to connect their own Facebook Page and publish a sample reel
 * (Dec 21, 2026). See docs/meta-setup.md, "Meta review account", and
 * META_REVIEW_ALLOW in src/lib/demo.ts.
 *
 * Writes LIVE data with the service role, so it is run by hand, never by the
 * Portal. Idempotent: run it again to reset the password, the claims, the
 * profile and the reel; nothing is duplicated.
 *
 * Inputs (environment; nothing secret is ever printed or stored in plain text):
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   required
 *   META_REVIEW_PASSWORD   required, 12+ characters — the password the
 *                          reviewers get. Sent only to Supabase Auth (which
 *                          stores a hash). Never logged.
 *   META_REVIEW_REEL_KEY   required (or --reel-key=…) — the key of a finished
 *                          vertical 9:16 MP4, 3–90 s, in the private R2 VIDEO
 *                          bucket (R2_VIDEO_BUCKET), e.g.
 *                          reel-service/samples/sample-yacht.mp4
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_VIDEO_BUCKET
 *                          needed to check the reel exists, and to copy the
 *                          demo's photos when they live on R2 (R2_PHOTO_BUCKET
 *                          if the Portal sets it).
 * Flags:
 *   --reel-key=KEY   instead of META_REVIEW_REEL_KEY
 *   --photos=N       how many of the demo boat's photos to copy (default 6, max 12)
 *   --period=YYYY-MM the reel's Reel Service month (default 2025-01: before the
 *                    service existed, so it never shows on a current month of
 *                    Admin → Reel Service)
 *   --sign-out       also end every session of this account (e.g. after approval)
 *   --check-inputs   check the inputs above and stop (no network, no writes)
 *
 * Run from the portal root (Node 20.6+ reads the env file itself):
 *   npx tsx --env-file=.env.local scripts/meta_review_seed.ts --reel-key=reel-service/samples/sample-yacht.mp4
 *
 * What it does (each step re-asserts, so a re-run repairs anything changed):
 *   1. the auth user META_REVIEW_EMAIL, app_metadata { demo: true, meta_review: true }
 *      (demo_rw forced false), email confirmed, MFA factors removed;
 *   2. its profile: a broker, no office, out of every email audience, already
 *      "welcomed"; broker details; a comped subscription;
 *   3. its demo_accounts row (writable = false), so every "leave the demo
 *      out" rule (counts, audiences, showcase, website, emails) applies;
 *   4. one private listing "Sample Yacht" with copies of the first few photos
 *      of the read-only demo's boat, in the account's own folder;
 *   5. one DELIVERED Reel Service reel on that listing pointing at the R2 key.
 * It never writes to the read-only demo, the filming account or anyone else.
 */
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { CopyObjectCommand } from "@aws-sdk/client-s3";
import {
  META_REVIEW_COMPANY, META_REVIEW_EMAIL, META_REVIEW_FIRST_NAME, META_REVIEW_LAST_NAME, META_REVIEW_LISTING_NAME,
  isDemoUser, isMetaReviewUser,
} from "../src/lib/demo";
import { isMetaReviewRow, readDemoAccountRows } from "../src/lib/demoServer";
import { allRows, findUserByEmail } from "../src/lib/jobs/demoSeed";
import { ensureDerivatives } from "../src/lib/photoDerivatives";
import { PHOTO_BUCKET, R2_PHOTO_BUCKET, r2PhotoKey, r2PhotosConfigured, noteR2PhotoExists } from "../src/lib/photoStore";
import { r2, r2VideoConfigured, r2VideoSize } from "../src/lib/r2";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REEL_CAPTION = `${META_REVIEW_LISTING_NAME}. A sample reel, posted from the YachtPics Portal.`;

type Inputs = { url: string; key: string; password: string; reelKey: string; photos: number; period: string; signOut: boolean; checkOnly: boolean };

function arg(name: string): string | null {
  const hit = process.argv.slice(2).filter((a) => a === `--${name}` || a.startsWith(`--${name}=`))[0];
  if (!hit) return null;
  return hit.indexOf("=") >= 0 ? hit.slice(hit.indexOf("=") + 1) : "";
}

/** Every problem with the inputs (empty = fine). Never echoes a secret. */
export function inputProblems(env: Record<string, string | undefined>, reelKey: string, photos: number, period: string): string[] {
  const out: string[] = [];
  if (!env.NEXT_PUBLIC_SUPABASE_URL) out.push("NEXT_PUBLIC_SUPABASE_URL is not set.");
  if (!env.SUPABASE_SERVICE_ROLE_KEY) out.push("SUPABASE_SERVICE_ROLE_KEY is not set.");
  const pw = env.META_REVIEW_PASSWORD ?? "";
  if (!pw) out.push("META_REVIEW_PASSWORD is not set.");
  else if (pw.length < 12) out.push("META_REVIEW_PASSWORD must be at least 12 characters.");
  if (!reelKey) out.push("No reel: set META_REVIEW_REEL_KEY or pass --reel-key=KEY.");
  else if (reelKey.startsWith("/") || reelKey.indexOf("..") >= 0 || reelKey.indexOf("//") >= 0 || !/\.mp4$/i.test(reelKey) || reelKey.length > 400) {
    out.push("The reel key must be a plain key in the video bucket ending in .mp4 (no leading slash, no '..').");
  }
  if (!(Number.isInteger(photos) && photos >= 1 && photos <= 12)) out.push("--photos must be a whole number from 1 to 12.");
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(period)) out.push("--period must look like 2025-01.");
  return out;
}

function readInputs(): Inputs | null {
  const reelKey = (arg("reel-key") || process.env.META_REVIEW_REEL_KEY || "").trim();
  const photos = Number(arg("photos") ?? "6");
  const period = arg("period") || "2025-01";
  const problems = inputProblems(process.env, reelKey, photos, period);
  if (problems.length) {
    problems.forEach((p) => console.error(`input: ${p}`));
    return null;
  }
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL!, key: process.env.SUPABASE_SERVICE_ROLE_KEY!,
    password: process.env.META_REVIEW_PASSWORD!, reelKey, photos, period,
    signOut: arg("sign-out") !== null, checkOnly: arg("check-inputs") !== null,
  };
}

const step = (m: string) => console.log(`- ${m}`);
function fail(m: string): never {
  throw new Error(m);
}

// ─── 1. identity ────────────────────────────────────────────────────────────

async function ensureUser(svc: SupabaseClient, password: string): Promise<User> {
  const rows = await readDemoAccountRows(svc);
  if (rows === null) fail("demo_accounts is missing — apply migration 20261110_demo_link.sql first.");
  const mine = rows.filter((r) => isMetaReviewRow(r))[0];
  let user: User | null = null;
  if (mine) {
    const { data } = await svc.auth.admin.getUserById(mine.user_id);
    user = data?.user ?? null;
  }
  if (!user) user = await findUserByEmail(svc, META_REVIEW_EMAIL);
  if (user && !isMetaReviewUser(user)) {
    // An existing login that isn't the Meta review account: never take it over.
    fail(`${META_REVIEW_EMAIL} belongs to a login without the meta_review claim — not touching it. Check it by hand.`);
  }
  // Never the read-only demo's or the filming account's login.
  if (user && rows.some((r) => r.user_id === user!.id && !isMetaReviewRow(r))) fail("That login is another demo account — refusing.");

  const appMeta = { demo: true, demo_rw: false, meta_review: true };
  const userMeta = { role: "broker", first_name: META_REVIEW_FIRST_NAME, last_name: META_REVIEW_LAST_NAME };
  if (!user) {
    const { data, error } = await svc.auth.admin.createUser({
      email: META_REVIEW_EMAIL, password, email_confirm: true, app_metadata: appMeta, user_metadata: userMeta,
    });
    if (error || !data?.user) fail(`createUser: ${error?.message ?? "no user returned"}`);
    user = data.user;
    step("Login created.");
  } else {
    step("Found the existing login.");
  }
  const { data: upd, error: upErr } = await svc.auth.admin.updateUserById(user.id, {
    email: META_REVIEW_EMAIL,
    email_confirm: true,
    password,
    app_metadata: { ...(user.app_metadata ?? {}), ...appMeta },
    user_metadata: userMeta,
    ban_duration: "none",
  });
  if (upErr || !upd?.user) fail(`updateUserById: ${upErr?.message ?? "no user returned"}`);
  if (!isMetaReviewUser(upd.user) || !isDemoUser(upd.user)) fail("The login didn't keep the claims — stopping.");
  try {
    const { data: factors } = await svc.auth.admin.mfa.listFactors({ userId: user.id });
    for (const f of factors?.factors ?? []) {
      await svc.auth.admin.mfa.deleteFactor({ id: f.id, userId: user.id }).catch(() => undefined);
      step("Removed an MFA factor someone added.");
    }
  } catch { /* MFA not enabled on the project */ }
  step("Email, password and claims set (demo, meta_review; not demo_rw).");
  return upd.user;
}

// ─── 2–3. profile, subscription, demo_accounts ──────────────────────────────

async function ensureProfile(svc: SupabaseClient, userId: string, sourceListingId: string): Promise<void> {
  const { data: prof } = await svc.from("profiles").select("welcomed_at").eq("id", userId).maybeSingle();
  const { error: pErr } = await svc.from("profiles").upsert({
    id: userId,
    role: "broker",
    first_name: META_REVIEW_FIRST_NAME,
    last_name: META_REVIEW_LAST_NAME,
    display_email: META_REVIEW_EMAIL,
    email_opt_out: true,
    notify_on_view: false,
    // No office: the Publish panel would otherwise offer office Pages.
    brokerage_id: null,
    is_brokerage_admin: false,
    // Already "welcomed": the dashboard emails a welcome when this is null.
    welcomed_at: (prof?.welcomed_at as string | null) ?? new Date().toISOString(),
  }, { onConflict: "id" });
  if (pErr) fail(`profiles: ${pErr.message}`);
  const { error: bdErr } = await svc.from("broker_details").upsert({ id: userId, brokerage_name: META_REVIEW_COMPANY }, { onConflict: "id" });
  if (bdErr) step(`broker_details not saved (${bdErr.message}) — the account shows no company.`);
  // Comped: active with no Stripe subscription (isComped) — no trial banner, no billing.
  const { error: sErr } = await svc.from("subscriptions")
    .upsert({ broker_id: userId, status: "active", stripe_subscription_id: null, stripe_price_id: null, current_period_end: null }, { onConflict: "broker_id" });
  if (sErr) fail(`subscriptions: ${sErr.message}`);

  const row = { user_id: userId, email: META_REVIEW_EMAIL, writable: false, source_listing_id: sourceListingId, updated_at: new Date().toISOString() };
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

async function ensureListing(svc: SupabaseClient, userId: string, sourceId: string): Promise<string> {
  const { data: own } = await svc.from("listings").select("id").eq("broker_id", userId).eq("vessel_name", META_REVIEW_LISTING_NAME)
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
    let attempt: Record<string, unknown> = { ...copy, ...privateFlags, broker_id: userId, vessel_name: META_REVIEW_LISTING_NAME };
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
    step(`Listing "${META_REVIEW_LISTING_NAME}" created.`);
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
    step(`Listing "${META_REVIEW_LISTING_NAME}" found; kept private.`);
  }
  await svc.from("demo_accounts").update({ listing_id: listingId, updated_at: new Date().toISOString() }).eq("user_id", userId);
  return listingId;
}

function baseName(path: string): string {
  return ((path.split("/").pop() || "photo").replace(/[^A-Za-z0-9._-]/g, "_")).slice(-120) || "photo";
}

async function ensurePhotos(svc: SupabaseClient, userId: string, listingId: string, sourceId: string, want: number): Promise<void> {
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

async function ensureReel(svc: SupabaseClient, userId: string, listingId: string, reelKey: string, period: string): Promise<string> {
  if (r2VideoConfigured()) {
    const size = await r2VideoSize(reelKey);
    if (!size) fail(`The reel ${reelKey} isn't in the R2 video bucket.`);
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
    return id;
  }
  const { data, error } = await svc.from("reel_service_jobs").insert({
    broker_id: userId, listing_id: listingId, period, slot: 1, angle: "full_tour", look: "underway", settings: {}, ...fields,
  }).select("id").single();
  if (error || !data) fail(`reel: ${error?.message ?? "no row"}`);
  step("Sample reel created (delivered).");
  return data.id as string;
}

// ─── main ───────────────────────────────────────────────────────────────────

async function main(): Promise<number> {
  const inputs = readInputs();
  if (!inputs) return 2;
  if (inputs.checkOnly) {
    console.log("Inputs look right. Nothing was contacted or written (--check-inputs).");
    return 0;
  }
  const svc = createClient(inputs.url, inputs.key, { auth: { persistSession: false, autoRefreshToken: false } });

  const rows = await readDemoAccountRows(svc);
  if (rows === null) fail("demo_accounts is missing — apply migration 20261110_demo_link.sql first.");
  const demo = rows.filter((r) => !r.writable && !isMetaReviewRow(r))[0];
  if (!demo?.listing_id) fail("The read-only demo has no sample boat — run demo_seed first (its photos are copied from there).");

  const user = await ensureUser(svc, inputs.password);
  await ensureProfile(svc, user.id, demo.listing_id);
  const listingId = await ensureListing(svc, user.id, demo.listing_id);
  await ensurePhotos(svc, user.id, listingId, demo.listing_id, inputs.photos);
  const jobId = await ensureReel(svc, user.id, listingId, inputs.reelKey, inputs.period);

  if (inputs.signOut) {
    const { data, error } = await svc.rpc("demo_revoke_sessions_for", { p_user_id: user.id });
    step(error ? `Sessions NOT ended (${error.message.slice(0, 160)}).` : `Signed out everywhere (${Number(data) || 0} session(s)).`);
  }

  console.log("");
  console.log("Meta review account ready.");
  console.log(`  user     ${user.id}`);
  console.log(`  listing  ${listingId}`);
  console.log(`  reel     ${jobId}`);
  console.log(`  sign in  https://portal.yachtpics.com/auth/login  as ${META_REVIEW_EMAIL} with META_REVIEW_PASSWORD`);
  return 0;
}

if (require.main === module) {
  main().then((code) => process.exit(code), (e) => {
    console.error(`Stopped: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
