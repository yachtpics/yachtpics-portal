import { roomLabel } from "@/lib/reelStyles";
import {
  LOGO_PLATE_COLOR, analyseLogoContrast, downsampleRgba, hexToRgb, isDarkBackground, relLuminance,
} from "@/lib/logoContrast";
import { YACHTPICS_CARD, YACHTPICS_PHONES, type BrokerCard, type YpPhone } from "@/lib/yachtpicsBrand";
import { YP_LOGO_DARK, YP_LOGO_WHITE, plateIsLight } from "@/lib/reelLogoStack";
import { CAROUSEL_DEFAULT_PHOTOS } from "./config";

/**
 * Carousel, the parts with no drawing in them: which photos to start with, the
 * words on the slides, the caption, the file names. Pure, so
 * scripts/carousel_check.ts can test it under Node.
 */

/** The listing fields a carousel may use. There is deliberately no price here. */
export type CarouselListing = {
  vessel_name: string | null;
  year: number | null;
  make: string | null;
  model: string | null;
  length_ft: number | string | null;
  location: string | null;
};

// ─── words ──────────────────────────────────────────────────────────────────

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** "Viking 72 Convertible", without saying the builder twice when the model already does. */
export function makeModel(l: CarouselListing): string {
  const make = clean(l.make), model = clean(l.model);
  if (make && model && (`${model} `).toLowerCase().indexOf(`${make} `.toLowerCase()) === 0) return model;
  return [make, model].filter(Boolean).join(" ");
}

export function lengthText(l: CarouselListing): string {
  const n = Number(l.length_ft);
  return Number.isFinite(n) && n > 0 ? `${Math.round(n * 10) / 10}\u2032` : "";
}

/** The cover's headline: her name, or builder and model for a boat without one. "" if neither. */
export function coverName(l: CarouselListing): string {
  return clean(l.vessel_name) || makeModel(l);
}

/**
 * The line under the name, as segments ("2019 Viking 72 Convertible", "72′",
 * "Palm Beach, Florida"). Only what the listing has; never a price.
 */
export function specSegments(l: CarouselListing): string[] {
  const year = l.year && l.year > 0 ? String(l.year) : "";
  // A boat without a name is headlined by builder and model: don't repeat them.
  const boat = [year, clean(l.vessel_name) ? makeModel(l) : ""].filter(Boolean).join(" ");
  return [boat, lengthText(l), clean(l.location)].filter(Boolean);
}

/** The photographer's shorthand, as a buyer would say it. Everything else is shown as labeled. */
const LABEL_WORDS: Record<string, string> = {
  "PROFILES": "PROFILE",
  "PROFILES RUNNING": "RUNNING",
};

/** The label under a photo, from its category; null when it has none (or "Other"). Same rule as the reel's room labels. */
export function slideLabel(category: string | null | undefined): string | null {
  const l = roomLabel(category);
  return l ? LABEL_WORDS[l] ?? l : null;
}

/**
 * The caption the box opens with, from the listing's own fields. Same shape as
 * the draft a listing reel is published with (socialCaption in ReelMaker).
 * "Write with AI" replaces it through the reel-copy route. Branded as
 * YachtPics it keeps the broker's credit and adds that draft's Portal line.
 */
export function draftCaption(l: CarouselListing, broker: Pick<BrokerCard, "name" | "brokerage"> | null, branded = false): string {
  const lines: string[] = [];
  const name = clean(l.vessel_name);
  if (name) lines.push(name);
  const spec = [[l.year && l.year > 0 ? String(l.year) : "", makeModel(l)].filter(Boolean).join(" "), lengthText(l)].filter(Boolean).join(" \u00b7 ");
  if (spec) lines.push(spec);
  const where = clean(l.location);
  if (where) lines.push(where);
  const who = [clean(broker?.name), clean(broker?.brokerage)].filter(Boolean).join(", ");
  const offered = who ? `Presented by ${who}.` : "";
  return [lines.join("\n"), [offered, branded ? "Delivered through the YachtPics Portal." : ""].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
}

/** The broker as the YachtPics card credits them; null when there is nobody to name. */
export type CreditBlock = { name: string; brokerage: string; contact: string[] };
export function creditBlock(card: Pick<BrokerCard, "name" | "brokerage" | "phone" | "email"> | null): CreditBlock | null {
  const name = clean(card?.name), brokerage = clean(card?.brokerage);
  // "Photographed for" over a bare phone number says nothing.
  if (!name && !brokerage) return null;
  return { name, brokerage, contact: [clean(card?.phone), clean(card?.email)].filter(Boolean) };
}

/** YachtPics' own line: the picked number, then the site. */
export function yachtpicsContact(phone: YpPhone): string[] {
  return [YACHTPICS_PHONES[phone].phone, clean(YACHTPICS_CARD.website)].filter(Boolean);
}

export type CreditOption = { id: string; name: string; isOwner: boolean };
/** Who an admin may pick to credit: the owner and co-brokers, when there is a choice. Nobody else gets one (the reel's rule). */
export function creditChoices(viewer: { isAdmin: boolean }, options: CreditOption[] | null): CreditOption[] {
  return viewer.isAdmin && options && options.length > 1 ? options : [];
}

/** Is there enough on the broker's card to sign the post with? */
export function hasContact(card: BrokerCard | null): card is BrokerCard {
  return !!card && !!(clean(card.name) || clean(card.brokerage) || clean(card.phone) || clean(card.email));
}

/** An email too long for one line breaks after the "@", never inside a name: ["eleanor@", "harborandco.com"]. */
export function emailParts(email: string): string[] {
  const at = email.lastIndexOf("@");
  return at > 0 && at < email.length - 1 ? [email.slice(0, at + 1), email.slice(at + 1)] : [email];
}

// ─── files ──────────────────────────────────────────────────────────────────

/** 01.jpg … 10.jpg, so any app lists them in order. */
export function slideFileName(index: number): string {
  const n = index + 1;
  return `${n < 10 ? "0" : ""}${n}.jpg`;
}

/** "family-tradition-carousel.zip" (named the way reel files are). */
export function carouselZipName(l: CarouselListing): string {
  const slug = coverName(l)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return `${slug || "listing"}-carousel.zip`;
}

// ─── the first pick ─────────────────────────────────────────────────────────

export type PickablePhoto = { id: string; category?: string | null; is_visible?: boolean | null };

/** What a good carousel shows, most wanted first; within each, the best room first. */
const WANTED: string[][] = [
  ["Profiles Running", "Profiles", "Aerial", "Bow", "Foredeck", "Stern", "Port", "Starboard"],
  ["Salon", "Skylounge", "Cabin"],
  ["Galley", "Dining", "Dinette"],
  ["Helm", "Pilothouse", "Wheelhouse", "Enclosed Flybridge", "Command Deck", "Bridge Deck", "Console", "Second Steering Station", "Navigation Station", "Flybridge"],
  ["Master Stateroom", "On Deck Master Stateroom", "VIP Stateroom", "Stateroom", "Forward Stateroom", "Guest Stateroom",
    "Port Guest Stateroom", "Starboard Guest Stateroom", "Fwd Port Guest Stateroom", "Fwd Starboard Guest Stateroom",
    "Mid Port Guest Stateroom", "Mid Starboard Guest Stateroom", "Aft Port Guest Stateroom", "Aft Starboard Guest Stateroom",
    "Forward Cabin", "Aft Cabin"],
  ["Cockpit", "Aft Deck", "Flybridge", "Sun Deck", "Beach Club", "Swim Platform", "Skylounge Aft Deck", "Enclosed Flybridge Aft Deck", "Bridge Deck Aft", "Seating"],
  ["Engine Room", "Port Engine Room", "Starboard Engine Room", "Engines", "Engine"],
];

/** Honest photos that don't earn a place in a short post unless nothing else is left. */
const PLAIN = /\bhead$|laundry|crew|captain|electrical|mechanical|machinery|machine space|generator|lazarette|storage|^covers$|companionway|passageway|pantry|^other$/i;

const key = (c: string | null | undefined) => (c ?? "").trim().toLowerCase();

/** `n` items spread evenly across `list`, in its order. */
function spread<T>(list: T[], n: number): T[] {
  if (n <= 0) return [];
  if (list.length <= n) return list.slice();
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(list[Math.floor(((i + 0.5) * list.length) / n)]);
  return out;
}

/**
 * The photos a new carousel opens with: the cover, then one of each wanted
 * space, then an even spread of the rest up to `count`. `photos` is the
 * listing's own order (src/lib/photoOrder.ts, cover first); the slides keep
 * that order, so the post walks the boat the way the slideshow does.
 */
export function pickDefaultPhotos(photos: PickablePhoto[], heroId: string | null, count: number = CAROUSEL_DEFAULT_PHOTOS): string[] {
  const shown = photos.filter((p) => p.is_visible !== false);
  if (shown.length === 0 || count <= 0) return [];
  const cover = shown.filter((p) => p.id === heroId)[0] ?? shown[0];

  const taken: Record<string, true> = { [cover.id]: true };
  const usedCategories: Record<string, true> = {};
  if (key(cover.category)) usedCategories[key(cover.category)] = true;
  let n = 1;
  const take = (p: PickablePhoto) => {
    taken[p.id] = true;
    if (key(p.category)) usedCategories[key(p.category)] = true;
    n++;
  };

  for (let g = 0; g < WANTED.length && n < count; g++) {
    // Prefer a space the post doesn't show yet (a second profile is the last resort).
    const free = shown.filter((p) => !taken[p.id]);
    const names = WANTED[g].map((c) => c.toLowerCase());
    const find = (repeat: boolean) => {
      for (let i = 0; i < names.length; i++) {
        if (!repeat && usedCategories[names[i]]) continue;
        const hit = free.filter((p) => key(p.category) === names[i])[0];
        if (hit) return hit;
      }
      return null;
    };
    const hit = find(false) ?? find(true);
    if (hit) take(hit);
  }

  // Still short: spaces not shown yet, then second looks, then the plain ones.
  const tiers: ((p: PickablePhoto) => boolean)[] = [
    (p) => !PLAIN.test(key(p.category)) && !!key(p.category) && !usedCategories[key(p.category)],
    (p) => !PLAIN.test(key(p.category)),
    () => true,
  ];
  for (let t = 0; t < tiers.length && n < count; t++) {
    spread(shown.filter((p) => !taken[p.id] && tiers[t](p)), count - n).forEach(take);
  }

  return [cover.id].concat(shown.filter((p) => taken[p.id] && p.id !== cover.id).map((p) => p.id));
}

// ─── the logo on the matte ──────────────────────────────────────────────────

/** Ink plate behind a white logo on the Light look; the usual warm plate behind a dark one on Dark. */
export const LOGO_PLATE_INK = "#0c1420";

/**
 * The plate a logo needs to read on `groundHex`, or null. Dark grounds use the
 * Portal's own rule (src/lib/logoContrast.ts). That rule never plates a light
 * ground, where a white logo would vanish, so this adds the mirror case.
 */
export function logoPlateColor(rgba: ArrayLike<number>, w: number, h: number, groundHex: string): string | null {
  if (isDarkBackground(groundHex)) return analyseLogoContrast(rgba, w, h, groundHex).needsPlate ? LOGO_PLATE_COLOR : null;
  const bg = hexToRgb(groundHex);
  if (!bg || w <= 0 || h <= 0) return null;
  const bgL = relLuminance(bg[0], bg[1], bg[2]);
  const small = downsampleRgba(rgba, w, h);
  const total = small.w * small.h;
  let opaque = 0, low = 0;
  for (let i = 0; i < total * 4; i += 4) {
    if (small.data[i + 3] < 102) continue;
    opaque++;
    const L = relLuminance(small.data[i], small.data[i + 1], small.data[i + 2]);
    if ((Math.max(L, bgL) + 0.05) / (Math.min(L, bgL) + 0.05) < 1.6) low++;
  }
  // Mostly pale, and not a picture with its own white box.
  if (opaque === 0 || opaque / total >= 0.9) return null;
  return low / opaque >= 0.5 ? LOGO_PLATE_INK : null;
}

// ─── the YachtPics logo ─────────────────────────────────────────────────────

/** White logo or dark, by what is behind it, on the reel's own light / dark line (plateIsLight). */
export function yachtpicsMark(groundHex: string): "white" | "dark" {
  return plateIsLight(groundHex) ? "dark" : "white";
}
export const YACHTPICS_MARK_URL = { white: YP_LOGO_WHITE, dark: YP_LOGO_DARK };

/** The average color of some pixels, as #rrggbb. */
export function meanHex(rgba: ArrayLike<number>): string {
  const sum = [0, 0, 0];
  const n = Math.floor(rgba.length / 4);
  for (let i = 0; i < n * 4; i += 4) { sum[0] += rgba[i]; sum[1] += rgba[i + 1]; sum[2] += rgba[i + 2]; }
  return "#" + sum.map((v) => { const h = Math.round(n ? v / n : 0).toString(16); return h.length < 2 ? `0${h}` : h; }).join("");
}
