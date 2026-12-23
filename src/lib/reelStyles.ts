/**
 * Reel looks — the thirteen ways a listing film can present itself (seven on a
 * 16:9 film: Stack, Stack Underway, Marquee, Marquee Still, Logo stack and
 * Blur scroll are reel-only).
 * Walkthrough and Underway (the depth looks) are admins-only until
 * DEPTH_LOOKS_SUBSCRIBER_OPEN_AT for subscribers (Mon Oct 5 2026, 9:00 AM ET)
 * and DEPTH_LOOKS_OPEN_AT for everyone (Fri Oct 9) — @/lib/depthLooksRelease.
 * Stack Underway is admins-only, always (`adminOnly`).
 *
 * Drawn from how the top houses actually publish. Three conventions from that
 * research shaped all of this:
 *
 *  1. Never open on a card. The photograph is on screen in frame one and the
 *     title fades up over it. A logo card burns the seconds that decide whether
 *     anyone watches at all.
 *  2. Consistency reads as intent. Every photo in a reel moves the same amount,
 *     with the same easing. Random per-photo variation is the tell of a
 *     template — the thing these brokers are paying us not to look like.
 *  3. Restraint scales with price. The most expensive-looking work is the least
 *     decorated: a hairline, wide tracking, and room to breathe.
 *
 * Each style is a complete point of view, not a color swap — different
 * backdrop, typography, alignment and motion. A broker picks the one that suits
 * the boat: a 120' tri-deck and a classic sloop should not present alike.
 */

export type StyleKey = "editorial" | "cinematic" | "walkthrough" | "underway" | "gallery" | "classic" | "energy" | "stack" | "stack_underway" | "marquee" | "marquee_still" | "logo_stack" | "blur_scroll";

export type Backdrop =
  | "scrim"      // full-bleed photo, type grounded on a bottom-up gradient
  | "letterbox"  // 1.85:1 window, type in the black bar below it (reels only)
  | "inset"      // photo inset on a light ground, type beneath
  | "plate";     // photo above a solid color plate, type on the plate (Marquee)

export type ReelStyle = {
  key: StyleKey;
  name: string;
  /** One line for the picker — what it is, not how it's built. */
  blurb: string;
  /** Ground: letterbox bars, plate, or the page behind an inset photo. */
  ground: string;
  /** Primary type color. */
  text: string;
  soft: string;
  quiet: string;
  accent: string;
  /** True when the ground is light — flips shadows and scrims. */
  light: boolean;
  backdrop: Backdrop;
  /** Headline family + how the vessel name is cased. */
  serifHeadline: boolean;
  headline: "editorial" | "caps" | "sentence" | "title";
  align: "center" | "left";
  rule: "single" | "double" | "none";
  /** Headline tracking, in px at a 1080 short edge. */
  headTrack: number;
  /**
   * Headline weight for the sans looks. The serif looks ignore this (the serif
   * carries its own weight logic). 300 is the light, modern-brochure register;
   * 800 is the sportfish poster.
   */
  headWeight?: number;
  /** Total push-in over a photo's time on screen. Never past 0.14. */
  zoom: number;
  /** Multiplier on the format's base hold — slower styles linger. */
  holdScale: number;
  /**
   * How one photo gives way to the next. "dissolve" is the soft crossfade;
   * "punch" is a hard cut with a quick zoom that settles — the language of a
   * fast boat, not a tri-deck.
   */
  cut: "dissolve" | "punch";
  /**
   * "single": one photograph at a time, the classic film. "stack": three
   * horizontal bands, one swapping per beat — every landscape photo shown
   * whole, three views of the boat on screen at once. Reels only; on a 16:9
   * film a stack look behaves as "single".
   *
   * "marquee": a split screen that never cuts — hero photographs crossfading
   * in a top band, the title on a plate in the middle, the rest of the boat
   * one photograph at a time in a band below. Reels only; not on a film.
   *
   * "logo_stack" (Nov 7): Stack's bands, two of them — photographs above and
   * below, swapping on Stack's beat, the top and bottom a beat apart — with
   * the brokerage logo held in a middle band that never changes
   * (@/lib/reelLogoStack). Reels only, photographs only.
   *
   * "blur_scroll" (Nov 7): the cover blurred behind everything, crossfading
   * to another photograph every few seconds, and the listing's photographs
   * drifting up over it
   * (@/lib/reelBlurScroll) — one column of tilted, overlapping instant
   * prints. Reels only, photographs only.
   */
  layout?: "single" | "stack" | "marquee" | "logo_stack" | "blur_scroll";
  /**
   * Marquee layout only: the top band holds the cover photograph alone, dead
   * still — no drift, no zoom, no crossfade — and every other photograph
   * goes to the bottom band. Marquee Still sets it; plain Marquee rotates heroes.
   */
  heroStill?: boolean;
  /**
   * "burst": a three-photo flash burst straight after the title — the
   * near-subliminal cuts that stop a thumb in the first three seconds.
   */
  hook?: "none" | "burst";
  /**
   * Run the thirds movement — stretches where photographs are PLACED in the
   * top, middle or bottom third of the frame rather than filling it, with the
   * look's own ground around them.
   *
   *  "single" — one photograph on screen at a time, each landing somewhere
   *    the last one wasn't, empty ground between. Kept as an option, but no
   *    look uses it now: on a phone, two thirds of the frame sitting empty
   *    wastes the few seconds a reel gets. Charlie's call — "we need to keep
   *    it full for the short amount of time we have".
   *
   *  "wall" — they arrive one by one and STAY: top, then middle, then bottom,
   *    three on screen together, then the wall clears. At Energy's pace
   *    "single" reads as flicker — a photograph is gone before the eye has
   *    settled on it. Building the wall gives it something to hold.
   *
   * Not for Cinematic or Gallery: their window IS the composition, and moving
   * the picture around inside it would argue with the look. Not for Stack
   * either, which already owns the divided frame.
   */
  thirds?: "single" | "wall";
  /**
   * How each photograph moves while it holds. Left out, it is the flat zoom
   * every look has always had: the whole picture scaled by `zoom`. "depth"
   * moves a camera through the photograph instead — near things grow and
   * shift faster than far things, the way a room does when you walk through
   * it — using a depth map estimated from the photograph in the browser
   * (@/lib/depthMotion). Which move each photograph gets, and how far, is
   * decided there; `zoom` is then only the flat zoom used where depth can't
   * be read. Every pixel still comes from the photograph.
   */
  motion?: "depth";
  /**
   * How one photograph gives way to the next, beyond `cut`. Left out, every
   * join is the look's own cut. "varied" (Underway) lets the join answer the
   * two photographs either side of it: a dip to the ground when the film
   * steps between outside and inside the boat, a soft wipe out of a
   * photograph whose camera was gliding sideways (travelling the way the
   * camera was), a dissolve otherwise. Same length as the dissolve, so the
   * timeline is unchanged; only joins between two full-frame photographs.
   * On Stack Underway (with `stackDepth: "main"`) the same choice applies
   * to every join between units (a run judged by its middle band) and, per
   * band, to the swaps inside a run, each at its own length (ReelMaker).
   */
  joins?: "varied";
  /**
   * Stack layout only. "main": the depth engine's camera move (the same
   * engine and move choice as Walkthrough/Underway) on the Stack's main
   * photographs — every full-frame photograph (the title photo, the
   * breathers between runs, the landing) and, inside a run, the middle band
   * (the main band — the centre of the frame). The top and bottom bands keep
   * Stack's own push: depth in all three would be ~3× the render cost, and
   * barely readable in a thin band. Where depth can't be read, Stack's
   * normal motion. Not `motion: "depth"` on purpose — that field means a
   * single-photo depth look and carries the broker release.
   */
  stackDepth?: "main";
  /**
   * Shown to admins only, always — not part of any broker release. A broker
   * who somehow has the look selected is put back on Editorial.
   */
  adminOnly?: boolean;
};

/** True when a render of this look reads depth (the depth looks, and Stack Underway's main photographs). */
export function readsDepth(st: ReelStyle): boolean {
  return st.motion === "depth" || st.stackDepth === "main";
}

/**
 * Everything Marquee and Marquee Still share — palette, type, pace. Only the
 * name, blurb and `heroStill` differ, so a color change lands on both.
 */
/**
 * Everything Walkthrough and Underway share — palette, type, motion. The
 * name, blurb, pace and how photographs join differ, so a color change
 * lands on both.
 */
const DEPTH_LOOK: Omit<ReelStyle, "key" | "name" | "blurb" | "holdScale"> = {
  ground: "#000000",
  text: "#ffffff",
  soft: "rgba(255,255,255,0.72)",
  quiet: "rgba(255,255,255,0.48)",
  accent: "#c9b183",
  light: false,
  // Full-bleed on a reel and a film alike: the depth move needs the whole
  // frame, and a letterbox would cut away most of what it moves through.
  backdrop: "scrim",
  serifHeadline: true,
  headline: "caps",
  align: "center",
  rule: "none",
  headTrack: 11,
  // Only the fallback: the flat zoom a photograph gets if its depth can't be
  // read (or the browser can't run the engine). The depth moves and their
  // strength live in @/lib/depthMotion (MOVES, SCORE_FULL…), per photograph.
  zoom: 0.085,
  cut: "dissolve",
  layout: "single",
  hook: "none",
  motion: "depth",
};

const MARQUEE_LOOK: Omit<ReelStyle, "key" | "name" | "blurb"> = {
  ground: "#0b1118",
  text: "#ffffff",
  soft: "rgba(255,255,255,0.84)",
  quiet: "rgba(255,255,255,0.60)",
  accent: "#d4b877",
  light: false,
  backdrop: "plate",
  serifHeadline: true,
  headline: "caps",
  align: "center",
  // The band's own accent hairlines frame the type; a third rule inside
  // the block would only fuss it.
  rule: "none",
  headTrack: 6,
  zoom: 0.06,
  holdScale: 1,
  cut: "dissolve",
  layout: "marquee",
};

/**
 * Everything Stack and Stack Underway share — palette, type, pace, layout.
 * Only the name, blurb and Stack Underway's depth on the main photographs
 * differ, so a change to Stack lands on both.
 */
const STACK_LOOK: Omit<ReelStyle, "key" | "name" | "blurb"> = {
  ground: "#06090f",
  text: "#ffffff",
  soft: "rgba(255,255,255,0.86)",
  quiet: "rgba(255,255,255,0.62)",
  accent: "#f0b429",
  light: false,
  backdrop: "scrim",
  serifHeadline: false,
  headline: "caps",
  align: "center",
  rule: "single",
  headTrack: -2,
  headWeight: 700,
  zoom: 0.07,
  // A band swap every ~1.5s on Full: fast, but each photograph gets three
  // beats on screen before it goes, and eighteen photos land around 40s —
  // inside the band the feed rewards.
  holdScale: 0.8,
  cut: "punch",
  layout: "stack",
  hook: "burst",
};

export const REEL_STYLES: Record<StyleKey, ReelStyle> = {
  /**
   * Editorial — the house style, and the default.
   *
   * Modelled on Edmiston's headline grammar: an italic lowercase lead-in
   * against the vessel name in caps, closed with a full stop. The period is
   * doing real work — it reads as a statement rather than a label.
   */
  editorial: {
    key: "editorial",
    name: "Editorial",
    blurb: "Serif caps on a soft gradient. The brokerage-brochure look.",
    ground: "#050b14",
    text: "#ffffff",
    soft: "rgba(255,255,255,0.86)",
    quiet: "rgba(255,255,255,0.62)",
    accent: "#dfc98a",
    light: false,
    backdrop: "scrim",
    serifHeadline: true,
    headline: "editorial",
    align: "center",
    rule: "single",
    headTrack: 3,
    zoom: 0.08,
    holdScale: 1,
    cut: "dissolve",
    thirds: "wall",
  },

  /**
   * Cinematic — letterboxed, and the quietest of the looks.
   *
   * On a reel the photograph never carries type — not the name, not a room
   * caption. It sits in a widescreen window with everything in the bar
   * beneath. On a film (already widescreen) the bars would only shrink the
   * picture, so it keeps the type and the slow motion over a gradient
   * instead. Widest tracking, thinnest weight, least movement. Best on a big
   * boat with big photography.
   */
  cinematic: {
    key: "cinematic",
    name: "Cinematic",
    blurb: "Letterboxed on reels, wide-tracked, slow. The quietest of the looks.",
    ground: "#000000",
    text: "#ffffff",
    soft: "rgba(255,255,255,0.72)",
    quiet: "rgba(255,255,255,0.48)",
    accent: "#c9b183",
    light: false,
    backdrop: "letterbox",
    serifHeadline: true,
    headline: "caps",
    align: "center",
    rule: "none",
    headTrack: 11,
    zoom: 0.05,
    holdScale: 1.15,
    cut: "dissolve",
  },

  /**
   * Walkthrough — the camera moves through the photograph.
   *
   * Cinematic's palette and type, full-bleed, with a different kind of
   * motion: instead of enlarging the picture, a camera travels through it,
   * so the chair in the foreground passes by faster than the windows behind
   * it. That parallax is what reads as being aboard rather than looking at a
   * print. The moves vary — walking in on an arc, gliding past, rising,
   * a diagonal, walking back out — chosen photograph by photograph, never the
   * same twice running, each given as much movement as that photograph can
   * take. A depth map for each photograph is estimated in the broker's own
   * browser before the render starts (several seconds a photo). Quiet and
   * slow, dissolves only: suited to a big yacht with big photography. No
   * thirds and no burst — the motion is the point, and it needs the frame.
   */
  walkthrough: {
    ...DEPTH_LOOK,
    key: "walkthrough",
    name: "Walkthrough",
    blurb: "The camera moves through each photograph. Depth, not a zoom.",
    // About 3.25s a photo on a film — the pace of the sample Charlie
    // approved — and 2.4s on a Full reel of up to eighteen.
    holdScale: 1.25,
  },

  /**
   * Underway — Walkthrough's moves, cut for the feed.
   *
   * The same camera moves, a little quicker, and the joins answer the
   * photographs: a dip to black stepping between outside and inside the boat,
   * a soft wipe out of a photograph that was gliding past (carrying the
   * movement on), a dissolve otherwise. Reels and films alike.
   */
  underway: {
    ...DEPTH_LOOK,
    key: "underway",
    name: "Underway",
    blurb: "Walkthrough's moves with wipes and dips between rooms. Made for social.",
    holdScale: 1.15,
    joins: "varied",
  },

  /**
   * Gallery — light, and the only one that isn't dark.
   *
   * Warm off-white rather than white; the photograph is shown whole, with real
   * margin, never cropped — and the type sits under it in a light sans. Reads
   * modern and understated — the register a builder's own brochure uses.
   */
  gallery: {
    key: "gallery",
    name: "Gallery",
    blurb: "Warm off-white, the whole photograph, light modern type.",
    ground: "#f4f2ed",
    text: "#141a21",
    soft: "rgba(20,26,33,0.72)",
    quiet: "rgba(20,26,33,0.52)",
    accent: "#8a6d34",
    light: true,
    backdrop: "inset",
    serifHeadline: false,
    headline: "sentence",
    align: "center",
    rule: "single",
    headTrack: -1,
    headWeight: 300,
    zoom: 0.06,
    holdScale: 0.95,
    cut: "dissolve",
  },

  /**
   * Classic — warm, lower-left, double hairline.
   *
   * For sailing yachts, classics and anything with varnish. The scrim is warmed
   * rather than neutral, the name is title case rather than shouted, and the
   * type sits lower-left like a plate on a hull.
   */
  classic: {
    key: "classic",
    name: "Classic",
    blurb: "Warm tones, title case, set lower-left. Suits classics and sail.",
    ground: "#14100a",
    text: "#fdfaf4",
    soft: "rgba(253,250,244,0.82)",
    quiet: "rgba(253,250,244,0.58)",
    accent: "#d8bd86",
    light: false,
    backdrop: "scrim",
    serifHeadline: true,
    headline: "title",
    align: "left",
    rule: "double",
    headTrack: 1,
    zoom: 0.07,
    holdScale: 1.05,
    cut: "dissolve",
    thirds: "wall",
  },

  /**
   * Energy — for the boats that go fast.
   *
   * Opens on a three-photo flash burst, then a dealt vocabulary of cuts —
   * whip, push, wipe, zoom-through, flash, a quick dissolve, a dip — never
   * the same move twice running. A soft punch-in settles on every photo.
   * The register of a good CapCut edit, without the glitches and light
   * leaks: nothing the boat didn't earn.
   */
  energy: {
    key: "energy",
    name: "Energy",
    blurb: "Whips, wipes, zoom-throughs — a different cut every time. For center consoles and sportfish.",
    ground: "#06090f",
    text: "#ffffff",
    soft: "rgba(255,255,255,0.86)",
    quiet: "rgba(255,255,255,0.62)",
    accent: "#f0b429",
    light: false,
    backdrop: "scrim",
    serifHeadline: false,
    headline: "caps",
    align: "center",
    rule: "single",
    headTrack: -2,
    headWeight: 700,
    // A soft settle, not a jolt — the cuts carry the energy now.
    zoom: 0.07,
    // ~1.7s a photo on Full: eighteen photos land near thirty seconds, the
    // floor of the band the feed rewards. The cuts supply the pace.
    holdScale: 0.9,
    cut: "punch",
    hook: "burst",
    thirds: "wall",
  },

  /**
   * Stack — the fast boat's reel, done the way the good ones are done.
   *
   * Hero frame with the name, then the frame splits
   * into three horizontal bands that whip in and swap one per beat. Every
   * landscape photograph shows whole; there are always three views of the
   * boat on screen; the frame is never empty. Timed to a 120 BPM grid so the
   * broker's track lands near the cuts. Flash as confidence, not noise — no
   * glitches, no light leaks, nothing the boat didn't earn.
   */
  stack: {
    ...STACK_LOOK,
    key: "stack",
    name: "Stack",
    blurb: "Three bands trading on the beat, with full-frame breaks. For go-fasts.",
  },

  /**
   * Stack Underway — Stack, with its main photographs moving in depth.
   *
   * Stack's bands, palette, type and timing, unchanged. The main
   * photographs — every full-frame one and the middle band of each run —
   * get the depth engine's camera move (Walkthrough's engine and move
   * choice) instead of the push; the top and bottom bands keep Stack's push.
   * Joins are Underway's (`joins: "varied"`), at the lengths Stack dealt.
   * Reel-only like Stack. Admins only, always (not part of the depth looks'
   * broker release).
   */
  stack_underway: {
    ...STACK_LOOK,
    key: "stack_underway",
    name: "Stack Underway",
    blurb: "Stack's three frames, with the main photo moving in depth.",
    stackDepth: "main",
    joins: "varied",
    adminOnly: true,
  },

  /**
   * Marquee — the split screen that stays put while the boat moves inside it.
   *
   * Three bands for the whole reel, no cuts until the end card. The top band
   * holds the hero photographs — the cover shot and any profiles, running
   * shots and aerials — one at a time, each held long under the same slow
   * drift as the brochure looks, dissolving into the next. The middle band is
   * a plate in the ground color carrying the title, edged top and bottom in
   * an accent hairline. The bottom band is every other photograph, one at a
   * time, each under a gentle drift and giving way to the next with a varied
   * move (crossfade, push, wipe, zoom-dissolve). Reels only: the bands need a
   * 9:16 frame.
   */
  marquee: {
    ...MARQUEE_LOOK,
    key: "marquee",
    name: "Marquee",
    blurb: "Hero on top, details in the middle, the rest of the boat below, one photo at a time.",
  },

  /**
   * Marquee Still — Marquee with the top band held. The cover photograph
   * alone fills it for the whole reel, not moving at all; everything else
   * (profiles and aerials included) plays one at a time in the bottom band. Same bands,
   * palette, type and timing as Marquee — only the top band's behaviour and
   * which photographs go where differ. Reels only.
   */
  marquee_still: {
    ...MARQUEE_LOOK,
    key: "marquee_still",
    name: "Marquee Still",
    blurb: "The cover holds at the top, details in the middle, the rest of the boat below, one photo at a time.",
    heroStill: true,
  },

  /**
   * Logo stack — Stack's photographs, the brokerage's mark held between them.
   *
   * Two photo bands, top and bottom, cycling with Stack's swaps and on
   * Stack's beat — the top swaps, a beat later the bottom does, so something
   * is always moving but never both at once. The middle band is a solid
   * plate with the end card's logo on it (YachtPics' when the brokerage has
   * none) and it never changes. Photographs alternate top/bottom in play
   * order. Band height, plate color, logo source and an optional name line
   * are admin options (LogoStackOptions); the end card is the usual one.
   */
  logo_stack: {
    ...STACK_LOOK,
    key: "logo_stack",
    name: "Logo stack",
    blurb: "Photos trading top and bottom, your logo held in the middle.",
    layout: "logo_stack",
    hook: "none",
  },

  /**
   * Blur scroll — the whole boat going by, over a soft version of her cover.
   *
   * The cover photograph fills the frame behind everything, blurred and
   * darkened, crossfading to another photograph every eight seconds or so.
   * Over it the listing's photographs drift slowly upward as a loose pile of
   * large instant prints — one column, white frames with a deep foot, mixed
   * 3:2 and 4:5 crops, each tilted a little the other way from the last and
   * overlapping it — laid out from a seed so every render of the same
   * photographs is identical. Every photograph shows before any repeats.
   * The scroll eases to a stop over the last two seconds, into the end card.
   */
  blur_scroll: {
    key: "blur_scroll",
    name: "Blur scroll",
    blurb: "Photos drifting up as a pile of instant prints over a soft, blurred cover.",
    ground: "#050b14",
    text: "#ffffff",
    soft: "rgba(255,255,255,0.86)",
    quiet: "rgba(255,255,255,0.62)",
    accent: "#dfc98a",
    light: false,
    backdrop: "scrim",
    serifHeadline: true,
    headline: "editorial",
    align: "center",
    rule: "single",
    headTrack: 3,
    zoom: 0,
    holdScale: 1,
    cut: "dissolve",
    layout: "blur_scroll",
    hook: "none",
  },
};

export const STYLE_ORDER: StyleKey[] = ["editorial", "cinematic", "walkthrough", "underway", "gallery", "classic", "energy", "stack", "stack_underway", "marquee", "marquee_still", "logo_stack", "blur_scroll"];

/**
 * Looks that only exist on a 9:16 reel — the divided frames (Stack, Stack
 * Underway, Marquee, Marquee Still, Logo stack) and Blur scroll's columns.
 * A 16:9 film doesn't offer them.
 */
export function isReelOnly(key: StyleKey): boolean {
  const l = REEL_STYLES[key].layout;
  return l === "stack" || l === "marquee" || l === "logo_stack" || l === "blur_scroll";
}

/**
 * Looks built from still photographs only — a video clip in the selection is
 * left out of the reel (kept in the selection for the next look).
 */
export function isPhotoOnly(key: StyleKey): boolean {
  const l = REEL_STYLES[key].layout;
  return l === "stack" || l === "logo_stack" || l === "blur_scroll";
}

/** Marquee or Marquee Still — any look laid out as the three-band split screen. */
export function isMarquee(key: StyleKey): boolean {
  return REEL_STYLES[key].layout === "marquee";
}

// ── Brand colors ────────────────────────────────────────────────────────────
//
// A broker can replace a look's accent and ground with their own, so a
// Northrop & Johnson reel comes out navy and an Edmiston one red. Everything
// downstream of the two colors — light/dark handling, text contrast, scrim
// tint — is derived here, so a color swap never leaves white type on a
// white page.

export type BrandColors = { accent?: string | null; ground?: string | null };

const HEX_RE = /^#?([0-9a-f]{6})$/i;

export function normalizeHex(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(HEX_RE);
  return m ? `#${m[1].toLowerCase()}` : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Perceived lightness 0..1 (WCAG relative luminance, near enough). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** "rgba(r,g,b,a)" from a hex — for scrims tinted to the ground. */
export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** Contrast ratio between two hex colors, 1..21 (WCAG). */
function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The accent, moved just far enough to be legible on its ground.
 *
 * The accent isn't decoration — it carries the title lead-in and, on the end
 * card, the broker's phone number. "Match my logo" reads the dominant
 * saturated hue straight off the bitmap, and plenty of brokerage marks are
 * navy or maroon: on Editorial's near-black ground a navy lands around 1.3:1,
 * which is a phone number nobody can read. So the hue is kept and only the
 * lightness moves, in small steps, until it clears 4.5:1. The broker still
 * gets their color; they also get their number.
 */
function legibleAccent(accent: string, ground: string): string {
  if (contrast(accent, ground) >= 4.5) return accent;
  const toward = luminance(ground) > 0.3 ? 0 : 255; // darken on light, lighten on dark
  let [r, g, b] = hexToRgb(accent);
  for (let step = 0; step < 24; step++) {
    r = Math.round(r + (toward - r) * 0.12);
    g = Math.round(g + (toward - g) * 0.12);
    b = Math.round(b + (toward - b) * 0.12);
    const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
    if (contrast(hex, ground) >= 4.5) return hex;
  }
  return luminance(ground) > 0.3 ? "#1a1a1a" : "#f2f2f2";
}

/**
 * A look with the broker's colors applied. Text colors follow the ground:
 * a light ground gets ink type and a dark one gets bone, whatever the look
 * started as. The accent keeps the broker's hue but is nudged until it can
 * actually be read on the ground it sits on.
 */
export function applyBrand(base: ReelStyle, brand: BrandColors | null | undefined): ReelStyle {
  const ground = normalizeHex(brand?.ground) ?? base.ground;
  const accent = legibleAccent(normalizeHex(brand?.accent) ?? base.accent, ground);
  if (ground === base.ground && accent === base.accent) return base;
  // Type colors only move when the ground does — a new accent alone must not
  // flatten Classic's warm bone or Cinematic's quieter greys into the generic set.
  const groundChanged = ground !== base.ground;
  const light = groundChanged ? luminance(ground) > 0.3 : base.light;
  return {
    ...base,
    ground,
    accent,
    light,
    ...(groundChanged
      ? {
          text: light ? "#141a21" : "#ffffff",
          soft: light ? "rgba(20,26,33,0.72)" : "rgba(255,255,255,0.84)",
          quiet: light ? "rgba(20,26,33,0.52)" : "rgba(255,255,255,0.62)",
        }
      : {}),
  };
}

/**
 * The color a logo is "mostly" — the one a designer would pull for the brand.
 *
 * Reads the pixels, throws away anything near white, black or grey (those are
 * paper and ink, not brand), and returns the most common saturated hue. Good
 * enough to land within a shade of the real brand color nine times out of
 * ten, and the broker can nudge it from there.
 */
export function dominantColor(bmp: ImageBitmap): string | null {
  const c = document.createElement("canvas");
  const size = 64;
  c.width = size; c.height = size;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(bmp, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  // Bucket by coarse hue; keep a running average per bucket.
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
    if (a < 128) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (sat < 0.25 || max < 40 || (max > 235 && sat < 0.35)) continue;
    // Hue in 24 steps.
    let h = 0;
    const d = max - min;
    if (d > 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = Math.round(((h * 60 + 360) % 360) / 15);
    }
    const bk = buckets.get(h) ?? { n: 0, r: 0, g: 0, b: 0 };
    bk.n++; bk.r += r; bk.g += g; bk.b += b;
    buckets.set(h, bk);
  }
  // Array.from rather than for…of: the project compiles to a target that
  // can't iterate a Map directly.
  const all = Array.from(buckets.values());
  if (all.length === 0) return null;
  const best = all.reduce((a, b) => (b.n > a.n ? b : a));
  if (best.n < 8) return null;
  const to2 = (v: number) => Math.round(v / best.n).toString(16).padStart(2, "0");
  return `#${to2(best.r)}${to2(best.g)}${to2(best.b)}`;
}

/**
 * Photo categories shot from off the boat. These pull OUT (revealing where she
 * sits); everything inside pushes IN (drawing you aboard). Motion that answers
 * the subject is the difference between a film and a slideshow — and it's a
 * rule, applied the same way every time, rather than per-photo variation.
 */
const EXTERIOR = new Set([
  "profiles", "profiles running", "aerial", "bow", "foredeck", "stern",
  "port", "starboard", "swim platform", "tower", "hard top", "sun deck", "beach club",
  "cockpit", "aft deck", "flybridge", "enclosed flybridge",
  "enclosed flybridge aft deck", "bridge deck", "bridge deck aft", "command deck", "seating",
]);

export function isExterior(category: string | null | undefined): boolean {
  return EXTERIOR.has((category ?? "").trim().toLowerCase());
}

/**
 * The on-screen room caption. Every categorised photo gets one when labels are
 * on — the broker chose them, so the broker gets them. Only "Other" (which
 * says nothing) stays blank.
 */
export function roomLabel(category: string | null | undefined): string | null {
  const c = (category ?? "").trim();
  if (!c || c.toLowerCase() === "other") return null;
  return c.toUpperCase();
}
