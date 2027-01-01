import { NextRequest, NextResponse } from "next/server";
import { isPublishSourceKind } from "@/lib/publish/config";
import { listTargets, publishViewer, resolveSource, sourceClosed } from "@/lib/publish/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/publish/targets?kind=listing_video|reel_service_job|listing_reel&id=…[&wide=1]
 * → { open, targets: PublishTarget[], youtube: { title, description,
 *     listingHasLink, privateUntilAudit, tags, photos: [{ id, url }],
 *     thumbnailPhotoId } | null, canSchedule }
 *
 * "Where to publish" for one video or reel: the channels this viewer may
 * send it to, each { type, connectionId, label, scope, ownerName?,
 * needsReconnect, reason?, connectHref? }. Rows with a reason can't be
 * ticked. wide=1: the listing render is 16:9, so YouTube only. Read only. { open: false } for
 * everyone but admins and, once YouTube is open to them, brokers
 * (src/lib/publish/release.ts); always for the demo. A broker's answer carries
 * `broker: { locked }`: locked = this boat needs a plan to publish.
 * Never returns a token or an upload session URL.
 */
export async function GET(req: NextRequest) {
  // Review accounts: both opted in (META_REVIEW_ALLOW / GOOGLE_REVIEW_ALLOW, src/lib/demo.ts).
  const v = await publishViewer({ allowReview: ["meta", "google"] });
  if (!v) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!v.panel) return NextResponse.json({ open: false, targets: [], youtube: null, canSchedule: false });
  const kind = req.nextUrl.searchParams.get("kind");
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!isPublishSourceKind(kind)) return NextResponse.json({ error: "Unknown source." }, { status: 400 });
  if (sourceClosed(v, kind)) return NextResponse.json({ open: false, targets: [], youtube: null, canSchedule: false });
  const src = await resolveSource(v, { kind, id });
  if ("response" in src) return src.response;
  return NextResponse.json(await listTargets(v, src, { wide: req.nextUrl.searchParams.get("wide") === "1", photos: true }));
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
