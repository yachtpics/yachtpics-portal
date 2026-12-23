"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPhoto, thumbUrls, type Row } from "@/lib/carousel/source";
import type { FilmPhoto } from "./plan";
import type { FilmBoat } from "./words";

/**
 * A listing's half of a film: the boat's facts and its photos. Read only, with
 * the viewer's own client (row-level security decides what they see). The
 * broker's card is deliberately not loaded: a film never names anyone.
 */
export type FilmSource = {
  boat: FilmBoat;
  heroId: string | null;
  manual: boolean;
  photos: FilmPhoto[];
  /** 600 px tiles by photo id; missing while a new photo's copies are being made. */
  thumbs: Record<string, string>;
  /** The photo at up to 2000 px. */
  load: (id: string) => Promise<ImageBitmap>;
};

/** null = no such listing, or not theirs to see. */
export async function loadFilmSource(supabase: SupabaseClient, listingId: string): Promise<FilmSource | null> {
  const [{ data: l }, { data: ph, error }] = await Promise.all([
    supabase.from("listings").select("vessel_name, year, make, model, length_ft, hero_photo_id, photo_order_manual").eq("id", listingId).maybeSingle(),
    supabase.from("photos")
      .select("id, storage_path, category, filename, display_order, is_visible, derivatives_at, storage_backend")
      .eq("listing_id", listingId).order("display_order"),
  ]);
  if (error) throw error;
  if (!l) return null;
  const rows = ((ph ?? []) as (Row & { is_visible: boolean | null })[]).filter((p) => p.storage_path);
  const byId: Record<string, Row> = {};
  rows.forEach((p) => { byId[p.id] = p; });
  return {
    boat: { vessel_name: l.vessel_name, year: l.year, make: l.make, model: l.model, length_ft: l.length_ft },
    heroId: l.hero_photo_id ?? null,
    manual: l.photo_order_manual === true,
    photos: rows,
    thumbs: await thumbUrls(supabase, rows.filter((p) => p.is_visible === true)),
    load: (id) => loadPhoto(supabase, byId[id]),
  };
}
