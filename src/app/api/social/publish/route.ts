import { NextRequest, NextResponse } from "next/server";
import { metaConfigured } from "@/lib/meta/config";
import { publishSocial } from "@/lib/meta/publishRequest";
import { socialViewer } from "@/lib/meta/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Facebook upload + Instagram processing, inline. 60 s is the Hobby ceiling;
// an Instagram reel still processing at the deadline stays 'posting' and is
// finished by /api/social/posts (the open dialog polls it) or the daily cron.
export const maxDuration = 60;

/**
 * POST /api/social/publish
 *   { jobId, connectionId, platforms: ["facebook","instagram"], caption, scheduledFor? }
 *   { sourceKind: "listing_reel", listingId, videoPath, coverPath?, durationSec, width, height,
 *     connectionId, platforms, caption, scheduledFor? }
 *
 * Posts a finished Reel Service reel — or a listing reel the admin just made
 * in the listing's Reel Maker and uploaded to social-uploads/{listing}/ — to a
 * connected Facebook Page and/or its Instagram account, one social_posts row
 * per platform. Listing reels are admin only (whatever
 * SOCIAL_PUBLISHING_FOR_BROKERS says) and keep their file key in video_path —
 * and, if the admin picked a cover frame, its JPEG's key in cover_path.
 *  - Now: runs inline (Facebook and Instagram in parallel).
 *  - Scheduled (15 min – 29 days out): Facebook holds the reel and publishes
 *    it itself at that exact time; Instagram has no scheduling API, so its
 *    row waits for the daily cron (13:00 UTC) on or after the chosen time.
 * Admin only while SOCIAL_PUBLISHING_FOR_BROKERS is false.
 */
export async function POST(req: NextRequest) {
  const viewer = await socialViewer();
  if (!viewer) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!viewer.allowed) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!metaConfigured()) return NextResponse.json({ error: "Facebook isn't configured on the portal yet." }, { status: 503 });

  const body = await req.json().catch(() => ({}));
  const r = await publishSocial(viewer, body);
  return NextResponse.json(r.body, { status: r.status });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
