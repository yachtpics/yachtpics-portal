import { BUSINESS_TZ, addDaysToKey, dayKeyET } from "@/lib/datetime";
import { portalCreditHtml } from "@/lib/portalCredit";
import { weeklyUnsubscribeFooterHtml } from "@/lib/unsubscribe";
import { DIGEST_SRC } from "./siteWeb";

/**
 * The weekly "Just photographed" email to brokers: which boats, when, and the
 * email itself. No database, sends nothing (that is digestServer.ts). It is
 * the email form of the Recently Photographed page, so it takes its boats
 * from that page's own list and drops every one the page would not show.
 */

export const DIGEST_MAX_BOATS = 8;
export const DIGEST_MIN_BOATS = 2;
export const DIGEST_DAYS = 7;
/** Built Wednesday, sent Thursday, both at 8 AM on the Eastern clock. */
export const DIGEST_HOUR_ET = 8;
export const DIGEST_CRON_PATH = "/api/cron/broker-digest";
/**
 * What vercel.json needs under "schedules" once the digest is on. Vercel's
 * clock is UTC: 12:00 is 8 AM Eastern in summer, 13:00 is 8 AM in winter.
 */
export const DIGEST_SCHEDULES: Record<string, { schedule: string; path: string; requestMethod: "GET" }> = {
  "broker-digest-summer": { schedule: "0 12 * * 3,4", path: DIGEST_CRON_PATH, requestMethod: "GET" },
  "broker-digest-winter": { schedule: "0 13 * * 3,4", path: DIGEST_CRON_PATH, requestMethod: "GET" },
};

export const digestEmailType = (sendOn: string) => `broker_digest:${sendOn}`;
export const DIGEST_TEST_TYPE = "broker_digest_test";

const PORTAL = "https://portal.yachtpics.com";
const SITE = "https://www.yachtpics.com";

export type DigestImage = { url: string; width: number; height: number };

/** One boat as it is in an issue (stored in broker_digest_issues.boats). */
export type DigestBoat = {
  listingId: string;
  label: string;
  broker: string | null;
  brokerage: string | null;
  url: string;
  image: DigestImage | null;
};

/** A boat on the Recently Photographed page, with what the rules need. */
export type DigestCandidate = {
  listingId: string;
  brokerId: string | null;
  vesselName: string | null;
  year: number | null;
  make: string | null;
  model: string | null;
  lengthFt: number | string | null;
  /** When she was put on the page (listings.photographed_at). */
  addedAt: string | null;
  status: string | null;
  inShowcase: boolean;
  optedOut: boolean;
  /** She has at least one visible photo that YachtPics uploaded. */
  hasOurPhoto: boolean;
  broker: string | null;
  brokerage: string | null;
  /** Her live page on yachtpics.com. */
  sitePage: string | null;
  siteSlug: string | null;
};

/** The page's rules, and never a boat with only the broker's own photos or one of the sample accounts' boats. */
export function mayBeInDigest(c: DigestCandidate, demoBrokerIds: string[]): boolean {
  return c.inShowcase && !c.optedOut && c.status === "active" && c.hasOurPhoto && !!c.brokerId && demoBrokerIds.indexOf(c.brokerId) < 0;
}

/** This week's boats, newest first. `today`: the Eastern day it is built on. */
export function selectDigestBoats(all: DigestCandidate[], o: { today: string; demoBrokerIds: string[]; alreadySent: string[] }): DigestCandidate[] {
  const from = addDaysToKey(o.today, -DIGEST_DAYS);
  const when = (c: DigestCandidate) => Date.parse(c.addedAt ?? "") || 0;
  return all
    .filter((c) => mayBeInDigest(c, o.demoBrokerIds) && o.alreadySent.indexOf(c.listingId) < 0)
    .filter((c) => when(c) > 0 && dayKeyET(when(c)) >= from && dayKeyET(when(c)) <= o.today)
    .sort((a, b) => when(b) - when(a))
    .slice(0, DIGEST_MAX_BOATS);
}

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** "2021 Viking 58 Convertible, 58′". Her name only when nothing else is known. */
export function digestLabel(c: Pick<DigestCandidate, "vesselName" | "year" | "make" | "model" | "lengthFt">): string {
  const what = [c.year, c.make, c.model].map(clean).filter(Boolean).join(" ");
  const length = clean(c.lengthFt) ? `${clean(c.lengthFt)}\u2032` : "";
  return (c.make || c.model ? [what, length] : [clean(c.vesselName) || what, length]).filter(Boolean).join(", ") || "New listing";
}

/** Her page on yachtpics.com, else Recently Photographed. Marked so a click counts as the weekly email's (summary.ts). */
export function digestUrl(c: Pick<DigestCandidate, "listingId" | "sitePage" | "siteSlug">): string {
  const base = c.sitePage && c.siteSlug ? `${SITE}/${c.sitePage}/${c.siteSlug}/index.html` : `${PORTAL}/dashboard/showcase`;
  return `${base}?src=${DIGEST_SRC}&boat=${c.listingId}`;
}

// ── when ────────────────────────────────────────────────────────────────────

/** What a run of the cron at this moment is for. */
export function digestStep(now: Date): "build" | "send" | null {
  const day = now.toLocaleDateString("en-US", { weekday: "short", timeZone: BUSINESS_TZ });
  const hour = Number(now.toLocaleString("en-US", { hour: "2-digit", hourCycle: "h23", timeZone: BUSINESS_TZ }));
  // Wednesday's other run (7 or 9 AM) is a second try: an issue is built once.
  if (day === "Wed") return "build";
  return day === "Thu" && hour === DIGEST_HOUR_ET ? "send" : null;
}

/** The Thursday the issue being prepared is for: today if it is Thursday before 8 AM, else the next one. */
export function nextSendDay(now: Date): string {
  const today = dayKeyET(now);
  const hour = Number(now.toLocaleString("en-US", { hour: "2-digit", hourCycle: "h23", timeZone: BUSINESS_TZ }));
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const ahead = (4 - dow + 7) % 7;
  return addDaysToKey(today, ahead === 0 && hour >= DIGEST_HOUR_ET ? 7 : ahead);
}

export function tooFewNote(n: number): string {
  return `${n === 0 ? "No boats qualify" : "Only 1 boat qualifies"} this week, and an issue needs at least ${DIGEST_MIN_BOATS}. Nothing will be sent.`;
}

// ── the email ───────────────────────────────────────────────────────────────

export function digestSubject(n: number): string {
  return `Just photographed: ${n} new ${n === 1 ? "listing" : "listings"} this week`;
}
export const DIGEST_OPENING = "Photographed by YachtPics this week.";
export const DIGEST_CLOSING = "Each boat is the listing broker\u2019s own. Contact them directly, or open the gallery to send an inquiry.";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const IMAGE_WIDTH = 480;

function boatHtml(b: DigestBoat): string {
  const by = [b.broker, b.brokerage].filter(Boolean).join(", ");
  const img = b.image
    ? `<img src="${esc(b.image.url)}" alt="${esc(b.label)}" width="${IMAGE_WIDTH}" height="${Math.max(1, Math.round((IMAGE_WIDTH * b.image.height) / b.image.width))}" style="display:block;width:100%;max-width:${IMAGE_WIDTH}px;height:auto;border:0;margin:0 0 12px;">`
    : "";
  return `<div style="margin:0 0 32px;">
        <a href="${esc(b.url)}" style="display:block;text-decoration:none;color:#111827;">${img}<span style="font-size:17px;font-weight:700;color:#111827;line-height:1.4;">${esc(b.label)}</span><br>${by ? `<span style="font-size:14px;color:#4b5563;line-height:1.6;">Listed by ${esc(by)}</span><br>` : ""}<span style="font-size:14px;font-weight:600;color:#84662a;line-height:1.8;">See her photos</span></a>
      </div>`;
}

export function digestHtml(boats: DigestBoat[], opts: { unsubToken?: string } = {}): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;">
      <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
    </div>
    <div style="padding:40px;">
      <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#111827;">Just photographed</h1>
      <p style="margin:0 0 28px;font-size:15px;color:#374151;line-height:1.6;">${DIGEST_OPENING}</p>
      ${boats.map(boatHtml).join("\n      ")}
      <p style="margin:0;padding-top:20px;border-top:1px solid #f3f4f6;font-size:15px;color:#374151;line-height:1.6;">${DIGEST_CLOSING}</p>
    </div>
    <div style="padding:20px 40px;border-top:1px solid #f3f4f6;">
      ${portalCreditHtml(6)}
      <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;">YachtPics &middot; Professional yacht photography &amp; delivery</p>
    </div>${opts.unsubToken ? weeklyUnsubscribeFooterHtml(opts.unsubToken) : ""}
  </div>
</body>
</html>`;
}
