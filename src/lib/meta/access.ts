import { SOCIAL_PUBLISHING_FOR_BROKERS } from "./config";

/**
 * socialViewer's decision, pure (scripts/meta_review_check.ts tests it).
 * The read-only demo never gets social posting (layer 3 — src/lib/demo.ts),
 * except the Meta review account on an opted-in route — and only while its
 * profile is a plain broker (a Meta review login must never be an admin).
 */
export function socialAccess(a: {
  metaConfigured: boolean; demo: boolean; metaReviewUser: boolean; role: string | null; allowMetaReview: boolean;
}): { isAdmin: boolean; metaReview: boolean; allowed: boolean } {
  const isAdmin = a.role === "admin";
  const isBroker = a.role === "broker" || !a.role;
  const metaReview = a.allowMetaReview && a.demo && a.metaReviewUser && a.role === "broker";
  const allowed = a.metaConfigured && (a.demo ? metaReview : (isAdmin || (SOCIAL_PUBLISHING_FOR_BROKERS && isBroker)));
  return { isAdmin, metaReview, allowed };
}
