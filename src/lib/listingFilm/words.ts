import { lengthText, makeModel, type CarouselListing } from "@/lib/carousel/logic";
import { sanitizeDescription, sanitizeTitle } from "@/lib/youtube/metadata";

/**
 * The words that go with a listing film: on the picture, in the file name, on
 * YouTube. The boat's own facts only. These functions are never handed the
 * broker, the price or the location, so none of those can slip in.
 */
export type FilmBoat = Pick<CarouselListing, "vessel_name" | "year" | "make" | "model" | "length_ft">;

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const facts = (b: FilmBoat): CarouselListing => ({ ...b, location: null });
const yearText = (b: FilmBoat) => (b.year && b.year > 0 ? String(b.year) : "");

/** "2024 Westport 135": the length stands in when the listing has no model. */
function boatWords(b: FilmBoat): string {
  const n = Number(b.length_ft);
  const size = !clean(b.model) && Number.isFinite(n) && n > 0 ? String(Math.round(n)) : "";
  return [yearText(b), makeModel(facts(b)), size].filter(Boolean).join(" ");
}

/** The title on the first and last photos: her name, then "2024 · 135′ · Westport 135". */
export function filmTitle(b: FilmBoat): { name: string; line: string } {
  const boat = makeModel(facts(b));
  const name = clean(b.vessel_name);
  // A boat without a name is headlined by builder and model: don't repeat them.
  return {
    name: name || boat,
    line: [yearText(b), lengthText(facts(b)), name ? boat : ""].filter(Boolean).join(" \u00b7 "),
  };
}

/** `2024 Westport 135 Chaos - Listing film.mp4`, in characters every computer accepts. */
export function filmFileName(b: FilmBoat): string {
  const safe = [boatWords(b), clean(b.vessel_name)].filter(Boolean).join(" ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 .&-]+/gi, " ").replace(/\s+/g, " ").replace(/^[ .-]+|[ .-]+$/g, "")
    .slice(0, 100).trim();
  return `${safe ? `${safe} - ` : ""}Listing film.mp4`;
}

/** `2024 Westport 135 "Chaos"` */
export function filmYouTubeTitle(b: FilmBoat): string {
  const name = clean(b.vessel_name).replace(/^"+|"+$/g, "");
  return sanitizeTitle([boatWords(b), name ? `"${name}"` : ""].filter(Boolean).join(" ")) || "Yacht walk-through";
}

export function filmYouTubeDescription(b: FilmBoat): string {
  const { name, line } = filmTitle(b);
  return sanitizeDescription([name ? `A walk-through of ${name}.` : "A walk-through of the boat.", line].filter(Boolean).join("\n"));
}
