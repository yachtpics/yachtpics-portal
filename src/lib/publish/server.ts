/**
 * The Publish panel — server side (Dec 1, 2026). Server only, service role.
 *
 *   publishViewer()   who is asking, whether the panel is open to them, and
 *                     which channel TYPES are.
 *   resolveSource()   the thing being published, after the SAME access check
 *                     the existing routes use for it.
 *   listTargets()     "Where to publish": the channels this viewer may send
 *                     this source to, and why the others can't be ticked.
 *   sourceStatus()    one merged list across social_posts and youtube_uploads.
 *   publish()         fans out to the existing machinery: publishSocial()
 *                     (the body of /api/social/publish) for Facebook /
 *                     Instagram, a youtube_uploads row + the youtube_upload
 *                     job for YouTube. One failed target never stops another.
 *
 * Nothing here returns a token, a sealed token or an upload session URL:
 * every query names its columns, and none of them is a token column or
 * upload_session_url.
 *
 * Works with migration 20261201_publish_panel.sql unapplied: every new column
 * is probed first (youtubeChannelScopeReady / youtubeUploadSourceReady /
 * socialOfficeReady) and only the parts that need it say "not set up yet".
 */
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertListingAccess } from "@/lib/assertListingAccess";
import type { ReviewKind } from "@/lib/demo";
import { demoGuard } from "@/lib/demoServer";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { enqueueJob, jobsBaseUrl, kickWorker } from "@/lib/jobs/queue";
import { MAX_CAPTION, SOCIAL_PUBLISHING_FOR_BROKERS, metaConfigured, type SocialPlatform } from "@/lib/meta/config";
import { publishSocial } from "@/lib/meta/publishRequest";
import { advancePost, socialViewer, POST_COLUMNS, type SocialPostRow, type SocialViewer } from "@/lib/meta/server";
import {
  YOUTUBE_APP_AUDITED, YOUTUBE_DESCRIPTION_MAX, YOUTUBE_NOT_SET_UP, isYouTubePrivacy, youtubeConfigured,
  type YouTubePrivacy,
} from "@/lib/youtube/config";
import { sanitizeDescription, sanitizeTags, sanitizeTitle } from "@/lib/youtube/metadata";
import {
  isMissingYouTubeSchema, listingPrefill, settleStalledUploads, youtubeChannelScopeReady, youtubeReadiness,
  youtubeUploadSourceReady, type UploadRow,
} from "@/lib/youtube/server";
import { THUMBNAIL_PHOTO_GONE, thumbnailNote, thumbnailState, uploadJobParams } from "@/lib/youtube/thumbnail";
import { canUseForThumbnail, thumbnailChoices } from "@/lib/youtube/thumbnailImage";
import { r2VideoConfigured, r2VideoSize } from "@/lib/r2";
import { SOCIAL_UPLOAD_PREFIX } from "@/lib/videoUploadTarget";
import {
  CHANNEL_LABEL, META_NEEDS_VERTICAL, PUBLISH_FOR_BROKERS, PUBLISH_NOT_SET_UP,
  type ChannelScope, type ChannelType, type PublishSourceKind, type PublishState, type PublishStatus, type PublishTarget,
} from "./config";
import { publishAccess } from "./access";
import { youtubeRuleForListing } from "./brokerYouTube";
import { YOUTUBE_PLAN_LINE, brokerPublishProblem, youtubeBrokersOpen, type BrokerYouTube } from "./release";

// ─── who is asking ──────────────────────────────────────────────────────────

export type PublishViewer = {
  userId: string;
  isAdmin: boolean;
  isBroker: boolean;
  demo: boolean;
  brokerageId: string | null;
  isOfficeAdmin: boolean;
  /**
   * A review account on a route that opted its kind in (src/lib/demo.ts): its
   * own delivered Reel Service reel only, Post now only. "meta": its own
   * Pages, Facebook / Instagram only. "google": its own YouTube channel only.
   */
  review: ReviewKind | null;
  /** The panel is shown to this viewer at all. Never true for a demo account, except `review`. */
  panel: boolean;
  /** Which channel types are open to this viewer (connections and config aside). */
  types: Record<ChannelType, boolean>;
  svc: SupabaseClient;
  social: SocialViewer;
};

/**
 * The signed-in viewer, or null. Builds on socialViewer() so Facebook /
 * Instagram are open exactly when they are today (its `allowed`).
 *   panel   — admin; or a broker once YouTube is open to them (./release.ts);
 *             never a demo account (the read-only demo AND the filming account).
 *   youtube — the same. What a broker may send, and whether the boat needs a
 *             plan, is publishRefusal() below.
 *
 * `allowReview` (a kind ONLY on routes on its allowlist, META_REVIEW_ALLOW /
 * GOOGLE_REVIEW_ALLOW): the Meta review account gets panel = true with
 * Facebook / Instagram as socialViewer's `allowed`, and never YouTube; the
 * Google one gets YouTube only. Neither ever has an office. Decided here from the
 * verified user (socialViewer → getUser()), never from a client flag.
 */
export async function publishViewer(opts: { allowReview?: readonly ReviewKind[] } = {}): Promise<PublishViewer | null> {
  const social = await socialViewer({ allowReview: opts.allowReview });
  if (!social) return null;
  const svc = social.svc;
  const { data: me } = await svc
    .from("profiles")
    .select("role, brokerage_id, is_brokerage_admin")
    .eq("id", social.userId)
    .maybeSingle();
  const role = (me?.role as string | null) ?? null;
  const isAdmin = social.isAdmin;
  const isBroker = role === "broker" || !role;
  const demo = social.demo;
  const review = social.review;
  const { panel, types } = publishAccess({ isAdmin, isBroker, demo, review, socialAllowed: social.allowed, youtubeOpen: youtubeBrokersOpen(new Date(), social.userId) });
  const brokerageId = review ? null : ((me?.brokerage_id as string | null) ?? null);
  return {
    userId: social.userId,
    isAdmin,
    isBroker,
    demo,
    brokerageId,
    isOfficeAdmin: me?.is_brokerage_admin === true && !!brokerageId,
    review,
    panel,
    types,
    svc,
    social,
  };
}

// ─── the source ─────────────────────────────────────────────────────────────

export type SourceRef = {
  kind: PublishSourceKind;
  /** listing_video: videos.id · reel_service_job: reel_service_jobs.id · listing_reel: listings.id */
  id: string;
};

export type ResolvedSource = SourceRef & {
  /** Whose post this is (the listing's or reel's broker). */
  brokerId: string;
  listingId: string | null;
  /** Reel Service reels: the job's file (copied onto a YouTube upload row). */
  videoPath: string | null;
  storageHost: string | null;
  jobStatus: string | null;
};

type Refusal = { response: NextResponse };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refuse(status: number, error: string): Refusal {
  return { response: NextResponse.json({ error }, { status }) };
}

/**
 * Load a source after the same access check the existing routes use:
 *   listing_video / listing_reel — assertListingAccess (owner, admin,
 *     assistant, office admin; never a co-broker).
 *   reel_service_job — the rule of /api/reel-service/jobs/[id]/url: an admin;
 *     else the broker or a linked assistant, delivered reels only.
 */
export async function resolveSource(v: PublishViewer, ref: SourceRef): Promise<ResolvedSource | Refusal> {
  if (!UUID.test(ref.id)) return refuse(400, "Unknown video.");
  const svc = v.svc;

  // A review account: its OWN delivered Reel Service reel, nothing else
  // (no listing videos, no listing reels, no assistant links).
  if (v.review) {
    if (ref.kind !== "reel_service_job") return refuse(404, "Reel not found.");
    const { data: own } = await svc
      .from("reel_service_jobs")
      .select("id, broker_id, listing_id, status, video_path, storage_host")
      .eq("id", ref.id)
      .maybeSingle();
    if (!own || own.broker_id !== v.userId || own.status !== "delivered") return refuse(404, "Reel not found.");
    return {
      ...ref,
      brokerId: own.broker_id as string,
      listingId: (own.listing_id as string | null) ?? null,
      videoPath: (own.video_path as string | null) ?? null,
      storageHost: (own.storage_host as string | null) ?? null,
      jobStatus: (own.status as string | null) ?? null,
    };
  }

  if (ref.kind === "listing_video") {
    const { data: video } = await svc.from("videos").select("id, listing_id").eq("id", ref.id).maybeSingle();
    if (!video?.listing_id) return refuse(404, "Video not found.");
    const access = await assertListingAccess(svc, video.listing_id as string, v.userId);
    if (access instanceof NextResponse) return { response: access };
    return { ...ref, brokerId: access.brokerId, listingId: video.listing_id as string, videoPath: null, storageHost: null, jobStatus: null };
  }

  if (ref.kind === "listing_reel") {
    const access = await assertListingAccess(svc, ref.id, v.userId);
    if (access instanceof NextResponse) return { response: access };
    return { ...ref, brokerId: access.brokerId, listingId: ref.id, videoPath: null, storageHost: null, jobStatus: null };
  }

  const { data: job } = await svc
    .from("reel_service_jobs")
    .select("id, broker_id, listing_id, status, video_path, storage_host")
    .eq("id", ref.id)
    .maybeSingle();
  if (!job) return refuse(404, "Reel not found.");
  if (!v.isAdmin) {
    if (job.status !== "delivered") return refuse(404, "Reel not found.");
    let allowed = job.broker_id === v.userId;
    if (!allowed) {
      const { data: link } = await svc.from("broker_assistants").select("id")
        .eq("broker_id", job.broker_id).eq("assistant_id", v.userId).maybeSingle();
      allowed = !!link;
    }
    if (!allowed) return refuse(404, "Reel not found.");
  }
  return {
    ...ref,
    brokerId: job.broker_id as string,
    listingId: (job.listing_id as string | null) ?? null,
    videoPath: (job.video_path as string | null) ?? null,
    storageHost: (job.storage_host as string | null) ?? null,
    jobStatus: (job.status as string | null) ?? null,
  };
}

/**
 * May this viewer post this source to Facebook / Instagram? Mirrors
 * /api/social/publish exactly: listing reels admin only; Reel Service reels
 * admin, or (SOCIAL_PUBLISHING_FOR_BROKERS) the broker's own delivered reel.
 * Listing videos (16:9, long) aren't sent to Facebook / Instagram here.
 */
function socialSourceProblem(v: PublishViewer, src: ResolvedSource): string | null {
  if (src.kind === "listing_video") return "Facebook and Instagram take reels. Make a reel of this boat to post it there.";
  if (v.isAdmin) return null;
  if (src.kind === "listing_reel") return "Only YachtPics can post this reel to Facebook or Instagram for now.";
  if (!(SOCIAL_PUBLISHING_FOR_BROKERS || v.review === "meta") || src.brokerId !== v.userId || src.jobStatus !== "delivered") {
    return "Only your own delivered reels can be posted.";
  }
  return null;
}

// ─── brokers: what they may send, and the plan ──────────────────────────────

/** A broker on their own account: not an admin, not a review account (a demo account never has the panel). */
function plainBroker(v: PublishViewer): boolean {
  return !v.isAdmin && !v.review;
}

/**
 * Why this viewer may not publish this source, as a response, or null.
 * Admins and the review accounts: never anything here. A broker: listing
 * videos and the listing film, on a boat with a plan once the days open to
 * everyone are over. Read from the database, never from the request.
 */
export async function publishRefusal(v: PublishViewer, src: ResolvedSource, opts: { wide: boolean }): Promise<NextResponse | null> {
  if (!plainBroker(v)) return null;
  const rule = await youtubeRuleForListing(v.svc, v.userId, src.listingId);
  const p = brokerPublishProblem({ kind: src.kind, wide: opts.wide, rule, everything: PUBLISH_FOR_BROKERS });
  return p ? NextResponse.json({ error: p.error }, { status: p.status }) : null;
}

/** Reels aren't published by brokers, so nothing about them is listed for one either. */
export function sourceClosed(v: PublishViewer, kind: PublishSourceKind): boolean {
  return plainBroker(v) && !PUBLISH_FOR_BROKERS && kind === "reel_service_job";
}

/**
 * For a server page about one boat (the listing page, the listing film): the
 * signed-in broker's YouTube publishing, or null when this viewer has none
 * (not open, not a broker, a demo or review account, a boat they may only see,
 * YouTube not set up). Costs nothing beyond knowing who it is while closed.
 */
export async function brokerYouTubeForPage(listingId: string): Promise<BrokerYouTube | null> {
  try {
    const user = await getCurrentUser();
    if (!user || !youtubeBrokersOpen(new Date(), user.id)) return null;
    const gate = await brokerYouTubeGate();
    if (!gate.ok) return null;
    const v = gate.v;
    const access = await assertListingAccess(v.svc, listingId, v.userId);
    if (access instanceof NextResponse) return null;
    const [rule, list] = await Promise.all([youtubeRuleForListing(v.svc, v.userId, listingId), youtubeChannelsFor(v)]);
    return rule.open ? { ...rule, hasChannel: list.channels.length > 0 } : null;
  } catch {
    return null; // no button, and the page is unaffected
  }
}

// ─── wording ────────────────────────────────────────────────────────────────

function youtubeConnectHref(v: PublishViewer): string {
  return v.isAdmin ? "/admin/youtube" : "/dashboard/profile#social-accounts";
}
function youtubeConnectPlace(v: PublishViewer): string {
  return v.isAdmin ? "Admin → YouTube" : "Profile → Social accounts";
}
const SOCIAL_CONNECT_HREF = "/dashboard/profile#social-accounts";

function youtubeReconnectLine(v: PublishViewer, label: string): string {
  return `YouTube needs ${label} connected again. Go to ${youtubeConnectPlace(v)} and connect it.`;
}
function metaReconnectLine(label: string): string {
  return `Facebook needs ${label} connected again. Go to Profile → Social accounts and click Connect Facebook & Instagram.`;
}

/**
 * A Meta error that means the stored Page permission no longer works (token
 * expired or revoked, password changed, app removed, permission withdrawn).
 * social_posts.error keeps Meta's own sentence; this reads it.
 */
export function isMetaTokenProblem(message: string | null | undefined): boolean {
  const m = message ?? "";
  return /\(#190\)|access token|session has expired|session is invalid|validating access token|not authorized application|has not authorized|changed (his|her|their) password|permissions? (error|to)|requires (the )?pages_|was removed/i.test(m);
}

// ─── schema probes for the social side ──────────────────────────────────────

let socialOfficeSeen = false;
/** social_connections has brokerage_id (migration 20261201). */
export async function socialOfficeReady(svc: SupabaseClient): Promise<boolean> {
  if (socialOfficeSeen) return true;
  const { error } = await svc.from("social_connections").select("brokerage_id").limit(1);
  if (!error) socialOfficeSeen = true;
  return socialOfficeSeen;
}

// ─── targets ────────────────────────────────────────────────────────────────

type ChannelRowLite = {
  id: string; title: string | null; handle: string | null; needs_reconnect: boolean;
  owner_id?: string | null; brokerage_id?: string | null;
};

type ConnectionLite = {
  id: string; broker_id: string; page_id: string; page_name: string | null; ig_user_id: string | null; ig_username: string | null;
  updated_at: string | null; connected_at: string | null; brokerage_id?: string | null;
};

const CONNECTION_COLUMNS = "id, broker_id, page_id, page_name, ig_user_id, ig_username, updated_at, connected_at";

function channelLabel(c: { title: string | null; handle: string | null }): string {
  return c.title || c.handle || "YouTube channel";
}

/** YouTube channels this viewer may upload to, with their scope. */
async function youtubeChannelsFor(v: PublishViewer): Promise<{ channels: (ChannelRowLite & { scope: ChannelScope })[]; problem?: string }> {
  const svc = v.svc;
  const scoped = await youtubeChannelScopeReady(svc);
  if (v.isAdmin) {
    let q = svc.from("youtube_channels").select("id, title, handle, needs_reconnect").order("created_at", { ascending: true });
    if (scoped) q = q.is("owner_id", null).is("brokerage_id", null);
    const { data, error } = await q;
    if (error) return { channels: [], problem: isMissingYouTubeSchema(error) ? YOUTUBE_NOT_SET_UP : error.message };
    return { channels: ((data ?? []) as ChannelRowLite[]).map((c) => ({ ...c, scope: "yachtpics" as ChannelScope })) };
  }
  // Brokers: their own channels and their office's. Needs the migration.
  if (!scoped) return { channels: [], problem: PUBLISH_NOT_SET_UP };
  const filters = [`owner_id.eq.${v.userId}`];
  if (v.brokerageId) filters.push(`brokerage_id.eq.${v.brokerageId}`);
  const { data, error } = await svc
    .from("youtube_channels")
    .select("id, title, handle, needs_reconnect, owner_id, brokerage_id")
    .or(filters.join(","))
    .order("created_at", { ascending: true });
  if (error) return { channels: [], problem: error.message };
  return {
    channels: ((data ?? []) as ChannelRowLite[]).map((c) => ({ ...c, scope: (c.owner_id === v.userId ? "mine" : "office") as ChannelScope })),
  };
}

/** Facebook Pages this viewer may post to, with their scope (mirrors today's admin picker: an admin may use any connected Page). */
async function socialConnectionsFor(v: PublishViewer, src: ResolvedSource): Promise<(ConnectionLite & { scope: ChannelScope; ownerName?: string })[]> {
  const svc = v.svc;
  const office = await socialOfficeReady(svc);
  const cols = office ? `${CONNECTION_COLUMNS}, brokerage_id` : CONNECTION_COLUMNS;
  let rows: ConnectionLite[] = [];
  if (v.isAdmin) {
    const { data } = await svc.from("social_connections").select(cols).order("connected_at", { ascending: true });
    rows = (data ?? []) as unknown as ConnectionLite[];
  } else {
    const { data: own } = await svc.from("social_connections").select(cols).eq("broker_id", v.userId).order("connected_at", { ascending: true });
    rows = (own ?? []) as unknown as ConnectionLite[];
    // An office Page, for a source of a broker in the same office. Never for
    // the Meta review account: its own Pages only.
    if (office && v.brokerageId && !v.review) {
      const { data: owner } = await svc.from("profiles").select("brokerage_id").eq("id", src.brokerId).maybeSingle();
      if (owner?.brokerage_id && owner.brokerage_id === v.brokerageId) {
        const { data: off } = await svc.from("social_connections").select(cols).eq("brokerage_id", v.brokerageId).order("connected_at", { ascending: true });
        ((off ?? []) as unknown as ConnectionLite[]).forEach((c) => { if (!rows.some((r) => r.id === c.id)) rows.push(c); });
      }
    }
  }
  const others = rows.filter((c) => c.broker_id !== v.userId && !c.brokerage_id).map((c) => c.broker_id);
  const names: Record<string, string> = {};
  if (others.length) {
    const { data: people } = await svc.from("profiles").select("id, first_name, last_name, display_email")
      .in("id", others.filter((x, i, a) => a.indexOf(x) === i));
    (people ?? []).forEach((p: { id: string; first_name: string | null; last_name: string | null; display_email: string | null }) => {
      names[p.id] = [p.first_name, p.last_name].filter(Boolean).join(" ") || p.display_email || "Broker";
    });
  }
  return rows.map((c) => {
    if (c.brokerage_id) return { ...c, scope: "office" as ChannelScope };
    if (c.broker_id === v.userId) return { ...c, scope: (v.isAdmin ? "yachtpics" : "mine") as ChannelScope };
    return { ...c, scope: "broker" as ChannelScope, ownerName: names[c.broker_id] ?? "Broker" };
  });
}

/**
 * Pages whose stored permission Meta has refused: the newest post on that
 * connection failed with a token error after the connection was last saved.
 * (social_connections has no needs-reconnect flag of its own; connecting the
 * Page again updates updated_at, which clears this.)
 */
async function metaReconnectIds(svc: SupabaseClient, conns: ConnectionLite[]): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  if (!conns.length) return out;
  const { data } = await svc
    .from("social_posts")
    .select("connection_id, status, error, updated_at")
    .in("connection_id", conns.map((c) => c.id))
    .order("updated_at", { ascending: false })
    .limit(200);
  const seen: Record<string, boolean> = {};
  ((data ?? []) as { connection_id: string; status: string; error: string | null; updated_at: string | null }[]).forEach((p) => {
    if (seen[p.connection_id]) return;
    if (p.status === "cancelled") return;
    seen[p.connection_id] = true;
    const conn = conns.filter((c) => c.id === p.connection_id)[0];
    const savedAt = Date.parse(conn?.updated_at ?? conn?.connected_at ?? "") || 0;
    if (p.status === "failed" && isMetaTokenProblem(p.error) && (Date.parse(p.updated_at ?? "") || 0) > savedAt) out[p.connection_id] = true;
  });
  return out;
}

export type YouTubePrefill = {
  title: string; description: string; listingHasLink: boolean; privateUntilAudit: boolean;
  /** Keywords (YouTube's tags). */
  tags: string[];
  /** For the thumbnail: the boat's visible photos, cover first (small signed links), and the one it starts on. */
  photos: { id: string; url: string }[];
  thumbnailPhotoId: string | null;
};

export type TargetsAnswer = {
  open: boolean;
  targets: PublishTarget[];
  youtube: YouTubePrefill | null;
  /** Facebook / Instagram scheduling is offered (Meta posting is open for this source). */
  canSchedule: boolean;
  /**
   * Google review account only: YouTube is the one place this can go, so the
   * dialog ticks it, calls the caption a description and starts on Unlisted.
   */
  youtubeOnly?: boolean;
  /** Brokers only: YouTube and nothing else, and whether this boat needs a plan for it. */
  broker?: { locked: boolean };
};

/**
 * The listing whose photos this viewer may use for a thumbnail, or null. The
 * listing was already checked for a listing's video or reel; a Reel Service reel
 * was checked as a reel, so its boat is checked here.
 */
async function thumbnailListing(v: PublishViewer, src: ResolvedSource): Promise<string | null> {
  if (!src.listingId || v.isAdmin || src.kind !== "reel_service_job") return src.listingId;
  const access = await assertListingAccess(v.svc, src.listingId, v.userId);
  if (access instanceof NextResponse || (v.review && access.brokerId !== v.userId)) return null;
  return src.listingId;
}

/**
 * "Where to publish" for one source. `wide` = a listing render that is 16:9
 * (the Film format, a Listing film): YouTube takes it, Facebook / Instagram don't.
 * `photos` = also the photos to pick a YouTube thumbnail from (the dialog).
 */
export async function listTargets(v: PublishViewer, src: ResolvedSource, opts: { wide?: boolean; photos?: boolean } = {}): Promise<TargetsAnswer> {
  const targets: PublishTarget[] = [];
  let youtube: YouTubePrefill | null = null;
  const broker = plainBroker(v) ? { locked: (await youtubeRuleForListing(v.svc, v.userId, src.listingId)).locked } : undefined;

  // YouTube
  if (v.types.youtube) {
    const href = youtubeConnectHref(v);
    const ready = await youtubeReadiness(v.svc);
    const reelNeedsMigration = src.kind !== "listing_video" && !(await youtubeUploadSourceReady(v.svc));
    if (!ready.configured) {
      targets.push({ type: "youtube", connectionId: "", label: "YouTube", scope: "yachtpics", needsReconnect: false, reason: YOUTUBE_NOT_SET_UP });
    } else if (!ready.ready) {
      targets.push({ type: "youtube", connectionId: "", label: "YouTube", scope: "yachtpics", needsReconnect: false, reason: "The database update for YouTube hasn't been applied yet." });
    } else if (reelNeedsMigration) {
      targets.push({ type: "youtube", connectionId: "", label: "YouTube", scope: "yachtpics", needsReconnect: false, reason: "Publishing reels to YouTube isn't set up yet." });
    } else {
      const list = await youtubeChannelsFor(v);
      if (list.problem) {
        targets.push({ type: "youtube", connectionId: "", label: "YouTube", scope: v.isAdmin ? "yachtpics" : "mine", needsReconnect: false, reason: list.problem });
      } else if (list.channels.length === 0) {
        targets.push({
          type: "youtube", connectionId: "", label: "YouTube", scope: v.isAdmin ? "yachtpics" : "mine", needsReconnect: false,
          reason: broker ? "No YouTube channel is connected yet. Connect yours in Profile, under Social accounts." : "No YouTube channel is connected yet.", connectHref: href,
        });
      } else {
        list.channels.forEach((c) => {
          const label = channelLabel(c);
          targets.push({
            type: "youtube", connectionId: c.id, label, scope: c.scope, needsReconnect: !!c.needs_reconnect,
            reason: c.needs_reconnect ? youtubeReconnectLine(v, label) : broker?.locked ? YOUTUBE_PLAN_LINE : undefined,
            connectHref: c.needs_reconnect ? href : undefined,
          });
        });
      }
      if (src.listingId) {
        const photosOf = opts.photos ? await thumbnailListing(v, src) : null;
        const [pre, choices] = await Promise.all([
          listingPrefill(v.svc, src.listingId, src.kind === "listing_video" ? src.id : null),
          photosOf ? thumbnailChoices(v.svc, photosOf) : { photos: [], defaultId: null },
        ]);
        if (pre) {
          youtube = {
            title: pre.title,
            description: src.kind === "listing_video" ? pre.description : "",
            listingHasLink: !!pre.youtubeUrl,
            privateUntilAudit: !YOUTUBE_APP_AUDITED,
            tags: pre.tags,
            photos: choices.photos,
            thumbnailPhotoId: choices.defaultId,
          };
        }
      }
    }
  }

  // Facebook / Instagram
  let canSchedule = false;
  if (src.kind === "listing_reel" && opts.wide) {
    if (v.types.facebook) {
      targets.push({ type: "facebook", connectionId: "", label: "Facebook Page", scope: v.isAdmin ? "yachtpics" : "mine", needsReconnect: false, reason: META_NEEDS_VERTICAL });
      targets.push({ type: "instagram", connectionId: "", label: "Instagram", scope: v.isAdmin ? "yachtpics" : "mine", needsReconnect: false, reason: META_NEEDS_VERTICAL });
    }
  } else if (src.kind !== "listing_video") {
    if (v.isAdmin && !metaConfigured()) {
      targets.push({ type: "facebook", connectionId: "", label: "Facebook Page", scope: "yachtpics", needsReconnect: false, reason: "Facebook isn't configured on the portal yet." });
    } else if (v.types.facebook) {
      const problem = socialSourceProblem(v, src);
      if (problem) {
        targets.push({ type: "facebook", connectionId: "", label: "Facebook Page", scope: "mine", needsReconnect: false, reason: problem });
      } else {
        const conns = await socialConnectionsFor(v, src);
        if (conns.length === 0) {
          targets.push({
            type: "facebook", connectionId: "", label: "Facebook Page", scope: v.isAdmin ? "yachtpics" : "mine", needsReconnect: false,
            reason: "No Facebook Page is connected yet.", connectHref: SOCIAL_CONNECT_HREF,
          });
        } else {
          // The Meta review account posts now only (publishSocial refuses a time).
          canSchedule = !v.review;
          const stale = await metaReconnectIds(v.svc, conns);
          conns.forEach((c) => {
            const page = c.page_name ?? "Facebook Page";
            const re = !!stale[c.id];
            const common = { pageId: c.page_id, preferred: c.broker_id === src.brokerId };
            targets.push({
              ...common, type: "facebook", connectionId: c.id, label: page, scope: c.scope, ownerName: c.ownerName, needsReconnect: re,
              reason: re ? metaReconnectLine(page) : undefined, connectHref: re ? SOCIAL_CONNECT_HREF : undefined,
            });
            if (c.ig_user_id) {
              const ig = c.ig_username ? `@${c.ig_username}` : `Instagram on ${page}`;
              targets.push({
                ...common, type: "instagram", connectionId: c.id, label: ig, scope: c.scope, ownerName: c.ownerName, needsReconnect: re,
                reason: re ? metaReconnectLine(page) : undefined, connectHref: re ? SOCIAL_CONNECT_HREF : undefined,
              });
            } else {
              targets.push({
                ...common, type: "instagram", connectionId: c.id, label: `Instagram on ${page}`, scope: c.scope, ownerName: c.ownerName, needsReconnect: false,
                reason: "No Instagram professional account is linked to this Page.", connectHref: SOCIAL_CONNECT_HREF,
              });
            }
          });
        }
      }
    }
  }

  return { open: v.panel, targets, youtube, canSchedule, youtubeOnly: v.review === "google" ? true : undefined, broker };
}

// ─── status ─────────────────────────────────────────────────────────────────

const UPLOAD_STATUS_COLUMNS = "id, channel_id, job_id, status, bytes_sent, bytes_total, youtube_url, error, started_by, created_at, updated_at, finished_at";
type UploadLite = Pick<UploadRow, "id" | "channel_id" | "job_id" | "status" | "bytes_sent" | "bytes_total" | "youtube_url" | "error" | "started_by" | "created_at" | "updated_at" | "finished_at">;

/**
 * A broker sees what went to their own or their office's channels, and what
 * they started themselves: never an upload YachtPics made to one of its own.
 */
async function brokersOwnUploads(v: PublishViewer, rows: UploadLite[]): Promise<UploadLite[]> {
  if (!rows.length) return rows;
  const mine = (await youtubeChannelsFor(v)).channels.map((c) => c.id);
  return rows.filter((u) => u.started_by === v.userId || (!!u.channel_id && mine.indexOf(u.channel_id) >= 0));
}

/** youtube_uploads for a source (newest first). Reels need the migration; before it there are none. */
async function uploadsForSource(v: PublishViewer, src: ResolvedSource): Promise<UploadLite[]> {
  const svc = v.svc;
  if (!(await youtubeReadiness(svc)).ready) return [];
  let q = svc.from("youtube_uploads").select(UPLOAD_STATUS_COLUMNS).order("created_at", { ascending: false }).limit(30);
  if (src.kind === "listing_video") q = q.eq("video_id", src.id);
  else if (await youtubeUploadSourceReady(svc)) q = q.eq("source_kind", src.kind).eq("source_id", src.id);
  else return [];
  // A review account sees only the uploads it started itself (an admin could
  // have sent the same sample reel to a YachtPics channel).
  if (v.review) q = q.eq("started_by", v.userId);
  const { data, error } = await q;
  if (error) return [];
  const all = (data ?? []) as unknown as UploadLite[];
  const rows = plainBroker(v) ? await brokersOwnUploads(v, all) : all;
  await settleStalledUploads(svc, rows);
  return rows;
}

/** What to say about the thumbnail of finished uploads, by job id. Only for uploads this viewer already sees. */
async function thumbnailNotes(svc: SupabaseClient, ups: UploadLite[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ids = ups.filter((u) => u.status === "done" && !!u.job_id).map((u) => u.job_id as string);
  if (!ids.length) return out;
  const { data } = await svc.from("jobs").select("id, cursor").in("id", ids);
  ((data ?? []) as { id: string; cursor: unknown }[]).forEach((j) => {
    const note = thumbnailNote(thumbnailState(j.cursor));
    if (note) out[j.id] = note;
  });
  return out;
}

function pctOf(u: UploadLite): number {
  const total = Number(u.bytes_total) || 0;
  return total ? Math.max(0, Math.min(100, Math.floor(((Number(u.bytes_sent) || 0) / total) * 100))) : 0;
}

/**
 * One list across social_posts and youtube_uploads: each channel's newest
 * outcome for this source (cancelled ones skipped). While an Instagram reel
 * is still processing, a short check moves it on (as the old dialog's
 * "check" call did), so polling this is enough.
 */
export async function sourceStatus(v: PublishViewer, src: ResolvedSource, opts: { advance?: boolean } = {}): Promise<PublishStatus[]> {
  const svc = v.svc;
  const out: PublishStatus[] = [];
  const key = (t: ChannelType, id: string) => `${t}:${id}`;
  const seen: Record<string, boolean> = {};

  // YouTube
  if (v.types.youtube) {
    const ups = await uploadsForSource(v, src);
    const notes = await thumbnailNotes(svc, ups);
    const chIds = ups.map((u) => u.channel_id).filter((x): x is string => !!x).filter((x, i, a) => a.indexOf(x) === i);
    const chans: Record<string, ChannelRowLite> = {};
    if (chIds.length) {
      let cq = svc.from("youtube_channels").select("id, title, handle, needs_reconnect").in("id", chIds);
      if (v.review) cq = cq.eq("owner_id", v.userId);
      const { data } = await cq;
      ((data ?? []) as ChannelRowLite[]).forEach((c) => { chans[c.id] = c; });
    }
    ups.forEach((u) => {
      if (u.status === "cancelled") return;
      const id = u.channel_id ?? "";
      const k = key("youtube", id);
      if (seen[k]) return;
      seen[k] = true;
      const ch = chans[id];
      const label = ch ? channelLabel(ch) : "YouTube channel";
      const at = u.finished_at ?? u.updated_at ?? u.created_at;
      let state: PublishState;
      let detail: string | null = null;
      if (u.status === "queued") { state = "queued"; detail = "Getting ready to upload."; }
      else if (u.status === "uploading") { state = "posting"; detail = `Uploading: ${pctOf(u)}%`; }
      else if (u.status === "processing") { state = "processing"; detail = "YouTube is processing it."; }
      else if (u.status === "done") { state = "posted"; }
      else {
        const reconnect = !!ch?.needs_reconnect || /connected again|isn't connected any more|disconnected/i.test(u.error ?? "");
        state = reconnect ? "needs_reconnect" : "failed";
        detail = reconnect ? youtubeReconnectLine(v, label) : (u.error ?? "Something went wrong.");
      }
      out.push({
        type: "youtube", connectionId: id, label, state, detail, link: state === "posted" ? u.youtube_url : null, at,
        note: state === "posted" && u.job_id ? notes[u.job_id] : undefined,
        pct: state === "posting" ? pctOf(u) : undefined,
        connectHref: state === "needs_reconnect" ? youtubeConnectHref(v) : undefined,
      });
    });
  }

  // Facebook / Instagram
  if (v.types.facebook && src.kind !== "listing_video") {
    let q = svc.from("social_posts").select(POST_COLUMNS).eq("source_kind", src.kind).eq("source_id", src.id)
      .order("created_at", { ascending: false }).limit(30);
    if (!v.isAdmin) q = q.eq("broker_id", v.userId);
    const { data } = await q;
    let posts = (data ?? []) as SocialPostRow[];
    if (opts.advance) {
      // Move on Instagram reels still processing (at most two, a few seconds each).
      const waiting = posts.filter((p) => p.status === "posting").slice(0, 2);
      for (let i = 0; i < waiting.length; i++) {
        const row = await advancePost(svc, waiting[i], Date.now() + 4_000).catch(() => null);
        if (row) posts = posts.map((p) => (p.id === row.id ? row : p));
      }
    }
    const connIds = posts.map((p) => p.connection_id).filter((x): x is string => !!x).filter((x, i, a) => a.indexOf(x) === i);
    const pages: Record<string, { page_name: string | null; ig_username: string | null }> = {};
    if (connIds.length) {
      const { data: cs } = await svc.from("social_connections").select("id, page_name, ig_username").in("id", connIds);
      (cs ?? []).forEach((c: { id: string; page_name: string | null; ig_username: string | null }) => { pages[c.id] = c; });
    }
    posts.forEach((p) => {
      if (p.status === "cancelled") return;
      const id = p.connection_id ?? p.page_id;
      const k = key(p.platform, id);
      if (seen[k]) return;
      seen[k] = true;
      const pg = p.connection_id ? pages[p.connection_id] : undefined;
      const pageName = pg?.page_name ?? "Facebook Page";
      const label = p.platform === "instagram" ? (pg?.ig_username ? `@${pg.ig_username}` : `Instagram on ${pageName}`) : pageName;
      let state: PublishState;
      let detail: string | null = null;
      if (p.status === "scheduled") {
        state = "queued";
        detail = p.scheduled_for ? `Scheduled for ${new Date(p.scheduled_for).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET.` : "Scheduled.";
      } else if (p.status === "posting") {
        state = p.platform === "instagram" && p.external_id ? "processing" : "posting";
        detail = state === "processing" ? "Instagram is processing the video." : null;
      } else if (p.status === "posted") {
        state = "posted";
      } else {
        const reconnect = isMetaTokenProblem(p.error) || /connection was removed/i.test(p.error ?? "");
        state = reconnect ? "needs_reconnect" : "failed";
        detail = reconnect ? metaReconnectLine(pageName) : (p.error ?? "Something went wrong.");
      }
      out.push({
        type: p.platform, connectionId: id, label, state, detail, link: state === "posted" ? p.permalink : null,
        at: p.posted_at ?? p.updated_at ?? p.created_at,
        scheduledFor: p.status === "scheduled" ? p.scheduled_for ?? undefined : undefined,
        postId: p.id,
        connectHref: state === "needs_reconnect" ? SOCIAL_CONNECT_HREF : undefined,
      });
    });
  }

  const order: ChannelType[] = ["youtube", "facebook", "instagram"];
  return out.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}

// ─── publish ────────────────────────────────────────────────────────────────

export type PublishTargetInput = { type: ChannelType; connectionId: string; caption?: string };

export type PublishBody = {
  source: SourceRef;
  caption: string;
  targets: PublishTargetInput[];
  youtube?: {
    title?: string; privacy?: string; setListingLink?: boolean;
    /** Keywords, as the browser sent them: cleaned in publishToYouTube. */
    tags?: unknown;
    /** A photo of this listing for the thumbnail; null / absent = YouTube chooses. */
    thumbnailPhotoId?: string | null;
  };
  /** listing_reel: the uploaded file and its checks (same fields /api/social/publish takes). */
  reel?: { videoPath?: string; coverPath?: string; durationSec?: number; width?: number; height?: number; creditBrokerId?: string | null };
  /** Facebook / Instagram only (ISO time). */
  scheduledFor?: string | null;
};

/** `note`: it went, with something to know (the thumbnail photo couldn't be used). */
export type TargetResult = { type: ChannelType; connectionId: string; ok: boolean; error?: string; note?: string };

/**
 * Most posts (meta) / uploads (google) a review account may start in 24 hours.
 * YouTube's is lower: every upload comes out of the whole Portal's daily
 * allowance (docs/youtube-setup.md).
 */
export const REVIEW_DAILY_LIMIT: Record<ReviewKind, number> = { meta: 20, google: 10 };

const ALREADY_SOCIAL = "This is already on its way there. Wait for it to finish, or cancel the scheduled post first.";
const ALREADY_YOUTUBE = "This video is already on its way to that YouTube channel. Wait for that upload to finish.";

function captionFor(body: PublishBody, t: PublishTargetInput): string {
  return (typeof t.caption === "string" ? t.caption : body.caption).trim();
}

/** Check the whole request; null when fine. */
export function publishBodyProblem(body: PublishBody): string | null {
  if (!Array.isArray(body.targets) || body.targets.length === 0) return "Tick at least one place to publish.";
  if (body.targets.length > 20) return "Too many places at once.";
  const main = (body.caption ?? "").trim();
  if (main.length > YOUTUBE_DESCRIPTION_MAX) return `The caption is too long (${YOUTUBE_DESCRIPTION_MAX} characters at most).`;
  for (let i = 0; i < body.targets.length; i++) {
    const t = body.targets[i];
    const c = captionFor(body, t);
    if (t.type !== "youtube" && c.length > MAX_CAPTION) return `The ${CHANNEL_LABEL[t.type]} caption is too long (Instagram allows ${MAX_CAPTION} characters).`;
    if (t.type === "youtube" && c.length > YOUTUBE_DESCRIPTION_MAX) return `The YouTube description is too long (${YOUTUBE_DESCRIPTION_MAX} characters at most).`;
  }
  if (body.scheduledFor && body.targets.some((t) => t.type === "youtube")) return "YouTube uploads go up now; scheduling is for Facebook and Instagram. Untick YouTube or choose Post now.";
  return null;
}

/** Fan out. Each target's result is independent. */
export type RequestLike = { nextUrl?: { origin: string }; url?: string };

export async function publish(req: RequestLike, v: PublishViewer, src: ResolvedSource, body: PublishBody): Promise<TargetResult[]> {
  if (v.review && body.scheduledFor) {
    return body.targets.map((t) => ({ type: t.type, connectionId: t.connectionId, ok: false, error: "Scheduling is switched off on this account. Choose Post now." }));
  }
  // A review account: a daily cap, so a leaked password can't turn it into a
  // posting machine (a review needs a handful of posts).
  if (v.review) {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = v.review === "google"
      ? await v.svc.from("youtube_uploads").select("id", { count: "exact", head: true }).eq("started_by", v.userId).gte("created_at", since)
      : await v.svc.from("social_posts").select("id", { count: "exact", head: true }).eq("broker_id", v.userId).gte("created_at", since);
    if ((count ?? 0) >= REVIEW_DAILY_LIMIT[v.review]) {
      return body.targets.map((t) => ({ type: t.type, connectionId: t.connectionId, ok: false, error: "This account has posted enough for today. Try again tomorrow." }));
    }
  }
  const avail = await listTargets(v, src, { wide: Number(body.reel?.width) > Number(body.reel?.height) });
  const usable = (t: PublishTargetInput) =>
    avail.targets.some((a) => a.type === t.type && a.connectionId === t.connectionId && !!a.connectionId && !a.reason);

  const results: TargetResult[] = [];
  const social: PublishTargetInput[] = [];
  const yt: PublishTargetInput[] = [];
  body.targets.forEach((t) => {
    if (!usable(t)) {
      const a = avail.targets.filter((x) => x.type === t.type && x.connectionId === t.connectionId)[0];
      results.push({ type: t.type, connectionId: t.connectionId, ok: false, error: a?.reason ?? "That channel isn't available here." });
    } else if (t.type === "youtube") yt.push(t);
    else social.push(t);
  });

  const jobs: Promise<TargetResult[]>[] = [];
  // Facebook / Instagram: one publishSocial() call per Page, both platforms together.
  const byConn: Record<string, PublishTargetInput[]> = {};
  social.forEach((t) => { (byConn[t.connectionId] = byConn[t.connectionId] || []).push(t); });
  Object.keys(byConn).forEach((connId) => jobs.push(publishToPage(v, src, body, connId, byConn[connId])));
  yt.forEach((t) => jobs.push(publishToYouTube(req, v, src, body, t).then((r) => [r])));

  const all = await Promise.all(jobs);
  all.forEach((list) => list.forEach((r) => results.push(r)));
  return results;
}

async function publishToPage(v: PublishViewer, src: ResolvedSource, body: PublishBody, connId: string, ts: PublishTargetInput[]): Promise<TargetResult[]> {
  const fail = (error: string) => ts.map((t) => ({ type: t.type, connectionId: connId, ok: false, error }));
  if (!metaConfigured()) return fail("Facebook isn't configured on the portal yet.");
  const platforms = ts.map((t) => t.type as SocialPlatform);

  // Refuse a second post of the same source to the same Page while one is on its way.
  let dupQ = v.svc.from("social_posts").select("id, platform").eq("source_kind", src.kind).eq("source_id", src.id)
    .eq("connection_id", connId).in("status", ["scheduled", "posting"]).in("platform", platforms);
  if (src.kind === "listing_reel" && body.reel?.videoPath) dupQ = dupQ.eq("video_path", body.reel.videoPath);
  const { data: dup } = await dupQ;
  const busy = ((dup ?? []) as { platform: string }[]).map((d) => d.platform);
  const out: TargetResult[] = [];
  const go = ts.filter((t) => {
    if (busy.indexOf(t.type) >= 0) { out.push({ type: t.type, connectionId: connId, ok: false, error: ALREADY_SOCIAL }); return false; }
    return true;
  });
  if (!go.length) return out;

  const captions: Partial<Record<SocialPlatform, string>> = {};
  go.forEach((t) => { captions[t.type as SocialPlatform] = captionFor(body, t); });
  const reqBody: Record<string, unknown> = src.kind === "listing_reel"
    ? {
        sourceKind: "listing_reel", listingId: src.id, videoPath: body.reel?.videoPath ?? "", coverPath: body.reel?.coverPath ?? "",
        durationSec: body.reel?.durationSec, width: body.reel?.width, height: body.reel?.height, creditBrokerId: body.reel?.creditBrokerId ?? null,
      }
    : { jobId: src.id };
  const r = await publishSocial(v.social, {
    ...reqBody, connectionId: connId, platforms: go.map((t) => t.type), caption: (body.caption ?? "").trim(), captions,
    scheduledFor: body.scheduledFor ?? undefined,
  }, { inlineBudgetMs: 40_000 });
  if (r.status !== 200 || !r.body.posts) {
    go.forEach((t) => out.push({ type: t.type, connectionId: connId, ok: false, error: r.body.error ?? "Couldn't post." }));
    return out;
  }
  go.forEach((t) => {
    const p = (r.body.posts ?? []).filter((x) => x.platform === t.type)[0];
    out.push(p && p.status !== "failed"
      ? { type: t.type, connectionId: connId, ok: true }
      : { type: t.type, connectionId: connId, ok: false, error: p?.error ?? "Couldn't post." });
  });
  return out;
}

async function publishToYouTube(req: RequestLike, v: PublishViewer, src: ResolvedSource, body: PublishBody, t: PublishTargetInput): Promise<TargetResult> {
  const fail = (error: string): TargetResult => ({ type: "youtube", connectionId: t.connectionId, ok: false, error });
  const svc = v.svc;
  if (!youtubeConfigured()) return fail(YOUTUBE_NOT_SET_UP);
  const sourceCols = await youtubeUploadSourceReady(svc);
  if (src.kind !== "listing_video" && !sourceCols) return fail("Publishing reels to YouTube isn't set up yet.");

  const pre = src.listingId ? await listingPrefill(svc, src.listingId) : null;
  const title = sanitizeTitle(body.youtube?.title) || pre?.title || "Listing video";
  const description = sanitizeDescription(captionFor(body, t));
  const privacy: YouTubePrivacy = isYouTubePrivacy(body.youtube?.privacy) ? body.youtube!.privacy as YouTubePrivacy : v.review ? "unlisted" : "public";

  // Keywords and the thumbnail go in the job's params (src/lib/youtube/thumbnail.ts). A photo that can't be used never stops the upload.
  const wanted = body.youtube?.thumbnailPhotoId || null;
  const photoOk = !!wanted && (await canUseForThumbnail(svc, await thumbnailListing(v, src), wanted));
  const extras = { tags: sanitizeTags(body.youtube?.tags), thumbnailPhotoId: photoOk ? wanted : null };

  // The file. listing_video: the videos row (as Upload to YouTube does).
  // Reels: copied onto the row so the job never depends on the source again.
  let videoPath: string | null = null;
  let storageHost: string | null = null;
  if (src.kind === "reel_service_job") {
    if (!src.videoPath) return fail("That reel has no video file.");
    if (src.jobStatus !== "ready" && src.jobStatus !== "delivered") return fail("That reel isn't finished yet.");
    if (src.storageHost && src.storageHost !== "r2") return fail(`Reels stored on "${src.storageHost}" can't be sent yet.`);
    videoPath = src.videoPath;
    storageHost = "r2";
  } else if (src.kind === "listing_reel") {
    const p = body.reel?.videoPath ?? "";
    // Only a file the upload route put under this listing's social-uploads/ folder (same rule as Facebook / Instagram).
    if (!p.startsWith(`${SOCIAL_UPLOAD_PREFIX}${src.id}/`) || p.indexOf("..") >= 0 || !/\.mp4$/.test(p)) return fail("That file doesn't belong to this listing.");
    if (!r2VideoConfigured()) return fail("Video storage isn't configured.");
    if (!(await r2VideoSize(p))) return fail("The reel didn't finish uploading. Try again.");
    videoPath = p;
    storageHost = "r2";
  }

  let chQ = svc.from("youtube_channels").select("id, title, handle, needs_reconnect").eq("id", t.connectionId);
  if (v.review) chQ = chQ.eq("owner_id", v.userId);
  const [{ data: channel, error: chErr }, active] = await Promise.all([
    chQ.maybeSingle(),
    activeUploadFor(svc, src, t.connectionId, videoPath, sourceCols),
  ]);
  if (chErr) return fail(isMissingYouTubeSchema(chErr) ? YOUTUBE_NOT_SET_UP : chErr.message);
  if (!channel) return fail("That YouTube channel isn't connected any more.");
  if (channel.needs_reconnect) return fail(youtubeReconnectLine(v, channelLabel(channel as ChannelRowLite)));
  if (active) return fail(ALREADY_YOUTUBE);

  const setLink = src.kind === "listing_video" && body.youtube?.setListingLink === true;
  const row: Record<string, unknown> = {
    listing_id: src.listingId,
    video_id: src.kind === "listing_video" ? src.id : null,
    channel_id: t.connectionId,
    title,
    description,
    privacy,
    set_listing_link: setLink,
    replace_listing_link: setLink && !!pre?.youtubeUrl,
    status: "queued",
    started_by: v.userId,
  };
  // The new columns only once the migration is in; a listing video before it
  // is inserted exactly as Upload to YouTube inserts it.
  if (sourceCols) {
    row.broker_id = src.brokerId;
    row.source_kind = src.kind;
    row.source_id = src.kind === "listing_video" ? null : src.id;
    row.video_path = videoPath;
    row.storage_host = storageHost;
  }
  const { data: inserted, error: insErr } = await svc.from("youtube_uploads").insert(row).select("id").single();
  if (insErr || !inserted) {
    if (insErr?.code === "23505") return fail(ALREADY_YOUTUBE);
    return fail(insErr?.message ?? "Couldn't start the upload.");
  }
  const uploadId = inserted.id as string;
  const q = await enqueueJob("youtube_upload", uploadJobParams(uploadId, extras), v.userId, svc);
  if (q.error !== undefined) {
    const now = new Date().toISOString();
    await svc.from("youtube_uploads").update({ status: "failed", error: q.error, finished_at: now, updated_at: now }).eq("id", uploadId);
    return fail(q.notReady ? "Background jobs aren't set up, so the upload can't run." : q.error);
  }
  await svc.from("youtube_uploads").update({ job_id: q.job.id, updated_at: new Date().toISOString() }).eq("id", uploadId);
  kickWorker(jobsBaseUrl(req));
  return { type: "youtube", connectionId: t.connectionId, ok: true, note: wanted && !photoOk ? THUMBNAIL_PHOTO_GONE : undefined };
}

async function activeUploadFor(svc: SupabaseClient, src: ResolvedSource, channelId: string, videoPath: string | null, sourceCols: boolean): Promise<boolean> {
  let q = svc.from("youtube_uploads").select("id").in("status", ["queued", "uploading", "processing"]).limit(1);
  // A listing video: one active upload per video, whatever the channel — the
  // same rule (and unique index) as Upload to YouTube.
  if (src.kind === "listing_video") q = q.eq("video_id", src.id);
  else if (sourceCols) {
    q = q.eq("channel_id", channelId).eq("source_kind", src.kind).eq("source_id", src.id);
    if (videoPath) q = q.eq("video_path", videoPath);
  } else return false;
  const { data } = await q;
  return ((data ?? []) as unknown[]).length > 0;
}


// ─── brokers' own YouTube channels (/api/youtube/*) ─────────────────────────

export const YOUTUBE_NOT_OPEN = "Connecting a YouTube channel here isn't open yet.";

export type BrokerYouTubeGate =
  | { ok: true; v: PublishViewer }
  | { ok: false; status: number; code: "signin" | "demo" | "not_open" | "admin" | "not_set_up" | "migration"; error: string; response?: NextResponse };

/**
 * Who may connect a YouTube channel of their OWN (owner_id = them): a signed-in
 * broker, never a demo account (demoGuard right after getUser), only when
 * publishViewer opens YouTube to them (./release.ts; no plan needed), with Google set
 * up and migration 20261201 applied. Admins connect the YachtPics house
 * channels in Admin → YouTube instead, so they are sent there.
 *
 * `allowReview: ["google"]` (ONLY on the /api/youtube/* routes in
 * GOOGLE_REVIEW_ALLOW, src/lib/demo.ts) also lets the Google review account
 * in, as a plain broker of its own rows, one channel at a time.
 */
export async function brokerYouTubeGate(opts: { allowReview?: readonly ReviewKind[] } = {}): Promise<BrokerYouTubeGate> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401, code: "signin", error: "Not signed in" };
  const blocked = demoGuard(user, { allowReview: opts.allowReview });
  if (blocked) return { ok: false, status: 403, code: "demo", error: "The demo is read-only.", response: blocked };
  const v = await publishViewer({ allowReview: opts.allowReview });
  if (!v) return { ok: false, status: 401, code: "signin", error: "Not signed in" };
  if (v.isAdmin) return { ok: false, status: 403, code: "admin", error: "Connect YachtPics channels in Admin → YouTube." };
  if (!v.types.youtube) return { ok: false, status: 403, code: "not_open", error: YOUTUBE_NOT_OPEN };
  if (!youtubeConfigured()) return { ok: false, status: 409, code: "not_set_up", error: YOUTUBE_NOT_SET_UP };
  const ready = await youtubeReadiness(v.svc);
  if (!ready.ready || !(await youtubeChannelScopeReady(v.svc))) return { ok: false, status: 409, code: "migration", error: PUBLISH_NOT_SET_UP };
  return { ok: true, v };
}

/**
 * A review account connects ONE channel at a time. Its connected channel that
 * isn't `channelId` (YouTube's id), if any; without `channelId`, any channel
 * that still works. null for everyone else.
 */
export async function otherReviewChannel(v: PublishViewer, channelId?: string): Promise<{ id: string } | null> {
  if (!v.review) return null;
  let q = v.svc.from("youtube_channels").select("id").eq("owner_id", v.userId).limit(1);
  q = channelId ? q.neq("channel_id", channelId) : q.eq("needs_reconnect", false);
  const { data } = await q.maybeSingle();
  return (data as { id: string } | null) ?? null;
}
