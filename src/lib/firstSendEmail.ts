/**
 * First-send window emails (src/lib/firstSendWindow.ts). Pure: no secrets, no
 * server-only imports, so scripts/first_send_window_check.ts can render them.
 * No prices here, by Charlie's rule for this feature.
 */
import { FIRST_SEND_WINDOW_DAYS } from "@/lib/firstSendConfig";
import { firstSendEndLabel } from "@/lib/firstSendWindow";
import { unsubscribeFooterHtml } from "@/lib/unsubscribe";
import { isYpSource } from "@/lib/ypShare";
import { portalCreditFooterHtml } from "@/lib/portalCredit";

export const FIRST_SEND_ENDING_TYPE = "first_send_ending";
const PORTAL = "https://portal.yachtpics.com";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** One short paragraph in the "photos ready" email. "" when the boat has no open window, so that email is unchanged. */
export function firstSendDeliveryHtml(w: { until: string; started: boolean; slideshowPublished: boolean } | null): string {
  if (!w) return "";
  const day = firstSendEndLabel(w.until);
  const span = w.started ? `For the next ${FIRST_SEND_WINDOW_DAYS} days, through ${day}` : `Through ${day}`;
  // Wording Charlie chose Dec 23 ("needs a better explanation").
  const lead = w.slideshowPublished ? "Her slideshow is ready to send." : "Her slideshow is ready to publish and send.";
  const how = w.slideshowPublished ? "you can send it to buyers from the Portal" : "you can publish it on her listing and send it to buyers from the Portal";
  return `<p style="margin:0 0 32px;font-size:15px;color:#374151;line-height:1.6;"><strong style="color:#111827;">${lead}</strong> ${span}, ${how} and see who opens it and which photos they look at. After that, your link stays live with a plan. Your photos are always free to download.</p>`;
}

export type FirstSendNumbers = { opens: number; visitors: number; sent: number; sentOpened: number; inquiries: number };

/**
 * The boat's numbers from the Seller Report's own tables. Views through
 * YachtPics' share link (yachtpics.com, our reels) are left out: this email is
 * about what the broker's own link did.
 */
export function firstSendNumbers(
  views: { source: string | null; session_id: string | null }[],
  sends: { open_count: number | null }[],
  inquiries: number
): FirstSendNumbers {
  const own = views.filter((v) => !isYpSource(v.source));
  const sessions: Record<string, true> = {};
  let anonymous = 0;
  own.forEach((v) => { if (v.session_id) sessions[v.session_id] = true; else anonymous++; });
  return {
    opens: own.length,
    visitors: Object.keys(sessions).length + anonymous,
    sent: sends.length,
    sentOpened: sends.filter((s) => (s.open_count ?? 0) > 0).length,
    inquiries,
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function numberLines(n: FirstSendNumbers): string[] {
  const lines = [n.opens > 0
    ? `Opened ${count(n.opens, "time", "times")}, by ${count(n.visitors, "visitor", "visitors")}`
    : "Not opened yet"];
  if (n.sent > 0) lines.push(`Sent to ${count(n.sent, "buyer", "buyers")}; ${n.sentOpened === 0 ? "none have" : n.sentOpened === 1 ? "1 has" : `${n.sentOpened} have`} opened it`);
  if (n.inquiries > 0) lines.push(count(n.inquiries, "inquiry", "inquiries"));
  return lines;
}

/** The day-5 email. */
export function firstSendEndingEmail(p: {
  vesselName: string | null;
  listingId: string;
  firstName: string | null;
  until: string;
  daysLeft: number;
  numbers: FirstSendNumbers;
  unsubToken?: string | null;
}): { subject: string; html: string } {
  const vessel = (p.vesselName ?? "").trim() || "Your new boat";
  const left = p.daysLeft === 1 ? "one more day" : p.daysLeft === 2 ? "two more days" : `${p.daysLeft} more days`;
  const through = firstSendEndLabel(p.until);
  const { opens, sent, inquiries } = p.numbers;
  const shared = opens + sent + inquiries > 0;
  const para = (html: string) => `<p style="margin:0 0 18px;font-size:15px;color:#374151;line-height:1.6;">${html}</p>`;

  const body = shared
    ? para(`Here is what ${esc(vessel)}&rsquo;s slideshow has done so far:`) +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 20px;border-top:1px solid #eaddc1;">${numberLines(p.numbers)
        .map((l) => `<tr><td style="padding:11px 0;border-bottom:1px solid #eaddc1;font-size:15px;font-weight:600;color:#111827;">${l}</td></tr>`).join("")}</table>` +
      para(`It is live for ${left}, through ${through}. With a plan it stays live, along with Send to Client and her Seller Report.`)
    : para(`Her slideshow is ready and hasn&rsquo;t been sent yet. It is live for ${left}, through ${through}.`) +
      para("Send it to one buyer and we will tell you when it is opened. With a plan it stays live after that.");

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;">
      <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
    </div>
    <div style="padding:40px;">
      <h1 style="margin:0 0 14px;font-size:22px;font-weight:700;color:#111827;">${esc(vessel)}</h1>
      ${para(p.firstName?.trim() ? `Hello ${esc(p.firstName.trim())},` : "Hello,")}
      ${body}
      <div style="margin:26px 0 18px;"><a href="${PORTAL}/dashboard/listings/${p.listingId}?section=slideshow" style="display:inline-block;background:#c39e4e;color:#050b14;font-size:15px;font-weight:700;text-decoration:none;padding:13px 28px;border-radius:8px;">${shared ? "Open her listing" : "Send her slideshow"}</a></div>
      <p style="margin:0 0 26px;font-size:14px;line-height:1.6;"><a href="${PORTAL}/dashboard/billing" style="color:#84662a;">Keep it live with a plan</a></p>
      <p style="margin:0 0 18px;font-size:13px;color:#6b7280;line-height:1.6;">Her photos stay free to download either way.</p>
      <p style="margin:0;font-size:14px;color:#374151;line-height:1.6;">Charlie &amp; Samantha<br><span style="color:#9ca3af;">YachtPics</span></p>
    </div>
    ${portalCreditFooterHtml()}${p.unsubToken ? unsubscribeFooterHtml(p.unsubToken) : ""}
  </div>
</body>
</html>`;
  return { subject: `${vessel}: her slideshow is live for ${left}`, html };
}
