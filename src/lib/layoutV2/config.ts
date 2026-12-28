/**
 * New layouts for the broker Portal (built Dec 21, 2026). The one place for the
 * switch. Safe to import anywhere (no secrets, no server-only imports).
 *
 * LIVE for brokers and assistants since LAYOUT_V2_LIVE_ON. Turning it off again
 * is one change to this file: both flags to false and LAYOUT_V2_LIVE_ON to
 * null. The menu, the Help text and the PDF guide's text follow the same flags;
 * rebuild the PDF in the same change (CLAUDE.md, Help page rule).
 * `npx tsx scripts/layout_v2_check.ts` says if the three don't agree.
 */

/** The listing page (/dashboard/listings/[id]) for brokers and assistants. false = they keep the previous page. */
export const LISTING_LAYOUT_V2_FOR_BROKERS = true;

/**
 * My Listings (/dashboard/listings) for brokers and assistants. false = they
 * keep the previous page. true also sends them from the dashboard home
 * (/dashboard) to it: the new page takes the place of both.
 */
export const MY_LISTINGS_V2_FOR_BROKERS = true;

/** The day the flags flipped ("2027-01-15", Eastern). null = not live yet. */
export const LAYOUT_V2_LIVE_ON: string | null = "2026-12-28";

/** From that day, how long a broker or assistant may go back to the previous layout. */
export const LAYOUT_SWITCH_BACK_DAYS = 60;

/** `?layout=current`: an admin's way to look at the previous layout. */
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

/** A person's row in public.layout_preferences, as the pages use it. */
export type SavedLayoutChoice = { usePrevious: boolean; /** They clicked "Got it" on the new-layout note. */ seenNote: boolean };

/** No row = no choice made. A missing seen_note_at column (migration 20261228b) reads as not seen. */
export function savedChoiceFrom(row: Record<string, unknown> | null | undefined): SavedLayoutChoice {
  return { usePrevious: row?.use_previous === true, seenNote: !!row?.seen_note_at };
}

/** Whether to read a saved choice at all: brokers and assistants, while it's open, never the shared demo, filming and Meta review sign-ins. */
export function mayChooseLayout(role: string | null | undefined, isDemo: boolean, rules: LayoutRules): boolean {
  return (role === "broker" || role === "assistant") && !isDemo && switchBackOpen(rules);
}

export type LayoutChoice = {
  v2: boolean;
  /** Brokers and assistants, while switching back is open: which way the page's quiet line goes. null = no line. */
  offer: "previous" | "v2" | null;
  /** Show "The Portal has a new layout" (NewLayoutNote). Only beside a Switch back line, which it points to. */
  note: boolean;
};

/** Everything a page needs to know. `pref` null = this viewer has no choice (mayChooseLayout), or it couldn't be read. */
export function layoutChoice(viewer: { isAdmin: boolean }, pref: SavedLayoutChoice | null, wantsCurrent: boolean, rules: LayoutRules): LayoutChoice {
  const v2 = effectiveLayout(viewer, pref, wantsCurrent, rules) === "v2";
  const saved = !viewer.isAdmin && switchBackOpen(rules) ? pref : null;
  return { v2, offer: saved ? (v2 ? "previous" : "v2") : null, note: !!saved && v2 && !saved.seenNote };
}
