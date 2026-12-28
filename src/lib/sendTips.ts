import type { SupabaseClient } from "@supabase/supabase-js";
import { logEmail } from "@/lib/logEmail";
import { newEmailLogId, trackEmailHtml } from "@/lib/emailTracking";
import { unsubscribeHeaders } from "@/lib/unsubscribe";
import { TIPS, tipEmailType, tipApprovalKey, tipEmailHtml } from "@/lib/portalTips";
import { loadTipHistory } from "@/lib/tipHistory";
import { sendResendBatch, type BatchEmail } from "@/lib/sendEmailBatch";

const FROM = "Charlie & Samantha at YachtPics <hello@yachtpics.com>";
const DAY = 86_400_000;
// Slightly under 7 days so a weekly cron never skips a user for being a few
// minutes early.
const PACE_MS = 6.5 * DAY;

// One-time note for people who were sent the same tip repeatedly (Aug-Dec 2026,
// see tipHistory.ts). Shown only if the last tip they got was a repeat from
// before the fix, so their first new tip carries it and later ones never do.
const REPEAT_FIXED_AT = Date.parse("2026-12-29T00:00:00Z");
const REPEAT_NOTICE =
  "You&rsquo;ve seen our last tip more than once. That was our error, and it&rsquo;s fixed. Here&rsquo;s a new one.";

type Recipient = {
  id: string;
  first_name: string | null;
  display_email: string | null;
  role: string | null;
  unsubscribe_token: string | null;
};

export type TipsResult = {
  recipients: number;
  sent: number;
  failed: number;
  pacedSkipped: number;
  finishedSkipped: number;
  notApprovedSkipped: number;
};

/**
 * Sends each eligible recipient the NEXT tip they haven't received yet, as long
 * as: (a) it's been ~a week since their last tip, (b) that next tip is approved.
 * One tip per recipient per run. Existing users move together (broadcast); new
 * signups start at tip 1 whenever they first qualify (drip).
 */
export async function runTipsDrip(admin: SupabaseClient, sentBy: string): Promise<TipsResult> {
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, first_name, display_email, role, unsubscribe_token, email_opt_out")
    .in("role", ["broker", "assistant"])
    .eq("email_opt_out", false);
  const recipients = (profiles ?? []).filter((p) => !!p.display_email) as Recipient[];

  // Per-user tip history from the email log.
  const logs = await loadTipHistory(admin);
  const received = new Map<string, Set<string>>();
  const lastSentAt = new Map<string, number>();
  const lastType = new Map<string, string>();
  const copies = new Map<string, number>(); // "recipient|tip" -> times sent
  for (const l of logs) {
    const rid = l.recipient_id;
    if (!rid) continue;
    if (!received.has(rid)) received.set(rid, new Set());
    received.get(rid)!.add(l.email_type);
    const t = new Date(l.sent_at).getTime();
    if (!lastSentAt.has(rid) || t > lastSentAt.get(rid)!) {
      lastSentAt.set(rid, t);
      lastType.set(rid, l.email_type);
    }
    const key = `${rid}|${l.email_type}`;
    copies.set(key, (copies.get(key) ?? 0) + 1);
  }

  // Which tips are approved to send.
  const { data: settings } = await admin
    .from("app_settings")
    .select("key, value")
    .in("key", TIPS.map((t) => tipApprovalKey(t.slug)));
  const approved = new Set((settings ?? []).filter((s) => s.value === true).map((s) => s.key));

  const gotRepeat = (rid: string) =>
    (lastSentAt.get(rid) ?? Infinity) < REPEAT_FIXED_AT && (copies.get(`${rid}|${lastType.get(rid)}`) ?? 0) > 1;

  const now = Date.now();
  const result: TipsResult = { recipients: recipients.length, sent: 0, failed: 0, pacedSkipped: 0, finishedSkipped: 0, notApprovedSkipped: 0 };

  // Build the work list (one tip per due recipient), then send in small batches.
  type Job = { r: Recipient; tipIndex: number };
  const jobs: Job[] = [];
  for (const r of recipients) {
    const last = lastSentAt.get(r.id);
    if (last && now - last < PACE_MS) { result.pacedSkipped++; continue; }
    const got = received.get(r.id) ?? new Set<string>();
    const nextIndex = TIPS.findIndex((t) => !got.has(tipEmailType(t.slug)));
    if (nextIndex === -1) { result.finishedSkipped++; continue; }
    if (!approved.has(tipApprovalKey(TIPS[nextIndex].slug))) { result.notApprovedSkipped++; continue; }
    jobs.push({ r, tipIndex: nextIndex });
  }

  // One batched send for all due recipients (Resend batch API, ≤100/request).
  // Log ids chosen up front so each email's links and open pixel carry its own.
  const logIds = jobs.map(() => newEmailLogId());
  const messages: BatchEmail[] = jobs.map(({ r, tipIndex }, i) => {
    const tip = TIPS[tipIndex];
    const token = r.unsubscribe_token ?? undefined;
    return {
      from: FROM,
      to: r.display_email as string,
      subject: tip.subject,
      html: trackEmailHtml(tipEmailHtml(tip, { firstName: r.first_name ?? "there", unsubToken: token, notice: gotRepeat(r.id) ? REPEAT_NOTICE : undefined }), logIds[i]),
      headers: token ? unsubscribeHeaders(token) : undefined,
    };
  });

  const batchResults = await sendResendBatch(messages);

  await Promise.all(
    jobs.map(({ r, tipIndex }, i) => {
      const tip = TIPS[tipIndex];
      const ok = batchResults[i]?.ok ?? false;
      if (ok) result.sent++;
      else result.failed++;
      return logEmail({
        id: logIds[i],
        emailType: tipEmailType(tip.slug),
        recipientEmail: r.display_email as string,
        recipientRole: r.role === "assistant" ? "assistant" : "broker",
        recipientId: r.id,
        subject: tip.subject,
        status: ok ? "sent" : "failed",
        error: ok ? null : (batchResults[i]?.error ?? "Send failed"),
        sentBy,
        metadata: { tracked: true },
      });
    })
  );

  return result;
}
