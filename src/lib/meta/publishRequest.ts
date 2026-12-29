import { validCreditBrokerId } from "@/lib/reelCredit";
import { MAX_CAPTION, SOCIAL_PLATFORMS, SOCIAL_PUBLISHING_FOR_BROKERS, type SocialPlatform } from "./config";
import { POST_COLUMNS, loadConnection, loadReelSource, startPost, type SocialPostRow, type SocialSourceKind, type SocialViewer } from "./server";
import { r2VideoConfigured, r2VideoSize } from "@/lib/r2";
import { SOCIAL_COVER_MAX_BYTES, SOCIAL_UPLOAD_PREFIX } from "@/lib/videoUploadTarget";

/**
 * The body of POST /api/social/publish, as a function (Dec 1, 2026), so the
 * Publish panel (POST /api/publish) posts through exactly the same checks and
 * the same social_posts rows. Moved verbatim from the route; the only
 * additions are the optional per-platform `captions` (the panel's "Different
 * caption for each") and `opts.inlineBudgetMs`. The caller has already
 * checked the viewer (signed in, `allowed`) and metaConfigured().
 *
 * Never returns a token: the answer is { ok, posts } with POST_COLUMNS rows,
 * or { error }.
 */

/** Leave headroom under the route's maxDuration (60 s) for the final DB writes. */
export const INLINE_BUDGET_MS = 45_000;
/**
 * Scheduling window. Facebook's own scheduler needs more than 10 minutes and
 * at most 29 days; 15 minutes leaves margin for the upload itself.
 */
const MIN_SCHEDULE_MS = 15 * 60 * 1000;
const MAX_SCHEDULE_MS = 29 * 24 * 60 * 60 * 1000;

/** Reels Meta accepts through the API: 3–90 seconds, vertical 9:16. */
export const MIN_REEL_SEC = 3;
export const MAX_REEL_SEC = 90;

/** The Reel Maker's own words for a reel Meta wouldn't take; null = fine. */
export function reelShapeProblem(durationSec: number, width: number, height: number): string | null {
  if (!(width > 0 && height > 0) || Math.abs(width / height - 9 / 16) > 0.01) {
    return "Facebook and Instagram Reels must be vertical (9:16) — make a Reel, not a Film.";
  }
  if (!(durationSec >= MIN_REEL_SEC)) return `Reels must be at least ${MIN_REEL_SEC} seconds long.`;
  if (durationSec > MAX_REEL_SEC) return `Facebook Reels must be ${MAX_REEL_SEC} seconds or less — pick a shorter length.`;
  return null;
}

export type SocialPublishAnswer = { status: number; body: { ok?: true; posts?: SocialPostRow[]; error?: string } };

function out(status: number, body: SocialPublishAnswer["body"]): SocialPublishAnswer {
  return { status, body };
}

export async function publishSocial(viewer: SocialViewer, body: any, opts: { inlineBudgetMs?: number } = {}): Promise<SocialPublishAnswer> {
  const sourceKind: SocialSourceKind = body?.sourceKind === "listing_reel" ? "listing_reel" : "reel_service_job";
  const jobId = String(body?.jobId ?? "");
  const listingId = String(body?.listingId ?? "");
  const videoPath = String(body?.videoPath ?? "");
  const coverPath = String(body?.coverPath ?? "");
  const connectionId = String(body?.connectionId ?? "");
  const caption = String(body?.caption ?? "").trim();
  const platforms: SocialPlatform[] = (Array.isArray(body?.platforms) ? body.platforms : [])
    .map(String).filter((p: string, i: number, a: string[]) => (SOCIAL_PLATFORMS as readonly string[]).indexOf(p) >= 0 && a.indexOf(p) === i);
  if (sourceKind === "reel_service_job" && !jobId) return out(400, { error: "Missing jobId." });
  if (sourceKind === "listing_reel" && (!listingId || !videoPath)) return out(400, { error: "Missing the listing or its uploaded reel." });
  if (platforms.length === 0) return out(400, { error: "Pick Facebook, Instagram, or both." });
  if (caption.length > MAX_CAPTION) return out(400, { error: `Caption is too long (Instagram allows ${MAX_CAPTION} characters).` });
  // Publish panel: an optional caption per platform ("Different caption for
  // each"). /api/social/publish never sends it, so its captions are unchanged.
  const fbCaption = typeof body?.captions?.facebook === "string" ? String(body.captions.facebook).trim() : caption;
  const igBase = typeof body?.captions?.instagram === "string" ? String(body.captions.instagram).trim() : caption;
  if (fbCaption.length > MAX_CAPTION || igBase.length > MAX_CAPTION) {
    return out(400, { error: `Caption is too long (Instagram allows ${MAX_CAPTION} characters).` });
  }

  let scheduledFor: Date | null = null;
  // The Meta review account posts now or not at all (src/lib/demo.ts).
  if (body?.scheduledFor && viewer.review) return out(403, { error: "Scheduling is switched off on this account. Choose Post now." });
  if (body?.scheduledFor) {
    const d = new Date(String(body.scheduledFor));
    if (isNaN(d.getTime())) return out(400, { error: "That date and time isn't valid." });
    const ahead = d.getTime() - Date.now();
    if (ahead > MAX_SCHEDULE_MS) return out(400, { error: "Schedule up to 29 days ahead." });
    if (ahead < MIN_SCHEDULE_MS) return out(400, { error: "Pick a time at least 15 minutes from now, or choose Post now." });
    scheduledFor = d;
  }

  // What's being posted: whose it is (social_posts.broker_id), its id, and —
  // for a listing reel — the uploaded file's key.
  let source: { brokerId: string; sourceId: string; videoPath: string | null; coverPath: string | null };
  if (sourceKind === "listing_reel") {
    // Admin only for now, even once brokers can post their Reel Service reels.
    if (!viewer.isAdmin) return out(403, { error: "Forbidden" });
    const problem = reelShapeProblem(Number(body?.durationSec), Number(body?.width), Number(body?.height));
    if (problem) return out(400, { error: problem });
    const { data: listing } = await viewer.svc.from("listings").select("id, broker_id").eq("id", listingId).maybeSingle();
    if (!listing?.broker_id) return out(404, { error: "Listing not found." });
    // Only a file the upload route put under this listing's social-uploads/ folder.
    if (!videoPath.startsWith(`${SOCIAL_UPLOAD_PREFIX}${listing.id}/`) || videoPath.indexOf("..") >= 0 || !/\.mp4$/.test(videoPath)) {
      return out(400, { error: "That file doesn't belong to this listing." });
    }
    if (!r2VideoConfigured()) return out(500, { error: "Video storage isn't configured." });
    const size = await r2VideoSize(videoPath);
    if (!size) return out(400, { error: "The reel didn't finish uploading. Try again." });
    // The chosen cover frame, held to the same rules as the reel: this
    // listing's social-uploads/ folder, a .jpg, really there, ≤ 10 MB.
    if (coverPath) {
      if (!coverPath.startsWith(`${SOCIAL_UPLOAD_PREFIX}${listing.id}/`) || coverPath.indexOf("..") >= 0 || !/\.jpg$/.test(coverPath)) {
        return out(400, { error: "That cover image doesn't belong to this listing." });
      }
      const coverSize = await r2VideoSize(coverPath);
      if (!coverSize) return out(400, { error: "The cover image didn't finish uploading. Try again." });
      if (coverSize > SOCIAL_COVER_MAX_BYTES) return out(400, { error: "The cover image is over 10 MB." });
    }
    // The broker the reel credits (owner or a co-broker; else the owner) —
    // the post is filed under them and "Listed by @handle" names them.
    const credited = (await validCreditBrokerId(viewer.svc, listing.id, body?.creditBrokerId)) ?? listing.broker_id;
    source = { brokerId: credited, sourceId: listing.id, videoPath, coverPath: coverPath || null };
  } else {
    const job = await loadReelSource(viewer.svc, jobId);
    if ("error" in job) return out(400, { error: job.error });
    if (!viewer.isAdmin) {
      // Broker path (when SOCIAL_PUBLISHING_FOR_BROKERS opens it — or the Meta
      // review account on an opted-in route): own delivered reel.
      if (!(SOCIAL_PUBLISHING_FOR_BROKERS || viewer.review === "meta") || job.broker_id !== viewer.userId || job.status !== "delivered") {
        return out(403, { error: "Forbidden" });
      }
    }
    source = { brokerId: job.broker_id, sourceId: job.id, videoPath: null, coverPath: null };
  }

  const conn = connectionId ? await loadConnection(viewer.svc, connectionId) : null;
  if (!conn) return out(400, { error: "Pick a connected Facebook Page." });
  // Brokers post to their own Page only.
  if (!viewer.isAdmin && conn.broker_id !== viewer.userId) return out(403, { error: "Forbidden" });
  if (platforms.indexOf("instagram") >= 0 && !conn.ig_user_id) {
    return out(400, { error: "This Page has no linked Instagram professional account." });
  }

  // Instagram tagging (Oct 28): when the listing's broker has an Instagram
  // handle, the Instagram caption credits them ("Listed by @handle") unless
  // the caption already mentions them, the post is going to their own
  // account, or it would push the caption past Instagram's limit. Facebook
  // captions are unchanged.
  let igCaption = igBase;
  if (platforms.indexOf("instagram") >= 0) {
    const { data: owner } = await viewer.svc.from("profiles").select("instagram_handle").eq("id", source.brokerId).maybeSingle();
    const handle = (owner as { instagram_handle?: string | null } | null)?.instagram_handle ?? null;
    if (handle) {
      const mentioned = new RegExp(`@${handle.replace(/\./g, "\\.")}(?![a-z0-9._])`, "i").test(igBase);
      const ownAccount = (conn.ig_username ?? "").toLowerCase() === handle;
      const credited = `${igBase}\n\nListed by @${handle}`;
      if (!mentioned && !ownAccount && credited.length <= MAX_CAPTION) igCaption = credited;
    }
  }

  const now = new Date().toISOString();
  const makeRows = (withCover: boolean) => platforms.map((platform) => ({
    broker_id: source.brokerId,
    source_kind: sourceKind,
    source_id: source.sourceId,
    // Only listing reels carry a file key (and only they need migration
    // 20261018b) — Reel Service rows are inserted exactly as before.
    ...(source.videoPath ? { video_path: source.videoPath } : {}),
    // Likewise the cover (migration 20261018g) — only sent when one was picked.
    ...(withCover && source.coverPath ? { cover_path: source.coverPath } : {}),
    platform,
    page_id: conn.page_id,
    connection_id: conn.id,
    caption: platform === "instagram" ? igCaption : fbCaption,
    // Facebook-native schedules are uploaded right now (status flips to
    // 'scheduled' once Facebook accepts), so they start as 'posting'.
    status: scheduledFor && platform === "instagram" ? "scheduled" : "posting",
    scheduled_for: scheduledFor ? scheduledFor.toISOString() : null,
    created_by: viewer.userId,
    created_at: now,
    updated_at: now,
  }));
  let { data: inserted, error } = await viewer.svc.from("social_posts").insert(makeRows(true)).select(POST_COLUMNS);
  // A cover must never cost the post: if the database doesn't have cover_path
  // yet (20261018g not run), post without it.
  if (error && source.coverPath && /cover_path/.test(error.message)) {
    ({ data: inserted, error } = await viewer.svc.from("social_posts").insert(makeRows(false)).select(POST_COLUMNS));
  }
  if (error) {
    const hint = sourceKind === "listing_reel" && /video_path/.test(error.message)
      ? " (the database update 20261018b_social_listing_reels.sql hasn't been run yet)" : "";
    return out(500, { error: `Couldn't record the post: ${error.message}${hint}` });
  }

  const deadlineMs = Date.now() + (opts.inlineBudgetMs ?? INLINE_BUDGET_MS);
  const posts = (inserted ?? []) as SocialPostRow[];
  const results = await Promise.all(posts.map(async (p) => {
    if (p.status !== "posting") return p;
    const fbScheduleAt = p.platform === "facebook" && scheduledFor ? Math.floor(scheduledFor.getTime() / 1000) : null;
    return (await startPost(viewer.svc, p, { deadlineMs, fbScheduleAt })) ?? p;
  }));

  return out(200, { ok: true, posts: results });
}
