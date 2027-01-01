/**
 * The thumbnail the Portal sets on a YouTube video, and where that choice (and
 * the keywords) is kept. Pure: no I/O, checked by scripts/youtube_extras_check.ts.
 * The picture itself is made in ./thumbnailImage.ts; the job that sends it is
 * src/lib/jobs/youtubeUpload.ts.
 *
 * Where things live (no columns of their own in youtube_uploads):
 *   jobs.params   { uploadId, tags?, thumbnailPhotoId? }: written once, when the
 *                 upload is queued; a later batch or a retry reads the same row.
 *   jobs.cursor   { ..., thumbnail? }: how the one attempt went. Saved as "trying"
 *                 before the attempt, so a batch that dies never sends it twice.
 */
import { sanitizeTags } from "./metadata";

/** YouTube's recommended size; 2 MB is its limit for the file. */
export const THUMBNAIL_W = 1280;
export const THUMBNAIL_H = 720;
export const THUMBNAIL_MAX_BYTES = 2_000_000;

export type Crop = { left: number; top: number; width: number; height: number };

/** The largest centered 16:9 piece of an upright w × h photo. It is then resized to 1280 × 720. */
export function thumbnailCrop(w: number, h: number): Crop {
  const ratio = THUMBNAIL_W / THUMBNAIL_H;
  const width = Math.max(1, Math.min(w, Math.round(h * ratio)));
  const height = Math.max(1, Math.min(h, Math.round(w / ratio)));
  return { left: Math.floor((w - width) / 2), top: Math.floor((h - height) / 2), width, height };
}

// ─── the choice, in the job's params ────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isPhotoId(x: unknown): x is string {
  return typeof x === "string" && UUID.test(x);
}

export type UploadExtras = { tags: string[]; thumbnailPhotoId: string | null };

/** The params of a youtube_upload job. Without extras they are exactly { uploadId }, as before. */
export function uploadJobParams(uploadId: string, extras: UploadExtras): Record<string, unknown> {
  const params: Record<string, unknown> = { uploadId };
  if (extras.tags.length) params.tags = extras.tags;
  if (extras.thumbnailPhotoId) params.thumbnailPhotoId = extras.thumbnailPhotoId;
  return params;
}

export function uploadExtras(params: Record<string, unknown> | null | undefined): UploadExtras {
  const id = params?.thumbnailPhotoId;
  return { tags: sanitizeTags(params?.tags), thumbnailPhotoId: isPhotoId(id) ? id : null };
}

// ─── how it went, in the job's cursor ───────────────────────────────────────

/** "trying" that never became anything else = the batch died during the attempt. */
export type ThumbnailState = "trying" | "set" | "not_allowed" | "failed";
const STATES: ThumbnailState[] = ["trying", "set", "not_allowed", "failed"];

export function thumbnailState(cursor: unknown): ThumbnailState | null {
  const t = cursor && typeof cursor === "object" ? (cursor as { thumbnail?: unknown }).thumbnail : null;
  return STATES.indexOf(t as ThumbnailState) >= 0 ? (t as ThumbnailState) : null;
}

/** Once per upload: a photo was chosen and no attempt has been made. */
export function shouldSetThumbnail(photoId: string | null, state: ThumbnailState | null): boolean {
  return !!photoId && state === null;
}

export const THUMBNAIL_SET = "Thumbnail set.";
export const THUMBNAIL_NOT_ALLOWED =
  "YouTube kept its own thumbnail. To use your own, verify the channel's phone number at youtube.com/verify, then set it in YouTube Studio.";
export const THUMBNAIL_FAILED = "The thumbnail couldn't be set. You can set it in YouTube Studio.";
export const THUMBNAIL_UNKNOWN = "The Portal couldn't confirm the thumbnail. You can check it in YouTube Studio.";
/** At publish time: the photo was hidden, deleted or isn't this boat's. The upload goes ahead. */
export const THUMBNAIL_PHOTO_GONE = "That photo can't be used for the thumbnail, so YouTube will choose one.";

/** The line under a finished upload; null when there is nothing to say (it worked, or none was asked for). */
export function thumbnailNote(state: ThumbnailState | null): string | null {
  if (state === "not_allowed") return THUMBNAIL_NOT_ALLOWED;
  if (state === "failed") return THUMBNAIL_FAILED;
  if (state === "trying") return THUMBNAIL_UNKNOWN;
  return null;
}
