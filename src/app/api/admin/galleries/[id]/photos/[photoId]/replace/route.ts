import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";
import { logMediaDeletion } from "@/lib/mediaDeletionLog";
import { removeDerivatives } from "@/lib/photoDerivatives";
import { deleteOriginals, headR2Original, noteR2PhotoExists, signOriginalUrl } from "@/lib/photoStore";

export const runtime = "nodejs";

const BUCKET = "listing-photos";

/**
 * POST /api/admin/galleries/[id]/photos/[photoId]/replace  { newPath, filename, backend }
 *   → { photo: { id, storage_path, filename, thumbUrl: null, originalUrl } }
 *
 * The gallery twin of /api/listings/[id]/photos/[photoId]/replace (Dec 2026):
 * swap the file behind a gallery photo without losing anything about it. The
 * browser has already uploaded the new file to a NEW path (useGalleryPhotos in
 * src/components/listing-photos/); this repoints the row, then removes the old
 * file and its stored copies (600 / 2000 px `_d/`, and the R2 Web / Social
 * files). The row keeps its id, so its place in the order and its
 * show / hide setting stay.
 *
 * Admin only (requireAdmin, first). The new path is checked, not trusted: it
 * must be `galleries/{this gallery}/{file}`, exist in storage, and not already
 * belong to another photo. The photo must be on THIS gallery; the old path
 * deleted is the one on the row, never one from the caller.
 *
 * The 600 / 2000 px copies of the new file are made by the gallery
 * derivatives route the page calls right after (derivatives_at is cleared).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string; photoId: string } }
) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const { admin: svc, userId } = auth;

    const galleryId = params.id;
    const photoId = params.photoId;
    const body = await req.json().catch(() => ({}));
    const newPath = typeof body?.newPath === "string" ? body.newPath : "";
    const filename = typeof body?.filename === "string" ? body.filename.slice(0, 255) : null;
    // Where the browser put the new file (src/lib/photoStoreClient.ts uploadOriginal).
    const newBackend: "supabase" | "r2" = body?.backend === "r2" ? "r2" : "supabase";
    if (!galleryId || !photoId || !newPath) {
      return NextResponse.json({ error: "Missing gallery, photo or file." }, { status: 400 });
    }

    const { data: photo } = await svc
      .from("photos")
      .select("id, gallery_id, storage_path, storage_backend, filename")
      .eq("id", photoId)
      .maybeSingle();
    if (!photo || photo.gallery_id !== galleryId) {
      return NextResponse.json({ error: "Photo not found in this gallery." }, { status: 404 });
    }

    // galleries/{galleryId}/{file} — exactly where a gallery upload goes.
    const parts = newPath.split("/");
    if (
      parts.length !== 3 ||
      parts.some((s: string) => !s || s === "." || s === ".." || s.includes("\\")) ||
      parts[0] !== "galleries" ||
      parts[1] !== galleryId ||
      newPath === photo.storage_path
    ) {
      return NextResponse.json({ error: "That upload isn't in this gallery's folder." }, { status: 400 });
    }

    let newBytes: number | null = null;
    if (newBackend === "r2") {
      const head = await headR2Original(newPath);
      if (!head || head.size <= 0) {
        return NextResponse.json({ error: "The new file didn't reach storage — try again." }, { status: 400 });
      }
      newBytes = head.size;
      noteR2PhotoExists();
    } else {
      const { data: listed, error: listError } = await svc.storage
        .from(BUCKET)
        .list(`${parts[0]}/${parts[1]}`, { search: parts[2], limit: 10 });
      if (listError || !(listed ?? []).some((o) => o.name === parts[2])) {
        return NextResponse.json({ error: "The new file didn't reach storage — try again." }, { status: 400 });
      }
    }

    const { data: clash } = await svc
      .from("photos")
      .select("id")
      .eq("storage_path", newPath)
      .limit(1);
    if ((clash ?? []).length > 0) {
      return NextResponse.json({ error: "That file already belongs to another photo." }, { status: 409 });
    }

    const oldPath = photo.storage_path as string;
    const { data: updated, error: updateError } = await svc
      .from("photos")
      // Same fields the listing replace resets: the stored copies, download
      // sizes and R2 bookkeeping all belonged to the old file.
      .update({
        storage_path: newPath,
        filename: filename ?? photo.filename,
        derivatives_at: null,
        storage_backend: newBackend,
        original_bytes: newBytes,
        r2_verified_at: null,
        r2_copy_error: null,
        supabase_removed_at: null,
        download_sizes: null,
        thumb_at: null,
      })
      .eq("id", photoId)
      .eq("gallery_id", galleryId)
      .select("id, storage_path, filename")
      .single();
    if (updateError || !updated) {
      return NextResponse.json({ error: updateError?.message ?? "Couldn't update the photo." }, { status: 500 });
    }

    // Old file goes only once the row no longer points at it, and only if no
    // other row still does. Best effort: a leftover file is harmless, a row
    // pointing at nothing is not.
    if (oldPath) {
      await removeDerivatives(svc, [{ id: photoId, storage_path: oldPath }]);
      const { data: stillUsed } = await svc.from("photos").select("id").eq("storage_path", oldPath).limit(1);
      if (!(stillUsed ?? []).length) {
        await deleteOriginals(svc, [oldPath]);
      }
    }

    const originalUrl = await signOriginalUrl(svc, newPath, 3600);

    // The old file left storage, so it goes in the deletion log like any
    // other photo removal — marked as a replacement.
    const { data: g } = await svc.from("galleries").select("title").eq("id", galleryId).maybeSingle();
    await logMediaDeletion(svc, {
      mediaType: "photo",
      actorId: userId,
      listingId: null,
      galleryId,
      contextName: (g?.title as string | null) ?? null,
      brokerName: null,
      photoCount: 1,
      filename: (photo.filename as string | null) ?? null,
      storagePath: oldPath,
      storageHost: (photo as { storage_backend?: string | null }).storage_backend === "r2" ? "r2" : "supabase",
      extra: { replaced: true, replaced_with: filename ?? newPath, photo_id: photoId },
    });

    return NextResponse.json({
      photo: {
        id: updated.id,
        storage_path: updated.storage_path,
        filename: updated.filename,
        thumbUrl: null,
        originalUrl,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
