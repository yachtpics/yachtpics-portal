/**
 * Listing film (Dec 23, 2026): a wide (16:9) listing video made from a
 * listing's photos, for the broker's OWN YouTube channel and from there
 * YachtWorld / YATCO. Not a social reel. The one place for its switch, size
 * and pace. Safe to import anywhere (no secrets, no server-only imports, no DOM).
 *
 * Branding is a choice (Dec 24): None (the default, for YachtWorld / YATCO),
 * the broker's, or YachtPics' own (admins only). Never a price or a location.
 * Made in the browser; nothing is saved on the server unless it is published.
 *
 * Open to brokers and assistants since Dec 30, 2026. A plan feature, never
 * metered: with access to the boat (a plan or a running trial) they download as
 * many as they like; without it they can make one with the preview mark across
 * it (filmDownload). YachtPics' branding and the finished tracks stay with
 * admins. Publishing it to YouTube: admins to a YachtPics channel, brokers to
 * their own by the rule in src/lib/publish/release.ts; while that is open to
 * every broker, a film made without a plan carries no preview mark.
 */

/** Listing film for brokers. false = admins only. */
export const LISTING_FILM_FOR_BROKERS = true;

export function listingFilmOpenFor(viewer: { isAdmin: boolean }): boolean {
  return viewer.isAdmin || LISTING_FILM_FOR_BROKERS;
}

/**
 * May this viewer take the finished film away? "demo": the read-only demo and
 * the review accounts look and never take. "locked": the boat has no plan, so
 * the film is made with the preview mark. `hasPlan` is hasAccess() of THIS boat,
 * read on the server; the first-send window (src/lib/firstSendWindow.ts)
 * doesn't open it, as with every tool but its own three.
 */
export function filmDownload(viewer: { isAdmin: boolean; previewOnly: boolean; hasPlan: boolean }): "open" | "demo" | "locked" {
  if (viewer.previewOnly) return "demo";
  return viewer.isAdmin || viewer.hasPlan ? "open" : "locked";
}

export const FILM_W = 1920;
export const FILM_H = 1080;
export const FILM_FPS = 30;

export type FilmMode = "tour" | "every";
/** The most photos each length plays. */
export const FILM_CAP: Record<FilmMode, number> = { tour: 48, every: 150 };

/** Seconds a photo holds, then the ordinary dissolve. Together, the time from one photo change to the next. */
export const FILM_HOLD = 3.4;
export const FILM_DISSOLVE = 0.9;
/** The first and last photos carry the title, so they stay longer (dissolve included). */
export const FILM_TITLE_SEC = 6;
/** A branded film's opening photo stays this much longer: the small credit follows the title. */
export const FILM_CREDIT_SEC = 2.5;
/** A branded film's closing card, after the last photo: its dissolve in and the fade to black included. */
export const FILM_CARD_SEC = 5.5;
/** The end of the film goes to black over this. */
export const FILM_FADE_OUT = 1;
/** The music fades over the last seconds of the film. */
export const FILM_MUSIC_FADE = 3;
/** Room kept around a whole photo, before it moves. */
export const FILM_MARGIN = 0.055 * FILM_H;

// ─── motion ─────────────────────────────────────────────────────────────────

export type FilmMotion = "gentle" | "more" | "still";
export const FILM_MOTIONS: { key: FilmMotion; label: string }[] = [
  { key: "gentle", label: "Gentle" },
  { key: "more", label: "More" },
  { key: "still", label: "Still" },
];
/**
 * `zoom`: how much a push in or pull out changes a photo's size, and the
 * farthest a drift travels as a share of the photo's width. `speed`: the
 * fastest a drift goes on average, in pixels a second, so a wide panorama is
 * never panned. `drift`: how much a photo grows while it drifts.
 */
export const MOTION_AMOUNT: Record<FilmMotion, { zoom: number; speed: number; drift: number }> = {
  gentle: { zoom: 0.08, speed: 18, drift: 0.03 },
  more: { zoom: 0.12, speed: 28, drift: 0.045 },
  still: { zoom: 0, speed: 0, drift: 0 },
};

// ─── transitions ────────────────────────────────────────────────────────────

export type FilmTransitions = "mixed" | "crossfades";
export const FILM_TRANSITIONS: { key: FilmTransitions; label: string }[] = [
  { key: "mixed", label: "Mixed" },
  { key: "crossfades", label: "Crossfades only" },
];
/** How one photo becomes the next: a dissolve, a longer one that blooms like film, or a dip through black or white. */
export type Transition = "crossfade" | "film" | "black" | "white";
export const TRANSITION_SEC: Record<Transition, number> = { crossfade: FILM_DISSOLVE, film: 1.6, black: 1, white: 1 };

// ─── branding ───────────────────────────────────────────────────────────────

export type FilmBranding = "none" | "broker" | "yachtpics";
export const FILM_BRANDINGS: { key: FilmBranding; label: string; note: string }[] = [
  { key: "none", label: "None", note: "No YachtPics or broker branding. The version for sites that don\u2019t allow it, such as YachtWorld and YATCO." },
  { key: "broker", label: "Broker", note: "Carries your name and contact details. For your own channel, not for YachtWorld or YATCO." },
  { key: "yachtpics", label: "YachtPics", note: "YachtPics branding. For YachtPics channels and ads, not for YachtWorld or YATCO." },
];
/** The brandings this viewer may use. YachtPics' own is our advertising: admins only, whatever LISTING_FILM_FOR_BROKERS says. */
export function filmBrandingsFor(viewer: { isAdmin: boolean }): FilmBranding[] {
  return FILM_BRANDINGS.map((b) => b.key).filter((k) => k !== "yachtpics" || viewer.isAdmin);
}
export function brandingNote(b: FilmBranding): string {
  return FILM_BRANDINGS.filter((x) => x.key === b)[0].note;
}
/** Admins only: a broker's film never goes to one of our channels. */
export const FILM_HOUSE_CHANNEL_NOTE = "This publishes to a YachtPics channel. For the broker\u2019s own channel, download the MP4.";
