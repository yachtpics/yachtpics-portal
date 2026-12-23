/**
 * Listing film (Dec 23, 2026): a wide (16:9) walk-through video made from a
 * listing's photos, for the broker's OWN YouTube channel and from there
 * YachtWorld / YATCO. Not a social reel. The one place for its switch, size
 * and pace. Safe to import anywhere (no secrets, no server-only imports, no DOM).
 *
 * It carries NO branding: no YachtPics, no broker, no price, no location.
 * Made in the browser; nothing is saved on the server unless an admin publishes it.
 *
 * Phase 1: ADMINS ONLY and unmetered. Before LISTING_FILM_FOR_BROKERS flips to
 * true: decide the plan gate and metering, and update the broker Help page and
 * the PDF guide in the same change (CLAUDE.md, Help page rule).
 */

/** Listing film for brokers. false = admins only. */
export const LISTING_FILM_FOR_BROKERS = false;

export function listingFilmOpenFor(viewer: { isAdmin: boolean }): boolean {
  return viewer.isAdmin || LISTING_FILM_FOR_BROKERS;
}

export const FILM_W = 1920;
export const FILM_H = 1080;
export const FILM_FPS = 30;

export type FilmMode = "tour" | "every";
/** The most photos each length plays. */
export const FILM_CAP: Record<FilmMode, number> = { tour: 48, every: 150 };

/** Seconds a photo stands still between its two dissolves, and the dissolve itself. */
export const FILM_HOLD = 3.4;
export const FILM_DISSOLVE = 0.9;
/** The first and last photos carry the title, so they stay longer (dissolve included). */
export const FILM_TITLE_SEC = 6;
/** The last photo goes to black over this. */
export const FILM_FADE_OUT = 1;
/** The music fades over the last seconds of the film. */
export const FILM_MUSIC_FADE = 3;
/** How far a photo grows (or, outside, settles back) while it is up. The Film format's own amount. */
export const FILM_PUSH = 0.036;

export const FILM_NO_BRANDING_NOTE = "No YachtPics or broker branding, so it can go on YachtWorld and YATCO.";
