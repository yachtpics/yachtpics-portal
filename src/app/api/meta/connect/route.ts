import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { metaConfigured } from "@/lib/meta/config";
import { STATE_COOKIE, buildAuthUrl, canTestWithout, requestOrigin } from "@/lib/meta/oauth";
import { socialViewer } from "@/lib/meta/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/meta/connect — start "Connect Facebook & Instagram".
 * Sets a CSRF state cookie and sends the browser to Facebook's login dialog.
 */
export async function GET(req: NextRequest) {
  const origin = requestOrigin(req);
  // Meta review account: opted in (META_REVIEW_ALLOW, src/lib/demo.ts).
  const viewer = await socialViewer({ allowReview: ["meta"] });
  if (!viewer) return NextResponse.redirect(new URL("/auth/login", origin));
  const back = new URL("/dashboard/profile", origin);
  if (!viewer.allowed) {
    back.searchParams.set("social", "error");
    back.searchParams.set("reason", "Social publishing isn't available on your account yet.");
    return NextResponse.redirect(back);
  }
  if (!metaConfigured()) {
    back.searchParams.set("social", "error");
    back.searchParams.set("reason", "Facebook isn't configured on the portal yet.");
    return NextResponse.redirect(back);
  }

  // Admin-only test before App Review: connect once without a permission to
  // see whether Pages still list (?without=business_management). Nobody else
  // can ask for fewer permissions, and the normal Connect button never does.
  const without = viewer.isAdmin ? (req.nextUrl.searchParams.get("without") ?? "").split(",").map((p) => p.trim()).filter(Boolean) : [];
  if (without.length > 0 && !canTestWithout()) {
    back.searchParams.set("social", "error");
    back.searchParams.set("reason", "This test can't run here: a Login for Business configuration decides the permissions.");
    return NextResponse.redirect(back);
  }

  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(buildAuthUrl(origin, state, without));
  res.cookies.set(STATE_COOKIE, `${state}.${viewer.userId}`, {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: "/api/meta",
    maxAge: 10 * 60,
  });
  return res;
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
