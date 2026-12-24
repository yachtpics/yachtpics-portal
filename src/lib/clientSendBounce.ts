import { portalCreditFooterHtml } from "@/lib/portalCredit";

// A Send to Client email that came back (bounced). Pure helpers: the plain
// reason a broker sees in Sent History, and the one notice email the broker
// gets. The webhook (src/app/api/webhooks/resend/route.ts) does the lookup,
// the update and the send.
const PORTAL = "https://portal.yachtpics.com";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const BOUNCE_REASON_NO_ADDRESS = "That address doesn't exist.";
export const BOUNCE_REASON_FULL = "Their mailbox is full.";
export const BOUNCE_REASON_REFUSED = "Their mail server refused it.";
export const BOUNCE_REASON_OTHER = "It couldn't be delivered.";

/** What Resend puts under `data.bounce` on an `email.bounced` event. */
export type ResendBounceInfo = {
  type?: string | null;
  subType?: string | null;
  message?: string | null;
};

/**
 * Turns the email service's bounce details into one short, plain sentence a
 * broker understands. The raw server text never reaches a person.
 */
export function plainBounceReason(bounce: ResendBounceInfo | null | undefined): string {
  const type = String(bounce?.type ?? "").toLowerCase();
  const sub = String(bounce?.subType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const msg = String(bounce?.message ?? "").toLowerCase();

  if (sub === "mailboxfull") return BOUNCE_REASON_FULL;
  if (sub === "contentrejected" || sub === "attachmentrejected") return BOUNCE_REASON_REFUSED;
  if (sub === "noemail") return BOUNCE_REASON_NO_ADDRESS;

  if (/mailbox (is )?full|over ?quota|quota exceeded|exceeded (the )?(storage|quota)|insufficient (system )?storage|5\.2\.2/.test(msg)) {
    return BOUNCE_REASON_FULL;
  }
  if (/does ?n[o']t exist|not exist|unknown user|user unknown|no such (user|mailbox|recipient)|invalid (recipient|mailbox|address)|recipient (address )?(unknown|invalid|not found)|mailbox (unavailable|not found)|address not found|5\.1\.[01]|domain (not found|does not exist)|no mx|host not found/.test(msg)) {
    return BOUNCE_REASON_NO_ADDRESS;
  }
  if (/block|blacklist|blocklist|denylist|policy|spam|reject|refused|denied|not allowed|prohibited|5\.7\./.test(msg)) {
    return BOUNCE_REASON_REFUSED;
  }
  // Suppressed: the address bounced before, so the service didn't try again.
  if (sub === "suppressed" || sub === "onaccountsuppressionlist") return BOUNCE_REASON_OTHER;
  if (type === "permanent" || type === "hard") return BOUNCE_REASON_NO_ADDRESS;
  return BOUNCE_REASON_OTHER;
}

/** Subject line shared by the notice and its log row. */
export function bounceNoticeSubject(opts: { vesselName: string | null; clientEmail: string }): string {
  const boat = opts.vesselName && opts.vesselName.trim() ? opts.vesselName.trim() : "your listing";
  return `Didn't deliver: ${boat} to ${opts.clientEmail}`.replace(/[\r\n]+/g, " ").slice(0, 200);
}

export function bounceNoticeHtml(opts: {
  vesselName: string | null;
  listingId: string;
  /** The client's name, or their email when no name was given. */
  clientLabel: string;
  reason: string;
}): string {
  const boat = esc(opts.vesselName && opts.vesselName.trim() ? opts.vesselName.trim() : "your listing");
  const who = esc(opts.clientLabel);
  const reason = esc(opts.reason);
  const strong = (s: string) => `<strong style="color:#111827;">${s}</strong>`;
  const href = `${PORTAL}/dashboard/listings/${encodeURIComponent(opts.listingId)}`;

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;">
      <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
    </div>
    <div style="padding:40px;">
      <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#111827;">Your email didn&rsquo;t go through</h1>
      <p style="margin:0 0 12px;font-size:15px;color:#374151;line-height:1.6;">The email you sent to ${strong(who)} about ${strong(boat)} came back. ${reason}</p>
      <p style="margin:0 0 24px;font-size:15px;color:#374151;line-height:1.6;">Check the address, then send it again from the listing.</p>
      <a href="${href}" style="display:inline-block;background:#c39e4e;color:#050b14;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:8px;">Open the listing</a>
    </div>
    ${portalCreditFooterHtml()}
  </div>
</body>
</html>`;
}
