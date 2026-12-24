import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { demoUserIds } from "@/lib/demoServer";
import { FIRST_SEND_WINDOW_ON } from "@/lib/firstSendConfig";
import { FIRST_SEND_ENDING_TYPE, firstSendEndingEmail, firstSendNumbers } from "@/lib/firstSendEmail";
import { firstSendNoticeDue } from "@/lib/firstSendWindow";
import { logEmail } from "@/lib/logEmail";
import { getListingAccess } from "@/lib/officeCoverSlots";
import { hasAccess } from "@/lib/subscriptionAccess";
import { unsubscribeHeaders } from "@/lib/unsubscribe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FROM = "Charlie & Samantha at YachtPics <hello@yachtpics.com>";

type ListingRow = {
  id: string; broker_id: string; vessel_name: string | null; status: string | null; slideshow_published: boolean | null;
  first_send_until: string; first_send_notice_at: string | null;
};
type ProfileRow = {
  id: string; first_name: string | null; display_email: string | null; email_opt_out: boolean | null;
  email_bounced_at: string | null; unsubscribe_token: string | null;
};

/**
 * "Her slideshow is live for two more days": one email per boat, on day 5 of
 * its first-send window (src/lib/firstSendWindow.ts). Run daily by
 * /api/cron/daily. Once only: listings.first_send_notice_at is claimed before
 * sending and given back if the send fails, so the next morning can retry.
 * ?dry=1 reports who would get it, and writes and sends nothing.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}` && req.nextUrl.searchParams.get("secret") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!FIRST_SEND_WINDOW_ON) return NextResponse.json({ ok: true, skipped: "switched off" });
  const dry = req.nextUrl.searchParams.get("dry") === "1";
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const now = Date.now();

  const { data, error } = await svc.from("listings")
    .select("id, broker_id, vessel_name, status, slideshow_published, first_send_until, first_send_notice_at")
    .gt("first_send_until", new Date(now).toISOString())
    .is("first_send_notice_at", null)
    .order("first_send_until", { ascending: true });
  // Also the answer until the migration is applied.
  if (error) return NextResponse.json({ ok: false, error: error.message });
  const listings = (data ?? []) as ListingRow[];
  if (listings.length === 0) return NextResponse.json({ ok: true, open: 0, sent: 0, failed: 0 });

  const { data: people, error: peopleErr } = await svc.from("profiles")
    .select("id, first_name, display_email, email_opt_out, email_bounced_at, unsubscribe_token")
    .in("id", Array.from(new Set(listings.map((l) => l.broker_id))));
  if (peopleErr) return NextResponse.json({ ok: false, error: peopleErr.message });
  const demoIds = await demoUserIds(svc);

  let sent = 0;
  let failed = 0;
  const plan: { listingId: string; subject: string }[] = [];
  for (const l of listings) {
    try {
      const p = ((people ?? []) as ProfileRow[]).find((x) => x.id === l.broker_id);
      if (!p) continue;
      const facts = {
        firstSendUntil: l.first_send_until,
        noticeAt: l.first_send_notice_at,
        listingStatus: l.status,
        slideshowPublished: l.slideshow_published === true,
        hasAccess: false,
        isDemo: demoIds.indexOf(l.broker_id) >= 0,
        email: p.display_email,
        emailOptOut: p.email_opt_out === true,
        bounced: !!p.email_bounced_at,
      };
      // The dates first (free), then the plan (a few reads) for the ones due today.
      if (firstSendNoticeDue(facts, now) === null) continue;
      const access = hasAccess((await getListingAccess(svc, l.id)).status);
      const daysLeft = firstSendNoticeDue({ ...facts, hasAccess: access }, now);
      if (daysLeft === null) continue;

      const [views, sends, leads] = await Promise.all([
        svc.from("slideshow_views").select("source, session_id").eq("listing_id", l.id),
        svc.from("client_sends").select("open_count").eq("listing_id", l.id).eq("included_slideshow", true).is("bounced_at", null),
        svc.from("listing_leads").select("id", { count: "exact", head: true }).eq("listing_id", l.id),
      ]);
      // Never quote numbers that couldn't be read, or say "hasn't been sent" by mistake.
      const readErr = views.error ?? sends.error ?? leads.error;
      if (readErr) throw new Error(readErr.message);

      const { subject, html } = firstSendEndingEmail({
        vesselName: l.vessel_name,
        listingId: l.id,
        firstName: p.first_name,
        until: l.first_send_until,
        daysLeft,
        numbers: firstSendNumbers(views.data ?? [], sends.data ?? [], leads.count ?? 0),
        unsubToken: p.unsubscribe_token,
      });
      plan.push({ listingId: l.id, subject });
      if (dry) continue;

      const { data: claimed, error: claimErr } = await svc.from("listings").update({ first_send_notice_at: new Date().toISOString() })
        .eq("id", l.id).is("first_send_notice_at", null).select("id");
      if (claimErr) throw new Error(claimErr.message);
      if (!claimed || claimed.length === 0) continue; // another run has it

      let errorText: string | null = null;
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: FROM, to: p.display_email, subject, html,
            ...(p.unsubscribe_token ? { headers: unsubscribeHeaders(p.unsubscribe_token) } : {}),
          }),
          cache: "no-store",
        });
        if (!res.ok) errorText = ((await res.json().catch(() => ({}))) as { message?: string }).message ?? `Failed to send (${res.status})`;
      } catch (e) {
        errorText = e instanceof Error ? e.message : String(e);
      }
      if (errorText) {
        failed++;
        await svc.from("listings").update({ first_send_notice_at: null }).eq("id", l.id);
      } else sent++;
      await logEmail({
        emailType: FIRST_SEND_ENDING_TYPE,
        recipientEmail: p.display_email as string,
        recipientRole: "broker",
        recipientId: l.broker_id,
        brokerId: l.broker_id,
        listingId: l.id,
        subject,
        status: errorText ? "failed" : "sent",
        error: errorText,
        sentBy: "cron",
        metadata: { firstSendUntil: l.first_send_until, daysLeft },
      });
    } catch (e) {
      failed++;
      console.error(`[first-send] ${l.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return NextResponse.json({ ok: true, dry, open: listings.length, sent, failed, plan });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
