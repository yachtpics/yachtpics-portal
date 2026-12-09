import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import crypto from "crypto";
import { logEmail } from "@/lib/logEmail";
import { isDemoBroker, isDemoListing } from "@/lib/demoServer";
import { bounceNoticeHtml, bounceNoticeSubject, plainBounceReason, type ResendBounceInfo } from "@/lib/clientSendBounce";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Resend webhook receiver. We subscribe to email.bounced + email.complained and
// flag the matching broker/assistant so admins see "email bouncing" and can fix
// the address. Signature is verified with the Svix scheme Resend uses.

function verifySignature(rawBody: string, headers: Headers, secret: string): boolean {
  const id = headers.get("svix-id");
  const ts = headers.get("svix-timestamp");
  const sigHeader = headers.get("svix-signature");
  if (!id || !ts || !sigHeader) return false;
  try {
    const secretBytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const expected = crypto.createHmac("sha256", secretBytes).update(`${id}.${ts}.${rawBody}`).digest("base64");
    const expectedBuf = Buffer.from(expected);
    // Header is a space-separated list of "v1,<signature>" entries.
    return sigHeader.split(" ").some((entry) => {
      const sig = entry.split(",")[1];
      if (!sig) return false;
      const sigBuf = Buffer.from(sig);
      return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    });
  } catch {
    return false;
  }
}

/**
 * A Send to Client email bounced: mark its client_sends row and tell the
 * broker once. Matched ONLY by the email service's id for that email (saved
 * by the send route), never by address: the id can't be guessed, so a forged
 * request can't mark rows or trigger mail even while the signing secret is
 * unset. Resend retries webhooks, so the update is conditional on bounced_at
 * still being empty and the notice goes only when this call made the change.
 *
 * Who is told: the listing broker's display_email, plus whoever pressed Send
 * when that was someone else. Nothing at all for the demo or filming
 * account's listings.
 */
async function handleClientSendBounce(
  admin: SupabaseClient,
  emailId: string,
  bounce: ResendBounceInfo | null | undefined
): Promise<void> {
  const reason = plainBounceReason(bounce);
  const { data: rows, error } = await admin
    .from("client_sends")
    .update({ bounced_at: new Date().toISOString(), bounce_reason: reason })
    .eq("resend_email_id", emailId)
    .is("bounced_at", null)
    .select("id, listing_id, broker_id, sent_by, client_email, client_name");
  if (error) {
    console.error("resend webhook: marking client send bounced failed:", error.message);
    return;
  }
  const send = (rows ?? [])[0] as
    | { id: string; listing_id: string; broker_id: string | null; sent_by: string | null; client_email: string; client_name: string | null }
    | undefined;
  // No row (not a Send to Client email, or an older send with no id), or
  // already marked by an earlier delivery of this event: nothing to send.
  if (!send) return;

  const { data: listing } = await admin
    .from("listings")
    .select("id, vessel_name, broker_id")
    .eq("id", send.listing_id)
    .maybeSingle();
  const brokerId: string | null = listing?.broker_id ?? send.broker_id ?? null;
  if (!listing || !brokerId) return;

  // The demo / filming account's boats: store the flag, email nobody.
  if ((await isDemoBroker(admin, brokerId)) || (await isDemoListing(admin, listing.id))) return;

  // A failed delivery isn't a "someone looked" alert, so the view-alert switch
  // (notify_on_view) doesn't silence it. Told: the listing's broker, and the
  // person who pressed Send when that was someone else (an assistant, an
  // office admin, a co-broker) — they're the one who can fix the address.
  const ids = [brokerId];
  if (send.sent_by && send.sent_by !== brokerId) ids.push(send.sent_by);
  const { data: people } = await admin
    .from("profiles")
    .select("id, display_email")
    .in("id", ids);
  const to: string[] = [];
  const seen: string[] = [];
  ids.forEach((pid) => {
    const row = (people ?? []).filter((x) => x.id === pid)[0];
    const addr = String(row?.display_email ?? "").trim();
    if (!addr || seen.indexOf(addr.toLowerCase()) !== -1) return;
    seen.push(addr.toLowerCase());
    to.push(addr);
  });
  if (to.length === 0) return;

  const subject = bounceNoticeSubject({ vesselName: listing.vessel_name ?? null, clientEmail: send.client_email });
  const html = bounceNoticeHtml({
    vesselName: listing.vessel_name ?? null,
    listingId: listing.id,
    clientLabel: send.client_name || send.client_email,
    reason,
  });

  for (const addr of to) {
    let ok = false;
    let errText: string | null = null;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: "YachtPics <hello@yachtpics.com>", to: addr, subject, html }),
        cache: "no-store",
      });
      ok = res.ok;
      if (!res.ok) {
        const data = await res.json().catch(() => ({} as { message?: string }));
        errText = data?.message ?? `HTTP ${res.status}`;
      }
    } catch (e) {
      errText = e instanceof Error ? e.message : String(e);
    }
    if (!ok) console.error("resend webhook: bounce notice failed:", errText);
    await logEmail({
      emailType: "client_send_bounced",
      recipientEmail: addr,
      recipientRole: "broker",
      brokerId,
      listingId: listing.id,
      subject,
      status: ok ? "sent" : "failed",
      error: errText,
      metadata: { sendId: send.id, sentBy: send.sent_by, reason },
    });
  }
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();

  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (secret) {
    if (!verifySignature(rawBody, req.headers, secret)) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  } else {
    // Fail-open until the signing secret is configured, so bounce flagging works
    // immediately. Set RESEND_WEBHOOK_SECRET to harden this endpoint.
    console.warn("RESEND_WEBHOOK_SECRET not set — processing webhook without signature verification.");
  }

  let event: { type?: string; data?: { email_id?: string; to?: string[]; bounce?: { message?: string; type?: string; subType?: string } } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const type = event.type ?? "";
  if (type !== "email.bounced" && type !== "email.complained") {
    // Acknowledge anything else so Resend doesn't retry.
    return NextResponse.json({ ok: true, ignored: type });
  }

  const recipients = (event.data?.to ?? []).filter(Boolean);
  const emailId = typeof event.data?.email_id === "string" ? event.data.email_id.trim() : "";
  if (recipients.length === 0 && !(type === "email.bounced" && emailId)) return NextResponse.json({ ok: true });

  const reason = type === "email.complained"
    ? "Recipient marked it as spam"
    : (event.data?.bounce?.message ?? event.data?.bounce?.type ?? "Email bounced");

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  for (const email of recipients) {
    await admin
      .from("profiles")
      .update({ email_bounced_at: new Date().toISOString(), email_bounce_reason: reason.slice(0, 300) })
      .ilike("display_email", email);
  }

  // A Send to Client email that bounced: Sent History + one notice to the broker.
  if (type === "email.bounced" && emailId) {
    try {
      await handleClientSendBounce(admin, emailId, event.data?.bounce);
    } catch (e) {
      console.error("resend webhook: client send bounce handling failed:", e);
    }
  }

  return NextResponse.json({ ok: true, flagged: recipients.length });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
