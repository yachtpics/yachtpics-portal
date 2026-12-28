import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { dayKeyET } from "@/lib/datetime";
import { hourET, OPEN_ITEMS_HOUR_ET } from "@/lib/openItems";
import { lastOpenItemsSentAt, sendOpenItems } from "@/lib/openItemsServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The daily "Portal open items" email to the owner, 6:30 AM Eastern.
 *
 * Vercel schedules are UTC, so vercel.json calls this twice, at 10:30 and
 * 11:30 UTC. Only the call that lands in the 6 o'clock hour in Eastern time
 * sends: 10:30 in summer, 11:30 in winter.
 *
 * It sends every day, even with nothing open, and sends a "could not be
 * read" email if the data can't be loaded — the owner's morning brief takes
 * silence to mean this job did not run.
 *
 * ?force=1 (with the secret) skips the hour check and the once-a-day check.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  }
  const authHeader = req.headers.get("authorization");
  const querySecret = req.nextUrl.searchParams.get("secret");
  if (authHeader !== `Bearer ${secret}` && querySecret !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const force = req.nextUrl.searchParams.get("force") === "1";
  const now = new Date();
  if (!force && hourET(now) !== OPEN_ITEMS_HOUR_ET) {
    return NextResponse.json({ ok: true, skipped: "not the 6 AM hour in Eastern time" });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  if (!force) {
    try {
      const last = await lastOpenItemsSentAt(supabase, { dailyOnly: true });
      if (last && dayKeyET(last) === dayKeyET(now)) {
        return NextResponse.json({ ok: true, skipped: "already sent today" });
      }
    } catch (e) {
      // Can't tell: send anyway. Two emails beat none.
      console.warn(`[open-items] couldn't check for an earlier send: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const result = await sendOpenItems(supabase, { trigger: "daily" });
  if (!result.ok) console.error(`[open-items] ${JSON.stringify(result)}`);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
