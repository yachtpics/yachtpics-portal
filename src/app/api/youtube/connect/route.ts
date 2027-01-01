import { NextRequest, NextResponse } from "next/server";
import { googleClientSecret } from "@/lib/youtube/config";
import { buildYouTubeAuthUrl } from "@/lib/youtube/google";
import { YOUTUBE_STATE_COOKIE, YOUTUBE_STATE_TTL_MS, makeState, newNonce } from "@/lib/youtube/oauthState";
import { youtubeBrokerRedirectUri, youtubeSiteOrigin } from "@/lib/youtube/server";
import { brokerYouTubeGate, otherReviewChannel } from "@/lib/publish/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/youtube/connect — "Connect a YouTube channel" in Profile → Social
 * accounts, for a broker's OWN channel (Publish panel, Dec 1). Modeled on
 * /api/admin/youtube/connect: a CSRF nonce cookie (httpOnly, SameSite=Lax,
 * path /api/youtube) and the browser goes to Google's consent screen.
 *
 * Closed until YouTube is open to brokers (src/lib/publish/release.ts,
 * through brokerYouTubeGate): everyone else is sent
 * back to their Profile with ?youtube_error=<code>. Never the demo accounts, except
 * the Google review account (GOOGLE_REVIEW_ALLOW).
 * The redirect URI https://portal.yachtpics.com/api/youtube/callback must be
 * registered in Google Cloud first.
 */
export async function GET(req: NextRequest) {
  const origin = youtubeSiteOrigin(req);
  const back = new URL("/dashboard/profile", origin);
  back.hash = "social-accounts";
  // Google review account: opted in (GOOGLE_REVIEW_ALLOW, src/lib/demo.ts).
  const gate = await brokerYouTubeGate({ allowReview: ["google"] });
  if (!gate.ok) {
    if (gate.code === "signin") return NextResponse.redirect(new URL("/auth/login", origin));
    if (gate.response) return gate.response;
    back.searchParams.set("youtube_error", gate.code);
    return NextResponse.redirect(back);
  }

  // The Google review account connects one channel at a time (again is fine
  // when the connected one stopped working).
  if (await otherReviewChannel(gate.v)) {
    back.searchParams.set("youtube_error", "one_channel");
    return NextResponse.redirect(back);
  }

  const nonce = newNonce();
  const redirectUri = youtubeBrokerRedirectUri(req);
  const state = makeState({ n: nonce, u: gate.v.userId, r: redirectUri, t: Date.now() }, googleClientSecret() as string);
  const res = NextResponse.redirect(buildYouTubeAuthUrl(redirectUri, state));
  res.cookies.set(YOUTUBE_STATE_COOKIE, nonce, {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: "/api/youtube",
    maxAge: Math.floor(YOUTUBE_STATE_TTL_MS / 1000),
  });
  return res;
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
