/**
 * New sign-ups (Dec 22, 2026): the pure pieces. No network, no database;
 * checked by scripts/signup_notice_check.ts. The reads and writes live in
 * src/lib/signupNoticeServer.ts.
 */
import { isDemoUser } from "@/lib/demo";

export const SIGNUP_NAME_MAX = 80;
export const SIGNUP_BROKERAGE_MAX = 120;
export const SIGNUP_NOTICE_EMAIL_TYPE = "admin_new_signup";

/** The parts of a Supabase auth user these rules read. */
export type SignupAuthUser = {
  email?: string | null;
  created_at?: string | null;
  confirmation_sent_at?: string | null;
  invited_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
};

export function escapeSignupHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Trimmed, whitespace collapsed, capped. "" when there is nothing usable. */
export function cleanSignupText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max).trim();
}

/** What the person typed on the sign-up form (src/app/auth/signup/page.tsx). */
export function typedSignupDetails(user: SignupAuthUser | null | undefined): { firstName: string; lastName: string; brokerage: string } {
  const m = user?.user_metadata ?? {};
  return {
    firstName: cleanSignupText(m.first_name, SIGNUP_NAME_MAX),
    lastName: cleanSignupText(m.last_name, SIGNUP_NAME_MAX),
    brokerage: cleanSignupText(m.brokerage_name, SIGNUP_BROKERAGE_MAX),
  };
}

/**
 * Did this broker sign up on their own?
 *
 * Every invite route records who invited (profiles.invited_by) and creates the
 * account already confirmed, so Supabase never sends it a confirmation email,
 * and puts no name in the user metadata. The sign-up page does the opposite on
 * both counts. invited_by alone isn't enough: an admin can clear "Added by",
 * and accounts created before that column existed have none.
 */
export function isSelfSignup(opts: {
  role: string | null | undefined;
  invitedBy: string | null | undefined;
  user: SignupAuthUser | null | undefined;
}): boolean {
  const { role, invitedBy, user } = opts;
  if (role !== "broker" || invitedBy || !user) return false;
  // Demo, filming and Meta review accounts all carry the demo claim.
  if (isDemoUser(user)) return false;
  // Invited from the Supabase dashboard.
  if (user.invited_at) return false;
  const typed = typedSignupDetails(user);
  return !!user.confirmation_sent_at || !!(typed.firstName || typed.lastName || typed.brokerage);
}

export type PriorSend = {
  senderName: string | null;
  vesselName: string | null;
  sentAt: string;
  openCount: number | null;
  includedSlideshow: boolean;
};

/** "Dec 22, 2026", Eastern. */
export function easternDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
}

/** "Dec 22, 2026 at 5:28 PM Eastern". */
export function easternDateTime(iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  return `${easternDate(iso)} at ${time.replace(/\s/g, " ")} Eastern`;
}

/** How they found you: the latest three sends to this address (plain text), or one line saying there were none. */
export function howTheyFoundYou(sends: PriorSend[]): string[] {
  if (sends.length === 0) return ["No slideshow was sent to this address before they signed up."];
  return sends
    .slice()
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))
    .slice(0, 3)
    .map((s) => {
      const who = s.senderName || "A broker";
      const vessel = s.vesselName || "an unnamed boat";
      const when = easternDate(s.sentAt);
      // Send to Client can also go out with only documents or video.
      if (!s.includedSlideshow) return `${who} emailed them about ${vessel} on ${when} (no slideshow in that email)`;
      const n = s.openCount ?? 0;
      return `${who} sent them the slideshow for ${vessel} on ${when}; opened ${n} ${n === 1 ? "time" : "times"}`;
    });
}

export function signupNoticeSubject(p: { firstName: string; lastName: string; brokerage: string; email: string }): string {
  const name = [p.firstName, p.lastName].filter(Boolean).join(" ") || p.email;
  return `New Portal sign-up: ${[name, p.brokerage].filter(Boolean).join(", ")}`;
}

export function signupNoticeHtml(p: {
  brokerId: string;
  firstName: string;
  lastName: string;
  brokerage: string;
  email: string;
  signedUpAt: string | null;
  trialEndsAt: string | null;
  /** null = the lookup failed, so the notice says so instead of "none". */
  sends: PriorSend[] | null;
}): string {
  const e = escapeSignupHtml;
  const name = [p.firstName, p.lastName].filter(Boolean).join(" ");
  const who = [name ? `<strong>${e(name)}</strong>` : "", e(p.brokerage), e(p.email)].filter(Boolean).join("<br>");
  const line = (html: string) => `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">${html}</p>`;
  const found = p.sends ? howTheyFoundYou(p.sends) : ["Couldn't check whether a slideshow was sent to this address."];
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
      <div style="background:#050b14;padding:28px 40px;">
        <p style="margin:0;font-size:18px;font-weight:600;color:#ffffff;">YachtPics <span style="color:#c39e4e;">Portal</span></p>
      </div>
      <div style="padding:32px 40px;">
        <p style="margin:0 0 16px;font-size:24px;font-weight:700;color:#111827;">New sign-up</p>
        ${line(who)}
        ${line(p.signedUpAt ? `Signed up on their own at ${e(easternDateTime(p.signedUpAt))}` : "Signed up on their own")}
        ${p.trialEndsAt ? line(`Free trial ends ${e(easternDate(p.trialEndsAt))}`) : ""}
        ${line(found.map(e).join("<br>"))}
        ${line("If they reply to the welcome email, it lands in your inbox with the subject &#39;Re: Welcome to YachtPics Portal&#39;.")}
        <a href="https://portal.yachtpics.com/admin/brokers/${encodeURIComponent(p.brokerId)}" style="display:inline-block;background:#c39e4e;color:#050b14;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:8px;">Open their broker page &rarr;</a>
      </div>
    </div>
  </body></html>`;
}
