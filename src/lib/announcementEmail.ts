// "What's new" announcement to existing brokers & assistants.
// Marketing-class email: it carries the unsubscribe footer and is sent only to
// recipients who haven't opted out. Styling mirrors the welcome/trial emails.
//
// Newest: "The Portal has a new layout" (Dec 28 2026), to every broker and
// assistant, sent from Dec 29 once approved. Also here: "New year, new
// listings" (Jan 2027), the one campaign that goes ONLY to brokers whose trial
// ended without a plan (audience "lapsed_trials").
//
// This file holds the CURRENT campaigns — the FLIBS 2026 "mark your show
// boats" note (Oct 19), plus the general Walkthrough launch and the
// subscriber-only early-access note (ANNOUNCEMENT_CAMPAIGNS at the bottom
// lists all three; the cron and /admin/announce run each on its own window,
// approval key and email_log dedup). The previous ones — the reel
// generator (`announcement_reel_2026_09`) and the yachtpics.com listing pages
// (`announcement_website_2026_10`, sent to all 150 on Oct 2) — are in git
// history. The reel one's type lives in reelPromo.ts as REEL_ANNOUNCEMENT_TYPE
// for the reel follow-ups.

import { unsubscribeFooterHtml } from "@/lib/unsubscribe";
import { DEPTH_LOOKS_OPEN_AT, DEPTH_LOOKS_SUBSCRIBER_OPEN_AT } from "@/lib/depthLooksRelease";
import { PLAN_BENEFITS, PLAN_FROM_LINE } from "@/lib/planValue";
import { portalCreditHtml } from "@/lib/portalCredit";
import { youtubeAnnounceWindow, youtubeScheduledLastDayLabel } from "@/lib/publish/release";

/**
 * Stable type used for email_log dedup. Bump the suffix for the next campaign —
 * reusing a type would silently skip everyone who received the earlier one.
 * A new type also starts UNAPPROVED: the scheduled send waits for Approve on
 * /admin/announce (app_settings `${ANNOUNCEMENT_TYPE}_approved`).
 */
export const ANNOUNCEMENT_TYPE = "announcement_walkthrough_2026_10";

/**
 * The depth looks, Walkthrough and Underway, opening to every broker on Fri
 * Oct 9 2026 at 9:00 AM ET (DEPTH_LOOKS_OPEN_AT in depthLooksRelease.ts).
 * No price, no competitor, no "first"/"only".
 */
export const ANNOUNCEMENT_SUBJECT = "Your listing photos now move like you\u2019re aboard";

// Scheduled-send window. The Vercel cron calls the announce job once a day,
// around 13:00–13:35 UTC (9am ET); it only sends inside this window, and with
// the email_log dedup that means a single send. The window opens at the same
// instant the looks unlock (13:00 UTC Fri Oct 9), never before it, so the
// first run that can send is Friday morning's — provided the campaign has been
// approved on /admin/announce. If it hasn't been approved by the Friday run,
// it goes out on the first daily run after approval, up to Fri Oct 16.
// Manual "Send to all" on /admin/announce ignores the window — before Oct 9
// 9am ET that would announce looks brokers can't open yet.
export const ANNOUNCEMENT_SEND_AFTER = "2026-10-09T13:00:00Z";
export const ANNOUNCEMENT_SEND_BEFORE = "2026-10-16T13:00:00Z";

/**
 * Subscriber early access — the same looks, sent only to subscribers (and
 * their assistants) on Mon Oct 5, the morning the looks open to them
 * (DEPTH_LOOKS_SUBSCRIBER_OPEN_AT). Window closes the instant the looks open
 * to everyone (DEPTH_LOOKS_OPEN_AT), which is when the general campaign's
 * window opens. Anyone who gets this one is left out of the general send.
 * Approval key: `${ANNOUNCEMENT_EARLY_TYPE}_approved` in app_settings.
 */
export const ANNOUNCEMENT_EARLY_TYPE = "announcement_walkthrough_early_2026_10";
export const ANNOUNCEMENT_EARLY_SEND_AFTER = DEPTH_LOOKS_SUBSCRIBER_OPEN_AT;
export const ANNOUNCEMENT_EARLY_SEND_BEFORE = DEPTH_LOOKS_OPEN_AT;

/** Shared shell for every announcement: dark header, gold eyebrow, h1, the
 * campaign's body, signature, footer, unsubscribe footer. `preheader` is the
 * hidden preview line inbox lists show after the subject; campaigns without
 * one render exactly as before. */
function announcementShell(opts: { eyebrow: string; headline: string; body: string; unsubToken?: string; signature?: string; preheader?: string }): string {
  const { eyebrow, headline, body, unsubToken } = opts;
  // The sign-off under the body. Default: Charlie alone (every product note).
  const signature = opts.signature ?? `Charlie Clark<br><span style="color:#9ca3af;">YachtPics</span>`;
  const unsubFooter = unsubToken ? unsubscribeFooterHtml(unsubToken) : "";
  const preheader = opts.preheader
    ? `\n  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f7f8f9;opacity:0;">${opts.preheader}${"&nbsp;&zwnj;".repeat(40)}</div>`
    : "";
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">${preheader}
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;">
      <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics</p>
    </div>
    <div style="padding:40px;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#84662a;text-transform:uppercase;">${eyebrow}</p>
      <h1 style="margin:0 0 14px;font-size:22px;font-weight:700;color:#111827;">${headline}</h1>

      ${body}

      <p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">${signature}</p>
    </div>
    <div style="padding:20px 40px;border-top:1px solid #f3f4f6;">
      ${portalCreditHtml(6)}
      <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;">YachtPics &middot; Professional yacht photography &amp; delivery<br>Questions? Just reply to this email.</p>
    </div>${unsubFooter}
  </div>
</body>
</html>`;
}

/** One paragraph in the announcement body style. */
const p = (html: string) =>
  `<p style="margin:0 0 20px;font-size:15px;color:#374151;line-height:1.6;">${html}</p>`;

/** The beige callout box. Use calloutStrong() for bold words inside it. */
const callout = (html: string) => `<div style="margin:0 0 26px;padding:16px 20px;background:#f8f3ea;border:1px solid #eaddc1;border-radius:8px;">
        <p style="margin:0;font-size:14px;color:#6b5a2a;line-height:1.6;">${html}</p>
      </div>`;
const calloutStrong = (text: string) => `<strong style="color:#4a3d17;">${text}</strong>`;

export function announcementHtml(opts: { firstName: string; unsubToken?: string }): string {
  const { firstName, unsubToken } = opts;
  return announcementShell({
    eyebrow: "New in the Portal",
    headline: "Your listing photos, now a walkthrough",
    unsubToken,
    body: `${p(`Hi ${firstName},`)}

      ${p(`Two new looks in the reel maker turn the photos you already have into a walkthrough. The camera moves through each photograph, so the foreground passes and the room opens up, the way it does when you step aboard.`)}

      ${p(`<strong>Walkthrough</strong> is the quiet one, made for the listing film. <strong>Underway</strong> adds wipes and dips between spaces, made for social.`)}

      ${p(`Every frame is the real boat. Nothing is generated and nothing is filled in, so what a buyer sees is what is there.`)}

      <div style="margin:0 0 26px;padding:16px 20px;background:#f8f3ea;border:1px solid #eaddc1;border-radius:8px;">
        <p style="margin:0;font-size:14px;color:#6b5a2a;line-height:1.6;">To try it, open a listing in the Portal, choose <strong style="color:#4a3d17;">Reel</strong>, and pick <strong style="color:#4a3d17;">Walkthrough</strong> or <strong style="color:#4a3d17;">Underway</strong>. Allow a couple of minutes: it reads the depth of each photograph before it renders.</p>
      </div>`,
  });
}

/* ------------------------------------------------------------------ *
 * Subscriber early-access email — ALL ITS COPY IS HERE. Edit freely.
 * ------------------------------------------------------------------ */
export const ANNOUNCEMENT_EARLY_SUBJECT = "You\u2019re first: two new reel looks, before anyone else";

export function announcementEarlyHtml(opts: { firstName: string; unsubToken?: string }): string {
  const { firstName, unsubToken } = opts;
  return announcementShell({
    eyebrow: "Early access for subscribers",
    headline: "Your listing photos, now a walkthrough",
    unsubToken,
    body: [
      p(`Hi ${firstName},`),
      p(`As a Portal subscriber, you get first access to two new reel looks, four days before they open to everyone else.`),
      p(`<strong>Walkthrough</strong> moves the camera through each photograph, so the foreground passes and the room opens up, the way it does when you step aboard. <strong>Underway</strong> adds wipes and dips between spaces, made for social.`),
      p(`Every frame is the real boat. Nothing is generated and nothing is filled in.`),
      callout(`To try it, open a listing, choose ${calloutStrong("Reel")}, and pick ${calloutStrong("Walkthrough")} or ${calloutStrong("Underway")}. Give it a couple of minutes, since it reads the depth of each photograph before it renders.`),
    ].join("\n\n      "),
  });
}

/* ------------------------------------------------------------------ *
 * The campaigns the cron and /admin/announce run. Each has its own
 * window, approval key (`${type}_approved`) and email_log dedup.
 * ------------------------------------------------------------------ */
export type AnnouncementCampaign = {
  type: string;
  subject: string;
  sendAfter: string;
  sendBefore: string;
  /**
   * "subscribers" = brokers whose effective access is active, plus their assistants.
   * "lapsed_trials" = brokers only (no assistants) whose effective access is
   * trial_expired and whose address hasn't bounced, demo accounts left out.
   */
  audience: "all" | "subscribers" | "lapsed_trials";
  /** Recipients who already got one of these types (status sent) are skipped. */
  excludeSentTypes: string[];
  /** Short line for /admin/announce. */
  label: string;
  description: string;
  html: (opts: { firstName: string; unsubToken?: string }) => string;
};

export const EARLY_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_EARLY_TYPE,
  subject: ANNOUNCEMENT_EARLY_SUBJECT,
  sendAfter: ANNOUNCEMENT_EARLY_SEND_AFTER,
  sendBefore: ANNOUNCEMENT_EARLY_SEND_BEFORE,
  audience: "subscribers",
  excludeSentTypes: [],
  label: "Subscriber early access",
  description: "Walkthrough and Underway, early access: subscribers (paying, Office plan or comped; not the invite trial) and their assistants.",
  html: announcementEarlyHtml,
};

export const GENERAL_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_TYPE,
  subject: ANNOUNCEMENT_SUBJECT,
  sendAfter: ANNOUNCEMENT_SEND_AFTER,
  sendBefore: ANNOUNCEMENT_SEND_BEFORE,
  audience: "all",
  excludeSentTypes: [ANNOUNCEMENT_EARLY_TYPE],
  label: "General launch",
  description: "The Walkthrough and Underway reel looks, open to every broker. Skips anyone who already got the subscriber early-access email.",
  html: announcementHtml,
};

/* ------------------------------------------------------------------ *
 * FLIBS 2026 — "mark the boats you are bringing to the show".
 * Brokers AND assistants (audience "all"). Opens as soon as it's approved on
 * /admin/announce (the window is already open) and goes out on the next daily
 * run (~13:00 UTC, 9am ET); the window closes Tue Oct 27 13:00 UTC, the day
 * before the show opens, so the Oct 26 run is the last that can send it.
 * The button lands on My Listings with the boat-show banner highlighted
 * (signed-out readers sign in first and are returned there).
 * ------------------------------------------------------------------ */
export const ANNOUNCEMENT_FLIBS26_TYPE = "announcement_flibs26_mark_boats";
export const ANNOUNCEMENT_FLIBS26_SUBJECT = "Showing at Fort Lauderdale? Tell your Portal.";
export const ANNOUNCEMENT_FLIBS26_SEND_AFTER = "2026-10-19T00:00:00Z";
export const ANNOUNCEMENT_FLIBS26_SEND_BEFORE = "2026-10-27T13:00:00Z";
const FLIBS26_BUTTON_URL = "https://portal.yachtpics.com/dashboard/listings?show=flibs26";

/** The dark call-to-action button, in the email header's color. */
const button = (href: string, label: string) => `<div style="margin:4px 0 28px;">
        <a href="${href}" style="display:inline-block;background:#050b14;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px;">${label}</a>
      </div>`;

export function announcementFlibs26Html(opts: { firstName: string; unsubToken?: string }): string {
  const { firstName, unsubToken } = opts;
  return announcementShell({
    eyebrow: "Fort Lauderdale International Boat Show &middot; October 28 &ndash; November 1",
    headline: "Mark the boats you are bringing to the show.",
    unsubToken,
    body: [
      p(`Hi ${firstName},`),
      p(`Mark each boat you are showing in your Portal and add her dock or slip. We will have a dock card ready for her: cover photograph, the specifications from her listing, your brand, and a QR code that opens her slideshow on a buyer’s phone.`),
      p(`Check that her specifications and slideshow are up to date first; the card shows exactly what the listing does.`),
      p(`Every QR code scan is counted on the listing, so after the show you will know exactly what the card did for her.`),
      p(`The slideshow and dock card are part of a Portal plan. If yours has lapsed, Starter at $29 a month brings them back before the show opens.`),
      p(`It takes a minute a boat. Assistants can mark boats for their brokers.`),
      button(FLIBS26_BUTTON_URL, "Mark my show boats"),
    ].join("\n\n      "),
  });
}

export const FLIBS26_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_FLIBS26_TYPE,
  subject: ANNOUNCEMENT_FLIBS26_SUBJECT,
  sendAfter: ANNOUNCEMENT_FLIBS26_SEND_AFTER,
  sendBefore: ANNOUNCEMENT_FLIBS26_SEND_BEFORE,
  audience: "all",
  excludeSentTypes: [],
  label: "FLIBS 2026 — mark your show boats",
  description: "Asks every broker and assistant to mark the boats they are bringing to FLIBS (Oct 28 – Nov 1) and add the dock or slip, so dock cards are ready. Button opens My Listings with the show banner highlighted.",
  html: announcementFlibs26Html,
};

/* ------------------------------------------------------------------ *
 * Everyday dock card (Nov 1) — "A dock card for every boat".
 * Brokers AND assistants (audience "all"). DRAFT: goes nowhere until Charlie
 * approves it on /admin/announce; then the next daily run (~13:00 UTC, 9am ET)
 * sends it, deduped per recipient in email_log, links tracked. Copy also in
 * docs/announce-dock-card.md. The button lands on My Listings (signed-out
 * readers sign in first and are returned there).
 * ------------------------------------------------------------------ */
export const ANNOUNCEMENT_DOCK_CARD_TYPE = "announcement_dock_card_2026_11";
export const ANNOUNCEMENT_DOCK_CARD_SUBJECT = "A dock card for every boat";
export const ANNOUNCEMENT_DOCK_CARD_SEND_AFTER = "2026-11-01T00:00:00Z";
export const ANNOUNCEMENT_DOCK_CARD_SEND_BEFORE = "2026-12-01T13:00:00Z";
const DOCK_CARD_BUTTON_URL = "https://portal.yachtpics.com/dashboard/listings";

export function announcementDockCardHtml(opts: { firstName: string; unsubToken?: string }): string {
  const { firstName, unsubToken } = opts;
  return announcementShell({
    eyebrow: "New in the Portal",
    headline: "A dock card for every boat.",
    unsubToken,
    body: [
      p(`Hi ${firstName},`),
      p(`Every boat we have photographed now has a printable dock card: her photograph, her specifications, your name, and a QR code that opens her slideshow and video.`),
      p(`Print it and leave it aboard. Set it at the boarding steps or in the salon for showings.`),
      p(`Every scan is counted on her Seller Report.`),
      callout(`Open a listing and choose ${calloutStrong("Dock card")} in the Client Slideshow section. 5&times;7 or Letter.`),
      button(DOCK_CARD_BUTTON_URL, "Print a dock card"),
    ].join("\n\n      "),
  });
}

export const DOCK_CARD_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_DOCK_CARD_TYPE,
  subject: ANNOUNCEMENT_DOCK_CARD_SUBJECT,
  sendAfter: ANNOUNCEMENT_DOCK_CARD_SEND_AFTER,
  sendBefore: ANNOUNCEMENT_DOCK_CARD_SEND_BEFORE,
  audience: "all",
  excludeSentTypes: [],
  label: "A dock card for every boat",
  description: "Every boat with a published slideshow now has a printable everyday dock card (QR opens her slideshow and video; scans counted on the Seller Report). Every broker and assistant. Button opens My Listings.",
  html: announcementDockCardHtml,
};

/* ------------------------------------------------------------------ *
 * Thanksgiving 2026 — ALL ITS COPY IS HERE. Edit freely.
 * A thank-you from Charlie & Samantha to every broker and assistant. No
 * button and nothing to sell. The window closes at the end of Thanksgiving
 * Day (Eastern), so it can never go out late: approve it and it sends at the
 * next daily run (8am ET Thu Nov 26), or use "Send now".
 * ------------------------------------------------------------------ */
export const ANNOUNCEMENT_THANKSGIVING_TYPE = "announcement_thanksgiving_2026";
export const ANNOUNCEMENT_THANKSGIVING_SUBJECT = "Happy Thanksgiving from YachtPics";
export const ANNOUNCEMENT_THANKSGIVING_SEND_AFTER = "2026-11-26T00:00:00Z";
export const ANNOUNCEMENT_THANKSGIVING_SEND_BEFORE = "2026-11-27T05:00:00Z";

const TG_IMG = "https://portal.yachtpics.com/email";
/** One paragraph in the Thanksgiving note (warmer ink than the product notes). */
const tgP = (html: string) =>
  `<p style="margin:0 0 20px;font-size:16px;color:#4a3a2a;line-height:1.65;">${html}</p>`;

/**
 * Its own layout, not announcementShell: a fall-leaf banner (a photo-style
 * image of autumn leaves on cream paper, generated in Charlie's Canva Nov 25,
 * with the greeting set on it), a cream card inside an amber border, a leaf divider
 * and a warm footer. The banner and the small leaf divider are in public/email/.
 * With images blocked it still reads: the banner cell is cream with the
 * greeting as its alt text.
 */
export function announcementThanksgivingHtml(opts: { firstName: string; unsubToken?: string }): string {
  const { firstName, unsubToken } = opts;
  const unsubFooter = unsubToken ? unsubscribeFooterHtml(unsubToken) : "";
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f3e7d3;margin:0;padding:36px 16px;">
  <div style="max-width:560px;margin:0 auto;background:#fdf8ef;border:3px solid #c98a2b;border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(90,42,16,0.18);">
    <div style="background:#f9eed9;text-align:center;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:30px;line-height:1.3;color:#8c2f1b;">
      <img src="${TG_IMG}/thanksgiving-2026-photo.jpg" width="560" alt="Happy Thanksgiving from YachtPics and YachtPics Portal" style="display:block;width:100%;max-width:560px;height:auto;border:0;">
    </div>
    <div style="height:6px;background:#b5541c;font-size:0;line-height:0;">&nbsp;</div>
    <div style="padding:36px 40px 30px;">
      <h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:25px;font-weight:700;color:#8c2f1b;line-height:1.3;">Thank you, from both of us.</h1>

      ${[
        tgP(`Hi ${firstName},`),
        tgP(`A short note before the holiday gets busy.`),
        tgP(`You trust us with your listings, and we don\u2019t take that lightly. Every boat we stepped aboard this year, and every one you shared through the Portal, is the reason we get to do this work.`),
        tgP(`Thank you for the early mornings at the dock, the calls, and the ideas that keep making the Portal better.`),
        tgP(`We hope your Thanksgiving brings good company, a full table, and maybe a little time on the water.`),
      ].join("\n\n      ")}

      <div style="margin:6px 0 22px;text-align:center;">
        <img src="${TG_IMG}/thanksgiving-2026-sprig.png" width="180" height="32" alt="" style="display:inline-block;width:180px;height:32px;border:0;">
      </div>

      <p style="margin:0;font-size:16px;color:#4a3a2a;line-height:1.65;text-align:center;">Happy Thanksgiving,<br><strong style="font-family:Georgia,'Times New Roman',serif;font-size:19px;color:#8c2f1b;">Charlie &amp; Samantha</strong><br><span style="font-size:13px;color:#a07a45;letter-spacing:0.5px;">YachtPics &middot; YachtPics Portal</span></p>
    </div>
    <div style="padding:16px 40px;background:#f6ead6;border-top:1px solid #ead7b4;">
      <p style="margin:0;font-size:12px;color:#a07a45;line-height:1.5;text-align:center;">YachtPics &middot; Professional yacht photography &amp; delivery<br>Want to say hello? Just reply to this email.</p>
    </div>${unsubFooter}
  </div>
</body>
</html>`;
}

export const THANKSGIVING_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_THANKSGIVING_TYPE,
  subject: ANNOUNCEMENT_THANKSGIVING_SUBJECT,
  sendAfter: ANNOUNCEMENT_THANKSGIVING_SEND_AFTER,
  sendBefore: ANNOUNCEMENT_THANKSGIVING_SEND_BEFORE,
  audience: "all",
  excludeSentTypes: [],
  label: "Happy Thanksgiving 2026",
  description: "A thank-you from Charlie & Samantha to every broker and assistant. No button, nothing to sell. Closes at the end of Thanksgiving Day.",
  html: announcementThanksgivingHtml,
};

/* ------------------------------------------------------------------ *
 * Holiday notes — one renderer, one definition object per holiday.
 * To add the next one: write a HolidayNote (new type, new wording, new banner
 * in public/email/), wrap it with holidayCampaign(), and put it first in
 * ANNOUNCEMENT_CAMPAIGNS. Everything else (approval, window, dedup, test send,
 * preview) comes with it. Same structure as the Thanksgiving layout above,
 * which keeps its own function so its output never changes.
 * All copy is PLAIN TEXT: it is HTML-escaped here, so write "&", not "&amp;".
 * ------------------------------------------------------------------ */
export type HolidayNote = {
  /** email_log type; also names the approval key. New one for every holiday, every year. */
  type: string;
  subject: string;
  /** Hidden preview line inbox lists show after the subject. */
  preheader?: string;
  sendAfter: string;
  sendBefore: string;
  /** File in public/email/. `alt` is the greeting, read when images are blocked. */
  banner: { file: string; alt: string };
  /** Small centered image above the sign-off, also in public/email/. */
  divider?: { file: string; width: number; height: number };
  palette: {
    page: string; card: string; border: string; bar: string; headline: string;
    text: string; muted: string; footerBg: string; footerRule: string;
  };
  headline: string;
  /** `{firstName}` is replaced with the recipient's first name. */
  paragraphs: string[];
  signoffLead: string;
  signoffNames: string;
  /** One brand per line ("\n" between them): each stays whole on a narrow phone. */
  signoffBrands: string;
  /** A line break in the string is a line break in the email. */
  footerLine: string;
};

const HOLIDAY_IMG = "https://portal.yachtpics.com/email";

const escapeText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function holidayNoteHtml(opts: { note: HolidayNote; firstName: string; unsubToken?: string }): string {
  const { note, firstName, unsubToken } = opts;
  const c = note.palette;
  const unsubFooter = unsubToken ? unsubscribeFooterHtml(unsubToken) : "";
  const preheader = note.preheader
    ? `\n  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${c.page};opacity:0;">${escapeText(note.preheader)}${"&nbsp;&zwnj;".repeat(40)}</div>`
    : "";
  // Name first, then escape: the name is escaped with the rest of the line.
  const paragraphs = note.paragraphs
    .map((t) => escapeText(t.split("{firstName}").join(firstName)))
    .map((html) => `<p style="margin:0 0 20px;font-size:16px;color:${c.text};line-height:1.65;">${html}</p>`)
    .join("\n\n      ");
  const divider = note.divider
    ? `\n\n      <div style="margin:6px 0 22px;text-align:center;">
        <img src="${HOLIDAY_IMG}/${note.divider.file}" width="${note.divider.width}" height="${note.divider.height}" alt="" style="display:inline-block;width:${note.divider.width}px;height:${note.divider.height}px;border:0;">
      </div>`
    : "";
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:${c.page};margin:0;padding:36px 16px;">${preheader}
  <div style="max-width:560px;margin:0 auto;background:${c.card};border:3px solid ${c.border};border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,0.14);">
    <div style="background:${c.footerBg};text-align:center;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:30px;line-height:1.3;color:${c.headline};">
      <img src="${HOLIDAY_IMG}/${note.banner.file}" width="560" alt="${escapeText(note.banner.alt)}" style="display:block;width:100%;max-width:560px;height:auto;border:0;">
    </div>
    <div style="height:6px;background:${c.bar};font-size:0;line-height:0;">&nbsp;</div>
    <div style="padding:36px 40px 30px;">
      <h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:25px;font-weight:700;color:${c.headline};line-height:1.3;">${escapeText(note.headline)}</h1>

      ${paragraphs}${divider}

      <p style="margin:0;font-size:16px;color:${c.text};line-height:1.65;text-align:center;">${escapeText(note.signoffLead)}<br><strong style="font-family:Georgia,'Times New Roman',serif;font-size:19px;color:${c.headline};">${escapeText(note.signoffNames)}</strong><br><span style="font-size:13px;color:${c.muted};letter-spacing:0.5px;">${escapeText(note.signoffBrands).split("\n").map((l) => `<span style="white-space:nowrap;">${l}</span>`).join("<br>")}</span></p>
    </div>
    <div style="padding:16px 40px;background:${c.footerBg};border-top:1px solid ${c.footerRule};">
      <p style="margin:0;font-size:12px;color:${c.muted};line-height:1.5;text-align:center;">${escapeText(note.footerLine).replace(/\n/g, "<br>")}</p>
    </div>${unsubFooter}
  </div>
</body>
</html>`;
}

/** A holiday note as a campaign: every broker and assistant, like Thanksgiving. */
export function holidayCampaign(note: HolidayNote, label: string, description: string): AnnouncementCampaign {
  return {
    type: note.type,
    subject: note.subject,
    sendAfter: note.sendAfter,
    sendBefore: note.sendBefore,
    audience: "all",
    excludeSentTypes: [],
    label,
    description,
    html: (opts) => holidayNoteHtml({ note, firstName: opts.firstName, unsubToken: opts.unsubToken }),
  };
}

/**
 * Christmas 2026 — ALL ITS COPY IS HERE. Edit freely.
 * Window: midnight ET Thu Dec 24 to the end of Christmas Day ET, so the
 * scheduled send can never go out late. Approved before Thursday 8am ET, it
 * goes at that morning's daily run; approved after it, on Christmas morning's.
 */
export const CHRISTMAS_2026_NOTE: HolidayNote = {
  type: "announcement_christmas_2026",
  subject: "Merry Christmas from YachtPics and the YachtPics Portal",
  preheader: "A short note before the holiday.",
  sendAfter: "2026-12-24T05:00:00Z",
  sendBefore: "2026-12-26T05:00:00Z",
  banner: {
    file: "christmas-2026-banner.jpg",
    alt: "Merry Christmas from YachtPics and the YachtPics Portal",
  },
  divider: { file: "christmas-2026-sprig.png", width: 180, height: 32 },
  palette: {
    page: "#eef1ee",
    card: "#fbfaf6",
    border: "#1f4a3a",
    bar: "#c39e4e",
    headline: "#1f4a3a",
    text: "#2f3a36",
    muted: "#6f7d76",
    footerBg: "#f1efe6",
    footerRule: "#dfdccd",
  },
  headline: "Merry Christmas, from both of us.",
  paragraphs: [
    "Hi {firstName},",
    "The docks are quiet this week, and that seems right.",
    "We\u2019re grateful for every boat you trusted us to photograph, and for every listing you shared through the Portal.",
    "We hope your Christmas is a quiet one, with family close and nothing on the calendar.",
  ],
  signoffLead: "Merry Christmas,",
  signoffNames: "Charlie & Samantha",
  signoffBrands: "YachtPics\nYachtPics Portal",
  footerLine: "YachtPics \u00b7 Professional yacht photography & delivery\nWant to say hello? Just reply to this email.",
};

export const CHRISTMAS_2026_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = holidayCampaign(
  CHRISTMAS_2026_NOTE,
  "Christmas greeting",
  "A holiday note from Charlie & Samantha to every broker and assistant. No button, nothing to sell. Closes at the end of Christmas Day."
);

/**
 * New Year 2027 — ALL ITS COPY IS HERE. Edit freely.
 * Charlie (Dec 22): Christmas and New Year are two short notes this year.
 * Window: midnight ET Fri Jan 1 to the end of Sat Jan 2 ET. Approved before
 * Friday 8am ET, it goes at that morning's daily run; approved after it, on
 * Saturday morning's. After that the scheduled send can no longer fire.
 * Separate from "New year, new listings" below, which goes only to lapsed
 * trials on Jan 5 and sells a plan. This one sells nothing.
 */
export const NEW_YEAR_2027_NOTE: HolidayNote = {
  type: "announcement_new_year_2027",
  subject: "Happy New Year from YachtPics and the YachtPics Portal",
  preheader: "Here\u2019s to fair weather in 2027.",
  sendAfter: "2027-01-01T05:00:00Z",
  sendBefore: "2027-01-03T05:00:00Z",
  banner: {
    file: "new-year-2027-banner.jpg",
    alt: "Happy New Year from YachtPics and the YachtPics Portal",
  },
  divider: { file: "new-year-2027-rule.png", width: 180, height: 32 },
  palette: {
    page: "#eef0f3",
    card: "#fbfaf6",
    border: "#0b1d36",
    bar: "#c39e4e",
    headline: "#0b1d36",
    text: "#2f3640",
    muted: "#6d7581",
    footerBg: "#f1efe6",
    footerRule: "#dfdccd",
  },
  headline: "Here\u2019s to fair weather in 2027.",
  paragraphs: [
    "Hi {firstName},",
    "One more year in the books.",
    "Thank you for making 2026 a great one. We\u2019re looking forward to the boats still to come, and to making the Portal work harder for you.",
    "We\u2019ll see you on the docks.",
  ],
  signoffLead: "Happy New Year,",
  signoffNames: "Charlie & Samantha",
  signoffBrands: "YachtPics\nYachtPics Portal",
  footerLine: "YachtPics \u00b7 Professional yacht photography & delivery\nWant to say hello? Just reply to this email.",
};

export const NEW_YEAR_2027_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = holidayCampaign(
  NEW_YEAR_2027_NOTE,
  "New Year greeting",
  "A short New Year note from Charlie & Samantha to every broker and assistant. No button, nothing to sell. Closes at the end of Saturday, January 2."
);

/* ------------------------------------------------------------------ *
 * New year, new listings (Jan 2027) — ALL ITS COPY IS HERE. Edit freely.
 * Goes ONLY to brokers whose free trial ended without a plan (audience
 * "lapsed_trials": role broker, no assistants, effective access
 * trial_expired, not bounced, not a demo account). The benefit list and the
 * price line come from planValue.ts, so they never drift from Billing.
 * Window opens Tue Jan 5 2027; the first daily run that can send it is that
 * morning (~13:00 UTC, 8am ET in winter), once approved on /admin/announce.
 * Not approved by then: it goes on the first morning after approval, up to
 * Tue Jan 12. The button lands on Billing (signed-out readers sign in first).
 * ------------------------------------------------------------------ */
export const ANNOUNCEMENT_NEW_YEAR_LAPSED_TYPE = "announcement_new_year_lapsed_2027_01";
export const ANNOUNCEMENT_NEW_YEAR_LAPSED_SUBJECT = "New year. New listings. Show them properly.";
export const ANNOUNCEMENT_NEW_YEAR_LAPSED_SEND_AFTER = "2027-01-05T00:00:00Z";
export const ANNOUNCEMENT_NEW_YEAR_LAPSED_SEND_BEFORE = "2027-01-12T13:00:00Z";
const NEW_YEAR_LAPSED_BUTTON_URL = "https://portal.yachtpics.com/dashboard/billing";
const NEW_YEAR_LAPSED_PREHEADER = "Your photos are still here. So is everything that puts them to work.";

/** A short list with gold dash markers (same look as the trial emails' list). */
const bullets = (items: string[]) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 18px;border-collapse:collapse;">${items
  .map(
    (t) => `<tr>
          <td style="padding:0 10px 10px 0;vertical-align:top;color:#c39e4e;font-size:15px;line-height:1.6;">&mdash;</td>
          <td style="padding:0 0 10px;font-size:15px;color:#374151;line-height:1.6;">${t}</td>
        </tr>`
  )
  .join("")}</table>`;

export function announcementNewYearLapsedHtml(opts: { firstName: string; unsubToken?: string }): string {
  const { firstName, unsubToken } = opts;
  return announcementShell({
    eyebrow: "A new season",
    headline: "New year. New listings.",
    preheader: NEW_YEAR_LAPSED_PREHEADER,
    unsubToken,
    body: [
      p(`Hi ${firstName},`),
      p(`A new season of listings starts now, and buyers will see most of them on a phone before they ever step aboard.`),
      p(`Your YachtPics photos are still in the Portal, free to download as always. A plan puts them to work:`),
      bullets(PLAN_BENEFITS.map((b) => `<strong style="color:#111827;">${b.label}.</strong> ${b.detail}`)),
      p(PLAN_FROM_LINE),
      button(NEW_YEAR_LAPSED_BUTTON_URL, "See plans"),
    ].join("\n\n      "),
  });
}

export const NEW_YEAR_LAPSED_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_NEW_YEAR_LAPSED_TYPE,
  subject: ANNOUNCEMENT_NEW_YEAR_LAPSED_SUBJECT,
  sendAfter: ANNOUNCEMENT_NEW_YEAR_LAPSED_SEND_AFTER,
  sendBefore: ANNOUNCEMENT_NEW_YEAR_LAPSED_SEND_BEFORE,
  audience: "lapsed_trials",
  excludeSentTypes: [],
  label: "New year, new listings (lapsed trials)",
  description: `Only brokers whose free trial ended without a plan (no assistants, no bounced addresses, no demo accounts). Their photos are still free; a plan puts them to work. ${PLAN_FROM_LINE} The See plans button opens Billing in the Portal.`,
  html: announcementNewYearLapsedHtml,
};

/* ------------------------------------------------------------------ *
 * The new Portal layout (live Dec 28 2026) — ALL ITS COPY IS HERE.
 * Brokers AND assistants (audience "all"). Goes nowhere until Charlie approves
 * it on /admin/announce; then the next daily run (13:00 UTC, 8am ET in winter)
 * sends it, first possible Tue Dec 29, last Mon Jan 11. The button lands on My
 * Listings (signed-out readers sign in first and are returned there).
 * "60 days" counts from LAYOUT_V2_LIVE_ON (src/lib/layoutV2/config.ts), not
 * from the day the email arrives.
 * ------------------------------------------------------------------ */
export const ANNOUNCEMENT_NEW_LAYOUT_TYPE = "announcement_new_layout_2026_12";
export const ANNOUNCEMENT_NEW_LAYOUT_SUBJECT = "The Portal has a new layout";
export const ANNOUNCEMENT_NEW_LAYOUT_SEND_AFTER = "2026-12-29T13:00:00Z";
export const ANNOUNCEMENT_NEW_LAYOUT_SEND_BEFORE = "2027-01-12T13:00:00Z";
const NEW_LAYOUT_PREHEADER = "Your boats first, fewer clicks, and a way back if you prefer the old one.";
const NEW_LAYOUT_BUTTON_URL = "https://portal.yachtpics.com/dashboard/listings";

export function announcementNewLayoutHtml(opts: { firstName: string; unsubToken?: string }): string {
  const { firstName, unsubToken } = opts;
  return announcementShell({
    eyebrow: "New in the Portal",
    headline: "The Portal has a new layout",
    preheader: NEW_LAYOUT_PREHEADER,
    unsubToken,
    body: [
      p(`Hi ${firstName},`),
      p(`The next time you sign in, the Portal will look different. We rebuilt it around the three things you do most.`),
      p(`<strong>Get your photos.</strong> Your newest delivery sits at the top of My Listings with one Download photos button. Photos and videos download separately.`),
      p(`<strong>Send the slideshow.</strong> Every boat has Send right on its row.`),
      p(`<strong>Find things faster.</strong> The menu is shorter, grouped under Your boats, Your office and You.`),
      p(`Nothing was removed. Your listings, slideshows, reels and reports are where they were, only easier to reach.`),
      p(`Prefer the way it was? Use &quot;Switch back&quot; at the bottom of My Listings or any listing page. It stays available through February 25, and we would like to hear what you would change.`),
      button(NEW_LAYOUT_BUTTON_URL, "Open the Portal"),
    ].join("\n\n      "),
  });
}

export const NEW_LAYOUT_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_NEW_LAYOUT_TYPE,
  subject: ANNOUNCEMENT_NEW_LAYOUT_SUBJECT,
  sendAfter: ANNOUNCEMENT_NEW_LAYOUT_SEND_AFTER,
  sendBefore: ANNOUNCEMENT_NEW_LAYOUT_SEND_BEFORE,
  audience: "all",
  excludeSentTypes: [],
  label: "The new Portal layout",
  description: "Tells every broker and assistant that the layout changed, what it is for, and how to switch back (through February 25, 60 days from December 28). Button opens My Listings.",
  html: announcementNewLayoutHtml,
};

/* ------------------------------------------------------------------ *
 * Publish to YouTube (Jan 2027) — ALL ITS COPY IS HERE. Edit freely.
 * Brokers AND assistants (audience "all"; there is no brokers-only one). Goes
 * nowhere until Charlie approves it on /admin/announce. Its window and the day
 * it names come from src/lib/publish/release.ts: from the official day (never
 * before it is open) until the last day open to every broker ends. While no
 * date is set there, the window sits in 2099, so the scheduled send can't fire.
 * ------------------------------------------------------------------ */
export const ANNOUNCEMENT_YOUTUBE_TYPE = "announcement_youtube_2027_01";
export const ANNOUNCEMENT_YOUTUBE_SUBJECT = "Publish to YouTube, straight from the Portal";
const YOUTUBE_WINDOW = youtubeAnnounceWindow() ?? { after: "2099-01-01T00:00:00Z", before: "2099-01-15T00:00:00Z" };
const YOUTUBE_BUTTON_URL = "https://portal.yachtpics.com/dashboard/profile#social-accounts";

export function announcementYouTubeHtml(opts: { firstName: string; unsubToken?: string; /** For the check script; the real one by default. */ lastDay?: string | null }): string {
  const { firstName, unsubToken } = opts;
  const lastDay = opts.lastDay === undefined ? youtubeScheduledLastDayLabel() : opts.lastDay;
  return announcementShell({
    eyebrow: "New in the Portal",
    headline: ANNOUNCEMENT_YOUTUBE_SUBJECT,
    unsubToken,
    body: [
      p(`Hi ${firstName},`),
      p(`Google has approved the YachtPics Portal to publish directly to YouTube.`),
      p(`Your listing video now goes from the Portal to your YouTube channel in one step. No downloading a large file, no uploading it again, no retyping the boat&rsquo;s details. You get the link, ready for your listing.`),
      p(`No video of the boat? Make a listing film from her photos and publish that instead.`),
      p(`<strong>Every broker on the Portal has it ${lastDay ? `through ${lastDay}` : "for the first 14 days"}. Subscribers keep it.</strong>`),
      p(`To start, open Profile, then Social accounts, and connect your YouTube channel. After that, Publish to YouTube sits under each listing video.`),
      button(YOUTUBE_BUTTON_URL, "Connect your channel"),
    ].join("\n\n      "),
  });
}

export const YOUTUBE_ANNOUNCEMENT_CAMPAIGN: AnnouncementCampaign = {
  type: ANNOUNCEMENT_YOUTUBE_TYPE,
  subject: ANNOUNCEMENT_YOUTUBE_SUBJECT,
  sendAfter: YOUTUBE_WINDOW.after,
  sendBefore: YOUTUBE_WINDOW.before,
  audience: "all",
  excludeSentTypes: [],
  label: "Publish to YouTube",
  description: "Approve only after YouTube publishing is open to brokers. Tells every broker and assistant that listing videos and listing films can go straight to YouTube, and through which day it is open to everyone. Button opens Profile, Social accounts. Until the opening date is set, nothing can go out on schedule.",
  html: announcementYouTubeHtml,
};

/** In the order /admin/announce shows them. Publish to YouTube (Jan 2027) comes after New Year. The new-layout note is first (from
 * Dec 29), then Christmas (Dec 24-25), New Year (Jan 1-2) and the new-year lapsed-trial note (Jan 5); Thanksgiving closed Nov 27, the dock card Dec 1, FLIBS Oct 27 and the two Walkthrough
 * campaigns Oct 16 — they stay listed for their counts. */
export const ANNOUNCEMENT_CAMPAIGNS: AnnouncementCampaign[] = [NEW_LAYOUT_ANNOUNCEMENT_CAMPAIGN, CHRISTMAS_2026_ANNOUNCEMENT_CAMPAIGN, NEW_YEAR_2027_ANNOUNCEMENT_CAMPAIGN, YOUTUBE_ANNOUNCEMENT_CAMPAIGN, NEW_YEAR_LAPSED_ANNOUNCEMENT_CAMPAIGN, THANKSGIVING_ANNOUNCEMENT_CAMPAIGN, DOCK_CARD_ANNOUNCEMENT_CAMPAIGN, FLIBS26_ANNOUNCEMENT_CAMPAIGN, EARLY_ANNOUNCEMENT_CAMPAIGN, GENERAL_ANNOUNCEMENT_CAMPAIGN];

export function getAnnouncementCampaign(type: string | null | undefined): AnnouncementCampaign | null {
  if (!type) return null;
  for (let i = 0; i < ANNOUNCEMENT_CAMPAIGNS.length; i++) {
    if (ANNOUNCEMENT_CAMPAIGNS[i].type === type) return ANNOUNCEMENT_CAMPAIGNS[i];
  }
  return null;
}

export function announcementApproveKey(c: AnnouncementCampaign): string {
  return `${c.type}_approved`;
}
