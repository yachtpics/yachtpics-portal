"use client";

import { useState, useRef, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { signOriginalsInBrowser } from "@/lib/photoStoreClient";
import {
  folderSaveAvailable, folderSaveSupported, openFolderTarget, openZipTarget, reportZipIssue, saveToFolder, writeZip,
  choosePlainDownloads, setPlainDownloads, type FolderTarget,
  startDownloadTrace, traceDownload, traceErrorText, pickerBlurred, type TraceOutcome, fileLabel } from "@/lib/zipDownload";
import { DOWNLOAD_SIZES, type DownloadSize } from "@/components/listing-photos/useDownloads";
import { PICKER_HINT, PICKER_REPEAT, ZIP_INSTEAD_LABEL, useDownloadMessages } from "@/components/listing-photos/DownloadNotice";
import { fullSizeNote, signPhotosForDownload } from "@/components/listing-photos/signDownloads";
import { SEND_TO_CLIENT_MAX, isEmailish, parseRecipientEmails } from "@/lib/sendToClient";

/** The size the broker's downloads use — the same remembered choice as the
 *  size menu on the listing page (Web & MLS unless they picked another). */
function rememberedDownloadSize(): DownloadSize {
  try {
    const v = localStorage.getItem("yp_download_size");
    if (v === "full" || v === "web" || v === "social") return v;
  } catch { /* private mode */ }
  return "web";
}

// Zips stream through src/lib/zipDownload.ts (its own small store-mode writer — unlike
// JSZip, which used to be loaded on demand here and held the whole zip in memory).

export type RowListing = {
  id: string;
  vessel_name: string | null;
  vessel_type: string | null;
  make?: string | null;
  year: number | null;
  length_ft: number | null;
  location: string | null;
  status: string;
  updated_at: string;
  broker_name?: string | null;
  is_shared?: boolean | null;
  slideshow_slug?: string | null;
  slideshow_published?: boolean | null;
};

export const STATUS_OPTIONS = ["active", "archived", "sold"] as const;

/**
 * Everything a boat's row on My Listings can do: open, download, share, send,
 * change status. No markup. Moved here whole from ListingRow.tsx (Dec 26,
 * 2026) so today's row and the new layout (v2/) run the same actions.
 * `photosButton`: what the download button says, for the messages that name it.
 */
export function useListingRow(listing: RowListing, photosButton = "Photos") {
  // Status dropdown state
  const [status, setStatus] = useState(listing.status);
  const [statusOpen, setStatusOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Download state
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadDone, setDownloadDone] = useState(false);
  /** Links are being signed (sized files may be made first — up to a minute on a big listing). */
  const [preparing, setPreparing] = useState(false);
  /** After a download: "5 photos were saved at full size." (sized copies that couldn't be made). */
  const [doneNote, setDoneNote] = useState("");
  const [noPhotos, setNoPhotos] = useState(false);
  // "Save to a folder" (Chrome / Edge on a computer; no zip — office PCs
  // that block zips): progress + cancel.
  const [separateLabel, setSeparateLabel] = useState<string | null>(null);
  const separateAbort = useRef<AbortController | null>(null);
  const [canFolder, setCanFolder] = useState(false);
  /** The browser could save to a folder, even while plain downloads are remembered (Nov 11). */
  const [folderAvail, setFolderAvail] = useState(false);
  useEffect(() => { setCanFolder(folderSaveSupported()); setFolderAvail(folderSaveAvailable()); }, []);
  // Nov 11: the Save / folder window came back "cancelled" — maybe blocked
  // (managed PC). A box that must be answered offers the plain zip (firmer
  // the second time in a row); download errors use the same box
  // (src/components/listing-photos/DownloadNotice.tsx — was a 20 s popover / alert()).
  const downloadMessages = useDownloadMessages();
  const pickerHint = useRef<{ mode: "folder" | "zip"; ms: number; size: DownloadSize; attempt?: string } | null>(null);
  function showPickerHint(h: { mode: "folder" | "zip"; ms: number; size: DownloadSize; attempt?: string }, repeat: boolean) {
    pickerHint.current = h;
    const copy = repeat ? PICKER_REPEAT : PICKER_HINT;
    downloadMessages.show({
      kind: "info", title: copy.title, text: copy.body, dismissLabel: "Not now",
      action: { label: ZIP_INSTEAD_LABEL, run: plainZipInstead },
    });
  }
  function showDownloadError(title: string, text: string) {
    downloadMessages.show({ kind: "error", title, text });
  }
  // Size this row's download uses (Nov 9): it used to send the originals
  // whatever the size menu said — 10–30 MB each since the hi-res uploads.
  const [rowSize, setRowSize] = useState<DownloadSize>("web");
  useEffect(() => { setRowSize(rememberedDownloadSize()); }, []);
  const rowSizeInfo = DOWNLOAD_SIZES.find((o) => o.value === rowSize) ?? DOWNLOAD_SIZES[0];

  // Share state
  const [shareCopied, setShareCopied] = useState(false);

  // Opening state. A hover highlight tells you the row is clickable; it does
  // not tell you your click landed — which is why a slow open reads as a
  // missed click and gets clicked again. Driving the navigation through a
  // transition lets the row say "Opening…" from the instant it's pressed until
  // the next page is ready, however long that takes.
  const router = useRouter();
  const [isOpening, startOpening] = useTransition();
  const href = `/dashboard/listings/${listing.id}`;

  function handleOpen(e: React.MouseEvent<HTMLAnchorElement>) {
    // Leave the browser's own behaviour alone for open-in-new-tab / new-window.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    startOpening(() => router.push(href));
  }

  async function handleShare() {
    if (!listing.slideshow_slug) return;
    const url = `${window.location.origin}/s/${listing.slideshow_slug}`;
    const title = listing.vessel_name ?? "Yacht listing";
    const nav: Navigator | undefined = typeof navigator !== "undefined" ? navigator : undefined;
    if (nav && typeof nav.share === "function") {
      // Native share sheet (mobile): text, email, AirDrop, etc.
      try { await nav.share({ title, text: `View the photos for ${title}`, url }); } catch { /* cancelled */ }
      return;
    }
    // Desktop fallback: copy the link
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch { /* clipboard blocked */ }
  }

  // Send state
  const [sendOpen, setSendOpen] = useState(false);
  const [sendEmail, setSendEmail] = useState("");
  const [sendMessage, setSendMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sendDone, setSendDone] = useState(false);
  const [sendDoneText, setSendDoneText] = useState("Sent!");
  const [sendError, setSendError] = useState("");
  const sendRef = useRef<HTMLDivElement>(null);

  // Close status dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setStatusOpen(false);
      }
    }
    if (statusOpen) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [statusOpen]);

  // Close send popover on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (sendRef.current && !sendRef.current.contains(e.target as Node)) {
        setSendOpen(false);
      }
    }
    if (sendOpen) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [sendOpen]);

  async function changeStatus(newStatus: string) {
    if (newStatus === status) { setStatusOpen(false); return; }
    setSaving(true);
    setStatusOpen(false);
    setStatus(newStatus);
    try {
      await fetch(`/api/listings/${listing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
    } catch {
      setStatus(status);
    } finally {
      setSaving(false);
    }
  }

  async function handleDownload(mode: "zip" | "folder" = "zip", via = "row", parent?: string): Promise<void> {
    if (downloading) {
      // The Folder button doubles as Cancel while saving to a folder.
      if (mode === "folder") separateAbort.current?.abort();
      return;
    }
    // Nov 11 bulk-download trace (src/lib/zipDownload.ts); count known once the photos are read.
    const trace = startDownloadTrace({ via, listingId: listing.id, size: rememberedDownloadSize(), count: null, canFolder, parent });
    let outcome: TraceOutcome = "error";
    let endData: Record<string, unknown> = { mode: mode === "folder" ? "folder" : null };
    // Streaming zip (src/lib/zipDownload.ts): the Save dialog opens first,
    // while the click still counts as a gesture; then the photos stream into
    // it one by one (any size). Browsers without the dialog get zip parts.
    // "folder": the photos are written into a folder the broker picks.
    const size = rememberedDownloadSize();
    setRowSize(size);
    const sizeInfo = DOWNLOAD_SIZES.find((o) => o.value === size) ?? DOWNLOAD_SIZES[0];
    const zipBase = `${listing.vessel_name ?? "photos"}-photos${sizeInfo.suffix ? `-${sizeInfo.suffix}` : ""}`;
    let folder: Extract<FolderTarget, { kind: "folder" }> | null = null;
    if (!parent) downloadMessages.clear();
    if (mode === "folder") {
      const p0 = trace.ms();
      const f = await openFolderTarget(`${listing.vessel_name ?? "Photos"} – ${sizeInfo.short}`, { listingId: listing.id, size });
      trace.send("picker", { picker: "folder", kind: f.kind, blocked: f.kind === "unsupported" && !!f.blocked, ms: f.kind === "cancelled" ? f.ms : trace.ms() - p0, blurred: pickerBlurred() });
      if (f.kind === "cancelled") {
        if (f.repeat) trace.send("picker-repeat-cancel", { picker: "folder", ms: f.ms });
        trace.send("hint-shown", { picker: "folder", repeat: !!f.repeat });
        trace.end("cancelled", { mode: "folder" });
        showPickerHint({ mode: "folder", ms: f.ms, size, attempt: trace.attempt }, !!f.repeat);
        return;
      }
      if (f.kind === "folder") folder = f;
      // "unsupported": blocked windows are remembered — the zip below skips its window.
    }
    const z0 = trace.ms();
    const target = folder ? null : await openZipTarget(`${zipBase}.zip`, { listingId: listing.id, size });
    if (target) trace.send("picker", { picker: "zip", kind: target.kind, blocked: target.kind === "parts" && !!target.blocked, ms: target.kind === "cancelled" ? target.ms : trace.ms() - z0, blurred: pickerBlurred() });
    endData.mode = folder ? "folder" : target && target.kind !== "cancelled" ? target.kind : null;
    setCanFolder(folderSaveSupported());
    if (target?.kind === "cancelled") {
      if (target.repeat) trace.send("picker-repeat-cancel", { picker: "zip", ms: target.ms });
      trace.send("hint-shown", { picker: "zip", repeat: !!target.repeat });
      trace.end("cancelled", { mode: null });
      showPickerHint({ mode: "zip", ms: target.ms, size, attempt: trace.attempt }, !!target.repeat);
      return;
    }
    setDownloading(true);
    setDownloadProgress(0);
    setDownloadDone(false);
    setDoneNote("");
    setNoPhotos(false);
    setPreparing(true);

    let fallBack = false;
    try {
      const supabase = createClient();

      const { data: photos } = await supabase
        .from("photos")
        .select("id, storage_path, filename, category")
        .eq("listing_id", listing.id)
        .eq("is_visible", true)
        .order("display_order");

      trace.setCount(photos?.length ?? 0);
      if (!photos || photos.length === 0) {
        outcome = "none";
        if (target?.kind === "stream") await target.writable.abort().catch(() => {});
        setNoPhotos(true);
        setTimeout(() => setNoPhotos(false), 3000);
        setDownloading(false);
        return;
      }

      // Supabase or R2, per photo (src/lib/photoStoreClient.ts).
      // Full resolution: the originals, signed here. Web & MLS / Social: the
      // sized files from the same route and helper the listing page uses
      // (src/components/listing-photos/signDownloads.ts) — files still being
      // made are asked for again; any it can't give come down as originals.
      const urlById = new Map<string, string>();
      let madeExt: Record<string, string> = {};
      let fullCount = 0;
      const s0 = trace.ms();
      if (size === "full") {
        const signed = await signOriginalsInBrowser(supabase, photos.map((p) => p.storage_path), 3600);
        photos.forEach((p) => { const u = signed.get(p.storage_path); if (u) urlById.set(p.id, u); });
      } else {
        const signed = await signPhotosForDownload(listing.id, photos, size, supabase);
        Object.keys(signed.urls).forEach((id) => urlById.set(id, signed.urls[id]));
        madeExt = signed.ext;
        fullCount = signed.original.length;
      }
      setPreparing(false);
      trace.send("signed", { urls: urlById.size, original: size === "full" ? urlById.size : fullCount, ms: trace.ms() - s0 });

      if (urlById.size === 0) {
        outcome = "none";
        // Never a silent finish: nothing could be signed at all.
        if (target?.kind === "stream") await target.writable.abort().catch(() => {});
        reportZipIssue("sign-empty", new Error("no download links"), { listingId: listing.id, size, total: photos.length });
        showDownloadError("The photos couldn't be downloaded.", "Nothing was saved. Please try again in a moment.");
        return;
      }

      const entries = photos.map((photo, i) => {
        const own = (photo.filename?.split(".").pop() ?? "jpg").toLowerCase();
        const made = madeExt[photo.id];
        const ext = !made ? own : made === "jpg" && own === "jpeg" ? "jpeg" : made;
        return {
          name: `${String(i + 1).padStart(2, "0")}-${fileLabel(photo.category, "photo")}.${ext}`,
          url: urlById.get(photo.id) ?? null,
        };
      });

      let written = 0;
      if (folder) {
        const ctl = new AbortController();
        separateAbort.current = ctl;
        setSeparateLabel("…");
        const res = await saveToFolder(
          folder,
          entries,
          {
            signal: ctl.signal,
            context: { listingId: listing.id, size },
            onProgress: (p) => {
              trace.progress(p.done - p.failed, p.bytes);
              setDownloadProgress(p.total ? Math.round((p.done / p.total) * 100) : 0);
              setSeparateLabel(`${p.done}/${p.total}`);
            },
          }
        );
        separateAbort.current = null;
        written = res.written;
        endData = { mode: "folder", written: res.written, failed: res.failed, bytes: res.bytes };
        outcome = res.fallback ? "fallback" : res.cancelled ? "cancelled" : res.written === 0 ? "none" : res.failed > 0 ? "partial" : "saved";
        if (res.fallback) {
          fallBack = true;
          return;
        }
        if (!res.cancelled && res.written === 0) {
          showDownloadError("The photos couldn't be downloaded.", "Nothing was saved. Please try again in a moment.");
          return;
        }
      } else if (target) {
        const result = await writeZip(target, entries, {
          baseName: zipBase,
          context: { listingId: listing.id, size },
          onProgress: (p) => { trace.progress(p.done - p.failed, p.bytes); setDownloadProgress(p.total ? Math.round((p.done / p.total) * 100) : 0); },
        });
        endData = result.ok
          ? { mode: result.fellBack ? "parts" : target.kind, written: result.written, failed: result.failed, bytes: result.bytes, zips: result.parts }
          : { mode: target.kind, written: result.written, failed: result.failed, error: result.error };
        outcome = result.written === 0 ? "none" : result.ok && result.failed === 0 ? "saved" : "partial";
        if (!result.ok) {
          showDownloadError("The download didn't finish.", canFolder ? `${result.error} Or click ${photosButton} — it saves the photos straight into a folder, no zip.` : result.error);
          return;
        }
        written = result.written;
      }
      if (written === 0) return;

      // Log download (fire-and-forget)
      fetch(`/api/listings/${listing.id}/log-download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoCount: written }),
      }).catch(() => {});

      const note = fullSizeNote(fullCount);
      setDoneNote(note);
      setDownloadDone(true);
      setTimeout(() => { setDownloadDone(false); setDoneNote(""); }, note ? 8000 : 3000);
    } catch (e) {
      outcome = "error";
      endData.error = traceErrorText(e);
      showDownloadError("The download didn't finish.", "Please try again.");
    } finally {
      trace.end(outcome, endData);
      setDownloading(false);
      setPreparing(false);
      setDownloadProgress(0);
      setSeparateLabel(null);
      separateAbort.current = null;
      setCanFolder(folderSaveSupported());
    }
    // The folder couldn't be written to: the zip instead (plain downloads —
    // saveToFolder remembered it, so no Save window).
    if (fallBack) void handleDownload("zip", "folder-fallback", trace.attempt);
  }

  /** "Download as a zip instead" after a cancelled window: report, remember, go. */
  function plainZipInstead() {
    const h = pickerHint.current;
    pickerHint.current = null;
    if (h?.attempt) traceDownload("hint-clicked", { attempt: h.attempt, listingId: listing.id, size: h.size, picker: h.mode });
    choosePlainDownloads({ listingId: listing.id, size: h?.size ?? null, mode: h?.mode ?? "zip", ms: h?.ms });
    setCanFolder(folderSaveSupported());
    void handleDownload("zip", "hint-zip", h?.attempt);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const emails = parseRecipientEmails(sendEmail);
    if (emails.length === 0) return;
    // Check here first so a typo gets a plain message before anything is sent.
    if (emails.length > SEND_TO_CLIENT_MAX) {
      setSendError(`You can send to up to ${SEND_TO_CLIENT_MAX} clients at a time.`);
      return;
    }
    const bad = emails.filter((em) => !isEmailish(em));
    if (bad.length > 0) {
      setSendError(`This doesn't look like an email address: ${bad[0]}`);
      return;
    }
    setSending(true);
    setSendError("");

    try {
      const res = await fetch("/api/email/send-to-client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: listing.id,
          recipients: emails.map((email) => ({ email })),
          message: sendMessage.trim(),
          includeSlideshow: !!listing.slideshow_published,
        }),
      });

      const data = await res.json().catch(() => ({})) as {
        error?: string; sent?: number; failed?: { email: string; error: string }[];
      };
      if (!res.ok) {
        setSendError(data.error ?? "Failed to send.");
        return;
      }

      const failed = Array.isArray(data.failed) ? data.failed : [];
      const sent = typeof data.sent === "number" ? data.sent : emails.length - failed.length;
      if (failed.length > 0) {
        // Leave just the ones that didn't go in the field.
        setSendEmail(failed.map((f) => f.email).join(", "));
        setSendError(`Sent to ${sent} ${sent === 1 ? "client" : "clients"}. These didn't go: ${failed.map((f) => f.email).join(", ")}`);
        return;
      }

      setSendDoneText(sent === 1 ? "Sent!" : `Sent to ${sent} clients`);
      setSendDone(true);
      setSendEmail("");
      setSendMessage("");
      setTimeout(() => {
        setSendDone(false);
        setSendOpen(false);
      }, 2000);
    } catch {
      setSendError("Network error. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return {
    status, statusOpen, setStatusOpen, saving, changeStatus, dropdownRef,
    downloading, downloadProgress, downloadDone, preparing, doneNote, noPhotos, separateLabel, cancelFolderSave: () => separateAbort.current?.abort(),
    canFolder, folderAvail, restoreFolder: () => { setPlainDownloads(false); setCanFolder(folderSaveSupported()); },
    downloadMessages, showDownloadError, rowSizeInfo, handleDownload,
    shareCopied, handleShare, isOpening, href, handleOpen,
    sendOpen, setSendOpen, sendEmail, setSendEmail, sendMessage, setSendMessage, sending, sendDone, setSendDone, sendDoneText,
    sendError, setSendError, sendRef, handleSend,
  };
}

export type ListingRowState = ReturnType<typeof useListingRow>;
