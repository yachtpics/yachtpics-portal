/**
 * The welcome email for a broker who signed up on their own and has no boat in
 * the Portal yet (Dec 23, 2026). The standard welcome is written for a broker
 * whose boat YachtPics just photographed ("everything we delivered"); someone
 * who arrives cold has nothing delivered, so this one thanks them and tells
 * them to add a boat and upload their own photos.
 *
 * Pure: no secrets, no server-only imports. `firstName` and `benefits` must
 * already be safe for HTML (the welcome route escapes the name).
 */

export const SELF_SIGNUP_WELCOME_SUBJECT = "Welcome to YachtPics Portal, and thank you for joining us";

const NEW_LISTING_URL = "https://portal.yachtpics.com/dashboard/listings/new";

function step(n: number, title: string, body: string, last = false): string {
  return `
        <tr>
          <td style="padding:14px 0;${last ? "" : "border-bottom:1px solid #f3f4f6;"}vertical-align:top;">
            <span style="display:inline-block;background:#c39e4e;color:#050b14;font-size:12px;font-weight:700;width:22px;height:22px;border-radius:50%;text-align:center;line-height:22px;margin-right:12px;">${n}</span>
            <span style="font-size:14px;color:#374151;line-height:1.5;"><strong style="color:#111827;">${title}</strong> — ${body}</span>
          </td>
        </tr>`;
}

export function selfSignupWelcomeHtml(p: { firstName: string; trialDays: number; benefits: string }): string {
  const hello = p.firstName && p.firstName !== "there" ? `Welcome aboard, ${p.firstName}, and thank you.` : "Welcome aboard, and thank you.";
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="background:#050b14;padding:32px 40px;">
      <p style="margin:0;font-size:20px;font-weight:600;color:#ffffff;letter-spacing:0.5px;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
    </div>
    <div style="padding:40px;">
      <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#111827;">${hello}</h1>
      <p style="margin:0 0 20px;font-size:15px;color:#6b7280;line-height:1.6;">Start with one listing: add the boat, upload your photos, and send the slideshow to a client today.</p>

      <p style="margin:0 0 28px;padding:16px 20px;background:#f8f3ea;border:1px solid #eaddc1;border-radius:8px;font-size:15px;color:#4a3d17;line-height:1.6;">Any boat you already have listed will do, with the photos you have for her. The Portal is yours for the next ${p.trialDays} days. <a href="${NEW_LISTING_URL}" style="color:#84662a;font-weight:600;">Add your first boat &rarr;</a></p>

      <p style="margin:0 0 16px;font-size:14px;font-weight:600;color:#111827;text-transform:uppercase;">Quick Start</p>

      <table style="width:100%;border-collapse:collapse;margin-bottom:32px;">${
        step(1, "Add your boat", "open My Listings and click &ldquo;+ New Listing.&rdquo; Enter the boat&rsquo;s details.") +
        step(2, "Upload your photos", "add the photos you already have for the listing, from your computer or your phone. You can put them in order, name the areas, and hide any you don&rsquo;t want clients to see.") +
        step(3, "Create the slideshow", "on the listing, click &ldquo;Create Slideshow.&rdquo; That gives you one link a client can open on any device, with no login.") +
        step(4, "Send it to a client", "use &ldquo;Send to Client&rdquo; for a branded email in your name. Every send is recorded on the listing.") +
        step(5, "Read the Seller Report", "the next day, see who opened it and which photos they looked at. It is ready to pass on to the owner.") +
        step(6, "Market the boat", "print a spec sheet, make a reel or a social image with its caption, and share a QR code that opens the slideshow on any phone.", true)
      }
      </table>

      <a href="${NEW_LISTING_URL}" style="display:inline-block;background:#c39e4e;color:#050b14;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:8px;margin-bottom:32px;">Add your first boat &rarr;</a>

      <p style="margin:0 0 16px;font-size:13px;color:#6b7280;line-height:1.6;"><strong style="color:#111827;">Your ${p.trialDays}-day trial is free, with no card needed.</strong> It covers everything a plan includes: ${p.benefits}.</p>

      <p style="margin:0 0 16px;font-size:13px;color:#6b7280;line-height:1.6;">When YachtPics photographs a boat for you, her photos appear in your Portal on their own, and downloading them is always free.</p>

      <p style="margin:0 0 4px;font-size:13px;color:#6b7280;line-height:1.6;">Questions? Just reply to this email. It comes straight to us.</p>
      <p style="margin:0;font-size:13px;color:#111827;line-height:1.6;">Charlie &amp; Samantha</p>
    </div>
    <div style="padding:24px 40px;border-top:1px solid #f3f4f6;">
      <p style="margin:0;font-size:12px;color:#c5cbd2;">Powered by <a href="https://yachtpics.com" style="color:#c5cbd2;text-decoration:none;">YachtPics</a></p>
    </div>
  </div>
</body>
</html>`;
}
