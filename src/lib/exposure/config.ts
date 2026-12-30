/**
 * "Eyes on their listings" (built Dec 29, 2026): the switches. Safe to import
 * anywhere. Dec 30, 2026: the website form and the weekly email are on (every
 * issue still waits for Approve); "seen" counts for brokers are still off. `npx tsx scripts/exposure_check.ts` says what is missing
 * when one is turned on.
 */

/** "Seen 214 times in 30 days" on My Listings and the listing page. false = admins only. */
export const EXPOSURE_FOR_BROKERS: boolean = false;

/**
 * "Ask about this boat" and the view count on yachtpics.com boat pages, and
 * the two public endpoints behind them (/api/site/*). Pages already up change
 * only when they are published again (Admin → Re-publish live boats).
 */
export const WEBSITE_INQUIRY_ON_BOAT_PAGES: boolean = true;

/**
 * The weekly "Just photographed" email to brokers. Also needs its two
 * schedules in vercel.json (DIGEST_SCHEDULES in digest.ts), and every issue
 * still waits for Approve on /admin/digest.
 */
export const BROKER_DIGEST_ENABLED: boolean = true;
