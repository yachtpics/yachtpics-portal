import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";
import { BROKER_DIGEST_ENABLED } from "@/lib/exposure/config";
import { approveIssue, previewIssue, readIssues, sendDigestTest } from "@/lib/exposure/digestServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/admin/digest: the weekly "Just photographed" email (admins; /admin/digest).
 *   { action: "test", sendOn? }           a copy to the owner, of that issue or of what is ready now
 *   { action: "approve" | "hold", sendOn }
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const body = (await req.json().catch(() => ({}))) as { action?: unknown; sendOn?: unknown };
  const sendOn = typeof body.sendOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.sendOn) ? body.sendOn : null;
  try {
    if (body.action === "test") {
      const issue = sendOn ? (await readIssues(auth.admin))?.find((i) => i.send_on === sendOn) : undefined;
      const boats = issue ? issue.boats : await previewIssue(auth.admin, "email");
      if (boats.length === 0) return NextResponse.json({ error: "No boats to put in a test yet." }, { status: 400 });
      const r = await sendDigestTest(auth.admin, boats, auth.userId);
      return r.ok ? NextResponse.json({ ok: true, to: r.to }) : NextResponse.json({ error: r.error }, { status: 500 });
    }
    if (body.action === "approve" || body.action === "hold") {
      if (!BROKER_DIGEST_ENABLED) return NextResponse.json({ error: "The weekly email is switched off, so there is nothing to approve." }, { status: 409 });
      if (!sendOn) return NextResponse.json({ error: "Which issue?" }, { status: 400 });
      const done = await approveIssue(auth.admin, sendOn, body.action === "approve", auth.userId);
      return done ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "That issue can no longer be changed. Refresh the page to see what happened to it." }, { status: 409 });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
