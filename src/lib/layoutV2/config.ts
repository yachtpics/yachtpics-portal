/**
 * New layouts for the broker Portal (Dec 21, 2026), shown beside the current
 * ones until they are approved. The one place for the switch. Safe to import
 * anywhere (no secrets, no server-only imports).
 *
 * Phase 1: ADMINS ONLY. Going live is one change to this file: both flags to
 * true and LAYOUT_V2_LIVE_ON to that day. The menu, the Help text and the PDF
 * guide's text follow the same flags; rebuild the PDF in the same change
 * (CLAUDE.md, Help page rule), after migration 20261228_layout_preferences.sql.
 * `npx tsx scripts/layout_v2_check.ts` says if the three don't agree.
 */

/** The listing page (/dashboard/listings/[id]) for brokers and assistants. false = they keep the current page. */
export const LISTING_LAYOUT_V2_FOR_BROKERS = false;

/**
 * My Listings (/dashboard/listings) for brokers and assistants. false = they
 * keep the current page. true also sends them from the dashboard home
 * (/dashboard) to it: the new page takes the place of both.
 */
export const MY_LISTINGS_V2_FOR_BROKERS = false;

/** The day the flags flipped ("2027-01-15", Eastern). null = not live yet. */
export const LAYOUT_V2_LIVE_ON: string | null = null;

/** From that day, how long a broker or assistant may go back to the previous layout. */
export const LAYOUT_SWITCH_BACK_DAYS = 60;

/** `?layout=current`: an admin's way to look at the page brokers have. */
export const LAYOUT_PARAM = "layout";
export const LAYOUT_CURRENT = "current";

export type LayoutPage = "listing" | "myListings";

/** What decides a layout besides the viewer. The defaults are this file's constants; the check script passes its own. */
export type LayoutRules = { forBrokers: boolean; liveOn: string | null; now: Date };

export function layoutRules(page: LayoutPage): LayoutRules {
  return {
    forBrokers: page === "listing" ? LISTING_LAYOUT_V2_FOR_BROKERS : MY_LISTINGS_V2_FOR_BROKERS,
    liveOn: LAYOUT_V2_LIVE_ON,
    now: new Date(),
  };
}

/** Is the new layout live for brokers, and still within the days they may switch back? Counted in Eastern days. */
export function switchBackOpen(rules: LayoutRules): boolean {
  if (!rules.forBrokers || !rules.liveOn) return false;
  const today = rules.now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${rules.liveOn}T00:00:00Z`)) / 86_400_000);
  return days < LAYOUT_SWITCH_BACK_DAYS;
}

/**
 * Which layout this viewer gets. `isAdmin` must come from the server, never
 * from the address bar. Admins always get the new one unless they ask for
 * ?layout=current. Brokers and assistants get it once the page's flag is
 * true, unless they have switched back and still may.
 */
export function effectiveLayout(
  viewer: { isAdmin: boolean },
  /** The viewer's saved choice (public.layout_preferences). null = none, or it couldn't be read. */
  pref: { usePrevious: boolean } | null,
  wantsCurrent: boolean,
  rules: LayoutRules
): "v2" | "previous" {
  if (viewer.isAdmin) return wantsCurrent ? "previous" : "v2";
  if (!rules.forBrokers) return "previous";
  return pref?.usePrevious && switchBackOpen(rules) ? "previous" : "v2";
}
