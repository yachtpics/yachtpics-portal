/**
 * The Publish panel (Dec 1, 2026) — one dialog that sends a reel or a listing
 * video to YouTube, a Facebook Page and/or Instagram, with one caption and a
 * status per channel. The one place for its switches. Safe to import from
 * client components (no secrets, no server-only imports).
 *
 * Who has it:
 *   admins   everything, always.
 *   brokers  YouTube only, for a listing's videos and a listing film, from the
 *            moment set in ./release.ts (YOUTUBE_BROKERS_OPEN_AT): every broker
 *            for the first days, then boats with a plan. They publish to their
 *            own channel or their office's, never a YachtPics one.
 *   Facebook / Instagram for brokers stays behind SOCIAL_PUBLISHING_FOR_BROKERS
 *   (src/lib/meta/config.ts), whatever is set here.
 *
 * PUBLISH_FOR_BROKERS is NOT the switch that opens YouTube. It is the rest of
 * the panel: reels (the reel maker's and the Reel Service's). Before it flips to
 * true, ALL of these must be true:
 *   1. Publish is offered to brokers in ReelMaker.tsx and ReelList.tsx (both
 *      show it to admins / the review accounts only).
 *   2. Meta App Review has passed and SOCIAL_PUBLISHING_FOR_BROKERS is true
 *      (docs/meta-setup.md), or reels open with YouTube only, on purpose.
 *   3. The broker Help page AND the PDF guide are updated in the same change
 *      (CLAUDE.md, Help page rule).
 *
 * YouTube itself needs: the Google sign-in screen verified (approved Jan 1,
 * 2027), https://portal.yachtpics.com/api/youtube/callback registered in Google
 * Cloud, and supabase/migrations/20261201_publish_panel.sql applied.
 *
 * The read-only demo and the filming account never get the panel, never
 * connect an account and never publish (publishViewer in ./server.ts).
 */

/** Reels in the panel for brokers (see above). YouTube for videos and films opens in ./release.ts. */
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
  /** YouTube, once it's up: the thumbnail wasn't set, and what to do. Absent when there is nothing to say. */
  note?: string;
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
