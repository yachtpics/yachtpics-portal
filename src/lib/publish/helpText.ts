/*
 * The Help section for publishing to YouTube, waiting for its date
 * (./release.ts). The Help page adds it while YouTube is open to brokers; the
 * PDF guide (scripts/build_user_guide.py reads these lists) once the date is set.
 * Keep ONE ROW PER LINE, in plain double-quoted strings: the script reads lines.
 * {lastDay} is the last day it is open to every broker ("January 15").
 */
import { YOUTUBE_HELP_ID } from "./release";

export const YOUTUBE_HELP_NUM = "20";
export const YOUTUBE_HELP_TITLE = "Publish to YouTube";

export const YOUTUBE_HELP_STEPS: string[][] = [
  ["Connect your channel once, about a minute: go to My Profile → Social accounts and click Connect a YouTube channel. Google opens. Choose the Google account your channel is under; if Google shows more than one channel, pick the one for your listings. Tick both boxes, so the Portal can upload to it, then click Continue. You come back to your Profile with the channel listed."],
  ["No YouTube channel yet? Make one free first: sign in at youtube.com, click your picture at the top right, then Create a channel. Then connect it as above."],
  ["Disconnect is in the same place, My Profile → Social accounts. Videos already on YouTube stay there."],
  ["Publish a listing video: open the listing, go to her videos and click Publish to YouTube under the one you want. Pick your channel, check the title and description (both are yours to edit), choose Public, Unlisted or Private, and press Publish. You can close the window; the upload carries on."],
  ["The thumbnail is the listing's cover photo. Click Choose another photo to use a different one, or Let YouTube choose. Keywords are filled in from the boat's details, and you can edit them. YouTube only accepts your own thumbnail on a channel with a verified phone number; verify yours at youtube.com/verify."],
  ["Linking the video on YachtWorld or YATCO? Tick Clean description before you publish, and the description leaves out the YachtPics credit."],
  ["No video of the boat? Open the listing, click Listing film and make one from her photos. When it's ready, click Publish to YouTube under it. Stay on the page until the film has finished uploading to the Portal; YouTube gets it from there."],
  ["Where the link is afterward: under the video on the listing page, with Open and Copy link. A film's link is at the bottom of its Listing film page. Tick Put the YouTube link on this listing when you publish a video and it is saved on the listing too."],
  ["If you see \"YouTube's daily upload allowance for the Portal is used up\", YouTube has taken all it accepts from the Portal that day. Try again tomorrow. \"This YouTube channel has reached its upload limit\" is about your own channel; try again in a day."],
  ["Brokers publish from their own sign-in. Assistants don't have the button."],
];

/** The last step: who has it. The second list takes over once the open days have ended. */
export const YOUTUBE_HELP_OPEN: string[][] = [
  ["Open to every broker through {lastDay}. After that, it's included with every Portal plan. Until then a listing film made without a plan has no preview mark; downloading the film is part of a plan."],
];
export const YOUTUBE_HELP_PLAN: string[][] = [
  ["Publishing to YouTube is included with every Portal plan."],
];

export const YOUTUBE_HELP_QUICK: string[][] = [
  ["Connect your YouTube channel", "My Profile → Social accounts → Connect a YouTube channel"],
  ["Publish a listing video to YouTube", "My Listings → listing → video → Publish to YouTube"],
  ["Publish a film made from the photos to YouTube", "My Listings → listing → Listing film → Make film → Publish to YouTube"],
];

/** The section as the Help page shows it. `lastDay` null = the open days have ended. */
export function youtubeHelpSection(lastDay: string | null): { num: string; id: string; title: string; steps: string[] } {
  const last = lastDay === null ? YOUTUBE_HELP_PLAN : YOUTUBE_HELP_OPEN;
  return {
    num: YOUTUBE_HELP_NUM, id: YOUTUBE_HELP_ID, title: YOUTUBE_HELP_TITLE,
    steps: YOUTUBE_HELP_STEPS.concat(last).map((r) => r[0].replace("{lastDay}", lastDay ?? "")),
  };
}
