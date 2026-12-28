import type { SupabaseClient } from "@supabase/supabase-js";
import { TIPS, tipEmailType } from "@/lib/portalTips";

export type TipLogRow = { id: string; recipient_id: string | null; email_type: string; sent_at: string };

const PAGE = 1000;

/**
 * Every "sent" tip row in the email log, read a page at a time.
 *
 * Supabase returns at most 1,000 rows per request and says nothing when it cuts
 * the list short. Reading this in one go meant that once the log passed 1,000
 * tips, recent sends were invisible and people were sent the same tip again
 * every week (Aug-Dec 2026).
 *
 * Throws if any page can't be read: a partial history looks exactly like
 * "never sent", so callers must not send on one.
 */
export async function loadTipHistory(admin: SupabaseClient): Promise<TipLogRow[]> {
  const tipTypes = TIPS.map((t) => tipEmailType(t.slug));
  const rows: TipLogRow[] = [];
  for (;;) {
    const { data, error } = await admin
      .from("email_log")
      .select("id, recipient_id, email_type, sent_at")
      .in("email_type", tipTypes)
      .eq("status", "sent")
      .order("id")
      .range(rows.length, rows.length + PAGE - 1);
    if (error || !data) throw new Error(`Could not read tip history: ${error?.message ?? "no data"}`);
    // Stop on an empty page, not a short one, so a lower server row cap is safe too.
    if (data.length === 0) return rows;
    rows.push(...(data as TipLogRow[]));
  }
}
