import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient } from "@supabase/supabase-js";
import { assertListingAccess } from "@/lib/assertListingAccess";
import { claimFirstSendTool } from "@/lib/firstSendServer";
import { logEmail } from "@/lib/logEmail";
import { signVideoUrl } from "@/lib/videoUrls";
import { demoGuard } from "@/lib/demoServer";
import { rateLimited } from "@/lib/simpleRateLimit";
import { SEND_TO_CLIENT_MAX, isEmailish } from "@/lib/sendToClient";
import { portalCreditHtml } from "@/lib/portalCredit";
import { allYachtPics, type MediaCredit } from "@/lib/photoCredit";
import { loadMediaCredit } from "@/lib/photoCreditServer";

type Recipient = { email: string; name: string | null };

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Accepts the new `recipients` list, or the old single clientEmail/clientName. */
function rawRecipients(body: { recipients?: unknown; clientEmail?: unknown; clientName?: unknown }): { email: string; name: string | null }[] {
  const list: { email: string; name: string | null }[] = [];
  if (Array.isArray(body.recipients)) {
    body.recipients.forEach((r: unknown) => {
      if (!r || typeof r !== "object") return;
      const rec = r as { email?: unknown; name?: unknown };
      list.push({
        email: typeof rec.email === "string" ? rec.email : "",
        name: typeof rec.name === "string" ? rec.name : null,
      });
    });
  } else if (typeof body.clientEmail === "string") {
    list.push({ email: body.clientEmail, name: typeof body.clientName === "string" ? body.clientName : null });
  }
  // Trim, drop blanks, drop duplicates (ignoring case; the first one wins).
  const out: { email: string; name: string | null }[] = [];
  const seen: string[] = [];
  list.forEach((r) => {
    const email = r.email.trim();
    if (!email) return;
    const key = email.toLowerCase();
    if (seen.indexOf(key) !== -1) return;
    seen.push(key);
    const name = r.name && r.name.trim() ? r.name.trim().slice(0, 80) : null;
    out.push({ email, name });
  });
  return out;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { listingId, message, includeSlideshow, documentIds, videoIds } = body;
    const recipients: Recipient[] = rawRecipients(body);
    if (!listingId || recipients.length === 0) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const supabaseUser = await createServerClient();
    const { data: { user } } = await supabaseUser.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // Read-only demo (layer 3 — src/lib/demo.ts).
    { const demo = demoGuard(user); if (demo) return demo; }

    if (rateLimited(`send-to-client:${user.id}`, 30, 60 * 60 * 1000)) {
      return NextResponse.json(
        { error: "That's a lot of sends in a short time. Give it a few minutes and try again." },
        { status: 429 }
      );
    }

    if (recipients.length > SEND_TO_CLIENT_MAX) {
      return NextResponse.json({ error: `You can send to up to ${SEND_TO_CLIENT_MAX} clients at a time.` }, { status: 400 });
    }
    const bad = recipients.filter((r) => !isEmailish(r.email));
    if (bad.length > 0) {
      return NextResponse.json({ error: `This doesn't look like an email address: ${bad[0].email}` }, { status: 400 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: listing } = await supabaseAdmin
      .from("listings")
      .select("id, vessel_name, broker_id, slideshow_slug, slideshow_published")
      .eq("id", listingId)
      .single();

    if (!listing) return NextResponse.json({ error: "Listing not found." }, { status: 404 });

    // Verify caller is the broker, a linked assistant, an office admin of the
    // broker's brokerage, an admin, or a co-broker on this listing
    const access = await assertListingAccess(supabaseAdmin, listingId, user.id, { includeCoBroker: true });
    if (access instanceof NextResponse) return access;

    // Send-to-Client is a paid feature. Gate on THIS listing's access (the
    // owner's own plan, an Office plan, Reel Service, or a slot of a paying
    // company admin's plan — src/lib/officeCoverSlots.ts). On a boat that is
    // waiting for a slot, the paying admin's (or her assistant's) send takes
    // it here. Expired brokers can still download delivered photos — that's
    // always free — but not send to clients. Exception: a boat in its 7-day
    // first-send window (src/lib/firstSendWindow.ts).
    const tool = await claimFirstSendTool(supabaseAdmin, listingId, user.id);
    if (!tool.allowed) {
      return NextResponse.json(
        { error: tool.error ?? "Sending listings to clients is included with every plan, from $29 a month — see Billing. Downloading delivered photos always stays free." },
        { status: 403 }
      );
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("first_name, last_name, display_email")
      .eq("id", listing.broker_id)
      .single();

    const { data: brokerDetails } = await supabaseAdmin
      .from("broker_details")
      .select("brokerage_name")
      .eq("id", listing.broker_id)
      .single();

    const brokerName = profile?.first_name
      ? `${profile.first_name} ${profile.last_name ?? ""}`.trim()
      : profile?.display_email ?? "Your Broker";
    const brokerage = brokerDetails?.brokerage_name ?? "";
    const brokerEmail = profile?.display_email;
    const vesselName = listing.vessel_name ?? "this vessel";
    const wantsSlideshow = !!(includeSlideshow && listing.slideshow_published && listing.slideshow_slug);

    const docLinks: { filename: string; url: string }[] = [];
    if (documentIds?.length > 0) {
      const { data: docs } = await supabaseAdmin
        .from("documents")
        .select("id, storage_path, filename")
        .in("id", documentIds)
        .eq("listing_id", listingId);

      for (const doc of docs ?? []) {
        const { data: signed } = await supabaseAdmin.storage
          .from("listing-documents")
          .createSignedUrl(doc.storage_path, 60 * 60 * 24 * 7);
        if (signed?.signedUrl) {
          docLinks.push({ filename: doc.filename ?? "document.pdf", url: signed.signedUrl });
        }
      }
    }

    const videoLinks: { filename: string; url: string }[] = [];
    if (videoIds?.length > 0) {
      const { data: vids } = await supabaseAdmin
        .from("videos")
        .select("id, storage_path, storage_host, filename")
        .in("id", videoIds)
        .eq("listing_id", listingId)
        .order("display_order", { ascending: true, nullsFirst: false })
        .order("created_at");
      // A week, matching the document links above — these sit in an inbox.
      for (const v of vids ?? []) {
        const url = await signVideoUrl(supabaseAdmin, v, { expiresIn: 60 * 60 * 24 * 7 });
        if (url) videoLinks.push({ filename: v.filename ?? "video.mp4", url });
      }
    }

    // Ownership is claimed only when everything this email shares is a
    // YachtPics upload (src/lib/photoCredit.ts).
    const shared = await Promise.all([
      wantsSlideshow ? loadMediaCredit(supabaseAdmin, { listingId, visibleOnly: true, slideshowVideosOnly: true }) : null,
      videoLinks.length > 0 ? loadMediaCredit(supabaseAdmin, { listingId, photoIds: [], videoIds: videoIds as string[] }) : null,
    ]);
    const sharedMedia = shared.filter((c): c is MediaCredit => !!c);
    const oursOnly = sharedMedia.length > 0 && sharedMedia.every(allYachtPics);

    const messageBlock = message
      ? `<div style="background:#f7f8f9;border-radius:8px;padding:16px 20px;margin-bottom:24px;">
           <p style="margin:0;font-size:15px;color:#374151;line-height:1.6;white-space:pre-wrap;">${escapeHtml(String(message))}</p>
         </div>`
      : "";

    const slideshowBlockFor = (slideshowUrl: string | null) => includeSlideshow && slideshowUrl
      ? `<div style="margin-bottom:20px;">
           <a href="${slideshowUrl}" style="display:inline-flex;align-items:center;gap:8px;background:#050b14;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:8px;">
             <span>&#9658;</span> View Photo Gallery
           </a>
         </div>`
      : "";

    const docsBlock = docLinks.length > 0
      ? `<div style="margin-top:20px;">
           <p style="margin:0 0 10px;font-size:13px;font-weight:600;color:#6b7280;text-transform:uppercase;">Documents</p>
           ${docLinks.map(d => `
             <a href="${d.url}" style="display:flex;align-items:center;gap:10px;background:#f7f8f9;border-radius:8px;padding:12px 16px;text-decoration:none;margin-bottom:8px;">
               <span style="font-size:18px;">&#128196;</span>
               <span style="font-size:14px;font-weight:500;color:#111827;">${d.filename}</span>
               <span style="margin-left:auto;font-size:12px;color:#84662a;font-weight:600;">Download &#8594;</span>
             </a>
           `).join("")}
         </div>`
      : "";

    const videosBlock = videoLinks.length > 0
      ? `<div style="margin-top:20px;">
           <p style="margin:0 0 10px;font-size:13px;font-weight:600;color:#6b7280;text-transform:uppercase;">Videos</p>
           ${videoLinks.map(v => `
             <a href="${v.url}" style="display:flex;align-items:center;gap:10px;background:#f7f8f9;border-radius:8px;padding:12px 16px;text-decoration:none;margin-bottom:8px;">
               <span style="font-size:18px;">&#127909;</span>
               <span style="font-size:14px;font-weight:500;color:#111827;">${v.filename}</span>
               <span style="margin-left:auto;font-size:12px;color:#84662a;font-weight:600;">Watch &#8594;</span>
             </a>
           `).join("")}
         </div>`
      : "";

    const htmlFor = (greetingName: string | null, slideshowUrl: string | null) => `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
        <div style="background:#050b14;padding:32px 40px;">
          <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
        </div>
        <div style="padding:40px;">
          <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;color:#111827;">${vesselName}</h1>
          <p style="margin:0 0 24px;font-size:14px;color:#6b7280;">Sent by ${brokerName}${brokerage ? ` &middot; ${brokerage}` : ""}</p>
          ${greetingName ? `<p style="margin:0 0 16px;font-size:15px;color:#374151;">Hi ${greetingName.split(" ")[0].replace(/[<>&]/g, "")},</p>` : ""}
          ${messageBlock}
          ${slideshowBlockFor(slideshowUrl)}
          ${videosBlock}
          ${docsBlock}
        </div>
        <div style="padding:24px 40px;border-top:1px solid #f3f4f6;">
          ${portalCreditHtml(6)}
          ${oursOnly ? `<p style="margin:0;font-size:11px;color:#d1d5db;">&copy; ${new Date().getFullYear()} YachtPics. All photos and videos are the intellectual property of YachtPics. All rights reserved.</p>` : ""}
        </div>
      </div>
    </body></html>`;

    const subject = `${vesselName} — from ${brokerName}`;
    const requestedDocs = Array.isArray(documentIds) ? documentIds.length : 0;
    const sendIds: string[] = [];
    const failed: { email: string; error: string }[] = [];

    // One email per client, one at a time: each gets their own client_sends
    // row and token, so an open is attributed to them by name, and nobody ever
    // sees anyone else's address.
    for (let i = 0; i < recipients.length; i++) {
      const r = recipients[i];
      let sendRowId: string | null = null;
      try {
        // Log the send FIRST so it carries a token. The slideshow link in the
        // email is stamped with that token, which is how an open gets
        // attributed to this recipient by name instead of an anonymous view.
        const { data: sendRow } = await supabaseAdmin.from("client_sends").insert({
          listing_id: listingId,
          broker_id: listing.broker_id,
          sent_by: user.id,
          client_email: r.email,
          client_name: r.name,
          message: message || null,
          included_slideshow: wantsSlideshow,
          document_count: requestedDocs,
        }).select("id, token").single();
        sendRowId = sendRow?.id ?? null;

        const slideshowUrl = wantsSlideshow
          ? `https://portal.yachtpics.com/s/${listing.slideshow_slug}?src=send${sendRow?.token ? `&t=${sendRow.token}` : ""}`
          : null;

        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: `${brokerName} <hello@yachtpics.com>`,
            reply_to: brokerEmail ? [brokerEmail] : undefined,
            to: r.email,
            subject,
            html: htmlFor(sendRow ? r.name : null, slideshowUrl),
          }),
          cache: "no-store",
        });

        const data = await res.json().catch(() => ({} as { id?: string; message?: string }));
        const errorText: string | null = res.ok ? null : (data?.message ?? "Failed to send");

        await logEmail({
          emailType: "client_send",
          recipientEmail: r.email,
          recipientRole: "client",
          brokerId: listing.broker_id,
          listingId,
          subject,
          status: res.ok ? "sent" : "failed",
          error: errorText,
          sentBy: user.id,
        });

        if (!res.ok) {
          // The email never left — don't leave a phantom row in Sent History.
          if (sendRowId) await supabaseAdmin.from("client_sends").delete().eq("id", sendRowId);
          failed.push({ email: r.email, error: errorText ?? "Failed to send" });
          continue;
        }

        // One update per row: the email service's id for this email (a bounce
        // notice names the email by it — src/app/api/webhooks/resend) and,
        // when some documents couldn't be linked, the real document count.
        // Best-effort: the email already went, so this never fails the send.
        if (sendRowId) {
          const patch: { resend_email_id?: string; document_count?: number } = {};
          const resendId = typeof data?.id === "string" ? data.id.slice(0, 200) : "";
          if (resendId) patch.resend_email_id = resendId;
          if (docLinks.length !== requestedDocs) patch.document_count = docLinks.length;
          if (Object.keys(patch).length > 0) {
            try {
              const { error: patchErr } = await supabaseAdmin.from("client_sends").update(patch).eq("id", sendRowId);
              if (patchErr) console.error("send-to-client: saving the email id failed:", patchErr.message);
            } catch (e) {
              console.error("send-to-client: saving the email id failed:", e);
            }
          }
        }
        if (sendRowId) sendIds.push(sendRowId);
      } catch (err) {
        // Unexpected failure for this one client: tidy up its row, carry on.
        if (sendRowId) await supabaseAdmin.from("client_sends").delete().eq("id", sendRowId);
        failed.push({ email: r.email, error: err instanceof Error ? err.message : String(err) });
      }
    }

    const sent = recipients.length - failed.length;
    if (sent === 0) {
      return NextResponse.json({ error: failed[0]?.error ?? "Failed to send", failed }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      sent,
      failed,
      sendId: sendIds[0] ?? null,
      sendIds,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
