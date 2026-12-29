/*
 * The Help text for "eyes on their listings", waiting for its switches
 * (config.ts). Laid over the Help page the way layoutV2/helpText.ts is, one
 * list per switch; while a switch is off its lines appear nowhere. Before
 * turning one on: rebuild the PDF guide (scripts/build_user_guide.py reads
 * these lists by the same switches).
 * Keep ONE ROW PER LINE, in plain double-quoted strings: the script reads lines.
 */
import { BROKER_DIGEST_ENABLED, EXPOSURE_FOR_BROKERS, WEBSITE_INQUIRY_ON_BOAT_PAGES } from "./config";

/** [section number, a step added at its end]. */
export const EXPOSURE_FOR_BROKERS_STEPS: string[][] = [
  ["03", "On My Listings, each boat that buyers can look at says how often she was seen in the last 30 days, and how many inquiries came in."],
  ["13", "Who has looked, on every listing, adds up where she was seen in the last 30 days: your slideshow links, links YachtPics shared, her page on yachtpics.com and the weekly email to brokers. See engagement opens the detail on her slideshow."],
];
export const EXPOSURE_FOR_BROKERS_QUICK: string[][] = [
  ["See how often a boat was seen", "My Listings → the line on the boat's row, or listing → Send to a client → Who has looked"],
];

export const WEBSITE_INQUIRY_ON_BOAT_PAGES_STEPS: string[][] = [
  ["13", "Boats with a page on yachtpics.com have an Ask about this boat form there. A buyer's message comes to you by email and is listed under Inquiries, marked via website. Your email address is not shown on the page."],
];
export const WEBSITE_INQUIRY_ON_BOAT_PAGES_QUICK: string[][] = [
];

export const BROKER_DIGEST_ENABLED_STEPS: string[][] = [
  ["17", "Just photographed is a weekly email to brokers and assistants on the Portal with the newest boats from Recently Photographed. Pocket listings are never in it. The unsubscribe link at the bottom stops it, along with our tips and announcements."],
];
export const BROKER_DIGEST_ENABLED_QUICK: string[][] = [
];

/** What the switches that are on add to Help. */
export function exposureHelp(on = { seen: EXPOSURE_FOR_BROKERS, ask: WEBSITE_INQUIRY_ON_BOAT_PAGES, digest: BROKER_DIGEST_ENABLED }): { steps: string[][]; quick: string[][] } {
  const none: string[][] = [];
  return {
    steps: none.concat(on.seen ? EXPOSURE_FOR_BROKERS_STEPS : none, on.ask ? WEBSITE_INQUIRY_ON_BOAT_PAGES_STEPS : none, on.digest ? BROKER_DIGEST_ENABLED_STEPS : none),
    quick: none.concat(on.seen ? EXPOSURE_FOR_BROKERS_QUICK : none, on.ask ? WEBSITE_INQUIRY_ON_BOAT_PAGES_QUICK : none, on.digest ? BROKER_DIGEST_ENABLED_QUICK : none),
  };
}
