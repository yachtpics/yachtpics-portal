import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { dayKeyET } from "@/lib/datetime";
import { BROKER_DIGEST_ENABLED } from "@/lib/exposure/config";
import { digestStep, nextSendDay } from "@/lib/exposure/digest";
import { buildIssue, sendIssue } from "@/lib/exposure/digestServer";
import { sendOwnerNotice } from "@/lib/ownerNotice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The weekly "Just photographed" email. Wednesday: builds the issue. Thursday
 * 8 AM Eastern: sends it if it was approved on /admin/digest, else marks it
 * skipped. When an issue is built the owner gets one short email saying it
 * is waiting. Its schedules in vercel.json are DIGEST_SCHEDULES.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}` && req.nextUrl.searchParams.get("secret") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!BROKER_DIGEST_ENABLED) return NextResponse.json({ ok: true, skipped: "the broker digest is switched off" });

  const now = new Date();
  const step = digestStep(now);
  if (!step) return NextResponse.json({ ok: true, skipped: "not Wednesday, nor Thursday 8 AM Eastern" });
  const svc = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  try {
    const run = step === "build" ? await buildIssue(svc, nextSendDay(now), now) : await sendIssue(svc, dayKeyET(now), now);
    console.log(`[broker-digest] ${JSON.stringify(run)}`);
    // A fresh issue waits for Approve, so the owner is told it is there. Once
    // per issue (a second run answers "already built"), and never fatal.
    if (step === "build" && run.result === "ready for approval") {
      try {
        const n = run.boats ?? 0;
        await sendOwnerNotice({
          subject: `Just photographed is ready for your approval: ${n} boat${n === 1 ? "" : "s"}`,
          html: `<p>This week's Just photographed email is built, with ${n} boat${n === 1 ? "" : "s"}.</p>
<p>It goes to brokers on Thursday at 8:00 AM Eastern <strong>only if you approve it</strong>. If you don't, it is skipped and nothing is sent.</p>
<p><a href="https://portal.yachtpics.com/admin/digest">Open it in the Portal to preview, send yourself a test, and approve</a></p>`,
        });
      } catch (e) {
        console.error(`[broker-digest] owner notice: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return NextResponse.json(run, { status: run.ok ? 200 : 500 });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`[broker-digest] ${step}: ${error}`);
    return NextResponse.json({ error }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
