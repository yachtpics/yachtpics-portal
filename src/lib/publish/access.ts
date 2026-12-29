import type { ReviewKind } from "@/lib/demo";
import { PUBLISH_FOR_BROKERS, type ChannelType } from "./config";

/**
 * publishViewer's decision, pure (scripts/meta_review_check.ts tests it).
 * A review account gets the panel with its own channel type(s) and nothing
 * else: "meta" Facebook / Instagram, "google" YouTube.
 */
export function publishAccess(a: { isAdmin: boolean; isBroker: boolean; demo: boolean; review: ReviewKind | null; socialAllowed: boolean }): {
  panel: boolean; types: Record<ChannelType, boolean>;
} {
  const panel = (!!a.review && a.demo) || (!a.demo && (a.isAdmin || (PUBLISH_FOR_BROKERS && a.isBroker)));
  const youtube = panel && (a.review ? a.review === "google" : a.isAdmin || PUBLISH_FOR_BROKERS);
  const meta = panel && a.socialAllowed && a.review !== "google";
  return { panel, types: { youtube, facebook: meta, instagram: meta } };
}
