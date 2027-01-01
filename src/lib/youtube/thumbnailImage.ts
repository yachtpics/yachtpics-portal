/**
 * The photos a YouTube thumbnail can be made from, and making it. Server only.
 * Callers have already checked that the viewer may act on the listing; only its
 * visible photos are ever offered or used.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { signDerivatives } from "@/lib/photoDerivatives";
import { orderPhotos } from "@/lib/photoOrder";
import { makeVideoThumbnail } from "@/lib/photoSharp";
import { readOriginal } from "@/lib/photoStore";
import { signGridThumbs } from "@/lib/publicPhotoUrls";
import { pickProfilePhoto } from "@/lib/reviewReel";
import { isPhotoId } from "./thumbnail";

/** The most photos the dialog's grid shows, cover first. */
export const THUMBNAIL_CHOICES = 60;
const LINK_TTL_SECONDS = 3600;

type PhotoRow = {
  id: string; storage_path: string; category: string | null; filename: string | null; display_order: number | null;
  derivatives_at: string | null; thumb_at: string | null; storage_backend: string | null;
};
const PHOTO_COLUMNS = "id, storage_path, category, filename, display_order, derivatives_at, thumb_at, storage_backend";

export type ThumbnailChoices = { photos: { id: string; url: string }[]; defaultId: string | null };

/**
 * The listing's visible photos in its own order, and the default: the cover,
 * else the first Profiles photo, else the first. Never throws: without photos
 * the dialog just has no Thumbnail row.
 */
export async function thumbnailChoices(svc: SupabaseClient, listingId: string): Promise<ThumbnailChoices> {
  try {
    const [{ data: l }, { data: ph }] = await Promise.all([
      svc.from("listings").select("hero_photo_id, photo_order_manual").eq("id", listingId).maybeSingle(),
      svc.from("photos").select(PHOTO_COLUMNS).eq("listing_id", listingId).eq("is_visible", true).order("display_order"),
    ]);
    const heroId = (l?.hero_photo_id as string | null) ?? null;
    const ordered = orderPhotos(((ph ?? []) as unknown as PhotoRow[]).filter((p) => !!p.storage_path), { manual: l?.photo_order_manual === true, heroId });
    const cover = pickProfilePhoto(ordered, heroId) ?? ordered[0];
    if (!cover) return { photos: [], defaultId: null };
    const shown = [cover].concat(ordered.filter((p) => p.id !== cover.id)).slice(0, THUMBNAIL_CHOICES);
    const urls = await signGridThumbs(svc, shown, LINK_TTL_SECONDS);
    const photos = shown.filter((p) => !!urls[p.id]).map((p) => ({ id: p.id, url: urls[p.id] }));
    return { photos, defaultId: photos[0]?.id ?? null };
  } catch {
    return { photos: [], defaultId: null };
  }
}

/** This listing's photo, if it is visible; null otherwise. */
async function visiblePhoto(svc: SupabaseClient, listingId: string, photoId: string): Promise<PhotoRow | null> {
  const { data } = await svc.from("photos").select(PHOTO_COLUMNS).eq("id", photoId).eq("listing_id", listingId).eq("is_visible", true).maybeSingle();
  return (data as unknown as PhotoRow | null) ?? null;
}

export async function canUseForThumbnail(svc: SupabaseClient, listingId: string | null, photoId: string): Promise<boolean> {
  if (!listingId || !isPhotoId(photoId)) return false;
  try {
    return !!(await visiblePhoto(svc, listingId, photoId));
  } catch {
    return false;
  }
}

/** The JPEG for YouTube, from the stored 2000 px copy, or the original when there is none. Throws when it can't be made. */
export async function thumbnailJpeg(svc: SupabaseClient, listingId: string, photoId: string): Promise<Buffer> {
  const photo = await visiblePhoto(svc, listingId, photoId);
  if (!photo) throw new Error("the photo is no longer on the listing");
  const { urls } = await signDerivatives(svc, [photo], 2000, 300);
  if (urls[photo.id]) {
    try {
      const res = await fetch(urls[photo.id], { cache: "no-store", signal: AbortSignal.timeout(8_000) });
      if (res.ok) return await makeVideoThumbnail(new Uint8Array(await res.arrayBuffer()));
    } catch { /* the original, below */ }
  }
  return makeVideoThumbnail((await readOriginal(svc, photo)).bytes);
}
