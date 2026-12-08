"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DragEndEvent } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { expandPickedFiles } from "@/lib/pickedImages";
import { runPool, photoUploadConcurrency } from "@/lib/uploadListingPhoto";
import { discardUploadedOriginal, uploadOriginal } from "@/lib/photoStoreClient";
import type { ListingPhoto, OnPhotoMessage, ReplaceStage } from "./types";
import type { PhotoActions } from "./usePhotoActions";

/**
 * The admin gallery page's photos (`/admin/galleries/[id]`, Dec 2026) — the
 * gallery adapter for the shared listing photo tools.
 *
 * The UI pieces in this folder (PhotoGrid, PhotoToolbar, DeletePhotosDialogs,
 * PhotoLightbox, the upload notices, the download controls) are used exactly
 * as the admin listing page uses them. Only the DATA side differs, because a
 * gallery isn't a listing: these two hooks return the same shapes the UI
 * consumes (`PhotoActions`), implemented for `photos.gallery_id`, and never
 * call a listing route or write to `listings`. The listing hooks
 * (useListingPhotos / usePhotoActions) are not used or changed for galleries.
 *
 * Not for galleries (see GALLERY_PHOTO_CAPABILITIES): boat areas, the cover
 * photo, AI labels, Sort to standard order — their PhotoActions entries are
 * inert and the page doesn't show their controls.
 *
 * Storage is as gallery uploads always were: `galleries/{galleryId}/{uuid}.{ext}`
 * in the photos store (R2 or Supabase — the upload-target switch), a photos
 * row with gallery_id, display_order appended. Thumbnails (600 / 2000 px) are
 * made in the background by /api/admin/galleries/[id]/photos/derivatives.
 */

/** Gallery photo rows as the server page hands them over. `url` = the
 *  full-screen copy (stored 2000 px, or the original when there's none yet). */
export function useGalleryPhotos(opts: {
  galleryId: string;
  initialPhotos: ListingPhoto[];
  /** Grid tiles: stored 600 px copies, by photo id. */
  initialThumbs: Record<string, string>;
  /** Photos still without stored copies when the page rendered. */
  pendingThumbs: number;
}) {
  const { galleryId } = opts;
  const [photos, setPhotos] = useState<ListingPhoto[]>(opts.initialPhotos);
  const [thumbs, setThumbs] = useState<Record<string, string>>(opts.initialThumbs);
  // Background thumbnail making — null when idle.
  const [thumbsLeft, setThumbsLeft] = useState<number | null>(null);
  const thumbsRunning = useRef(false);
  const thumbsAgain = useRef(false);
  const mounted = useRef(true);
  // Local previews of files uploaded / swapped in this visit (no download of
  // what was just sent up). Released on delete, replace and unmount.
  const blobUrls = useRef(new Set<string>());

  function preview(file: File): string {
    const u = URL.createObjectURL(file);
    blobUrls.current.add(u);
    return u;
  }
  function releasePreview(url: string | null | undefined) {
    if (url && url.startsWith("blob:") && blobUrls.current.has(url)) {
      URL.revokeObjectURL(url);
      blobUrls.current.delete(url);
    }
  }

  /**
   * Make the 600/2000px WebP copies for this gallery's photos that have none:
   * POST the derivatives route until nothing is left, putting each finished
   * 600px tile in `thumbs`. Non-blocking; anything left over is picked up by
   * the daily job. (Moved here unchanged from GalleryDetail.)
   */
  const makeThumbs = useCallback(async () => {
    if (thumbsRunning.current) {
      thumbsAgain.current = true;
      return;
    }
    thumbsRunning.current = true;
    try {
      do {
        thumbsAgain.current = false;
        let stalled = 0;
        for (let i = 0; i < 40 && mounted.current; i++) {
          let res: Response;
          try {
            res = await fetch(`/api/admin/galleries/${galleryId}/photos/derivatives`, { method: "POST" });
          } catch {
            break;
          }
          if (!res.ok) break;
          const r = (await res.json().catch(() => null)) as
            | { done: number; unavailable: number; remaining: number; thumbs?: Record<string, string> }
            | null;
          if (!r || !mounted.current) break;
          const made = r.thumbs ?? {};
          if (Object.keys(made).length > 0) setThumbs((prev) => ({ ...prev, ...made }));
          setThumbsLeft(r.remaining > 0 ? r.remaining : null);
          if (r.remaining === 0) break;
          // Same photos failing every call — leave them to the daily job.
          stalled = r.done + r.unavailable === 0 ? stalled + 1 : 0;
          if (stalled >= 2) break;
        }
      } while (thumbsAgain.current && mounted.current);
    } finally {
      thumbsRunning.current = false;
      if (mounted.current) setThumbsLeft(null);
    }
  }, [galleryId]);

  useEffect(() => {
    mounted.current = true;
    const urls = blobUrls.current;
    if (opts.pendingThumbs > 0) makeThumbs();
    return () => {
      mounted.current = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
    // Once per mount — later uploads and replaces call makeThumbs themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Fresh signed originals for "Save originals" (storage_path → url), through
   * the gallery's own admin route by photo id — the browser never names a
   * path, and gallery files are only reachable through server-signed links.
   */
  async function signOriginals(targets: ListingPhoto[], _ttl: number): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const pathById = new Map(targets.map((t) => [t.id, t.storage_path] as [string, string]));
    const ids = targets.map((t) => t.id);
    for (let i = 0; i < ids.length; i += 500) {
      try {
        const res = await fetch(`/api/admin/galleries/${galleryId}/photos/download-urls`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ photoIds: ids.slice(i, i + 500), size: "full" }),
        });
        if (!res.ok) continue;
        const d = (await res.json().catch(() => null)) as { urls?: Record<string, string> } | null;
        Object.entries(d?.urls ?? {}).forEach(([id, u]) => {
          const p = pathById.get(id);
          if (p && u) out.set(p, u);
        });
      } catch {
        /* unsigned — counted as a failed photo by the caller */
      }
    }
    return out;
  }

  return {
    photos, setPhotos,
    thumbs, setThumbs,
    thumbsLeft, makeThumbs,
    preview, releasePreview,
    signOriginals,
    /** Where the sized downloads are signed (useSizedDownloads `downloadUrlsPath`). */
    downloadUrlsPath: `/api/admin/galleries/${galleryId}/photos/download-urls`,
  };
}

export type GalleryPhotosState = ReturnType<typeof useGalleryPhotos>;

/**
 * Everything the owner can do to a gallery's photos, in the shape the shared
 * UI consumes (`PhotoActions`): select one / many / all, upload (4 at a time,
 * Retry for failures), replace, delete (one / selected / all), drag reorder
 * and show / hide. Boat areas, cover, AI labels and Sort to standard order
 * are inert here (no controls are shown for them).
 */
export function useGalleryPhotoActions(opts: {
  supabase: SupabaseClient;
  galleryId: string;
  state: GalleryPhotosState;
  onMessage: OnPhotoMessage;
}): PhotoActions {
  const { supabase, galleryId, state, onMessage } = opts;
  const { photos, setPhotos, setThumbs, makeThumbs, preview, releasePreview } = state;

  // ── Select mode (as the admin listing page: Select all = every photo) ───
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  function toggleSelect(photoId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId); else next.add(photoId);
      return next;
    });
  }
  function selectAll() {
    setSelectedIds(new Set(photos.map((p) => p.id)));
  }
  function clearSelection() {
    setSelectedIds(new Set());
    setSelectMode(false);
  }

  // ── Not for galleries — inert, never shown ──────────────────────────────
  const [bulkCategory, setBulkCategory] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [pendingCategory, setPendingCategory] = useState("Other");
  const [replaceFailed] = useState<Record<string, string>>({});
  const notForGalleries = async () => {};

  // ── Upload ───────────────────────────────────────────────────────────────
  const fileInputRef = useRef<HTMLInputElement>(null);
  const anyFileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFailed, setUploadFailed] = useState<{ files: File[]; ok: number; override: string | null } | null>(null);

  // Leaving mid-batch abandons the rest of the uploads — warn first.
  useEffect(() => {
    if (!uploading) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploading]);

  function handleFiles(files: FileList | File[] | null) {
    if (!files || uploadingRef.current) return;
    void expandPickedFiles(files).then((all) => { if (all.length > 0) void doUpload(all, null); });
  }

  /** One file: storage (R2 or Supabase — the server's switch), then its row. */
  async function uploadOne(file: File, displayOrder: number, uploadedBy: string | null): Promise<ListingPhoto> {
    const ext = file.name.split(".").pop() || "jpg";
    const path = `galleries/${galleryId}/${crypto.randomUUID()}.${ext}`;
    const up = await uploadOriginal({ supabase, path, file, scope: { galleryId } });
    if (!up.ok) throw new Error(up.error);
    const { data: row, error } = await supabase
      .from("photos")
      .insert({
        gallery_id: galleryId, storage_path: path, filename: file.name, display_order: displayOrder,
        is_visible: true, uploaded_by: uploadedBy, storage_backend: up.backend, original_bytes: up.bytes,
      })
      .select("id, storage_path, filename, display_order, is_visible, derivatives_at, storage_backend")
      .single();
    if (error || !row) {
      // No orphan file left behind with nothing pointing at it.
      await discardUploadedOriginal(supabase, path, up.backend, { galleryId });
      throw new Error(error?.message ?? "Couldn't save the photo record.");
    }
    const r = row as Omit<ListingPhoto, "category" | "url">;
    // Local preview until its 600px copy exists (and the full-screen view).
    return { ...r, category: null, url: preview(file) };
  }

  async function doUpload(fileArr: File[], _overrideCategory: string | null) {
    if (uploadingRef.current || fileArr.length === 0) return;
    uploadingRef.current = true; // a second click can't start a second batch
    // Stamped with which admin uploaded — "who put these here?" has a name.
    const { data: { user } } = await supabase.auth.getUser();

    setUploading(true);
    setUploadProgress(0);
    setUploadFailed(null);

    // Appended after the current last photo. Order fixed up front from the
    // files' own order, so four at a time can't shuffle it.
    const baseOrder = photos.reduce((m, p) => Math.max(m, (p.display_order ?? -1) + 1), photos.length);
    const results: (ListingPhoto | null)[] = fileArr.map(() => null);
    const failedIdx: number[] = [];
    let done = 0;
    try {
      await runPool(fileArr, photoUploadConcurrency(fileArr), async (file, i) => {
        try {
          const photo = await uploadOne(file, baseOrder + i, user?.id ?? null);
          results[i] = photo;
          setPhotos((prev) => [...prev, photo]);
        } catch {
          failedIdx.push(i);
        }
        done++;
        setUploadProgress(Math.round((done / fileArr.length) * 100));
      });
    } finally {
      uploadingRef.current = false;
    }

    // New photos appeared in finishing order; put them back in file order.
    const added = results.filter((x): x is ListingPhoto => x !== null);
    const addedIds = new Set(added.map((x) => x.id));
    setPhotos((prev) => [...prev.filter((x) => !addedIds.has(x.id)), ...added]);

    setUploading(false);
    if (added.length > 0) void makeThumbs();
    if (failedIdx.length === 0) {
      onMessage({ kind: "success", text: `${added.length} photo${added.length !== 1 ? "s" : ""} uploaded.`, ms: 3000 });
    } else {
      failedIdx.sort((a, b) => a - b);
      setUploadFailed({ files: failedIdx.map((i) => fileArr[i]), ok: added.length, override: null });
    }
  }

  function retryFailedUploads() {
    if (!uploadFailed) return;
    void doUpload(uploadFailed.files, null);
  }

  // ── Show / hide ──────────────────────────────────────────────────────────
  async function toggleVisibility(photoId: string, current: boolean) {
    const { error } = await supabase
      .from("photos")
      .update({ is_visible: !current })
      .eq("id", photoId)
      .eq("gallery_id", galleryId);
    if (error) {
      onMessage({ kind: "error", text: `Couldn't ${current ? "hide" : "show"} that photo: ${error.message}`, ms: 5000 });
      return;
    }
    setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, is_visible: !current } : p)));
  }

  // ── Order ────────────────────────────────────────────────────────────────
  // Drop: write display_order for every photo whose place changed (the
  // gallery's own rows only).
  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = photos.findIndex((p) => p.id === active.id);
    const newIndex = photos.findIndex((p) => p.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const moved = arrayMove(photos, oldIndex, newIndex);
    const changed = moved.filter((p, i) => p.display_order !== i);
    const next = moved.map((p, i) => ({ ...p, display_order: i }));
    setPhotos(next);
    const results = await Promise.all(
      changed.map((p) =>
        supabase.from("photos").update({ display_order: next.findIndex((x) => x.id === p.id) }).eq("id", p.id).eq("gallery_id", galleryId)
      )
    );
    if (results.some((r) => r.error)) {
      onMessage({ kind: "error", text: "Couldn’t save the new order — refresh and try again.", ms: 4000 });
    }
  }

  // ── Delete ───────────────────────────────────────────────────────────────
  // Through /api/photos/delete like every photo removal (admin-only for
  // gallery photos): the server deletes the recorded file and its stored
  // copies and writes the deletion log. Large deletes go in batches so a big
  // gallery can't time out; each batch leaves the screen once the server
  // confirms, so a failure part-way shows exactly what is still there.
  const DELETE_BATCH = 100;
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  async function deleteViaApi(ids: string[]): Promise<string | null> {
    try {
      const res = await fetch("/api/photos/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: ids }),
      });
      if (res.ok) return null;
      const data = await res.json().catch(() => ({}));
      return data.error ?? `Server returned ${res.status}`;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  function dropFromScreen(gone: ListingPhoto[]) {
    const ids = new Set(gone.map((p) => p.id));
    gone.forEach((p) => releasePreview(p.url));
    setPhotos((prev) => prev.filter((p) => !ids.has(p.id)));
    setThumbs((prev) => {
      const next = { ...prev };
      ids.forEach((id) => { delete next[id]; });
      return next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  }

  /** Delete `targets` in batches; returns the error that stopped it, if any. */
  async function deleteInBatches(targets: ListingPhoto[]): Promise<{ deleted: number; error: string | null }> {
    let deleted = 0;
    for (let i = 0; i < targets.length; i += DELETE_BATCH) {
      const batch = targets.slice(i, i + DELETE_BATCH);
      const err = await deleteViaApi(batch.map((p) => p.id));
      if (err) return { deleted, error: err };
      dropFromScreen(batch);
      deleted += batch.length;
    }
    return { deleted, error: null };
  }

  async function deletePhoto(photoId: string, _storagePath: string) {
    const target = photos.find((p) => p.id === photoId);
    setDeletingIds((prev) => new Set(Array.from(prev).concat(photoId)));
    const err = await deleteViaApi([photoId]);
    if (err) onMessage({ kind: "error", text: `Couldn't delete that photo: ${err}`, ms: 6000 });
    else if (target) dropFromScreen([target]);
    setDeletingIds((prev) => { const next = new Set(prev); next.delete(photoId); return next; });
  }

  async function deleteSelected() {
    if (selectedIds.size === 0) return;
    setDeleting(true);
    const toDelete = photos.filter((p) => selectedIds.has(p.id));
    const { deleted, error } = await deleteInBatches(toDelete);
    setDeleting(false);
    if (error) {
      // What's left stays selected, so pressing Delete again finishes it.
      onMessage({
        kind: "error",
        text: deleted
          ? `Deleted ${deleted} of ${toDelete.length} photos, then stopped: ${error}. The rest are still selected — press Delete again.`
          : `Couldn't delete the selected photos: ${error}. Nothing was removed.`,
        ms: 10000,
      });
      return;
    }
    setSelectedIds(new Set());
    setSelectMode(false);
    onMessage({ kind: "success", text: `${toDelete.length} photo${toDelete.length !== 1 ? "s" : ""} deleted.`, ms: 3000 });
  }

  async function deleteAll() {
    setDeleting(true);
    setConfirmDeleteAll(false);
    const all = photos.slice();
    const { deleted, error } = await deleteInBatches(all);
    setDeleting(false);
    if (error) {
      onMessage({
        kind: "error",
        text: deleted
          ? `Deleted ${deleted} of ${all.length} photos, then stopped: ${error}. Press Delete All again for the rest.`
          : `Couldn't delete the photos: ${error}. Nothing was removed.`,
        ms: 10000,
      });
      return;
    }
    setSelectedIds(new Set());
    setSelectMode(false);
    onMessage({ kind: "success", text: "All photos deleted.", ms: 3000 });
  }

  // ── Replace ──────────────────────────────────────────────────────────────
  // Same behavior as the listing pages: the new file goes to a NEW path, the
  // server repoints the row (same id, place and show / hide) and removes the
  // old file and its stored copies; new thumbnails are made right after.
  const [replacing, setReplacing] = useState<Record<string, ReplaceStage>>({});
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<string | null>(null);

  function startReplace(photoId: string) {
    if (replacing[photoId]) return;
    replaceTargetRef.current = photoId;
    if (replaceInputRef.current) {
      replaceInputRef.current.value = "";
      replaceInputRef.current.click();
    }
  }

  function onReplaceFilePicked(file: File | undefined) {
    const target = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (file && target) void replacePhoto(target, file);
  }

  async function replacePhoto(photoId: string, file: File) {
    const fail = (error: string) => onMessage({ kind: "error", text: `Couldn't replace that photo: ${error}`, ms: 8000 });
    if (!file.type.startsWith("image/")) { fail("That file isn't a photo."); return; }
    setReplacing((prev) => ({ ...prev, [photoId]: "uploading" }));
    onMessage({ kind: "success", text: "Replacing photo — uploading the new file…", ms: 0 });
    const done = () => setReplacing((prev) => { const next = { ...prev }; delete next[photoId]; return next; });

    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `galleries/${galleryId}/${crypto.randomUUID()}.${ext}`;
    let up: Awaited<ReturnType<typeof uploadOriginal>>;
    try {
      up = await uploadOriginal({ supabase, path, file, scope: { galleryId }, contentType: file.type || undefined });
    } catch (e) {
      done();
      fail(e instanceof Error ? e.message : String(e));
      return;
    }
    if (!up.ok) { done(); fail(up.error); return; }
    const backend = up.backend;

    setReplacing((prev) => ({ ...prev, [photoId]: "saving" }));
    onMessage({ kind: "success", text: "Replacing photo — swapping it in…", ms: 0 });
    let error: string | null = null;
    let saved: { storage_path: string; filename: string | null } | null = null;
    try {
      const res = await fetch(`/api/admin/galleries/${galleryId}/photos/${photoId}/replace`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPath: path, filename: file.name, backend }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.photo) saved = data.photo;
      else error = data?.error ?? `The server answered ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : "Network error";
    }
    done();
    if (!saved) {
      await discardUploadedOriginal(supabase, path, backend, { galleryId });
      fail(error ?? "Unknown error");
      return;
    }

    const local = preview(file);
    const np = saved;
    setPhotos((prev) => prev.map((p) => {
      if (p.id !== photoId) return p;
      releasePreview(p.url);
      // derivatives_at cleared server-side: the old stored copies were the old file's.
      return { ...p, storage_path: np.storage_path, filename: np.filename, derivatives_at: null, storage_backend: backend, url: local };
    }));
    // The old 600px tile is gone; the local file shows until the new one is made.
    setThumbs((prev) => { const next = { ...prev }; delete next[photoId]; return next; });
    void makeThumbs();
    onMessage({ kind: "success", text: `Photo replaced with ${np.filename ?? "the new file"} — same spot in the gallery.`, ms: 4000 });
  }

  return {
    // select mode
    selectedIds, setSelectedIds, selectMode, setSelectMode, toggleSelect, selectAll, clearSelection,
    bulkCategory, setBulkCategory, bulkCategorizing: false, applyBulkCategory: notForGalleries,
    // AI labels (not for galleries)
    labeling: false, labelNote: null, labelWithAi: async () => 0,
    // upload
    fileInputRef, anyFileInputRef, uploading, uploadProgress, uploadFailed, setUploadFailed, retryFailedUploads,
    pendingFiles, setPendingFiles, pendingCategory, setPendingCategory, handleFiles, doUpload,
    // per-photo
    toggleVisibility, updateCategory: async () => false, setHero: notForGalleries,
    // order
    sorting: false, handleDragEnd, sortToStandardOrder: notForGalleries,
    // delete
    deletingIds, deleting, deletePhoto, deleteSelected, deleteAll,
    confirmDeleteSelected, setConfirmDeleteSelected, confirmDeleteAll, setConfirmDeleteAll,
    // replace
    replacing, replaceFailed, replaceInputRef, startReplace, onReplaceFilePicked, replacePhoto,
  };
}
