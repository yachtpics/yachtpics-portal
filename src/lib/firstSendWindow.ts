/**
 * The first-send window: pure rules, safe on server and client.
 * Database side: src/lib/firstSendServer.ts. Settings: src/lib/firstSendConfig.ts.
 *
 * The window belongs to a LISTING (listings.first_send_until) and unlocks
 * exactly three things on it: the client slideshow, Send to Client and the
 * Seller Report. Everything else keeps asking hasAccess() alone.
 */
import { addDaysToKey, dayKeyET, formatDateET, formatDayKey } from "@/lib/datetime";
import {
  FIRST_SEND_LISTINGS_FROM, FIRST_SEND_NOTICE_DAY, FIRST_SEND_WINDOW_DAYS, FIRST_SEND_WINDOW_ON,
} from "@/lib/firstSendConfig";

type Until = { first_send_until?: string | null };

/** Is this boat's window open at `now`? The end second itself is closed. */
export function firstSendLive(listing: Until | null | undefined, now: number = Date.now(), on: boolean = FIRST_SEND_WINDOW_ON): boolean {
  const end = listing?.first_send_until ? Date.parse(listing.first_send_until) : NaN;
  return on && Number.isFinite(end) && now < end;
}

/** Access OR window: may the slideshow, Send to Client and Seller Report be used on this boat? */
export function firstSendAllows(hasAccess: boolean, listing: Until | null | undefined, now: number = Date.now(), on: boolean = FIRST_SEND_WINDOW_ON): boolean {
  return hasAccess || firstSendLive(listing, now, on);
}

/** 11:59:59 PM Eastern on a YYYY-MM-DD day, in EST or EDT. */
function endOfDayET(key: string): number {
  const est = Date.parse(`${key}T23:59:59-05:00`);
  return dayKeyET(est) === key ? est : Date.parse(`${key}T23:59:59-04:00`);
}

/** The end of a window that starts at `now`: "through December 30" means all of it. */
export function firstSendEnd(now: number): string {
  return new Date(endOfDayET(addDaysToKey(dayKeyET(now), FIRST_SEND_WINDOW_DAYS))).toISOString();
}

/** "Wednesday, December 30", in Eastern time. */
export function firstSendEndLabel(until: string): string {
  return formatDayKey(dayKeyET(until), { weekday: "long", month: "long", day: "numeric" });
}

/** Whole Eastern calendar days from today to the last day (0 = it ends today). */
export function firstSendDaysLeft(until: string, now: number): number {
  return Math.round((Date.parse(`${dayKeyET(until)}T12:00:00Z`) - Date.parse(`${dayKeyET(now)}T12:00:00Z`)) / 86_400_000);
}

export type FirstSendStartFacts = {
  firstSendUntil: string | null;
  listingStatus: string | null;
  listingCreatedAt: string | null;
  ownerRole: string | null;
  isDemo: boolean;
  /** The broker has signed in at least once. One who never has still has the 14-day trial ahead (it starts at first sign-in), so they get that, not a window (Charlie, Dec 23). */
  hasSignedIn: boolean;
  /** Plan, trial, comp, Office plan, office cover or Reel Service. */
  hasAccess: boolean;
  /** At least one visible photo on the boat was uploaded by a YachtPics admin. */
  hasYachtPicsPhotos: boolean;
  /** A photos-ready email for this boat already went out before this delivery. */
  deliveredBefore: boolean;
};

/** Why a delivery does NOT start a window, or null when it does. */
export function firstSendRefusal(f: FirstSendStartFacts, on: boolean = FIRST_SEND_WINDOW_ON): string | null {
  if (!on) return "off";
  if (f.firstSendUntil) return "had one";
  if (f.isDemo) return "demo";
  if (f.ownerRole !== "broker") return "not a broker";
  if (f.hasAccess) return "has access";
  if (!f.hasSignedIn) return "trial still ahead";
  if (f.listingStatus !== "active") return "not active";
  const created = f.listingCreatedAt ? Date.parse(f.listingCreatedAt) : NaN;
  if (!(created >= Date.parse(FIRST_SEND_LISTINGS_FROM))) return "before launch";
  if (!f.hasYachtPicsPhotos) return "not our photos";
  if (f.deliveredBefore) return "delivered before";
  return null;
}

export type FirstSendNoticeFacts = {
  firstSendUntil: string | null;
  noticeAt: string | null;
  listingStatus: string | null;
  slideshowPublished: boolean;
  hasAccess: boolean;
  isDemo: boolean;
  email: string | null;
  emailOptOut: boolean;
  bounced: boolean;
};

/**
 * Days left to quote in the "two more days" email, or null when it isn't due.
 * Due on day 5; one day later still counts, in case a daily run was missed.
 * The daily job runs once a morning, so this goes by Eastern calendar days.
 */
export function firstSendNoticeDue(f: FirstSendNoticeFacts, now: number, on: boolean = FIRST_SEND_WINDOW_ON): number | null {
  if (!f.firstSendUntil || !firstSendLive({ first_send_until: f.firstSendUntil }, now, on)) return null;
  if (f.noticeAt || f.hasAccess || f.isDemo || f.emailOptOut || f.bounced || !f.email) return null;
  if (f.listingStatus !== "active" || !f.slideshowPublished) return null;
  const left = firstSendDaysLeft(f.firstSendUntil, now);
  return left >= 1 && left <= FIRST_SEND_WINDOW_DAYS - FIRST_SEND_NOTICE_DAY ? left : null;
}

/** The grey line on the admin listing page. */
export function firstSendAdminLine(until: string | null | undefined, now: number = Date.now(), on: boolean = FIRST_SEND_WINDOW_ON): string {
  if (!until) return "First-send window: none";
  const day = formatDateET(until, { month: "short", day: "numeric" });
  if (firstSendLive({ first_send_until: until }, now, on)) return `First-send window: live through ${day}`;
  return Date.parse(until) > now ? "First-send window: switched off" : `First-send window: ended ${day}`;
}
