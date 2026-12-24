import type { SupabaseClient } from "@supabase/supabase-js";
import {
  SITE_UNCHECKED, UNKNOWN_CREDIT, isYachtPicsUpload, ownerOf, siteGate, type MediaCredit, type MediaRow, type SiteGate,
} from "@/lib/photoCredit";

/**
 * Who uploaded a listing's (or gallery's) media — SERVER ONLY (service
 * client). The rule itself is src/lib/photoCredit.ts.
 */

export type MediaScope = {
  listingId?: string;
  galleryId?: string;
  /** Only these; left out, all of them. An empty list means none. */
  photoIds?: string[];
  videoIds?: string[];
  /** Photos: only the ones buyers see. */
  visibleOnly?: boolean;
  /** Videos: only the ones in the client slideshow. */
  slideshowVideosOnly?: boolean;
};

/** The admins' ids. Throws when they can't be read. */
export async function yachtPicsUploaderIds(svc: SupabaseClient): Promise<string[]> {
  const { data, error } = await svc.from("profiles").select("id").eq("role", "admin");
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string }[]).map((p) => p.id);
}

const PAGE = 1000;

async function readRows(svc: SupabaseClient, table: "photos" | "videos", s: MediaScope, ids: string[] | undefined): Promise<MediaRow[]> {
  if (ids && ids.length === 0) return [];
  const out: MediaRow[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = svc.from(table).select("id, uploaded_by");
    q = s.galleryId ? q.eq("gallery_id", s.galleryId) : q.eq("listing_id", s.listingId as string);
    if (table === "photos" && s.visibleOnly) q = q.eq("is_visible", true);
    if (table === "videos" && s.slideshowVideosOnly) q = q.eq("in_slideshow", true);
    const { data, error } = await q.order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as MediaRow[];
    rows.forEach((r) => { if (!ids || ids.indexOf(r.id) >= 0) out.push(r); });
    if (rows.length < PAGE) return out;
  }
}

/** Never throws: when it can't be read, nothing is claimed (UNKNOWN_CREDIT). */
export async function loadMediaCredit(svc: SupabaseClient, scope: MediaScope): Promise<MediaCredit> {
  if (!scope.listingId && !scope.galleryId) return UNKNOWN_CREDIT;
  try {
    const [admins, photos, videos] = await Promise.all([
      yachtPicsUploaderIds(svc),
      readRows(svc, "photos", scope, scope.photoIds),
      readRows(svc, "videos", scope, scope.videoIds),
    ]);
    const theirs = (rows: MediaRow[]) => rows.filter((r) => !isYachtPicsUpload(r.uploaded_by, admins)).map((r) => r.id);
    return { photos: ownerOf(photos, admins), videos: ownerOf(videos, admins), theirPhotoIds: theirs(photos), theirVideoIds: theirs(videos) };
  } catch (err) {
    console.warn(`[photo-credit] couldn't read who uploaded the media: ${err instanceof Error ? err.message : "unknown error"}`);
    return UNKNOWN_CREDIT;
  }
}

/**
 * May these boats be on yachtpics.com (siteGate)? By listing id. Fails closed:
 * when the uploaders can't be read, every one is "unchecked". Never throws.
 */
export async function loadSiteGates(svc: SupabaseClient, listingIds: string[]): Promise<Record<string, SiteGate>> {
  const out: Record<string, SiteGate> = {};
  if (listingIds.length === 0) return out;
  type Row = MediaRow & { listing_id: string };
  const read = async (table: "photos" | "videos"): Promise<Record<string, Row[]>> => {
    const by: Record<string, Row[]> = {};
    for (let i = 0; i < listingIds.length; i += 100) {
      const chunk = listingIds.slice(i, i + 100);
      for (let from = 0; ; from += PAGE) {
        let q = svc.from(table).select("id, listing_id, uploaded_by").in("listing_id", chunk);
        if (table === "photos") q = q.eq("is_visible", true);
        const { data, error } = await q.order("id").range(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        const rows = (data ?? []) as Row[];
        rows.forEach((r) => { (by[r.listing_id] = by[r.listing_id] ?? []).push(r); });
        if (rows.length < PAGE) break;
      }
    }
    return by;
  };
  try {
    const [admins, photos, videos] = await Promise.all([yachtPicsUploaderIds(svc), read("photos"), read("videos")]);
    // There is always an admin: none at all means the read came back wrong.
    if (admins.length === 0) throw new Error("no admin accounts were returned");
    listingIds.forEach((id) => { out[id] = siteGate(photos[id] ?? [], videos[id] ?? [], admins); });
  } catch (err) {
    console.warn(`[photo-credit] couldn't check boats for the website: ${err instanceof Error ? err.message : "unknown error"}`);
    listingIds.forEach((id) => { out[id] = { ok: false, why: "unchecked", message: SITE_UNCHECKED }; });
  }
  return out;
}

export async function loadSiteGate(svc: SupabaseClient, listingId: string): Promise<SiteGate> {
  return (await loadSiteGates(svc, [listingId]))[listingId];
}
