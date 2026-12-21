import { PUBLISH_FOR_BROKERS, type ChannelType } from "./config";

/** publishViewer's decision, pure (scripts/meta_review_check.ts tests it). */
export function publishAccess(a: { isAdmin: boolean; isBroker: boolean; demo: boolean; metaReview: boolean; socialAllowed: boolean }): {
  panel: boolean; types: Record<ChannelType, boolean>;
} {
  const panel = (a.metaReview && a.demo) || (!a.demo && (a.isAdmin || (PUBLISH_FOR_BROKERS && a.isBroker)));
  const youtube = panel && !a.metaReview && (a.isAdmin || PUBLISH_FOR_BROKERS);
  const meta = panel && a.socialAllowed;
  return { panel, types: { youtube, facebook: meta, instagram: meta } };
}
