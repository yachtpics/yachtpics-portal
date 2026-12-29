import type { SupabaseClient } from "@supabase/supabase-js";
import { logEmail } from "@/lib/logEmail";
import { portalCreditFooterHtml } from "@/lib/portalCredit";

/**
 * Tells a boat's broker that a buyer wrote: a push to the broker, co-brokers
 * and assistants, and an email to the broker with Reply-To = the buyer. One
 * function for both doors: the slideshow (/api/s/[slug]/inquire) and the boat
 * page on yachtpics.com (/api/site/inquire). Best effort: never throws.
 */

const PORTAL = "https://portal.yachtpics.com";

function esc(s: string): string {
  return s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));
}

export async function notifyBrokerOfInquiry(
  supabase: SupabaseClient,
  listing: { id: string; vessel_name: string | null; broker_id: string },
  lead: { name: string; email: string; phone: string; message: string },
  /** Where the buyer was: ends "Someone just reached out from …". */
  from = "your slideshow"
): Promise<void> {
  const { name, email, phone, message } = lead;
  const vessel = listing.vessel_name ?? "your listing";
  try {
    const { data: broker } = await supabase
      .from("profiles")
      .select("first_name, display_email")
      .eq("id", listing.broker_id)
      .single();

    // Push (broker + co-brokers + assistants)
    try {
      const { sendPushToUser } = await import("@/lib/sendPush");
      const payload = {
        title: `New inquiry — ${vessel}`,
        body: `${name} just asked about ${vessel}.`,
        url: `/dashboard/listings/${listing.id}`,
        tag: `lead-${listing.id}`,
      };
      const recipients = new Set<string>([listing.broker_id]);
      const { data: co } = await supabase.from("listing_co_brokers").select("broker_id").eq("listing_id", listing.id);
      (co ?? []).forEach((r) => recipients.add(r.broker_id as string));
      const { data: asst } = await supabase.from("broker_assistants").select("assistant_id").eq("broker_id", listing.broker_id);
      (asst ?? []).forEach((r) => recipients.add(r.assistant_id as string));
      await Promise.all(Array.from(recipients).map((id) => sendPushToUser(id, payload)));
    } catch { /* push not configured */ }

    // Email the broker
    if (broker?.display_email) {
      const subject = `New inquiry on ${vessel}`;
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;"><p style="margin:0;font-size:20px;font-weight:600;color:#fff;">YachtPics <span style="color:#c39e4e;">Portal</span></p></div>
    <div style="padding:40px;">
      <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#111827;">New inquiry on ${esc(vessel)}</h1>
      <p style="margin:0 0 20px;font-size:15px;color:#374151;line-height:1.6;">Someone just reached out from ${from}. Reach back out while it's hot.</p>
      <table style="width:100%;border-collapse:collapse;margin:0 0 24px;">
        <tr><td style="padding:6px 0;font-size:14px;color:#6b7280;width:80px;">Name</td><td style="padding:6px 0;font-size:14px;color:#111827;font-weight:600;">${esc(name)}</td></tr>
        <tr><td style="padding:6px 0;font-size:14px;color:#6b7280;">Email</td><td style="padding:6px 0;font-size:14px;"><a href="mailto:${esc(email)}" style="color:#84662a;">${esc(email)}</a></td></tr>
        ${phone ? `<tr><td style="padding:6px 0;font-size:14px;color:#6b7280;">Phone</td><td style="padding:6px 0;font-size:14px;"><a href="tel:${esc(phone)}" style="color:#84662a;">${esc(phone)}</a></td></tr>` : ""}
        ${message ? `<tr><td style="padding:6px 0;font-size:14px;color:#6b7280;vertical-align:top;">Message</td><td style="padding:6px 0;font-size:14px;color:#374151;line-height:1.5;">${esc(message)}</td></tr>` : ""}
      </table>
      <a href="${PORTAL}/dashboard/listings/${listing.id}" style="display:inline-block;background:#c39e4e;color:#050b14;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:8px;">View the listing</a>
    </div>
    ${portalCreditFooterHtml()}
  </div>
</body></html>`;
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        cache: "no-store",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: "YachtPics <hello@yachtpics.com>", to: broker.display_email, reply_to: email, subject, html }),
      });
      await logEmail({
        emailType: "listing_inquiry",
        recipientEmail: broker.display_email,
        recipientRole: "broker",
        recipientId: listing.broker_id,
        brokerId: listing.broker_id,
        listingId: listing.id,
        subject,
        status: res.ok ? "sent" : "failed",
        metadata: { leadName: name, leadEmail: email },
      });
    }
  } catch { /* never fail the buyer's submission on a notification error */ }
}
