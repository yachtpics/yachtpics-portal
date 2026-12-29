import { NextRequest, NextResponse } from "next/server";
import { YOUTUBE_SCOPES, googleClientSecret } from "@/lib/youtube/config";
import { sealYouTubeToken } from "@/lib/youtube/crypto";
import { exchangeCode, myChannel } from "@/lib/youtube/google";
import { YOUTUBE_STATE_COOKIE, verifyState } from "@/lib/youtube/oauthState";
import { isMissingYouTubeSchema, youtubeSiteOrigin } from "@/lib/youtube/server";
import { brokerYouTubeGate, otherReviewChannel } from "@/lib/publish/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/youtube/callback — Google sends a broker back here after
 * Connect a YouTube channel (Publish panel, Dec 1). Modeled on
 * /api/admin/youtube/callback: the signed state must match the nonce cookie
 * and the signed-in broker; the code is swapped for tokens; YouTube says
 * which channel this is; the channel is saved with owner_id = this broker
 * (connecting the same channel again updates that broker's row only). Tokens
 * are sealed (src/lib/youtube/crypto.ts) and never leave the server. Back to
 * /dashboard/profile?youtube=connected, or ?youtube_error=<code>
 * (src/lib/youtube/messages.ts).
 */
export async function GET(req: NextRequest) {
  const origin = youtubeSiteOrigin(req);
  const back = new URL("/dashboard/profile", origin);
  back.hash = "social-accounts";
  const done = (code: string | null) => {
    if (code) back.searchParams.set("youtube_error", code);
    else back.searchParams.set("youtube", "connected");
    const res = NextResponse.redirect(back);
    res.cookies.set(YOUTUBE_STATE_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/api/youtube", maxAge: 0 });
    return res;
  };

  // Google review account: opted in (GOOGLE_REVIEW_ALLOW, src/lib/demo.ts).
  const gate = await brokerYouTubeGate({ allowReview: ["google"] });
  if (!gate.ok) {
    if (gate.code === "signin") return NextResponse.redirect(new URL("/auth/login", origin));
    if (gate.response) return gate.response;
    return done(gate.code);
  }
  const v = gate.v;

  const q = req.nextUrl.searchParams;
  const check = verifyState(q.get("state"), req.cookies.get(YOUTUBE_STATE_COOKIE)?.value, v.userId, googleClientSecret() as string);
  if (!check.ok) return done("state");
  if (q.get("error")) return done("denied");
  const code = q.get("code");
  if (!code) return done("denied");

  const tokens = await exchangeCode(code, check.payload.r);
  const t = tokens.json;
  if (tokens.status !== 200 || !t?.access_token) return done("exchange");
  const granted = (t.scope ?? "").split(/\s+/);
  if (t.scope && granted.indexOf(YOUTUBE_SCOPES[0]) < 0) return done("scope");

  const ch = await myChannel(t.access_token);
  if (!ch.channel) return done(ch.status === 200 ? "no_channel" : "channel_read");

  // The Google review account keeps one channel. The new sign-in is dropped, not
  // revoked: revoking would also end the connected channel's permission when both
  // belong to the same Google account.
  if (await otherReviewChannel(v, ch.channel.id)) return done("one_channel");

  const svc = v.svc;
  const { data: existing, error: readErr } = await svc
    .from("youtube_channels")
    .select("id, needs_reconnect")
    .eq("channel_id", ch.channel.id)
    .eq("owner_id", v.userId)
    .is("brokerage_id", null)
    .maybeSingle();
  if (readErr) return done(isMissingYouTubeSchema(readErr) ? "migration" : "save");
  if (!t.refresh_token && (!existing || existing.needs_reconnect)) return done("no_refresh");

  const now = new Date().toISOString();
  const fields: Record<string, unknown> = {
    channel_id: ch.channel.id,
    title: ch.channel.title,
    handle: ch.channel.handle,
    thumbnail_url: ch.channel.thumbnail,
    access_token_enc: sealYouTubeToken(t.access_token),
    access_token_expires_at: new Date(Date.now() + Math.max(60, Number(t.expires_in) || 3600) * 1000).toISOString(),
    needs_reconnect: false,
    owner_id: v.userId,
    brokerage_id: null,
    connected_by: v.userId,
    updated_at: now,
  };
  if (t.refresh_token) fields.refresh_token_enc = sealYouTubeToken(t.refresh_token);

  const write = existing
    ? svc.from("youtube_channels").update(fields).eq("id", existing.id)
    : svc.from("youtube_channels").insert(fields);
  const { error } = await write;
  if (error) return done(isMissingYouTubeSchema(error) ? "migration" : "save");
  return done(null);
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
