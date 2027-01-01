import { NextRequest, NextResponse } from "next/server";
import { isPublishSourceKind } from "@/lib/publish/config";
import { publishViewer, resolveSource, sourceClosed, sourceStatus } from "@/lib/publish/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// An Instagram reel still processing is nudged on (a few seconds) while polled.
export const maxDuration = 30;

/**
 * GET /api/publish/status?kind=…&id=…
 * → { status: PublishStatus[] } — each channel's newest outcome for this
 * video or reel, across Facebook / Instagram posts and YouTube uploads:
 * { type, connectionId, label, state: queued | posting | processing | posted
 *   | failed | needs_reconnect, detail, link, at, pct?, scheduledFor?, connectHref? }.
 * Polled by the Publish panel while anything is in progress. Never returns a
 * token or an upload session URL.
 */
export async function GET(req: NextRequest) {
  // Review accounts: both opted in (META_REVIEW_ALLOW / GOOGLE_REVIEW_ALLOW, src/lib/demo.ts).
  const v = await publishViewer({ allowReview: ["meta", "google"] });
  if (!v) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!v.panel) return NextResponse.json({ status: [] });
  const kind = req.nextUrl.searchParams.get("kind");
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!isPublishSourceKind(kind)) return NextResponse.json({ error: "Unknown source." }, { status: 400 });
  if (sourceClosed(v, kind)) return NextResponse.json({ status: [] });
  const src = await resolveSource(v, { kind, id });
  if ("response" in src) return src.response;
  return NextResponse.json({ status: await sourceStatus(v, src, { advance: true }) });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
