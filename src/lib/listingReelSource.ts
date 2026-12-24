import type { SupabaseClient } from "@supabase/supabase-js";
import { orderPhotos } from "@/lib/photoOrder";
import { loadBitmap } from "@/lib/canvasText";
import { normalizeHex } from "@/lib/reelStyles";
import { isDepthLooksSubscriber } from "@/lib/depthLooksRelease";
import { derivativePath, hasDerivatives } from "@/lib/photoDerivativePaths";
import type { ListingData, ReelPhoto, ReelSource, ReelVideo } from "@/components/ReelMaker";
import type { BrokerCard } from "@/lib/yachtpicsBrand";
import { photoDrawUrls } from "@/lib/photoStoreClient";
import { assistantPlanCopy, type AssistantPlanCopy } from "@/lib/planValue";
import type { LogoBookends } from "@/lib/logoBookends";
import { fetchMediaCredit } from "@/lib/photoCredit";

/**
 * Assemble a listing's half of a reel — the boat, the broker's card and
 * colors, the photographs in walk-through order and the videos offered as
 * clips — as a ReelSource for <ReelMaker>. Browser only (it signs storage URLs
 * with the viewer's own client and decodes bitmaps).
 *
 * Moved here unchanged from the Listing Reel page (Oct 4) so the admin Reel
 * Service batch renderer builds exactly the same source.
 */

type Photo = { id: string; storage_path: string; category: string | null; filename: string | null; display_order: number; derivatives_at?: string | null; storage_backend?: string | null };
type VideoRow = { id: string; title: string | null; filename: string | null; thumbnail_path: string | null; display_order: number | null };

/** A bookend set from the server, checked for shape; anything else is "off". */
function cleanBookends(b: unknown): LogoBookends | null {
  const o = b as Partial<LogoBookends> | null | undefined;
  if (!o || typeof o.openUrl !== "string" || typeof o.closeUrl !== "string" || typeof o.ground !== "string") return null;
  const ground = normalizeHex(o.ground);
  return ground ? { openUrl: o.openUrl, closeUrl: o.closeUrl, ground } : null;
}

/** Who the reel credits, from /api/reels/credit (src/lib/reelCredit.ts). Null if the call fails. */
export async function fetchReelCredit(listingId: string, brokerId?: string | null): Promise<{
  creditBrokerId: string;
  card: BrokerCard;
  brand: { accent: string | null; ground: string | null };
  options: { id: string; name: string; isOwner: boolean }[] | null;
  /** Logo bookends (Nov 25) — null when off (or the server predates them). */
  bookends: LogoBookends | null;
} | null> {
  try {
    const q = `listingId=${encodeURIComponent(listingId)}${brokerId ? `&brokerId=${encodeURIComponent(brokerId)}` : ""}`;
    const res = await fetch(`/api/reels/credit?${q}`, { cache: "no-store" });
    if (!res.ok) return null;
    const d = await res.json();
    if (!(typeof d?.creditBrokerId === "string" && d.card)) return null;
    return { ...d, bookends: cleanBookends(d.bookends) };
  } catch {
    return null;
  }
}

/**
 * opts.creditBrokerId — admin only: who the reel is for (the Reel Service
 * renderer passes the job's broker). Everyone else gets the acting broker the
 * server works out: the owner, the co-broker who opened it, the broker an
 * assistant works for (Nov 1 — co-broker reels used to credit the owner).
 */
export async function loadListingReelSource(supabase: SupabaseClient, id: string, opts: { creditBrokerId?: string | null } = {}): Promise<ReelSource | null> {
  const { data: l } = await supabase.from("listings")
    .select("vessel_name, year, make, model, vessel_type, length_ft, location, asking_price, staterooms, broker_id, hero_photo_id, photo_order_manual")
    .eq("id", id).single();
  if (!l) return null;
  const listing = l as ListingData;
  const { data: { user: me } } = await supabase.auth.getUser();
  let admin = false;
  let assistant = false;
  if (me) {
    const { data: meProf } = await supabase.from("profiles").select("role").eq("id", me.id).maybeSingle();
    admin = meProf?.role === "admin";
    assistant = meProf?.role === "assistant";
  }

  // No plan lock on the listing reel any more (Sept 29). During the open
  // house it was open to all; from Oct 1 ET a non-subscriber's listing
  // comes with two included reels, and the server (/api/reels/claim) is
  // the only thing that decides whether a take-action is allowed. ReelMaker
  // asks it on mount and before every download / send / save / add, and
  // watermarks the preview itself once the two are used. Admins and
  // subscribers come back from that route as unlimited.
  const locked = false;

  // Subscriber (the listing broker's own plan, their office plan, or a
  // comped account) — opens the depth looks from Mon Oct 5 rather than
  // Fri Oct 9. Same lookup the social post page and the listing page use
  // (/api/subscription/status → getEffectiveAccessStatus); a hiccup or a
  // refusal (e.g. a viewer who isn't the broker or their assistant) is
  // simply "not a subscriber" — they still get the looks on Oct 9.
  // Admins don't need it (they always have the looks).
  // For an assistant the same answer carries the broker's name, for the
  // plan-gate wording (assistantPlanCopy in src/lib/planValue.ts).
  const subscriberCheck: Promise<{ isSubscriber: boolean; assistantGate: AssistantPlanCopy | null }> = admin
    ? Promise.resolve({ isSubscriber: false, assistantGate: null })
    : fetch(`/api/subscription/status?brokerId=${l.broker_id}&listingId=${id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => ({
          isSubscriber: isDepthLooksSubscriber(d?.status),
          assistantGate: assistant || d?.brokerName ? assistantPlanCopy(d?.brokerName ?? null) : null,
        }))
        .catch(() => ({ isSubscriber: false, assistantGate: assistant ? assistantPlanCopy(null) : null }));

  const [credit, { data: ph }, { count }, { data: vids }, { isSubscriber, assistantGate }, mediaCredit] = await Promise.all([
    fetchReelCredit(id, opts.creditBrokerId),
    supabase.from("photos").select("id, storage_path, category, filename, display_order, derivatives_at, storage_backend").eq("listing_id", id).eq("is_visible", true).order("display_order"),
    supabase.from("videos").select("id", { count: "exact", head: true }).eq("listing_id", id),
    // The listing's videos, offered as clips in the listing's own order.
    supabase.from("videos").select("id, title, filename, thumbnail_path, display_order").eq("listing_id", id).order("display_order"),
    subscriberCheck,
    // Only a YachtPics-branded reel (admins) credits the photographer.
    admin ? fetchMediaCredit(id) : Promise.resolve(null),
  ]);
  // The credited broker's card and colors. If the credit lookup fails, the
  // owner's, read directly as before. (No placeholder name: an end card
  // reading "Broker" over a phone number is worse than no line at all.)
  let creditBrokerId: string = l.broker_id;
  let broker: BrokerCard;
  let brandRaw: { accent: string | null | undefined; ground: string | null | undefined };
  if (credit) {
    creditBrokerId = credit.creditBrokerId;
    broker = credit.card;
    brandRaw = credit.brand;
  } else {
    const [{ data: prof }, { data: det }] = await Promise.all([
      supabase.from("profiles").select("first_name, last_name, phone, display_email").eq("id", l.broker_id).maybeSingle(),
      supabase.from("broker_details").select("brokerage_name, brokerage_website, logo_url, brand_accent, brand_ground").eq("id", l.broker_id).maybeSingle(),
    ]);
    broker = {
      name: [prof?.first_name, prof?.last_name].filter(Boolean).join(" "),
      brokerage: det?.brokerage_name ?? null,
      phone: prof?.phone ?? null,
      email: prof?.display_email ?? null,
      website: det?.brokerage_website ?? null,
      logoUrl: det?.logo_url ?? null,
    };
    brandRaw = { accent: det?.brand_accent, ground: det?.brand_ground };
  }
  const brand = { accent: normalizeHex(brandRaw.accent), ground: normalizeHex(brandRaw.ground) };
  // "Owner" in ReelMaker's sense: the credited broker is the one at the
  // keyboard, so color changes save to their own profile.
  const isOwner = !!me && me.id === creditBrokerId;

  // Same order the slideshow uses: cover first, then the walk-through.
  const ordered = orderPhotos((ph ?? []) as Photo[], { manual: l.photo_order_manual === true, heroId: l.hero_photo_id });
  // Picker thumbnails (Oct 26: tiles got bigger, 3 across on a phone, so a
  // 240px transform looked soft). Use the stored 600px copies, signed in one
  // batch call; only photos without them fall back to a per-photo transform.
  const thumbMap: Record<string, string> = {};
  const ready = ordered.filter((p) => p.storage_path && hasDerivatives(p));
  for (let i = 0; i < ready.length; i += 1000) {
    const chunk = ready.slice(i, i + 1000);
    try {
      const { data } = await supabase.storage.from("listing-photos")
        .createSignedUrls(chunk.map((p) => derivativePath(p, 600)), 3600);
      (data ?? []).forEach((d, k) => { if (d.signedUrl && !d.error) thumbMap[chunk[k].id] = d.signedUrl; });
    } catch { /* fall back below */ }
  }
  const thumbs = await Promise.all(ordered.map(async (p) => {
    if (thumbMap[p.id]) return thumbMap[p.id];
    // An original on R2 without stored copies yet: no picker thumbnail (a
    // full-size original is never used as a tile); copies arrive moments
    // after upload.
    if (p.storage_backend === "r2") return null;
    const { data } = await supabase.storage.from("listing-photos")
      .createSignedUrl(p.storage_path, 3600, { transform: { width: 480, height: 480, resize: "cover", quality: 70 } });
    return data?.signedUrl ?? null;
  }));
  const photos: ReelPhoto[] = ordered.map((p, i) => ({
    id: p.id,
    previewUrl: thumbs[i] ?? "",
    category: p.category,
    filename: p.filename,
    // Photographs at a sensible size for the frame. Transform first (fast,
    // cheap on the wire); fall back to the original if transforms fail.
    // (Originals on R2, Oct 28: the stored 2000px copy when the frame needs no
    // more, else the original — src/lib/photoStoreClient.ts photoDrawUrls.)
    loadBitmap: async (longEdge: number) => {
      const urls = await photoDrawUrls(supabase, p, longEdge, { quality: 82 });
      if (urls.length === 0) throw new Error("A photo couldn't be loaded.");
      let lastErr: unknown = null;
      for (let k = 0; k < urls.length; k++) {
        try { return await loadBitmap(urls[k]); } catch (e) { lastErr = e; }
      }
      throw lastErr instanceof Error ? lastErr : new Error("A photo couldn't be loaded.");
    },
  }));

  // Video clips. The poster is the video's own thumbnail (a still in the
  // photo bucket); the file itself is on R2 and gets a fresh signed link
  // each time it is opened — for the trimmer and again for the render —
  // from the same route the rest of the portal uses.
  // Open to everyone who can open this reel page (Sept 23, after Charlie's
  // end-to-end test: R2 CORS set, clip rendered, played on his phone).
  const videoRows = (vids ?? []) as VideoRow[];
  const posters = await Promise.all(videoRows.map(async (v) => {
    if (!v.thumbnail_path) return null;
    const { data } = await supabase.storage.from("listing-photos")
      .createSignedUrl(v.thumbnail_path, 3600, { transform: { width: 320, height: 320, resize: "contain", quality: 70 } });
    return data?.signedUrl ?? null;
  }));
  const videos: ReelVideo[] = videoRows.map((v, i) => ({
    id: v.id,
    title: v.title?.trim() || v.filename || "Video",
    posterUrl: posters[i],
    open: async () => {
      const res = await fetch("/api/videos/signed-urls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: v.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.url !== "string") throw new Error(data?.error ?? "Couldn\u2019t get a link to this video.");
      return { url: data.url as string };
    },
  }));

  return {
    listing,
    photos,
    videos,
    broker,
    listingId: id,
    mediaCredit,
    isAdmin: admin,
    isSubscriber,
    assistantGate,
    isOwner,
    locked,
    brand,
    creditBrokerId,
    creditOptions: credit?.options ?? null,
    videoCount: count ?? 0,
    // Logo bookends: only when the credit lookup worked (the fallback card has none).
    bookends: credit?.bookends ?? null,
  };
}
