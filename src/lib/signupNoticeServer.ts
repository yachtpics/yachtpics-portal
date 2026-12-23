/**
 * New sign-ups, server side (service-role client only). See signupNotice.ts.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isDemoBroker } from "@/lib/demoServer";
import { escapeLikePattern } from "@/lib/findExistingUser";
import { logEmail } from "@/lib/logEmail";
import { OWNER_EMAIL, sendOwnerNotice } from "@/lib/ownerNotice";
import {
  SIGNUP_NOTICE_EMAIL_TYPE, cleanSignupText, isSelfSignup, signupNoticeHtml, signupNoticeSubject, typedSignupDetails,
  type PriorSend, type SignupAuthUser,
} from "@/lib/signupNotice";

const blank = (v: unknown) => typeof v !== "string" || !v.trim();

/**
 * Copies the name and brokerage typed on the sign-up form from the auth user's
 * metadata into profiles / broker_details, only where those are blank. The
 * sign-up page can't do it: there is no session until the email is confirmed.
 * Brokers only. Safe to repeat; never throws. Returns the names now on file.
 */
export async function saveSignupDetails(
  svc: SupabaseClient,
  userId: string,
  user: SignupAuthUser | null | undefined
): Promise<{ firstName: string | null; lastName: string | null; brokerage: string | null }> {
  const saved = { firstName: null as string | null, lastName: null as string | null, brokerage: null as string | null };
  try {
    const [{ data: profile, error: pErr }, { data: details, error: dErr }] = await Promise.all([
      svc.from("profiles").select("first_name, last_name, role").eq("id", userId).maybeSingle(),
      svc.from("broker_details").select("brokerage_name").eq("id", userId).maybeSingle(),
    ]);
    if (pErr) throw new Error(pErr.message);
    saved.firstName = profile?.first_name ?? null;
    saved.lastName = profile?.last_name ?? null;
    saved.brokerage = details?.brokerage_name ?? null;
    if (!profile || profile.role !== "broker") return saved;

    const typed = typedSignupDetails(user);
    if (blank(profile.first_name) && blank(profile.last_name) && (typed.firstName || typed.lastName)) {
      const update = {
        ...(typed.firstName ? { first_name: typed.firstName } : {}),
        ...(typed.lastName ? { last_name: typed.lastName } : {}),
      };
      const { error } = await svc.from("profiles").update(update).eq("id", userId);
      if (error) console.error(`[signup-details] saving the name for ${userId} failed: ${error.message}`);
      else {
        saved.firstName = typed.firstName || null;
        saved.lastName = typed.lastName || null;
      }
    }
    // A failed read must not look like a blank brokerage.
    if (!dErr && blank(details?.brokerage_name) && typed.brokerage) {
      const { error } = await svc.from("broker_details").upsert({ id: userId, brokerage_name: typed.brokerage });
      if (error) console.error(`[signup-details] saving the brokerage for ${userId} failed: ${error.message}`);
      else saved.brokerage = typed.brokerage;
    }
  } catch (e) {
    console.error(`[signup-details] ${userId}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return saved;
}

/** Send to Client emails that reached this address before the sign-up, newest first. null = couldn't look. */
async function priorSends(svc: SupabaseClient, email: string, before: string | null): Promise<PriorSend[] | null> {
  let q = svc
    .from("client_sends")
    .select("client_email, sent_at, open_count, included_slideshow, broker_id, listing_id")
    .ilike("client_email", escapeLikePattern(email))
    .is("bounced_at", null);
  if (before) q = q.lte("sent_at", before);
  const { data, error } = await q.order("sent_at", { ascending: false }).limit(20);
  if (error) {
    console.error(`[signup-notice] reading client_sends failed: ${error.message}`);
    return null;
  }
  const want = email.toLowerCase();
  const rows = (data ?? []).filter((r) => String(r.client_email ?? "").trim().toLowerCase() === want).slice(0, 3);
  if (rows.length === 0) return [];
  const [{ data: brokers }, { data: listings }] = await Promise.all([
    svc.from("profiles").select("id, first_name, last_name, display_email").in("id", rows.map((r) => r.broker_id)),
    svc.from("listings").select("id, vessel_name").in("id", rows.map((r) => r.listing_id)),
  ]);
  return rows.map((r) => {
    const b = (brokers ?? []).find((x) => x.id === r.broker_id);
    const l = (listings ?? []).find((x) => x.id === r.listing_id);
    return {
      // The listing's broker: the name the email itself was sent under.
      senderName: [b?.first_name, b?.last_name].filter(Boolean).join(" ") || b?.display_email || null,
      vesselName: l?.vessel_name ?? null,
      sentAt: r.sent_at as string,
      openCount: r.open_count as number | null,
      includedSlideshow: r.included_slideshow === true,
    };
  });
}

/**
 * Tells the owner (and only the owner) that a broker signed up on their own.
 * Called once, by the welcome email route. Never throws.
 */
export async function sendSignupNotice(svc: SupabaseClient, opts: {
  brokerId: string;
  role: string | null;
  invitedBy: string | null;
  user: SignupAuthUser | null;
  displayEmail: string;
  firstName: string | null;
  lastName: string | null;
  brokerage: string | null;
  trialEndsAt: string | null;
}): Promise<void> {
  try {
    if (!process.env.RESEND_API_KEY) return;
    if (!isSelfSignup({ role: opts.role, invitedBy: opts.invitedBy, user: opts.user })) return;
    if (await isDemoBroker(svc, opts.brokerId)) return;

    const person = {
      firstName: cleanSignupText(opts.firstName, 80),
      lastName: cleanSignupText(opts.lastName, 80),
      brokerage: cleanSignupText(opts.brokerage, 120),
      email: opts.user?.email || opts.displayEmail,
    };
    const signedUpAt = opts.user?.created_at ?? null;
    const sends = await priorSends(svc, person.email, signedUpAt);
    const subject = signupNoticeSubject(person);
    const html = signupNoticeHtml({ ...person, brokerId: opts.brokerId, signedUpAt, trialEndsAt: opts.trialEndsAt, sends });

    let error: string | null = null;
    try {
      const res = await sendOwnerNotice({ subject, html });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        error = data.message ?? `Failed to send (${res.status})`;
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    if (error) console.error(`[signup-notice] ${opts.brokerId}: ${error}`);
    await logEmail({
      emailType: SIGNUP_NOTICE_EMAIL_TYPE,
      recipientEmail: OWNER_EMAIL,
      brokerId: opts.brokerId,
      subject,
      status: error ? "failed" : "sent",
      error,
      sentBy: "signup-notice",
    });
  } catch (e) {
    console.error(`[signup-notice] ${opts.brokerId}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
