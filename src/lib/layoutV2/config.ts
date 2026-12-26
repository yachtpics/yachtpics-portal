/**
 * New layouts for the broker Portal (Dec 21, 2026), shown beside the current
 * ones until they are approved. The one place for the switch. Safe to import
 * anywhere (no secrets, no server-only imports).
 *
 * Phase 1: ADMINS ONLY. Before a switch flips to true, the broker Help page
 * and the PDF guide are updated in the same change (CLAUDE.md, Help page rule).
 */

/** The listing page (/dashboard/listings/[id]) for brokers and assistants. false = they keep the current page. */
export const LISTING_LAYOUT_V2_FOR_BROKERS = false;

/** `?layout=current`: an admin's way to look at the page brokers have. */
export const LAYOUT_PARAM = "layout";
export const LAYOUT_CURRENT = "current";

/**
 * Which listing layout this viewer gets. `isAdmin` must come from the server
 * (AdminCheck in the listing page's page.tsx), never from the address bar.
 */
export function listingLayoutV2For(viewer: { isAdmin: boolean }, wantsCurrent: boolean): boolean {
  if (LISTING_LAYOUT_V2_FOR_BROKERS) return !(viewer.isAdmin && wantsCurrent);
  return viewer.isAdmin && !wantsCurrent;
}

/**
 * My Listings (/dashboard/listings) for brokers and assistants. false = they
 * keep the current page. true also sends them from the dashboard home
 * (/dashboard) to it: the new page takes the place of both.
 */
export const MY_LISTINGS_V2_FOR_BROKERS = false;

/** Which My Listings this viewer gets. `isAdmin` comes from the profile the page itself read, on the server. */
export function myListingsV2For(viewer: { isAdmin: boolean }, wantsCurrent: boolean): boolean {
  if (MY_LISTINGS_V2_FOR_BROKERS) return !(viewer.isAdmin && wantsCurrent);
  return viewer.isAdmin && !wantsCurrent;
}
