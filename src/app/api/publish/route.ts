import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { demoGuard } from "@/lib/demoServer";
import { isChannelType, isPublishSourceKind } from "@/lib/publish/config";
import {
  publish, publishBodyProblem, publishRefusal, publishViewer, resolveSource, sourceStatus,
  type PublishBody, type PublishTargetInput,
} from "@/lib/publish/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Facebook uploads and Instagram processing run inline (as /api/social/publish);
// YouTube only queues its job here.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/publish
 *   { source: { kind, id }, caption,
 *     targets: [{ type: "youtube" | "facebook" | "instagram", connectionId, caption? }],
 *     youtube?: { title?, privacy?, setListingLink?, tags?: string[], thumbnailPhotoId?: uuid | null },
 *     reel?: { videoPath, coverPath?, durationSec, width, height, creditBrokerId? },   // listing_reel
 *     scheduledFor? }                                                                 // Facebook / Instagram only
 * → { results: [{ type, connectionId, ok, error?, note? }], status: PublishStatus[] }
 *
 * Checks everything here, then fans out to the existing machinery:
 * Facebook / Instagram through publishSocial() (the body of
 * /api/social/publish, same checks, same social_posts rows), YouTube as a
 * youtube_uploads row + the youtube_upload job. One failed target never
 * stops another. A second publish of the same thing to the same channel
 * while one is on its way is refused with a plain sentence.
 *
 * Admins; and brokers once YouTube is open to them (src/lib/publish/release.ts):
 * YouTube only, a listing video or the listing film, 402 when the boat needs a
 * plan for it (publishRefusal). Never the read-only demo or the
 * filming account (demoGuard, and publishViewer's `panel`). The exceptions are
 * the review accounts, each with its own delivered sample reel, Post now only:
 * Meta's (Dec 21) to its own Page / Instagram, Google's (Dec 28) to its own
 * YouTube channel.
 */
export async function POST(req: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  // Every demo account is refused except the two review accounts (META_REVIEW_ALLOW /
  // GOOGLE_REVIEW_ALLOW, src/lib/demo.ts), which publishViewer scopes below.
  const blocked = demoGuard(user, { allowReview: ["meta", "google"] });
  if (blocked) return blocked;

  const v = await publishViewer({ allowReview: ["meta", "google"] });
  if (!v) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!v.panel) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let raw: any;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const kind = raw?.source?.kind;
  const id = String(raw?.source?.id ?? "");
  if (!isPublishSourceKind(kind)) return NextResponse.json({ error: "Unknown source." }, { status: 400 });
  const targets: PublishTargetInput[] = [];
  const list = Array.isArray(raw?.targets) ? raw.targets : [];
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (!isChannelType(t?.type) || typeof t?.connectionId !== "string" || !UUID.test(t.connectionId)) {
      return NextResponse.json({ error: "Pick where to publish." }, { status: 400 });
    }
    if (targets.some((x) => x.type === t.type && x.connectionId === t.connectionId)) continue;
    targets.push({ type: t.type, connectionId: t.connectionId, caption: typeof t.caption === "string" ? t.caption : undefined });
  }
  const body: PublishBody = {
    source: { kind, id },
    caption: typeof raw?.caption === "string" ? raw.caption : "",
    targets,
    youtube: raw?.youtube && typeof raw.youtube === "object"
      ? {
          title: typeof raw.youtube.title === "string" ? raw.youtube.title : undefined,
          privacy: typeof raw.youtube.privacy === "string" ? raw.youtube.privacy : undefined,
          setListingLink: raw.youtube.setListingLink === true,
          tags: raw.youtube.tags,
          thumbnailPhotoId: typeof raw.youtube.thumbnailPhotoId === "string" ? raw.youtube.thumbnailPhotoId : null,
        }
      : undefined,
    reel: raw?.reel && typeof raw.reel === "object"
      ? {
          videoPath: typeof raw.reel.videoPath === "string" ? raw.reel.videoPath : undefined,
          coverPath: typeof raw.reel.coverPath === "string" ? raw.reel.coverPath : undefined,
          durationSec: Number(raw.reel.durationSec),
          width: Number(raw.reel.width),
          height: Number(raw.reel.height),
          creditBrokerId: typeof raw.reel.creditBrokerId === "string" ? raw.reel.creditBrokerId : null,
        }
      : undefined,
    scheduledFor: typeof raw?.scheduledFor === "string" && raw.scheduledFor ? raw.scheduledFor : null,
  };
  const problem = publishBodyProblem(body);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const src = await resolveSource(v, body.source);
  if ("response" in src) return src.response;

  const refused = await publishRefusal(v, src, { wide: Number(body.reel?.width) > Number(body.reel?.height) });
  if (refused) return refused;

  const results = await publish(req, v, src, body);
  const status = await sourceStatus(v, src);
  return NextResponse.json({ results, status });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
