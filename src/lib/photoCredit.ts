/**
 * The PHOTOGRAPHER's credit: when may the Portal say "Photos by YachtPics",
 * "Photographed by YachtPics", or that the photos are YachtPics' property?
 *
 * Charlie, Dec 24 2026: only on photos we uploaded. A broker's own photos
 * never carry it. A set with even one of the broker's own counts as theirs.
 *
 * The signal: photos.uploaded_by / videos.uploaded_by. Empty (delivered) or an
 * admin = ours; anyone else (broker, assistant, office admin) = theirs.
 *
 * "Powered by the YachtPics Portal" is a different credit (the software) and
 * is NOT gated by any of this: src/lib/yachtpicsBrand.ts PORTAL_CREDIT.
 *
 * Pure and safe to import anywhere. The database half: photoCreditServer.ts.
 */

export type MediaRow = { id: string; uploaded_by: string | null };
/** Whose a set of photos (or of videos) is. "none": there are none. */
export type MediaOwner = "ours" | "theirs" | "none";

export function isYachtPicsUpload(uploadedBy: string | null | undefined, adminIds: string[]): boolean {
  return !uploadedBy || adminIds.indexOf(uploadedBy) >= 0;
}

export function ownerOf(rows: { uploaded_by: string | null }[], adminIds: string[]): MediaOwner {
  if (rows.length === 0) return "none";
  return rows.every((r) => isYachtPicsUpload(r.uploaded_by, adminIds)) ? "ours" : "theirs";
}

/** A listing's (or a chosen set's) photos and videos, and which of them aren't ours. */
export type MediaCredit = {
  photos: MediaOwner;
  videos: MediaOwner;
  /** The ones the broker's side uploaded. */
  theirPhotoIds: string[];
  theirVideoIds: string[];
};

/** When the answer can't be read: nothing is claimed. */
export const UNKNOWN_CREDIT: MediaCredit = { photos: "theirs", videos: "theirs", theirPhotoIds: [], theirVideoIds: [] };

/** May we claim everything here (photos and videos together)? False when there is nothing. */
export function allYachtPics(c: Pick<MediaCredit, "photos" | "videos">): boolean {
  return c.photos !== "theirs" && c.videos !== "theirs" && (c.photos === "ours" || c.videos === "ours");
}

/**
 * The credit in words, or null for none. Any of the broker's own photos: no
 * credit at all. Video is only named when the video is ours too.
 */
export function photographerCredit(c: Pick<MediaCredit, "photos" | "videos">): string | null {
  if (c.photos === "theirs") return null;
  if (c.photos === "ours") return c.videos === "ours" ? "Photos and video by YachtPics" : "Photos by YachtPics";
  return c.videos === "ours" ? "Video by YachtPics" : null;
}

/**
 * Are these particular items (what is actually in a reel or carousel) all
 * ours? `credit` null = it couldn't be read, so no.
 */
export function chosenAreOurs(credit: MediaCredit | null, photoIds: string[], videoIds: string[] = []): boolean {
  if (!credit) return false;
  if (photoIds.length + videoIds.length === 0) return false;
  if (credit.photos === "theirs" && credit.theirPhotoIds.length === 0) return false; // UNKNOWN_CREDIT, over the wire
  return photoIds.every((id) => credit.theirPhotoIds.indexOf(id) < 0) && videoIds.every((id) => credit.theirVideoIds.indexOf(id) < 0);
}

// ── yachtpics.com (Charlie, Dec 24 2026: "No broker only boats") ────────────

export const SITE_BROKER_ONLY = "This boat has only the broker\u2019s own photos, so it can\u2019t go on yachtpics.com.";
export const SITE_BROKER_VIDEO_ONLY = "This boat has only the broker\u2019s own video, so it can\u2019t go on yachtpics.com.";
export const SITE_UNCHECKED = "Couldn\u2019t check who uploaded this boat\u2019s photos, so it can\u2019t be published right now. Try again in a minute.";

export type SiteGate =
  /** May go up, showing only these. `mixed`: the broker's own uploads are left off the page. */
  | { ok: true; photoIds: string[]; videoIds: string[]; mixed: boolean }
  /** "broker-only": never. "unchecked": it couldn't be read, so not now. */
  | { ok: false; why: "broker-only" | "unchecked"; message: string };

/**
 * May this boat be on yachtpics.com, and with what? `photos`: the visible
 * ones. At least one must be a YachtPics upload; a boat with no photos at all
 * can still go up on our video. A boat with nothing passes: the publisher
 * says what is missing.
 */
export function siteGate(photos: MediaRow[], videos: MediaRow[], adminIds: string[]): SiteGate {
  const ours = (rows: MediaRow[]) => rows.filter((r) => isYachtPicsUpload(r.uploaded_by, adminIds)).map((r) => r.id);
  const photoIds = ours(photos), videoIds = ours(videos);
  if (photos.length > 0 && photoIds.length === 0) return { ok: false, why: "broker-only", message: SITE_BROKER_ONLY };
  if (photos.length === 0 && videos.length > 0 && videoIds.length === 0) return { ok: false, why: "broker-only", message: SITE_BROKER_VIDEO_ONLY };
  return { ok: true, photoIds, videoIds, mixed: photoIds.length < photos.length || videoIds.length < videos.length };
}

/**
 * The photos of a live boat page, for the lists that describe pages (sitemap,
 * home page strip): ours only. A broker-only page that is still up keeps its
 * own until someone decides about it.
 */
export function sitePhotosOf<T extends { uploaded_by: string | null }>(rows: T[], adminIds: string[]): T[] {
  const ours = rows.filter((r) => isYachtPicsUpload(r.uploaded_by, adminIds));
  return ours.length ? ours : rows;
}

/** What an admin is told when a YachtPics-branded piece drops the photographer wording. */
export function notOursNote(credit: MediaCredit | null): string {
  const why = credit
    ? "Some of these photos or clips weren\u2019t uploaded by YachtPics"
    : "Couldn\u2019t check who uploaded these photos";
  return `${why}, so this doesn\u2019t say we photographed her. The Portal credit stays.`;
}

/** The ownership sentence in the delivery emails. A mixed boat claims only what we delivered. */
export function mediaRightsSentence(ours: boolean): string {
  return ours
    ? "All photos and videos remain the intellectual property of YachtPics."
    : "The photos and videos YachtPics delivered remain the intellectual property of YachtPics.";
}

/** Browser: a listing's media credit, from GET /api/listings/[id]/media-credit. Null when it can't be read. */
export async function fetchMediaCredit(listingId: string): Promise<MediaCredit | null> {
  try {
    const res = await fetch(`/api/listings/${encodeURIComponent(listingId)}/media-credit`, { cache: "no-store" });
    if (!res.ok) return null;
    const d = (await res.json()) as Partial<MediaCredit>;
    if (!d || !Array.isArray(d.theirPhotoIds) || !Array.isArray(d.theirVideoIds) || !d.photos || !d.videos) return null;
    return d as MediaCredit;
  } catch {
    return null;
  }
}
