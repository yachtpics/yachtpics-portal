import { NextRequest, NextResponse } from "next/server";
import { youtubeConfigured } from "@/lib/youtube/config";
import { openYouTubeToken } from "@/lib/youtube/crypto";
import { revokeToken } from "@/lib/youtube/google";
import { brokerYouTubeGate } from "@/lib/publish/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/youtube/channels → { open, reason?, channels: [{ id, title, handle,
 * thumbnailUrl, needsReconnect, scope: "mine" | "office" }] }
 * A broker's own YouTube channels and their office's (Publish panel, Dec 1).
 * { open: false, reason } until YouTube is open to brokers
 * (src/lib/publish/release.ts), Google and migration
 * 20261201 are all in place; admins get reason "admin" (they use Admin →
 * YouTube). `oneAtATime` is set for the Google review account, which connects
 * a single channel. Never a token.
 */
export async function GET() {
  // Google review account: opted in (GOOGLE_REVIEW_ALLOW, src/lib/demo.ts) — its own channel only.
  const gate = await brokerYouTubeGate({ allowReview: ["google"] });
  if (!gate.ok) {
    if (gate.code === "signin") return NextResponse.json({ error: gate.error }, { status: 401 });
    return NextResponse.json({ open: false, reason: gate.code, channels: [] });
  }
  const v = gate.v;
  const filters = [`owner_id.eq.${v.userId}`];
  if (v.brokerageId) filters.push(`brokerage_id.eq.${v.brokerageId}`);
  const { data, error } = await v.svc
    .from("youtube_channels")
    .select("id, title, handle, thumbnail_url, needs_reconnect, owner_id, created_at")
    .or(filters.join(","))
    .order("created_at", { ascending: true });
  if (error) return NextResponse.json({ open: true, channels: [], error: error.message });
  const channels = ((data ?? []) as { id: string; title: string | null; handle: string | null; thumbnail_url: string | null; needs_reconnect: boolean; owner_id: string | null }[])
    .map((c) => ({ id: c.id, title: c.title, handle: c.handle, thumbnailUrl: c.thumbnail_url, needsReconnect: !!c.needs_reconnect, scope: c.owner_id === v.userId ? "mine" : "office" }));
  return NextResponse.json({ open: true, channels, oneAtATime: v.review ? true : undefined });
}

/**
 * DELETE /api/youtube/channels?id=… — disconnect one of the broker's OWN
 * channels (never an office channel). Asks Google to forget the permission
 * (best effort), then deletes the row; upload history stays (channel_id
 * becomes null). demoGuard via brokerYouTubeGate.
 */
export async function DELETE(req: NextRequest) {
  // Google review account: opted in (GOOGLE_REVIEW_ALLOW, src/lib/demo.ts) — its own channel only.
  const gate = await brokerYouTubeGate({ allowReview: ["google"] });
  if (!gate.ok) return gate.response ?? NextResponse.json({ error: gate.error }, { status: gate.status });
  const v = gate.v;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ error: "Unknown channel." }, { status: 400 });
  const { data, error } = await v.svc
    .from("youtube_channels")
    .select("id, refresh_token_enc, access_token_enc")
    .eq("id", id)
    .eq("owner_id", v.userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Channel not found." }, { status: 404 });
  let revoked = false;
  if (youtubeConfigured()) {
    const token = openYouTubeToken(data.refresh_token_enc as string) ?? openYouTubeToken(data.access_token_enc as string | null);
    if (token) revoked = await revokeToken(token);
  }
  const { error: delErr } = await v.svc.from("youtube_channels").delete().eq("id", id).eq("owner_id", v.userId);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
  return NextResponse.json({ ok: true, revoked });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
