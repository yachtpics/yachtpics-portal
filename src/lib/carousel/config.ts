/**
 * Carousel (Dec 21, 2026): a swipeable Instagram photo post made from a
 * listing's photos. The one place for its switch, sizes and looks. Safe to
 * import anywhere (no secrets, no server-only imports, no DOM).
 *
 * Everything is drawn in the browser and nothing is saved on the server.
 *
 * Phase 1: ADMINS ONLY. Before CAROUSEL_FOR_BROKERS flips to true, the broker
 * Help page and the PDF guide are updated in the same change (CLAUDE.md, Help
 * page rule).
 */

import { YACHTPICS_COLORS } from "@/lib/yachtpicsBrand";

/** Carousel for brokers. false = admins only. */
export const CAROUSEL_FOR_BROKERS = false;

/**
 * May this viewer open the tool? Taking slides off the page is a second
 * question, answered by the reel maker's own allowance (GET /api/reels/claim,
 * src/lib/reelAllowance.ts) in CarouselMaker.
 */
export function carouselOpenFor(viewer: { isAdmin: boolean }): boolean {
  return viewer.isAdmin || CAROUSEL_FOR_BROKERS;
}

/**
 * Is this carousel branded as YachtPics? Our own advertising, so admins only,
 * whatever CAROUSEL_FOR_BROKERS says; `isAdmin` comes from the server page.
 */
export function yachtpicsBranded(viewer: { isAdmin: boolean }, wanted: boolean): boolean {
  return viewer.isAdmin && wanted;
}

/** Instagram portrait, 4:5. */
export const SLIDE_W = 1080;
export const SLIDE_H = 1350;
export const SLIDE_JPEG_QUALITY = 0.9;

/** Slides in one carousel, the contact card included. Instagram allows more; ten is ours. */
export const CAROUSEL_MIN_SLIDES = 2;
export const CAROUSEL_MAX_SLIDES = 10;
/** Photos picked when the tool opens. */
export const CAROUSEL_DEFAULT_PHOTOS = 8;

export type CarouselLook = "dark" | "light";
export const CAROUSEL_LOOKS: { key: CarouselLook; label: string }[] = [
  { key: "dark", label: "Dark" },
  { key: "light", label: "Light" },
];

/** How the cover shows its photo. Whole is the default: a wide profile loses her bow or stern in a 4:5 crop. */
export type CarouselCover = "whole" | "fill";
export const CAROUSEL_COVERS: { key: CarouselCover; label: string }[] = [
  { key: "whole", label: "Whole photo" },
  { key: "fill", label: "Fill the frame" },
];

export type CarouselChoices = { look: CarouselLook; cover: CarouselCover; contact: boolean };
export const CAROUSEL_DEFAULTS: CarouselChoices = { look: "dark", cover: "whole", contact: true };

/** What this browser remembered, checked; anything missing or odd is the default. */
export function parseChoices(raw: string | null | undefined): CarouselChoices {
  let d: Partial<Record<keyof CarouselChoices, unknown>> | null = null;
  try { d = JSON.parse(raw || "{}"); } catch { /* defaults */ }
  return {
    look: d?.look === "light" ? "light" : CAROUSEL_DEFAULTS.look,
    cover: d?.cover === "fill" ? "fill" : CAROUSEL_DEFAULTS.cover,
    contact: d?.contact !== false,
  };
}

export type CarouselPalette = {
  /** The matte. */
  ground: string;
  text: string;
  soft: string;
  quiet: string;
  /** Hairlines. */
  rule: string;
  /** YachtPics' brass, on the YachtPics card only: YACHTPICS_COLORS on Dark, its readable step (accent-700) on Light. */
  accent: string;
};

// A 2D context can't read Tailwind, so these mirror tailwind.config.ts:
// ink-950 / ink-900, and the warm off-white the logo plate already uses.
export const CAROUSEL_PALETTE: Record<CarouselLook, CarouselPalette> = {
  dark: {
    ground: "#050b14",
    text: "#ffffff",
    soft: "rgba(255,255,255,0.72)",
    quiet: "rgba(255,255,255,0.50)",
    rule: "rgba(255,255,255,0.32)",
    accent: YACHTPICS_COLORS.accent ?? "#c39e4e",
  },
  light: {
    ground: "#f6f4ef",
    text: "#0c1420",
    soft: "rgba(12,20,32,0.72)",
    quiet: "rgba(12,20,32,0.58)",
    rule: "rgba(12,20,32,0.30)",
    accent: "#84662a",
  },
};
