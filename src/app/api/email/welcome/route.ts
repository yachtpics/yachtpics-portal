import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { logEmail } from "@/lib/logEmail";
import { trialDaysFor } from "@/lib/subscriptionAccess";
import { PLAN_BENEFITS_SENTENCE } from "@/lib/planValue";
import { escapeSignupHtml, isSelfSignup } from "@/lib/signupNotice";
import { SELF_SIGNUP_WELCOME_SUBJECT, selfSignupWelcomeHtml } from "@/lib/signupWelcome";
import { saveSignupDetails, sendSignupNotice } from "@/lib/signupNoticeServer";

export async function POST(req: NextRequest) {
  // Internal-only: called from the dashboard layout on first login.
  const internalSecret = process.env.CRON_SECRET;
  if (!internalSecret) {
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  }
  if (req.headers.get("x-internal-secret") !== internalSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { userId } = await req.json();
    if (!userId) return NextResponse.json({ error: "Missing userId" }, { status: 400 });

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // Fetch profile + first listing (if any)
    const { data: profile } = await supabase
      .from("profiles")
      .select("first_name, display_email, role, invited_by")
      .eq("id", userId)
      .single();

    if (!profile?.display_email) {
      return NextResponse.json({ error: "No email on file" }, { status: 400 });
    }

    // The name and brokerage typed at sign-up live only in the auth user's
    // metadata; make sure they're saved before the greeting is built. (The
    // dashboard layout already did this; repeating it is a no-op.)
    const isBroker = profile.role === "broker";
    const authUser = isBroker ? (await supabase.auth.admin.getUserById(userId)).data?.user ?? null : null;
    const saved = isBroker ? await saveSignupDetails(supabase, userId, authUser) : null;

    // Trial length for this account (14 days, or 30 if opened before Oct 24 2026).
    const { data: subRow } = await supabase
      .from("subscriptions")
      .select("created_at, trial_ends_at")
      .eq("broker_id", userId)
      .maybeSingle();
    const trialDays = trialDaysFor(subRow ?? null);

    const { data: listings } = await supabase
      .from("listings")
      .select("id, vessel_name")
      .eq("broker_id", userId)
      .order("created_at", { ascending: false })
      .limit(1);

    const firstName = escapeSignupHtml((saved?.firstName ?? profile.first_name ?? "").trim()) || "there";
    const email = profile.display_email;
    const hasListing = listings && listings.length > 0;
    const vesselName = hasListing ? listings[0].vessel_name : null;
    const portalUrl = "https://portal.yachtpics.com/dashboard";

    const photosLine = vesselName
      ? `Your photos for <strong style="color:#111827;">${vesselName}</strong> are already in your portal, ready to share.`
      : "As soon as your photos are delivered, you'll find them waiting here.";
    // Trial onboarding (Oct 24): lead with the Seller Report on the first listing.
    const firstListingUrl = hasListing
      ? `https://portal.yachtpics.com/dashboard/listings/${listings[0].id}`
      : "https://portal.yachtpics.com/dashboard/listings";

    // Assistants have no plan or trial of their own — they work inside their
    // brokers' accounts — so they get their own welcome (no trial sentence).
    const isAssistant = profile.role === "assistant";
    let assistantBrokerId: string | null = null;
    let brokersLine = "As soon as a broker adds you, their listings appear in your portal.";
    if (isAssistant) {
      const { data: links } = await supabase
        .from("broker_assistants")
        .select("broker_id")
        .eq("assistant_id", userId);
      const brokerIds = (links ?? []).map((l) => l.broker_id as string);
      if (brokerIds.length > 0) {
        assistantBrokerId = brokerIds[0];
        const { data: brokers } = await supabase
          .from("profiles")
          .select("first_name, last_name")
          .in("id", brokerIds);
        const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const names = (brokers ?? [])
          .map((b) => esc([b.first_name, b.last_name].filter(Boolean).join(" ").trim()))
          .filter(Boolean);
        if (names.length > 0) {
          const joined = names.length === 1
            ? names[0]
            : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
          brokersLine = `You&rsquo;re set up as an assistant for <strong style="color:#111827;">${joined}</strong>. Their listings are in your portal, ready to work on.`;
        }
      }
    }
    const step = (n: number, title: string, body: string, last = false) => `
        <tr>
          <td style="padding:14px 0;${last ? "" : "border-bottom:1px solid #f3f4f6;"}vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;">${n}</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">${title}</strong> — ${body}</span>
          </td>
        </tr>`;
    const assistantHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;">
      <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
    </div>
    <div style="padding:40px;">
      <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#111827;">You&rsquo;re all set, ${firstName}</h1>
      <p style="margin:0 0 28px;font-size:15px;color:#6b7280;line-height:1.6;">${brokersLine}</p>

      <p style="margin:0 0 16px;font-size:14px;font-weight:600;color:#111827;text-transform:uppercase;">Quick Start</p>

      <table style="width:100%;border-collapse:collapse;margin-bottom:32px;">${
        step(1, "Find the boat", "open Listings, or My Brokers to see one broker&rsquo;s boats at a time.") +
        step(2, "Download the photos", "one at a time or all at once from the listing page. Downloading delivered photos is always free.") +
        step(3, "Share the listing", "create the slideshow and send it to a client on the broker&rsquo;s behalf, right from the listing page.") +
        step(4, "Need a hand?", "the Help page in your menu walks through each step.", true)
      }
      </table>

      <a href="https://portal.yachtpics.com/dashboard/listings" style="display:inline-block;background:#c39e4e;color:#050b14;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:8px;margin-bottom:32px;">Open My Portal &rarr;</a>

      <p style="margin:0 0 16px;font-size:13px;color:#6b7280;line-height:1.6;"><strong style="color:#111827;">Nothing for you to subscribe to.</strong> Slideshows, sending and the other plan features follow each broker&rsquo;s own plan.</p>

      <p style="margin:0;font-size:13px;color:#9ca3af;line-height:1.6;">Questions? Just reply to this email — we&rsquo;re here.</p>
    </div>
    <div style="padding:24px 40px;border-top:1px solid #f3f4f6;">
      <p style="margin:0;font-size:12px;color:#c5cbd2;">Powered by <a href="https://yachtpics.com" style="color:#c5cbd2;text-decoration:none;">YachtPics</a></p>
    </div>
  </div>
</body>
</html>`;

    const brokerHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;">
      <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
    </div>
    <div style="padding:40px;">
      <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#111827;">You're all set, ${firstName}</h1>
      <p style="margin:0 0 20px;font-size:15px;color:#6b7280;line-height:1.6;">${photosLine}</p>

      <p style="margin:0 0 28px;padding:16px 20px;background:#f8f3ea;border:1px solid #eaddc1;border-radius:8px;font-size:15px;color:#4a3d17;line-height:1.6;">Start with your first listing: publish the slideshow, send it to one buyer, and read its Seller Report tomorrow. <a href="${firstListingUrl}" style="color:#84662a;font-weight:600;text-decoration:none;">Open ${hasListing && vesselName ? vesselName : "your listings"} &rarr;</a></p>

      <p style="margin:0 0 16px;font-size:14px;font-weight:600;color:#111827;text-transform:uppercase;">Quick Start</p>

      <table style="width:100%;border-collapse:collapse;margin-bottom:32px;">
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #f3f4f6;vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;flex-shrink:0;">1</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">Review your photos</strong> — open your listing to see everything we delivered. You can rename categories, reorder photos, and hide any shots you don&rsquo;t want to share with clients.</span>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #f3f4f6;vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;">2</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">Create a slideshow</strong> — scroll down to the Client Slideshow section and click &ldquo;Create Slideshow.&rdquo; This generates a shareable link your clients can open on any device — no login required.</span>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #f3f4f6;vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;">3</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">Send to your client</strong> — use the &ldquo;Send to Client&rdquo; button to deliver a branded email with the slideshow link and any listing documents. You&rsquo;ll see a record of every email sent right on the listing page.</span>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #f3f4f6;vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;">4</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">Add your listing video</strong> — scroll to the Videos section on your listing and upload an MP4 or MOV. It plays on the slideshow&rsquo;s Video tab, so a buyer sees the boat move before stepping aboard.</span>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #f3f4f6;vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;">5</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">Download anytime</strong> — grab full-resolution files individually or all at once using the Download All button on your listing page.</span>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 0;vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;">6</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">Market it everywhere</strong> — print a branded spec sheet, generate a ready-to-post social image with caption, and share a QR code that opens your slideshow on any phone. Buyers can request info right from the slideshow, and every inquiry lands in your inbox.</span>
          </td>
        </tr>
      </table>

      <a href="${portalUrl}" style="display:inline-block;background:#c39e4e;color:#050b14;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:8px;margin-bottom:32px;">Open My Portal &rarr;</a>

      <p style="margin:0 0 16px;font-size:13px;color:#6b7280;line-height:1.6;"><strong style="color:#111827;">Downloading your photos is always free.</strong> You also have a ${trialDays}-day free trial of everything a plan includes: ${PLAN_BENEFITS_SENTENCE}.</p>

      <p style="margin:0;font-size:13px;color:#9ca3af;line-height:1.6;">Questions or need anything adjusted? Just reply to this email — we're here.</p>
    </div>
    <div style="padding:24px 40px;border-top:1px solid #f3f4f6;">
      <p style="margin:0;font-size:12px;color:#c5cbd2;">Powered by <a href="https://yachtpics.com" style="color:#c5cbd2;text-decoration:none;">YachtPics</a></p>
    </div>
  </div>
</body>
</html>`;
    // A broker who signed up on their own and has no boat yet: nothing has been
    // delivered, so thank them and point them at adding a boat and their photos.
    const selfStart = !isAssistant && !hasListing
      && isSelfSignup({ role: profile.role, invitedBy: profile.invited_by ?? null, user: authUser });
    const subject = selfStart ? SELF_SIGNUP_WELCOME_SUBJECT : "Welcome to YachtPics Portal — here's how to get started";
    const html = isAssistant ? assistantHtml
      : selfStart ? selfSignupWelcomeHtml({ firstName, trialDays, benefits: PLAN_BENEFITS_SENTENCE })
      : brokerHtml;

    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "YachtPics <hello@yachtpics.com>",
        to: email,
        subject,
        html,
      }),
      cache: "no-store",
    });

    const resendData = await resendRes.json();

    await logEmail({
      emailType: "welcome",
      recipientEmail: email,
      recipientRole: isAssistant ? "assistant" : "broker",
      recipientId: userId,
      brokerId: isAssistant ? assistantBrokerId : userId,
      listingId: hasListing ? listings[0].id : null,
      subject,
      status: resendRes.ok ? "sent" : "failed",
      error: resendRes.ok ? null : (resendData.message ?? "Failed to send"),
    });

    if (!resendRes.ok) {
      return NextResponse.json({ error: resendData.message ?? "Failed to send" }, { status: 500 });
    }

    // Tell Charlie when a broker signed up on their own (never throws). The
    // layout may still be writing the trial end, so fall back to its formula.
    if (isBroker) {
      await sendSignupNotice(supabase, {
        brokerId: userId,
        role: profile.role,
        invitedBy: profile.invited_by ?? null,
        user: authUser,
        displayEmail: email,
        firstName: saved?.firstName ?? null,
        lastName: saved?.lastName ?? null,
        brokerage: saved?.brokerage ?? null,
        trialEndsAt: subRow
          ? subRow.trial_ends_at ?? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString()
          : null,
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
