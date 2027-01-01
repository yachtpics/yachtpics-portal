import type { ReviewKind } from "@/lib/demo";
import { PUBLISH_FOR_BROKERS, type ChannelType } from "./config";

/**
 * publishViewer's decision, pure (scripts/meta_review_check.ts and
 * scripts/youtube_brokers_check.ts test it).
 * A review account gets the panel with its own channel type(s) and nothing
 * else: "meta" Facebook / Instagram, "google" YouTube. `youtubeOpen` is
 * youtubeBrokersOpen() for this person (./release.ts) and matters for real
 * brokers only; left out, it is closed.
 */
export function publishAccess(a: { isAdmin: boolean; isBroker: boolean; demo: boolean; review: ReviewKind | null; socialAllowed: boolean; youtubeOpen?: boolean }): {
  panel: boolean; types: Record<ChannelType, boolean>;
} {
  const broker = a.isBroker && (PUBLISH_FOR_BROKERS || a.youtubeOpen === true);
  const panel = (!!a.review && a.demo) || (!a.demo && (a.isAdmin || broker));
  const youtube = panel && (a.review ? a.review === "google" : a.isAdmin || broker);
  const meta = panel && a.socialAllowed && a.review !== "google";
  return { panel, types: { youtube, facebook: meta, instagram: meta } };
}
