import type { Boat } from "./types";

/** "2021 Viking Convertible 58 · 58′ · Palm Beach, FL" */
export function specLine(b: Boat): string {
  return [
    [b.year, b.make, b.model || b.vessel_type].filter(Boolean).join(" "),
    b.length_ft ? `${b.length_ft}′` : null,
    b.location,
  ].filter(Boolean).join(" · ");
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "86 photos · 1 video". Empty when the counts couldn't be read. */
export function filesLine(b: Boat): string {
  return [
    b.photos === null ? null : b.photos === 0 && b.videos.length === 0 ? "No photos yet" : b.photos > 0 ? count(b.photos, "photo") : null,
    b.videos.length > 0 ? count(b.videos.length, "video") : null,
  ].filter(Boolean).join(" · ");
}
