/**
 * The Publish panel (Dec 1, 2026) — one dialog that sends a reel or a listing
 * video to YouTube, a Facebook Page and/or Instagram, with one caption and a
 * status per channel. The one place for its switches. Safe to import from
 * client components (no secrets, no server-only imports).
 *
 * Phase 1: ADMINS ONLY (Charlie tests it). Everything a broker would see stays
 * behind PUBLISH_FOR_BROKERS = false, and Facebook / Instagram for brokers
 * stays behind SOCIAL_PUBLISHING_FOR_BROKERS (src/lib/meta/config.ts).
 *
 * Before PUBLISH_FOR_BROKERS flips to true, ALL of these must be true:
 *   1. The Google sign-in screen is verified and published (otherwise only
 *      listed test users can connect and their connections expire every 7
 *      days). The YouTube API audit is NOT needed for this: since Nov 2, 2026
 *      YouTube no longer locks unaudited uploads to Private; the audit is only
 *      for a bigger daily upload allowance. docs/youtube-setup.md, "What
 *      brokers DO need".
 *   2. Meta App Review has passed and SOCIAL_PUBLISHING_FOR_BROKERS is true
 *      (src/lib/meta/config.ts, docs/meta-setup.md) — or the panel opens for
 *      brokers with YouTube only, on purpose.
 *   3. The broker Help page AND the PDF guide are updated in the same change
 *      (CLAUDE.md, Help page rule): the Publish panel, connecting a YouTube
 *      channel, office channels, the Instagram professional-account how-to,
 *      and Share from my phone for personal profiles.
 *   4. The broker YouTube redirect URI is added in Google Cloud (Clients →
 *      the Portal's OAuth client → Authorized redirect URIs):
 *        https://portal.yachtpics.com/api/youtube/callback
 *   5. Migration supabase/migrations/20261201_publish_panel.sql is applied.
 *
 * The read-only demo and the filming account never get the panel, never
 * connect an account and never publish (publishViewer in ./server.ts).
 */

/** The panel + YouTube for brokers. false = admins only. */
export const PUBLISH_FOR_BROKERS = false;

export const PUBLISH_MIGRATION_FILE = "supabase/migrations/20261201_publish_panel.sql";

/** One sentence for anything that needs the migration above. */
export const PUBLISH_NOT_SET_UP = "Publishing from here isn't set up yet.";

/** What can be published. */
export const PUBLISH_SOURCE_KINDS = ["listing_video", "reel_service_job", "listing_reel"] as const;
export type PublishSourceKind = (typeof PUBLISH_SOURCE_KINDS)[number];
export function isPublishSourceKind(x: unknown): x is PublishSourceKind {
  return typeof x === "string" && (PUBLISH_SOURCE_KINDS as readonly string[]).indexOf(x) >= 0;
}

export const CHANNEL_TYPES = ["youtube", "facebook", "instagram"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];
export function isChannelType(x: unknown): x is ChannelType {
  return typeof x === "string" && (CHANNEL_TYPES as readonly string[]).indexOf(x) >= 0;
}

export const CHANNEL_LABEL: Record<ChannelType, string> = {
  youtube: "YouTube",
  facebook: "Facebook Page",
  instagram: "Instagram",
};

/**
 * Whose account a channel is, as the panel shows it:
 *   mine      — the viewer's own
 *   office    — the viewer's brokerage's
 *   yachtpics — a YachtPics house account (admins)
 *   broker    — a broker's own account an admin may post to (today's admin
 *               Facebook / Instagram flow already allows it; ownerName says whose)
 */
export type ChannelScope = "mine" | "office" | "yachtpics" | "broker";

/** One row of "Where to publish". connectionId is never a token. */
export type PublishTarget = {
  type: ChannelType;
  /** youtube_channels.id or social_connections.id; "" for a row that only explains why a type is unavailable. */
  connectionId: string;
  label: string;
  scope: ChannelScope;
  ownerName?: string;
  needsReconnect: boolean;
  /** Set when this row can't be ticked: one plain sentence. */
  reason?: string;
  /** Where to connect (or connect again). */
  connectHref?: string;
  /** Facebook / Instagram: the Page's public id, for its picture. */
  pageId?: string;
  /** Ticked first: the Page that belongs to the reel's own broker. */
  preferred?: boolean;
};

export type PublishState = "queued" | "posting" | "processing" | "posted" | "failed" | "needs_reconnect";

/** One channel's latest outcome for a source. Never a token or an upload session URL. */
export type PublishStatus = {
  type: ChannelType;
  connectionId: string;
  label: string;
  state: PublishState;
  /** The why, in a sentence a broker can act on. */
  detail: string | null;
  link: string | null;
  at: string;
  /** Upload progress 0–100 while YouTube is receiving the file. */
  pct?: number;
  /** A Facebook / Instagram post waiting for its scheduled time (state "queued"; nothing to poll for). */
  scheduledFor?: string;
  /** Facebook / Instagram: the social_posts id, so a scheduled post can be cancelled (POST /api/social/posts). */
  postId?: string;
  connectHref?: string;
};

/** Is anything still moving that is worth polling for? (A scheduled post isn't.) */
export function anyInFlight(list: PublishStatus[]): boolean {
  return list.some((s) => (s.state === "queued" && !s.scheduledFor) || s.state === "posting" || s.state === "processing");
}

/** Longest caption accepted (Instagram's limit; YouTube's description limit is higher). */
export const PUBLISH_CAPTION_MAX = 2200;

/** Why a wide (16:9) render can't go to Facebook / Instagram from the panel. */
export const META_NEEDS_VERTICAL = "Facebook and Instagram reels must be vertical.";

/** The quiet line next to Share from my phone. */
export const PERSONAL_PROFILE_LINE = "Posting to a personal Facebook or Instagram? Use Share from my phone.";
