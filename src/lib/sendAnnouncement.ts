import type { SupabaseClient } from "@supabase/supabase-js";
import { logEmail } from "@/lib/logEmail";
import { newEmailLogId, trackEmailHtml } from "@/lib/emailTracking";
import { unsubscribeHeaders } from "@/lib/unsubscribe";
import { GENERAL_ANNOUNCEMENT_CAMPAIGN, type AnnouncementCampaign } from "@/lib/announcementEmail";
import { sendResendBatch, type BatchEmail } from "@/lib/sendEmailBatch";
import { getEffectiveAccessStatus } from "@/lib/brokerAccess";
import { isDepthLooksSubscriber } from "@/lib/depthLooksRelease";
import type { AccessStatus } from "@/lib/subscriptionAccess";
import { demoUserIds } from "@/lib/demoServer";

const FROM = "Charlie & Samantha at YachtPics <hello@yachtpics.com>";

type Recipient = {
  id: string;
  first_name: string | null;
  display_email: string | null;
  role: string | null;
  unsubscribe_token: string | null;
  /** profiles.email_bounced_at is set (only the lapsed_trials audience skips these). */
  bounced: boolean;
};

export type AnnouncementResult = { eligible: number; sent: number; skipped: number; failed: number };

export type AnnouncementPlan = {
  /** Everyone the campaign is for (opted in, has an email, in the audience). */
  recipients: Recipient[];
  /** Who would be sent to now (recipients minus the two skip groups below). */
  queue: Recipient[];
  /** Already got THIS campaign. */
  skippedAlreadySent: number;
  /** Already got one of campaign.excludeSentTypes (e.g. the early-access email). */
  skippedExcluded: number;
};

/**
 * Broker ids whose effective access (own plan or the brokerage's Office plan)
 * counts as subscriber for the depth looks — isDepthLooksSubscriber, the same
 * test the reel page uses. Looked up per broker (~150), a few at a time.
 */
export async function getSubscriberBrokerIds(admin: SupabaseClient): Promise<string[]> {
  const { data: brokers } = await admin.from("profiles").select("id").eq("role", "broker");
  const ids = (brokers ?? []).map((b) => b.id as string);
  return filterBrokerIdsByAccess(admin, ids, isDepthLooksSubscriber);
}

/**
 * The ids (of those given) whose effective access status passes `keep`,
 * looked up per broker a few at a time. A lookup that fails counts as null.
 */
async function filterBrokerIdsByAccess(
  admin: SupabaseClient,
  ids: string[],
  keep: (status: AccessStatus | null) => boolean
): Promise<string[]> {
  const out: string[] = [];
  const CHUNK = 10;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    const statuses = await Promise.all(
      slice.map((id) => getEffectiveAccessStatus(admin, id).then((r) => r.status).catch(() => null))
    );
    slice.forEach((id, j) => {
      if (keep(statuses[j])) out.push(id);
    });
  }
  return out;
}

/**
 * Of these broker ids, the ones whose free trial ran out with no plan:
 * effective access 'trial_expired' — so not covered by their own plan, an
 * Office plan, a comp, a paid Reel Service boat or a paying office admin
 * (getEffectiveAccessStatus returns 'active' for all of those). 'no_access'
 * (a trial never started) is left out.
 */
export async function getLapsedTrialBrokerIds(admin: SupabaseClient, brokerIds: string[]): Promise<string[]> {
  return filterBrokerIdsByAccess(admin, brokerIds, (s) => s === "trial_expired");
}

/**
 * Who a campaign goes to and who would be sent to right now. Shared by the
 * send and /admin/announce so the page's counts match what a send would do.
 *   • audience "all": every broker & assistant.
 *   • audience "subscribers": subscriber brokers (getSubscriberBrokerIds) plus
 *     every assistant linked to one of them in broker_assistants (an assistant
 *     for several brokers qualifies if any one of them is a subscriber).
 *   • audience "lapsed_trials": brokers only (no assistants) whose effective
 *     access is trial_expired (getLapsedTrialBrokerIds), whose address hasn't
 *     hard-bounced (email_bounced_at null), and who aren't a demo account
 *     (demo_accounts, via demoUserIds).
 * All: role broker/assistant, email_opt_out = false, has display_email.
 * ("all" and "subscribers" don't look at email_bounced_at.)
 */
export async function planAnnouncement(admin: SupabaseClient, campaign: AnnouncementCampaign): Promise<AnnouncementPlan> {
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, first_name, display_email, role, unsubscribe_token, email_opt_out, email_bounced_at")
    .in("role", ["broker", "assistant"])
    .eq("email_opt_out", false);

  let recipients = ((profiles ?? []) as (Omit<Recipient, "bounced"> & { email_bounced_at: string | null })[])
    .filter((p) => !!p.display_email)
    .map((p) => ({
      id: p.id,
      first_name: p.first_name,
      display_email: p.display_email,
      role: p.role,
      unsubscribe_token: p.unsubscribe_token,
      bounced: !!p.email_bounced_at,
    }));

  if (campaign.audience === "lapsed_trials") {
    const demoIds = await demoUserIds(admin);
    const candidates = recipients.filter((r) => r.role === "broker" && !r.bounced && demoIds.indexOf(r.id) < 0);
    const lapsed = new Set<string>(await getLapsedTrialBrokerIds(admin, candidates.map((r) => r.id)));
    recipients = candidates.filter((r) => lapsed.has(r.id));
  }

  if (campaign.audience === "subscribers") {
    const brokerIds = await getSubscriberBrokerIds(admin);
    const allowed = new Set<string>(brokerIds);
    if (brokerIds.length > 0) {
      const { data: links } = await admin
        .from("broker_assistants")
        .select("assistant_id, broker_id")
        .in("broker_id", brokerIds);
      (links ?? []).forEach((l) => {
        if (l.assistant_id) allowed.add(l.assistant_id as string);
      });
    }
    recipients = recipients.filter((r) => allowed.has(r.id));
  }

  // Who already got this campaign (dedup across re-runs / cron + manual).
  const { data: priorLogs } = await admin
    .from("email_log")
    .select("recipient_id")
    .eq("email_type", campaign.type)
    .eq("status", "sent");
  const alreadySent = new Set((priorLogs ?? []).map((l) => l.recipient_id).filter(Boolean) as string[]);

  // Who got a campaign this one stands aside for (the early-access email).
  const excluded = new Set<string>();
  if (campaign.excludeSentTypes.length > 0) {
    const { data: exLogs } = await admin
      .from("email_log")
      .select("recipient_id")
      .in("email_type", campaign.excludeSentTypes)
      .eq("status", "sent");
    (exLogs ?? []).forEach((l) => {
      if (l.recipient_id) excluded.add(l.recipient_id as string);
    });
  }

  let skippedAlreadySent = 0;
  let skippedExcluded = 0;
  const queue = recipients.filter((r) => {
    if (alreadySent.has(r.id)) { skippedAlreadySent++; return false; }
    if (excluded.has(r.id)) { skippedExcluded++; return false; }
    return true;
  });

  return { recipients, queue, skippedAlreadySent, skippedExcluded };
}

/**
 * Sends a campaign to everyone in its audience who hasn't opted out and hasn't
 * already received it (deduped via email_log), skipping anyone who got one of
 * its excludeSentTypes. Safe to call more than once. Defaults to the general
 * launch campaign.
 */
export async function runAnnouncementSend(
  admin: SupabaseClient,
  sentBy: string,
  campaign: AnnouncementCampaign = GENERAL_ANNOUNCEMENT_CAMPAIGN
): Promise<AnnouncementResult> {
  const { recipients, queue } = await planAnnouncement(admin, campaign);

  // One batched send for the whole queue (Resend batch API, ≤100 per request).
  // Log ids chosen up front so each email's links and open pixel carry its own.
  const logIds = queue.map(() => newEmailLogId());
  const messages: BatchEmail[] = queue.map((r, i) => {
    const token = r.unsubscribe_token ?? undefined;
    return {
      from: FROM,
      to: r.display_email as string,
      subject: campaign.subject,
      html: trackEmailHtml(campaign.html({ firstName: r.first_name ?? "there", unsubToken: token }), logIds[i]),
      headers: token ? unsubscribeHeaders(token) : undefined,
    };
  });

  const batchResults = await sendResendBatch(messages);

  let sent = 0;
  let failed = 0;
  await Promise.all(
    queue.map((r, i) => {
      const ok = batchResults[i]?.ok ?? false;
      if (ok) sent++;
      else failed++;
      return logEmail({
        id: logIds[i],
        emailType: campaign.type,
        recipientEmail: r.display_email as string,
        recipientRole: r.role === "assistant" ? "assistant" : "broker",
        recipientId: r.id,
        subject: campaign.subject,
        status: ok ? "sent" : "failed",
        error: ok ? null : (batchResults[i]?.error ?? "Send failed"),
        sentBy,
        metadata: { tracked: true },
      });
    })
  );

  return { eligible: recipients.length, sent, skipped: recipients.length - queue.length, failed };
}
