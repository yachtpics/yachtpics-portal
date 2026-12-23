/**
 * Short emails to the owner (Charlie) about something that just happened in
 * the Portal. The recipient is fixed here on purpose: nothing sent through
 * this file can ever reach anyone else. Used by the Stripe webhook's
 * notifyCharlie and by the new sign-up notice (src/lib/signupNoticeServer.ts).
 */
export const OWNER_EMAIL = "charlie@yachtpics.com";
export const OWNER_NOTICE_FROM = "YachtPics Portal <hello@yachtpics.com>";

/** Sends one notice to the owner. Throws on a network failure; the caller catches. */
export async function sendOwnerNotice(opts: { subject: string; html: string }): Promise<Response> {
  return fetch("https://api.resend.com/emails", {
    method: "POST",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: OWNER_NOTICE_FROM,
      to: OWNER_EMAIL,
      subject: opts.subject,
      html: opts.html,
    }),
  });
}
