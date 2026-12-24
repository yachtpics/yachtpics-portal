"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadBitmap } from "@/lib/canvasText";
import { fetchReelCredit } from "@/lib/listingReelSource";
import { derivativePath, hasDerivatives } from "@/lib/photoDerivativePaths";
import { orderPhotos } from "@/lib/photoOrder";
import { signOriginalInBrowser } from "@/lib/photoStoreClient";
import type { BrokerCard } from "@/lib/yachtpicsBrand";
import type { CarouselListing, CreditOption } from "./logic";

/**
 * A listing's half of a carousel: the boat, the broker's card and the photos
 * in walk-through order. Browser only, read only (it signs storage URLs with
 * the viewer's own client, so row-level security decides what they see).
 */

const BUCKET = "listing-photos";
/** The stored copy a slide is drawn from, and the most we keep in memory per photo. */
const DRAW_EDGE = 2000;

export type CarouselPhoto = {
  id: string;
  category: string | null;
  /** 600 px tile for the picker; "" while a new photo's copies are still being made. */
  thumbUrl: string;
  /** The photo at up to 2000 px, CORS-clean (fetched, then decoded). */
  load: () => Promise<ImageBitmap>;
};

export type CarouselSource = {
  listing: CarouselListing;
  heroId: string | null;
  photos: CarouselPhoto[];
  /** Whose post this is: the same broker a reel would credit (src/lib/reelCredit.ts). */
  broker: BrokerCard;
  brokerId: string;
  creditBrokerId: string;
  /** Admins only (the server decides): the owner and co-brokers this could credit. */
  creditOptions: CreditOption[] | null;
};

/** A photos row, as much of it as drawing needs. Shared with the listing film. */
export type Row = {
  id: string; storage_path: string; category: string | null; filename: string | null;
  display_order: number; derivatives_at: string | null; storage_backend: string | null;
};

/** An original can be 40+ megapixels; ten of those would sink a phone. */
async function shrink(bmp: ImageBitmap): Promise<ImageBitmap> {
  const k = DRAW_EDGE / Math.max(bmp.width, bmp.height);
  if (k >= 1) return bmp;
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext("2d");
  if (!ctx) return bmp;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const small = await createImageBitmap(c);
  c.width = 0; c.height = 0; // release the pixels now
  return small;
}

export async function loadPhoto(supabase: SupabaseClient, p: Row): Promise<ImageBitmap> {
  if (hasDerivatives(p)) {
    try {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrl(derivativePath(p, DRAW_EDGE), 3600);
      if (data?.signedUrl) return await loadBitmap(data.signedUrl);
    } catch { /* the original, below */ }
  }
  const url = await signOriginalInBrowser(supabase, p.storage_path, 3600);
  if (!url) throw new Error("This photo couldn\u2019t be loaded.");
  return shrink(await loadBitmap(url));
}

export async function thumbUrls(supabase: SupabaseClient, rows: Row[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ready = rows.filter(hasDerivatives);
  for (let i = 0; i < ready.length; i += 1000) {
    const chunk = ready.slice(i, i + 1000);
    try {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(chunk.map((p) => derivativePath(p, 600)), 3600);
      (data ?? []).forEach((d, k) => { if (d.signedUrl && !d.error) out[chunk[k].id] = d.signedUrl; });
    } catch { /* fall back below */ }
  }
  // No stored copy yet: Supabase's resize, as the reel picker does. (An
  // original on R2 can't be resized on the fly; its tile shows its label.)
  await Promise.all(rows.filter((p) => !out[p.id] && p.storage_backend !== "r2").map(async (p) => {
    const { data } = await supabase.storage.from(BUCKET)
      .createSignedUrl(p.storage_path, 3600, { transform: { width: 480, height: 480, resize: "contain", quality: 70 } });
    if (data?.signedUrl) out[p.id] = data.signedUrl;
  }));
  return out;
}

/** The listing's own broker, read directly (as the reel page does), for when the credit lookup failed. Shared with the listing film. */
export async function listingBrokerCard(supabase: SupabaseClient, brokerId: string): Promise<BrokerCard> {
  const [{ data: prof }, { data: det }] = await Promise.all([
    supabase.from("profiles").select("first_name, last_name, phone, display_email").eq("id", brokerId).maybeSingle(),
    supabase.from("broker_details").select("brokerage_name, brokerage_website, logo_url").eq("id", brokerId).maybeSingle(),
  ]);
  return {
    name: [prof?.first_name, prof?.last_name].filter(Boolean).join(" "),
    brokerage: det?.brokerage_name ?? null,
    phone: prof?.phone ?? null,
    email: prof?.display_email ?? null,
    website: det?.brokerage_website ?? null,
    logoUrl: det?.logo_url ?? null,
  };
}

/** null = no such listing, or not theirs to see. */
export async function loadCarouselSource(supabase: SupabaseClient, listingId: string): Promise<CarouselSource | null> {
  const [{ data: l }, { data: ph }, credit] = await Promise.all([
    supabase.from("listings")
      .select("vessel_name, year, make, model, length_ft, location, broker_id, hero_photo_id, photo_order_manual")
      .eq("id", listingId).maybeSingle(),
    supabase.from("photos")
      .select("id, storage_path, category, filename, display_order, derivatives_at, storage_backend")
      .eq("listing_id", listingId).eq("is_visible", true).order("display_order"),
    fetchReelCredit(listingId),
  ]);
  if (!l) return null;

  const broker = credit ? credit.card : await listingBrokerCard(supabase, l.broker_id);

  const rows = orderPhotos(((ph ?? []) as Row[]).filter((p) => p.storage_path), { manual: l.photo_order_manual === true, heroId: l.hero_photo_id });
  const thumbs = await thumbUrls(supabase, rows);
  return {
    listing: {
      vessel_name: l.vessel_name, year: l.year, make: l.make, model: l.model, length_ft: l.length_ft, location: l.location,
    },
    heroId: l.hero_photo_id ?? null,
    photos: rows.map((p) => ({
      id: p.id,
      category: p.category,
      thumbUrl: thumbs[p.id] ?? "",
      load: () => loadPhoto(supabase, p),
    })),
    broker,
    brokerId: l.broker_id,
    creditBrokerId: credit?.creditBrokerId ?? l.broker_id,
    creditOptions: credit?.options ?? null,
  };
}
