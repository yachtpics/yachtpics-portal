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
