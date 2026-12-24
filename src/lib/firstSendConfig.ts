/**
 * The first-send window (Charlie, Dec 23, 2026). When YachtPics delivers a NEW
 * boat to a broker who has no plan, that one boat's client slideshow, Send to
 * Client and Seller Report work for a week. Rules: src/lib/firstSendWindow.ts.
 */

/** Master switch. false = no new windows, open ones stop, no emails. */
export const FIRST_SEND_WINDOW_ON = true;

/** Days from delivery. The boat stays live to the end of the last day, Eastern. */
export const FIRST_SEND_WINDOW_DAYS = 7;

/** The day of the window the "two more days" email goes out. */
export const FIRST_SEND_NOTICE_DAY = 5;

/**
 * Listings added before this never get a window, so sending the ready email
 * again for an older boat can't start one. Midnight Eastern, Dec 23, 2026.
 */
export const FIRST_SEND_LISTINGS_FROM = "2026-12-23T05:00:00Z";

/**
 * Publish the boat's slideshow when the window starts, if nobody ever has, so
 * "ready to send" is true. One that was unpublished on purpose is left alone.
 */
export const FIRST_SEND_PUBLISHES_SLIDESHOW = true;

/**
 * Charlie (Dec 23): "Copy me on them for now." While true, a delivery email
 * that carries the first-send paragraph is blind-copied to the owner, so he
 * sees exactly what the broker saw. Turn off when he says he has seen enough.
 */
export const FIRST_SEND_COPY_OWNER = true;
