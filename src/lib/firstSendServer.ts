/**
 * The first-send window, database side (service-role client only). The rules
 * are in src/lib/firstSendWindow.ts. Until migration
 * 20261223_first_send_window.sql is applied the columns are missing, every
 * read here fails quietly, and nothing changes for anyone.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getEffectiveAccessStatus } from "@/lib/brokerAccess";
import { isDemoBroker, isDemoUser } from "@/lib/demoServer";
import { FIRST_SEND_PUBLISHES_SLIDESHOW, FIRST_SEND_WINDOW_ON } from "@/lib/firstSendConfig";
import { firstSendAllows, firstSendEnd, firstSendLive, firstSendRefusal } from "@/lib/firstSendWindow";
import { claimListingTool, getListingAccess } from "@/lib/officeCoverSlots";
import { slideshowPublishUpdate } from "@/lib/slideshowPublish";
import { hasAccess } from "@/lib/subscriptionAccess";

/** When this boat's open window ends, or null (none, ended, switched off, or a failed read). */
export async function firstSendUntil(svc: SupabaseClient, listingId: string): Promise<string | null> {
  return (await firstSendUntilMany(svc, [listingId])).get(listingId) ?? null;
}

/** Same for many boats; only the ones with an open window are in the map. */
export async function firstSendUntilMany(svc: SupabaseClient, listingIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!FIRST_SEND_WINDOW_ON || listingIds.length === 0) return out;
  const now = Date.now();
  for (let i = 0; i < listingIds.length; i += 150) {
    const { data, error } = await svc.from("listings").select("id, first_send_until")
      .in("id", listingIds.slice(i, i + 150)).gt("first_send_until", new Date(now).toISOString());
    if (error) return out;
    ((data ?? []) as { id: string; first_send_until: string }[]).forEach((r) => {
      if (firstSendLive(r, now)) out.set(r.id, r.first_send_until);
    });
  }
  return out;
}

/**
 * Server gate for Send to Client and the Seller Report on ONE boat: the usual
 * access (claimListingTool, office cover included) OR an open window. Every
 * other paid tool calls claimListingTool directly and ignores the window.
 */
export async function claimFirstSendTool(svc: SupabaseClient, listingId: string, userId: string): Promise<Awaited<ReturnType<typeof claimListingTool>>> {
  const tool = await claimListingTool(svc, listingId, userId);
  if (tool.allowed) return tool;
  const until = await firstSendUntil(svc, listingId);
  return firstSendAllows(false, { first_send_until: until }) ? { ...tool, allowed: true, error: null } : tool;
}

export type DeliveryWindow = {
  until: string;
  /** True only on the delivery that opened it. */
  started: boolean;
  slideshowPublished: boolean;
};

/** Ready emails sent this recently belong to the delivery in progress (broker, assistants and office admins go out together). */
const SAME_DELIVERY_MS = 10 * 60_000;

/**
 * Called by the "photos ready" routes just before they send. Starts the boat's
 * window if this delivery earns one, and returns the open window so the email
 * can mention it. Null = say nothing. The broker and assistant routes run side
 * by side: only one write wins and both read the same end date. Never throws:
 * a problem here must not stop the delivery email.
 */
export async function firstSendAtDelivery(svc: SupabaseClient, listingId: string, adminUserId: string): Promise<DeliveryWindow | null> {
  if (!FIRST_SEND_WINDOW_ON) return null;
  try {
    const now = Date.now();
    const read = async () => {
      const { data, error } = await svc.from("listings")
        .select("broker_id, status, created_at, first_send_until, slideshow_slug, slideshow_published")
        .eq("id", listingId).maybeSingle();
      if (error) throw new Error(error.message);
      return data as {
        broker_id: string; status: string | null; created_at: string | null; first_send_until: string | null;
        slideshow_slug: string | null; slideshow_published: boolean | null;
      } | null;
    };
    const listing = await read();
    if (!listing) return null;

    // The access helpers read a failed query as "no plan", so make sure the
    // subscription can be read before believing them.
    const { error: subErr } = await svc.from("subscriptions").select("broker_id").eq("broker_id", listing.broker_id).maybeSingle();
    if (subErr) throw new Error(subErr.message);
    const [boat, broker] = await Promise.all([getListingAccess(svc, listingId), getEffectiveAccessStatus(svc, listing.broker_id)]);
    const access = hasAccess(boat.status) || hasAccess(broker.status);

    const open = (l: typeof listing): DeliveryWindow | null =>
      !access && l.first_send_until && firstSendLive(l, now)
        ? { until: l.first_send_until, started: false, slideshowPublished: l.slideshow_published === true }
        : null;
    if (access || listing.first_send_until) return open(listing);

    const [profile, auth, demo, photos, ready] = await Promise.all([
      svc.from("profiles").select("role").eq("id", listing.broker_id).maybeSingle(),
      svc.auth.admin.getUserById(listing.broker_id),
      isDemoBroker(svc, listing.broker_id),
      svc.from("photos").select("uploaded_by").eq("listing_id", listingId).eq("is_visible", true).not("uploaded_by", "is", null).limit(1000),
      svc.from("email_log").select("id").eq("listing_id", listingId).in("email_type", ["photos_ready", "media_ready"])
        .eq("status", "sent").lt("sent_at", new Date(now - SAME_DELIVERY_MS).toISOString()).limit(1),
    ]);
    const failed = profile.error ?? auth.error ?? photos.error ?? ready.error;
    if (failed) throw new Error(failed.message);

    // Whose photos? Everyone who uploaded one, then: is any of them YachtPics?
    const uploaders = Array.from(new Set(((photos.data ?? []) as { uploaded_by: string }[]).map((p) => p.uploaded_by)));
    let hasYachtPicsPhotos = false;
    if (uploaders.length > 0) {
      const { data, error } = await svc.from("profiles").select("id").in("id", uploaders).eq("role", "admin").limit(1);
      if (error) throw new Error(error.message);
      hasYachtPicsPhotos = (data ?? []).length > 0;
    }

    const refusal = firstSendRefusal({
      firstSendUntil: listing.first_send_until,
      listingStatus: listing.status,
      listingCreatedAt: listing.created_at,
      ownerRole: (profile.data as { role: string | null } | null)?.role ?? null,
      isDemo: demo || isDemoUser(auth.data.user as User | null),
      hasAccess: access,
      hasSignedIn: !!(auth.data.user as User | null)?.last_sign_in_at,
      hasYachtPicsPhotos,
      deliveredBefore: (ready.data ?? []).length > 0,
    });
    if (refusal) return null;

    const until = firstSendEnd(now);
    const publish = FIRST_SEND_PUBLISHES_SLIDESHOW && !listing.slideshow_published && !listing.slideshow_slug
      ? { ...slideshowPublishUpdate(null), slideshow_prepared_by: adminUserId, slideshow_prepared_at: new Date(now).toISOString() }
      : {};
    const { data: won, error } = await svc.from("listings").update({ first_send_until: until, ...publish })
      .eq("id", listingId).is("first_send_until", null).select("slideshow_published");
    if (error) throw new Error(error.message);
    if (won && won.length > 0) return { until, started: true, slideshowPublished: won[0].slideshow_published === true };
    const after = await read(); // the other route got there first
    return after ? open(after) : null;
  } catch (e) {
    console.warn(`[first-send] ${listingId}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
