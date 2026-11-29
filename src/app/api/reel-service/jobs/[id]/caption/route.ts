import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { rewriteReelServiceCaption, reviseReelServiceCaption } from "@/lib/reelServiceCaption";
import { demoGuard } from "@/lib/demoServer";
import { REEL_DIRECTION_MAX } from "@/lib/ai";
import { rateLimited } from "@/lib/simpleRateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/reel-service/jobs/[id]/caption  { action: "rewrite" } → { caption }
 *                                           { action: "revise", change } → { caption }
 *
 * "revise" ("Change it", Nov 29 2026) rewrites the current caption to the
 * broker's short request (at most REEL_DIRECTION_MAX characters), text only.
 * It also counts toward the same per-user hourly cap as the Reel Maker's
 * caption writer (per server instance).
 *
 * A fresh caption for one delivered Reel Service reel, saved on the job. Same
 * access as the url route: the broker, an assistant linked to the broker
 * (broker_assistants), or an admin. Brokers and assistants only reach
 * delivered reels, and are held to the per-reel rewrite limit.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  // Read-only demo (layer 3 — src/lib/demo.ts).
  { const demo = demoGuard(user); if (demo) return demo; }

  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== "rewrite" && action !== "revise") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  let change = "";
  if (action === "revise") {
    if (typeof body?.change !== "string") return NextResponse.json({ error: "Say what you’d like changed." }, { status: 400 });
    change = body.change.trim();
    if (!change) return NextResponse.json({ error: "Say what you’d like changed." }, { status: 400 });
    if (change.length > REEL_DIRECTION_MAX) return NextResponse.json({ error: `Keep the change to ${REEL_DIRECTION_MAX} characters or fewer.` }, { status: 400 });
  }

  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data: job } = await svc.from("reel_service_jobs").select("id, broker_id, status").eq("id", params.id).maybeSingle();
  if (!job) return NextResponse.json({ error: "Reel not found." }, { status: 404 });

  const { data: me } = await svc.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = me?.role === "admin";
  if (!isAdmin) {
    if (job.status !== "delivered") return NextResponse.json({ error: "Reel not found." }, { status: 404 });
    let allowed = job.broker_id === user.id;
    if (!allowed) {
      const { data: link } = await svc.from("broker_assistants").select("id")
        .eq("broker_id", job.broker_id).eq("assistant_id", user.id).maybeSingle();
      allowed = !!link;
    }
    if (!allowed) return NextResponse.json({ error: "Reel not found." }, { status: 404 });
  }

  if (action === "revise") {
    // Same key and ceiling as /api/listings/[id]/reel-copy.
    if (rateLimited(`reel-copy:${user.id}`, 40, 60 * 60 * 1000)) {
      return NextResponse.json({ error: "That's a lot of captions in one hour. Give it a few minutes and try again." }, { status: 429 });
    }
    const rv = await reviseReelServiceCaption(svc, job.id, change, { enforceLimit: !isAdmin });
    return rv.ok ? NextResponse.json({ caption: rv.caption }) : NextResponse.json({ error: rv.error }, { status: rv.status });
  }

  const r = await rewriteReelServiceCaption(svc, job.id, { enforceLimit: !isAdmin });
  return r.ok ? NextResponse.json({ caption: r.caption }) : NextResponse.json({ error: r.error }, { status: r.status });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
