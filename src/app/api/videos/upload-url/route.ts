import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { r2SignedPutUrl, r2SignedGetUrl, r2VideoConfigured } from "@/lib/r2";
import { resolveVideoUploadTarget, sanitizeVideoContentType } from "@/lib/videoUploadTarget";
import { isDemoUser } from "@/lib/demo";
import { demoGuard } from "@/lib/demoServer";
import { demoRwListingOwnerRefusal, demoRwUploadRefusal } from "@/lib/demoRwQuota";

export const runtime = "nodejs";

/**
 * POST /api/videos/upload-url
 *   { listingId, filename, contentType }  — listing video (broker/assistant/co-broker/admin)
 *   { galleryId, filename, contentType }  — gallery video (admin only)
 *   { listingId, socialUpload: true, socialCover: true, totalBytes }
 *                                          — a listing reel's cover JPEG (admin
 *                                            only, ≤ 10 MB; type and size signed)
 *
 * → { url, path, playbackUrl }
 *
 * New video goes straight from the uploader's browser to the private Cloudflare
 * bucket. Two reasons this is a signed URL rather than an upload through us:
 * the files are far bigger than a serverless function may handle, and it means
 * Supabase storage stops growing — which is the point of the whole migration.
 *
 * `playbackUrl` is a pre-signed GET for the same key, so the page can show the
 * video immediately after upload without a second round trip. Signing a GET
 * needs no object to exist yet; the signature is over the request, not the file.
 */
export async function POST(req: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  // Read-only demo (layer 3 — src/lib/demo.ts).
  // The filming account (writable demo) may add videos to its OWN listings,
  // within its caps (src/lib/demoRwQuota.ts).
  { const demo = demoGuard(user, { allowWritableDemo: true }); if (demo) return demo; }

  if (!r2VideoConfigured()) {
    return NextResponse.json({ error: "Video storage isn't configured." }, { status: 500 });
  }

  const body = await req.json().catch(() => ({}));
  const contentType = sanitizeVideoContentType(body?.contentType);

  const svc = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  {
    const notOwn = await demoRwListingOwnerRefusal(svc, user, body?.listingId);
    if (notOwn) return notOwn;
    const over = await demoRwUploadRefusal(svc, user, "video", Number(body?.totalBytes) || 0);
    if (over) return over;
  }

  // Who may upload where — the same function the multipart route uses, so the
  // two upload paths can never disagree about access or file layout.
  const target = await resolveVideoUploadTarget(svc, user.id, body, { demo: isDemoUser(user) });
  if (target instanceof NextResponse) return target;
  const path = target.path;

  // A non-video target (a reel's cover JPEG) brings its own type and size cap.
  // The cap is checked here on the declared size and again, on the real
  // object, when the post is created — it isn't signed into the URL, because
  // a signed Content-Length fails as a bare 403 on some browsers.
  let signedType = contentType;
  if (target.contentType) {
    signedType = target.contentType;
    const totalBytes = Number(body?.totalBytes);
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
      return NextResponse.json({ error: "Missing file size" }, { status: 400 });
    }
    if (target.maxBytes && totalBytes > target.maxBytes) {
      return NextResponse.json({ error: "That image is too large to upload." }, { status: 413 });
    }
  }

  const [url, playbackUrl] = await Promise.all([
    r2SignedPutUrl(path, signedType),
    r2SignedGetUrl(path, { expiresIn: 60 * 60 * 6 }),
  ]);

  // contentType is echoed back because the PUT's header must match the one
  // the signature covers EXACTLY. The browser's idea of the file's type can
  // differ from what was signed (some machines report .mp4 files as
  // application/octet-stream), and a mismatch fails as a baffling 403.
  return NextResponse.json({ url, path, playbackUrl, contentType: signedType });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
