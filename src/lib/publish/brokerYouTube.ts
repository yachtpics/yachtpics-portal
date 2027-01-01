import type { SupabaseClient } from "@supabase/supabase-js";
import { getListingAccess } from "@/lib/officeCoverSlots";
import { hasAccess } from "@/lib/subscriptionAccess";
import { youtubeBrokersOpen, youtubePublishFor, type YouTubePublish } from "./release";

/**
 * The release rule (./release.ts) for one broker and one boat, with the plan
 * read from the database. Server only, service role. The caller has already
 * checked that this is a real broker with access to the boat. The plan question
 * is the one src/lib/listingToolAccess.ts asks; nothing comes from the browser.
 */
export async function youtubeRuleForListing(svc: SupabaseClient, userId: string, listingId: string | null): Promise<YouTubePublish & { hasPlan: boolean }> {
  const now = new Date();
  // Not open: nothing to look up.
  const hasPlan = !!listingId && youtubeBrokersOpen(now, userId)
    && hasAccess((await getListingAccess(svc, listingId, userId)).status);
  return { ...youtubePublishFor({ now, userId, hasPlan }), hasPlan };
}
