import { creditBlock, hasContact, lengthText, makeModel, yachtpicsContact, type CarouselListing, type CreditBlock } from "@/lib/carousel/logic";
import { REEL_SHOWING_LINE } from "@/lib/reelEndCard";
import { YACHTPICS_CARD_LINES, type BrokerCard, type YpPhone } from "@/lib/yachtpicsBrand";
import { sanitizeDescription, sanitizeTitle } from "@/lib/youtube/metadata";
import type { FilmBranding } from "./config";

/**
 * The words that go with a listing film: on the picture, in the file name, on
 * YouTube. The boat's own facts, then whatever its branding adds. No function
 * here is ever handed the price or the location, and an unbranded film's
 * branding (`{ kind: "none" }`) carries no names, so none of those can slip in.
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

/** Whose film it is, with only what that branding may say. */
export type FilmBrand =
  | { kind: "none" }
  | { kind: "broker"; card: BrokerCard }
  /**
   * `credit`: the broker it was made for, or null with the credit off. `pageUrl`: her page on yachtpics.com.
   * `photographed`: we uploaded every photo in this film (src/lib/photoCredit.ts). If not, it never says we took them.
   */
  | { kind: "yachtpics"; photographed: boolean; credit: BrokerCard | null; phone: YpPhone; pageUrl: string | null };

/** The small credit in the corner of the opening photo, once the title has gone. */
export type FilmCredit = { kind: "broker"; name: string; brokerage: string } | { kind: "yachtpics"; line: string };
export type FilmCard =
  | { kind: "broker"; name: string; brokerage: string; phone: string; email: string; ask: string; /** The one quiet line at the foot; nothing else of ours is on a broker's film. */ poweredBy: string }
  | { kind: "yachtpics"; photographedFor: string; credit: CreditBlock | null; poweredBy: string; contact: string[]; hook: string };
/** Every word a film puts on the picture. The renderer has no others. */
export type FilmScreen = { title: { name: string; line: string }; credit: FilmCredit | null; card: FilmCard | null };

export function filmScreen(b: FilmBoat, brand: FilmBrand): FilmScreen {
  const title = filmTitle(b);
  if (brand.kind === "yachtpics") {
    return {
      title,
      credit: brand.photographed ? { kind: "yachtpics", line: "Photographed by YachtPics" } : null,
      card: {
        kind: "yachtpics", photographedFor: brand.photographed ? YACHTPICS_CARD_LINES.photographedFor : "", credit: creditBlock(brand.credit),
        poweredBy: YACHTPICS_CARD_LINES.poweredBy, contact: yachtpicsContact(brand.phone), hook: YACHTPICS_CARD_LINES.hook,
      },
    };
  }
  if (brand.kind === "broker" && hasContact(brand.card)) {
    const name = clean(brand.card.name), brokerage = clean(brand.card.brokerage);
    return {
      title,
      credit: name || brokerage ? { kind: "broker", name, brokerage } : null,
      card: { kind: "broker", name, brokerage, phone: clean(brand.card.phone), email: clean(brand.card.email), ask: REEL_SHOWING_LINE, poweredBy: YACHTPICS_CARD_LINES.poweredBy },
    };
  }
  return { title, credit: null, card: null };
}

/** Her page on yachtpics.com, by the rule the admin's list of live boats uses; null when she isn't on the site. */
export function boatPageUrl(l: {
  publish_to_site?: boolean | null; status?: string | null; showcase_opt_out?: boolean | null; site_page?: string | null; site_slug?: string | null;
} | null): string | null {
  if (!l || l.publish_to_site !== true || l.status !== "active" || l.showcase_opt_out !== false || !l.site_page || !l.site_slug) return null;
  return `https://www.yachtpics.com/${l.site_page}/${l.site_slug}/index.html`;
}

const FILE_TAG: Record<FilmBranding, string> = { none: "", broker: " (broker)", yachtpics: " (YachtPics)" };

/** `2024 Westport 135 Chaos - Listing film.mp4`, in characters every computer accepts. */
export function filmFileName(b: FilmBoat, branding: FilmBranding = "none"): string {
  const safe = [boatWords(b), clean(b.vessel_name)].filter(Boolean).join(" ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 .&-]+/gi, " ").replace(/\s+/g, " ").replace(/^[ .-]+|[ .-]+$/g, "")
    .slice(0, 100).trim();
  return `${safe ? `${safe} - ` : ""}Listing film${FILE_TAG[branding]}.mp4`;
}

/** `2024 Westport 135 "Chaos"` */
export function filmYouTubeTitle(b: FilmBoat): string {
  const name = clean(b.vessel_name).replace(/^"+|"+$/g, "");
  return sanitizeTitle([boatWords(b), name ? `"${name}"` : ""].filter(Boolean).join(" ")) || "Yacht walk-through";
}

export function filmYouTubeDescription(b: FilmBoat, brand: FilmBrand = { kind: "none" }): string {
  const { name, line } = filmTitle(b);
  const about = [name ? `A walk-through of ${name}.` : "A walk-through of the boat.", line];
  const who = (c: BrokerCard | null) => [clean(c?.name), clean(c?.brokerage)].filter(Boolean).join(", ");
  let more: string[] = [];
  if (brand.kind === "broker") more = [who(brand.card), clean(brand.card.phone), clean(brand.card.email)];
  if (brand.kind === "yachtpics") {
    const credited = who(brand.credit);
    more = [
      credited && brand.photographed ? `${YACHTPICS_CARD_LINES.photographedFor} ${credited}` : credited,
      brand.photographed ? "Photography by YachtPics \u00b7 yachtpics.com" : "",
      brand.pageUrl ? `See her on our site: ${brand.pageUrl}` : "",
    ];
  }
  const block = (lines: string[]) => lines.filter(Boolean).join("\n");
  return sanitizeDescription([block(about), block(more)].filter(Boolean).join("\n\n"));
}
