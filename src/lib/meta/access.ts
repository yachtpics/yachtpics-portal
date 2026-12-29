import type { ReviewKind } from "@/lib/demo";
import { SOCIAL_PUBLISHING_FOR_BROKERS } from "./config";

/**
 * socialViewer's decision, pure (scripts/meta_review_check.ts tests it).
 * The read-only demo never gets social posting (layer 3 — src/lib/demo.ts),
 * except the Meta review account on an opted-in route — and only while its
 * profile is a plain broker (a review login must never be an admin).
 * `review` is the review account this route opted in ("google" included, so
 * publishViewer can build on it), but Facebook / Instagram (`allowed`) is only
 * ever open to "meta".
 */
export function socialAccess(a: {
  metaConfigured: boolean; demo: boolean; reviewUser: ReviewKind | null; role: string | null; allowReview: readonly ReviewKind[];
}): { isAdmin: boolean; review: ReviewKind | null; allowed: boolean } {
  const isAdmin = a.role === "admin";
  const isBroker = a.role === "broker" || !a.role;
  const review = a.demo && a.reviewUser && a.role === "broker" && a.allowReview.indexOf(a.reviewUser) >= 0 ? a.reviewUser : null;
  const allowed = a.metaConfigured && (a.demo ? review === "meta" : (isAdmin || (SOCIAL_PUBLISHING_FOR_BROKERS && isBroker)));
  return { isAdmin, review, allowed };
}
