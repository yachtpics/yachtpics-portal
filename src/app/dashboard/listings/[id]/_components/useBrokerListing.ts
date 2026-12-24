"use client";

import { slideshowPublishUpdate } from "@/lib/slideshowPublish";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { useParams } from "next/navigation";
import { arrayMove } from "@dnd-kit/sortable";
import { assistantPlanCopy } from "@/lib/planValue";
import { hasAccess, type AccessStatus } from "@/lib/subscriptionAccess";
import { firstSendAllows } from "@/lib/firstSendWindow";
import { uploadListingVideo } from "@/lib/uploadListingVideo";
import { addCodecNotice, type VideoCodecNoticeItem } from "@/components/VideoCodecNotice";
import { useReelAllowance } from "@/components/ListingReadyStrip";
import { carouselOpenFor } from "@/lib/carousel/config";
import { listingFilmOpenFor } from "@/lib/listingFilm/config";
import { fetchVideoFile } from "@/components/ShareFromPhone";
import { useCoverSlot } from "@/lib/useCoverSlot";
import { SEND_TO_CLIENT_MAX, parseRecipientEmails } from "@/lib/sendToClient";
import {
  BROKER_PHOTO_CAPABILITIES, type PhotoMessage,
  useListingPhotos, usePhotoActions, useSizedDownloads, useDownloadMessages,
} from "@/components/listing-photos";

/**
 * Everything the broker listing page knows and does: loading, state, gates and
 * handlers. No markup. Moved here whole from page.tsx (Dec 21, 2026) so the
 * current layout (CurrentLayout.tsx) and the new one (v2/ListingLayoutV2.tsx)
 * run on the same state and the same actions.
 */
export function useBrokerListing() {
  const supabase = createClient();
  const params = useParams();
  const id = params.id as string;

  const [listing, setListing] = useState<{ vessel_name: string | null; location: string | null; status: string; slideshow_slug: string | null; slideshow_published: boolean; is_shared: boolean; showcase_opt_out: boolean; year: number | null; length_ft: number | null; make: string | null; asking_price: number | null; vessel_type: string | null; staterooms: number | null; description: string | null; tour_url: string | null; youtube_url: string | null } | null>(null);
  const [optOutBusy, setOptOutBusy] = useState(false);
  const [heroFit, setHeroFit] = useState<"fit" | "fill">("fit");
  const [isBrokerageAdmin, setIsBrokerageAdmin] = useState(false);
  const [isShared, setIsShared] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [subStatus, setSubStatus] = useState<string | null>(null);
  const [accessStatus, setAccessStatus] = useState<AccessStatus>("trial_active");
  /** End of this boat's open first-send window; null whenever a plan covers it. */
  const [firstSendUntil, setFirstSendUntil] = useState<string | null>(null);
  // The viewer is an assistant working in this broker's listings (Nov 11):
  // plan gates then name the broker instead of sending them to Billing.
  const [isAssistant, setIsAssistant] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  // Carousel: admins only for now (src/lib/carousel/config.ts). Its page checks again.
  const [carouselOpen, setCarouselOpen] = useState(false);
  // Listing film: the same, from src/lib/listingFilm/config.ts.
  const [filmOpen, setFilmOpen] = useState(false);
  const [brokerName, setBrokerName] = useState<{ first: string | null; last: string | null } | null>(null);
  const [showRightsModal, setShowRightsModal] = useState(false);
  const [rightsAccepted, setRightsAccepted] = useState(false);
  const [showDownloadLicense, setShowDownloadLicense] = useState(false);
  const [downloadLicenseAccepted, setDownloadLicenseAccepted] = useState(false);
  const pendingDownloadRef = useRef<(() => void) | null>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const [slideshowCopied, setSlideshowCopied] = useState(false);
  const [sendError, setSendError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [slideshowWorking, setSlideshowWorking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  // Color of the banner above. Most messages are confirmations (green);
  // flash(..., "error") shows a failure in red.
  const [messageTone, setMessageTone] = useState<"success" | "error" | "info">("success");
  // A button after the banner text (Nov 11: "Download as a zip instead"),
  // tied to the text it came with so a later message never carries it.
  const [messageAction, setMessageAction] = useState<{ text: string; label: string; run: () => void } | null>(null);
  function flash(text: string, tone: "success" | "error" | "info" = "success", ms = 4000, action?: { label: string; run: () => void }) {
    setMessageTone(tone);
    setMessage(text);
    setMessageAction(action ? { text, label: action.label, run: action.run } : null);
    if (ms > 0) setTimeout(() => setMessage((cur) => (cur === text ? "" : cur)), ms);
  }

  // ── Photos — shared with the admin listing page (src/components/listing-photos).
  // Loading, thumbnails, upload, replace, delete, order, categories, cover,
  // show/hide and AI labels live there; this page supplies the broker's
  // capabilities, its banner, and the rights / licence gates.
  // Office cover slots (Nov 25 2026, src/lib/officeCoverSlots.ts): on a boat a
  // paying company admin's plan can cover, the first paid action takes one of
  // her plan's slots — coverSlot.ensure() runs right before it.
  const coverSlot = useCoverSlot(id, { onLocked: () => { void refreshAccess(); } });
  const [qrRevealed, setQrRevealed] = useState(false);
  const photoState = useListingPhotos({ supabase, listingId: id, caps: BROKER_PHOTO_CAPABILITIES });
  const { photos, setPhotos, thumbs, heroPhotoId, setHeroPhotoId } = photoState;
  const onPhotoMessage = (m: PhotoMessage) => flash(m.text, m.kind, m.ms ?? 4000, m.action);
  const photoActions = usePhotoActions({
    supabase,
    listingId: id,
    caps: BROKER_PHOTO_CAPABILITIES,
    state: photoState,
    onMessage: onPhotoMessage,
    // Files go under the signed-in uploader's folder, as they always have here.
    ownerFolder: (userId) => userId,
    beforePaidAction: coverSlot.ensure,
  });
  // Reel allowance for the Ready strip and the post-download nudge (one read).
  const reelAllowance = useReelAllowance(id);
  // Post-download nudge (Nov 3): set by a successful Download All / folder
  // save ("Saved N photos…"), dismissed for the browser session.
  const reelNudgeKey = `yp_reel_nudge_dismissed_${id}`;
  const [downloadedOk, setDownloadedOk] = useState(false);
  const [reelNudgeDismissed, setReelNudgeDismissed] = useState(false);
  useEffect(() => {
    try { setReelNudgeDismissed(sessionStorage.getItem(reelNudgeKey) === "1"); } catch { /* storage blocked */ }
  }, [reelNudgeKey]);
  function dismissReelNudge() {
    setReelNudgeDismissed(true);
    try { sessionStorage.setItem(reelNudgeKey, "1"); } catch { /* storage blocked */ }
  }
  // Download messages (Nov 11): not the page banner (it sits far below
  // Download All) — errors and "Nothing was saved." as a box that must be
  // answered, successes as a fixed notice at the bottom of the screen.
  const downloadMessages = useDownloadMessages();
  const downloads = useSizedDownloads({
    listingId: id,
    vesselName: listing?.vessel_name ?? null,
    onMessage: (m) => {
      downloadMessages.show(m);
      if (m.kind === "success" && m.text.startsWith("Saved ")) setDownloadedOk(true);
    },
    onStart: downloadMessages.clear,
    onFinished: photoActions.clearSelection,
  });
  const dragCounter = useRef(0);
  // Deleting media here is permanent — the file leaves storage — so nothing
  // irreversible happens on a single click.
  const [pendingVideoDelete, setPendingVideoDelete] = useState<{ id: string; storagePath: string; name: string } | null>(null);
  const [pendingDocDelete, setPendingDocDelete] = useState<{ id: string; storagePath: string; name: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (typeof window !== "undefined") {
      setRightsAccepted(localStorage.getItem("yp_content_rights_v1") === "accepted");
      setDownloadLicenseAccepted(localStorage.getItem("yp_download_license_v1") === "accepted");
    }
  }, []);


  function requireRights(action: () => void) {
    if (rightsAccepted) { action(); return; }
    pendingActionRef.current = action;
    setShowRightsModal(true);
  }
  function handleRightsAccept() {
    localStorage.setItem("yp_content_rights_v1", "accepted");
    setRightsAccepted(true);
    setShowRightsModal(false);
    pendingActionRef.current?.();
    pendingActionRef.current = null;
  }
  function handleRightsCancel() {
    setShowRightsModal(false);
    pendingActionRef.current = null;
  }

  function requireDownloadLicense(action: () => void) {
    if (downloadLicenseAccepted) { action(); return; }
    pendingDownloadRef.current = action;
    setShowDownloadLicense(true);
  }
  function handleDownloadLicenseAccept() {
    localStorage.setItem("yp_download_license_v1", "accepted");
    setDownloadLicenseAccepted(true);
    setShowDownloadLicense(false);
    pendingDownloadRef.current?.();
    pendingDownloadRef.current = null;
  }
  function handleDownloadLicenseCancel() {
    setShowDownloadLicense(false);
    pendingDownloadRef.current = null;
  }
  const docInputRef = useRef<HTMLInputElement>(null);

  // Sent history + view tracking
  interface ClientSend { id: string; client_email: string; client_name: string | null; sent_at: string; included_slideshow: boolean; document_count: number; message: string | null; open_count: number | null; last_opened_at: string | null; bounced_at?: string | null; bounce_reason?: string | null; }
  // Sends before this date went out without a tracked link, so their opens can
  // only be inferred from anonymous views. Everything after is exact.
  const TRACKED_SINCE = new Date("2026-09-07T00:00:00Z");
  const [clientSends, setClientSends] = useState<ClientSend[]>([]);
  const [viewTimestamps, setViewTimestamps] = useState<Date[]>([]);

  interface Lead { id: string; name: string | null; email: string | null; phone: string | null; message: string | null; status: string; source: string | null; created_at: string; }
  const [leads, setLeads] = useState<Lead[]>([]);

  async function markLead(leadId: string, status: string) {
    setLeads((prev) => prev.map((l) => l.id === leadId ? { ...l, status } : l));
    await supabase.from("listing_leads").update({ status }).eq("id", leadId);
  }

  // Documents
  interface Document { id: string; storage_path: string; filename: string | null; created_at: string; }
  const [documents, setDocuments] = useState<Document[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [videoDeleteError, setVideoDeleteError] = useState<string | null>(null);
  const [videoUploadError, setVideoUploadError] = useState<string | null>(null);
  // H.265 / ProRes uploads: a notice per file, kept until dismissed.
  const [videoCodecNotices, setVideoCodecNotices] = useState<VideoCodecNoticeItem[]>([]);
  const [videoOrderError, setVideoOrderError] = useState<string | null>(null);
  // Who owns this listing — video files are stored under their folder rather
  // than the uploader's, so an assistant's uploads stay with the broker's media.
  const [listingBrokerId, setListingBrokerId] = useState<string | null>(null);
  const [deletingDocIds, setDeletingDocIds] = useState<Set<string>>(new Set());
  const [pdfViewer, setPdfViewer] = useState<{ url: string; filename: string | null; storagePath: string } | null>(null);

  // Videos
  interface Video { id: string; storage_path: string; storage_host?: string | null; filename: string | null; created_at: string; url: string | null; in_slideshow: boolean; display_order?: number | null; title?: string | null; description?: string | null; thumbnail_path?: string | null; posterUrl?: string | null; }
  const [videos, setVideos] = useState<Video[]>([]);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [deletingVideoIds, setDeletingVideoIds] = useState<Set<string>>(new Set());
  const videoInputRef = useRef<HTMLInputElement>(null);
  // YouTube link of each video that has been uploaded to YouTube, so any one of
  // them can be copied from under the video.
  const [youtubeLinks, setYoutubeLinks] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!id || videos.length === 0) return;
    let alive = true;
    fetch(`/api/videos/youtube-links?listingId=${encodeURIComponent(String(id))}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.links) setYoutubeLinks(d.links as Record<string, string>); })
      .catch(() => {});
    return () => { alive = false; };
  }, [id, videos.length]);

  // Send to client
  const [sendModal, setSendModal] = useState(false);
  // One row per client. Each gets their own email and tracked link.
  const [sendRecipients, setSendRecipients] = useState<{ name: string; email: string }[]>([{ name: "", email: "" }]);
  const [sendMessage, setSendMessage] = useState("");
  const [sendSlideshow, setSendSlideshow] = useState(true);
  const [sendDocIds, setSendDocIds] = useState<Set<string>>(new Set());
  const [sendVideoIds, setSendVideoIds] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [sendSuccess, setSendSuccess] = useState(false);
  const [sendSuccessText, setSendSuccessText] = useState("");
  const sendRecipientCount = sendRecipients.filter((r) => r.email.trim()).length;

  // Page-level drag detection — reliable across all child elements
  function handlePageDragEnter(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current++;
    if (dragCounter.current === 1) setDragOver(true);
  }
  function handlePageDragLeave(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current--;
    if (dragCounter.current === 0) setDragOver(false);
  }
  function handlePageDragOver(e: React.DragEvent) {
    e.preventDefault();
  }
  function handlePageDrop(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current = 0;
    setDragOver(false);
    if (hasAccess(accessStatus)) requireRights(() => photoActions.handleFiles(e.dataTransfer.files));
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // "?section=slideshow" (the Slideshow ready email's button, carried through
  // the sign-in redirect as part of ?next=) or "#slideshow": once the page
  // has loaded, bring the Client Slideshow section into view. A plain anchor
  // can't do it — the section renders after the data arrives.
  const scrolledToSectionRef = useRef(false);
  useEffect(() => {
    if (loading || scrolledToSectionRef.current) return;
    const wants = new URLSearchParams(window.location.search).get("section") === "slideshow" || window.location.hash === "#slideshow";
    if (!wants) return;
    scrolledToSectionRef.current = true;
    window.setTimeout(() => document.getElementById("slideshow")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }, [loading]);

  /**
   * Everything this page needs, in two waves instead of a queue.
   *
   * This used to be a dozen `await`s stacked end to end — profile, then
   * listing, then subscription, then photos, then sign them, then documents,
   * then videos, then sign those, then sends, then views, then leads — and
   * `setLoading(false)` only fired after the last one. Each is a separate
   * network round trip, so the spinner sat there for the SUM of all of them
   * even though the photos had been ready since round trip four.
   *
   * None of the table reads depend on each other, so they go out together.
   * Only three things genuinely need something first — signing photo urls
   * needs the photo rows, signing video urls needs the video rows, and the
   * subscription lookup needs the listing's broker_id — so those form a
   * second wave that also runs in parallel.
   */
  async function loadData() {
    // getSession() reads the already-stored token locally. getUser() sends it
    // to Supabase's auth server to be re-validated, which measured at ~460ms
    // on a live load — and because it ran first, every query on the page sat
    // waiting behind it. Nothing is loosened by this: row-level security still
    // validates the token on the server for every single query below, so the
    // browser's copy is only being used to know which id to ask about.
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return;

    // Wave 1 — every independent read at once.
    // Row-level security governs access: own boats, boats of brokers you assist
    // or manage, and any listing individually shared into your brokerage.
    const [
      { data: profileData },
      { data: l },
      { data: p },
      { data: docs },
      { data: vids },
      { data: sends },
      { data: viewRows },
      { data: leadRows },
    ] = await Promise.all([
      supabase.from("profiles").select("role, is_brokerage_admin").eq("id", user.id).single(),
      supabase.from("listings")
        .select("vessel_name, location, status, slideshow_slug, slideshow_published, broker_id, is_shared, showcase_opt_out, hero_photo_id, hero_fit, year, length_ft, make, asking_price, vessel_type, staterooms, description, tour_url, youtube_url")
        .eq("id", id)
        .single(),
      supabase.from("photos")
        .select("id, storage_path, filename, category, display_order, is_visible, derivatives_at")
        .eq("listing_id", id)
        .order("display_order"),
      supabase.from("documents")
        .select("id, storage_path, filename, created_at")
        .eq("listing_id", id)
        .order("created_at"),
      supabase.from("videos")
        .select("id, storage_path, storage_host, filename, created_at, in_slideshow, display_order, title, description, thumbnail_path")
        .eq("listing_id", id)
        .order("display_order", { ascending: true, nullsFirst: false })
        .order("created_at"),
      supabase.from("client_sends")
        .select("id, client_email, client_name, sent_at, included_slideshow, document_count, message, open_count, last_opened_at, bounced_at, bounce_reason")
        .eq("listing_id", id)
        .order("sent_at", { ascending: false }),
      supabase.from("slideshow_views")
        .select("viewed_at")
        .eq("listing_id", id)
        .order("viewed_at", { ascending: false }),
      supabase.from("listing_leads")
        .select("id, name, email, phone, message, status, source, created_at")
        .eq("listing_id", id)
        .order("created_at", { ascending: false }),
    ]);

    // Not found, removed, or not shared with this person: say so rather than
    // silently bouncing back to the list.
    if (!l) { setLoadFailed(true); setLoading(false); return; }

    setIsBrokerageAdmin(profileData?.is_brokerage_admin === true);
    setIsAssistant(profileData?.role === "assistant");
    setIsAdmin(profileData?.role === "admin");
    setCarouselOpen(carouselOpenFor({ isAdmin: profileData?.role === "admin" }));
    setFilmOpen(listingFilmOpenFor({ isAdmin: profileData?.role === "admin" }));
    // Admins (YachtPics) own the photos: never ask them to accept the broker download license.
    if (profileData?.role === "admin") setDownloadLicenseAccepted(true);
    setListing(l);
    setIsShared((l as unknown as { is_shared: boolean }).is_shared === true);
    setHeroPhotoId((l as unknown as { hero_photo_id: string | null }).hero_photo_id ?? null);
    setHeroFit((l as unknown as { hero_fit: string | null }).hero_fit === "fill" ? "fill" : "fit");
    setDocuments(docs ?? []);
    setClientSends(sends ?? []);
    setViewTimestamps((viewRows ?? []).map(r => new Date(r.viewed_at)));
    setLeads((leadRows ?? []) as Lead[]);

    const photos_raw = p ?? [];
    const brokerId = (l as unknown as { broker_id: string }).broker_id;
    setListingBrokerId(brokerId);

    // Wave 2 — the reads that needed a result from wave 1.
    // The subscription lookup goes through the API (service role) so RLS
    // doesn't block assistants from reading the broker's subscription row.
    // Full-size photo originals are NOT signed here any more: the grid uses
    // /api/thumbs, and the lightbox / downloads sign originals on demand.
    const posterPaths = (vids ?? []).map((v) => v.thumbnail_path).filter((p): p is string => !!p);
    const [subData, vidSigned, posterSigned] = await Promise.all([
      fetch(`/api/subscription/status?brokerId=${brokerId}&listingId=${id}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      // Videos are signed by the server, not here: some now live on the
      // private Cloudflare bucket, whose credentials the browser doesn't have.
      // The API answers from whichever store holds each file.
      vids?.length
        ? fetch("/api/videos/signed-urls", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ listingId: id }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => (d?.urls ?? null) as Record<string, string> | null)
            .catch(() => null)
        : Promise.resolve(null),
      // Video still frames (saved at upload) live in the photo bucket.
      posterPaths.length
        ? supabase.storage.from("listing-photos")
            .createSignedUrls(posterPaths, 3600)
            .then((r) => r.data)
        : Promise.resolve(null),
    ]);

    setSubStatus(subData?.status ?? null);
    setAccessStatus((subData?.status as AccessStatus) ?? "no_access");
    setBrokerName(subData?.brokerName ?? null);
    setFirstSendUntil(subData?.firstSendUntil ?? null);
    coverSlot.setInfo(subData?.listingAccess ?? null);

    setPhotos(photos_raw);

    if (vids?.length) {
      const posterByPath = new Map<string, string>();
      (posterSigned ?? []).forEach((d) => { if (d.path && d.signedUrl && !d.error) posterByPath.set(d.path, d.signedUrl); });
      setVideos(vids.map(v => ({
        ...v,
        url: vidSigned?.[v.id] ?? null,
        posterUrl: v.thumbnail_path ? posterByPath.get(v.thumbnail_path) ?? null : null,
      })));
    } else {
      setVideos([]);
    }

    setLoading(false);
  }

  // After a refused slot (the plan's slots filled up meanwhile): read this
  // boat's access again so the page locks the way it should.
  async function refreshAccess() {
    if (!listingBrokerId) return;
    const d = await fetch(`/api/subscription/status?brokerId=${listingBrokerId}&listingId=${id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!d) return;
    setAccessStatus((d.status as AccessStatus) ?? "no_access");
    setBrokerName(d.brokerName ?? null);
    setFirstSendUntil(d.firstSendUntil ?? null);
    coverSlot.setInfo(d.listingAccess ?? null);
  }

  async function handleDocFiles(files: FileList | null) {
    if (!files) return;
    setDocError(null);
    if (!(await coverSlot.ensure())) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setDocError("Your session has expired. Please refresh the page and sign in again."); return; }
    const selected = Array.from(files);
    const fileArr = selected.filter(f => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (fileArr.length === 0) { setDocError("Only PDF documents are supported."); return; }
    const rejected = selected.length - fileArr.length;
    setUploadingDoc(true);
    let failures = 0;
    for (const file of fileArr) {
      const path = `${user.id}/${id}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage.from("listing-documents").upload(path, file, { upsert: false });
      if (uploadError) { failures++; continue; }
      const { data: newDoc, error: insertError } = await supabase.from("documents").insert({
        listing_id: id,
        storage_path: path,
        filename: file.name,
        uploaded_by: user.id,
      }).select().single();
      if (insertError || !newDoc) {
        // File reached storage but the record was rejected — surface it instead of failing silently.
        console.error("Document record insert failed:", insertError);
        failures++;
      } else {
        setDocuments(prev => [...prev, newDoc as Document]);
      }
    }
    setUploadingDoc(false);
    if (docInputRef.current) docInputRef.current.value = "";
    if (failures > 0) {
      setDocError(`${failures} document${failures > 1 ? "s" : ""} failed to upload. Please try again.`);
    } else if (rejected > 0) {
      setDocError(`${rejected} file${rejected > 1 ? "s were" : " was"} skipped — only PDF documents are supported.`);
    }
  }

  async function deleteDocument(docId: string, storagePath: string) {
    setDeletingDocIds(prev => new Set(Array.from(prev).concat(docId)));
    await fetch("/api/documents/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentId: docId, storagePath }),
    });
    setDocuments(prev => prev.filter(d => d.id !== docId));
    setDeletingDocIds(prev => { const next = new Set(prev); next.delete(docId); return next; });
  }

  async function downloadDocument(storagePath: string, filename: string | null) {
    const { data } = await supabase.storage.from("listing-documents").createSignedUrl(storagePath, 60);
    if (!data?.signedUrl) return;
    const a = window.document.createElement("a");
    a.href = data.signedUrl;
    a.download = filename ?? "document.pdf";
    a.click();
  }

  async function openPdfViewer(storagePath: string, filename: string | null) {
    const { data } = await supabase.storage.from("listing-documents").createSignedUrl(storagePath, 3600);
    if (!data?.signedUrl) return;
    setPdfViewer({ url: data.signedUrl, filename, storagePath });
  }

  // How the cover photo sits on the flyer: "fit" shows the whole photo,
  // "fill" crops it to fill the band edge-to-edge.
  async function updateHeroFit(mode: "fit" | "fill") {
    if (mode === heroFit) return;
    const prev = heroFit;
    setHeroFit(mode); // optimistic
    const { error } = await supabase.from("listings").update({ hero_fit: mode }).eq("id", id);
    if (error) { setHeroFit(prev); }
  }

  async function handleVideoFiles(files: FileList | null) {
    if (!files) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setUploadingVideo(true);
    setVideoUploadProgress(0);
    setVideoUploadError(null);
    const fileArr = Array.from(files).filter(f =>
      f.type === "video/mp4" || f.type === "video/quicktime" ||
      f.name.toLowerCase().endsWith(".mp4") || f.name.toLowerCase().endsWith(".mov")
    );
    if (fileArr.length === 0) { setUploadingVideo(false); return; }
    if (!(await coverSlot.ensure())) { setUploadingVideo(false); return; }

    // Shared with both create forms (see uploadListingVideo), so a video added
    // here behaves identically to one added when the listing was made — same
    // storage layout, same progress reporting, and it captures a still frame
    // for use as the listing's cover when there are no photos.
    const failures: string[] = [];
    for (let i = 0; i < fileArr.length; i++) {
      const result = await uploadListingVideo({
        supabase,
        file: fileArr[i],
        listingId: id,
        uploadedBy: user.id,
        displayOrder: videos.length + i,
        onProgress: (pct) => {
          const base = (i / fileArr.length) * 100;
          setVideoUploadProgress(Math.round(base + (pct / fileArr.length)));
        },
        onCodecWarning: (message) => {
          const f = fileArr[i];
          setVideoCodecNotices(prev => addCodecNotice(prev, { key: `${f.name}:${f.size}:${f.lastModified}`, filename: f.name, message }));
        },
      });

      if (result.ok) {
        // Playback link comes with the upload ticket — the browser can't sign
        // links for the private Cloudflare bucket itself.
        setVideos(prev => [...prev, { ...result.video, storage_host: "r2", url: result.playbackUrl }]);
      } else {
        // Previously a failed upload still drove the bar to 100% and simply
        // left the video missing, with nothing said.
        failures.push(`${fileArr[i].name} — ${result.error}`);
      }
      setVideoUploadProgress(Math.round(((i + 1) / fileArr.length) * 100));
    }
    setUploadingVideo(false);
    if (failures.length > 0) {
      setVideoUploadError(
        failures.length === 1
          ? `Couldn't upload ${failures[0]}`
          : `${failures.length} videos didn't upload:\n${failures.join("\n")}`
      );
    }
  }

  async function deleteVideo(videoId: string, storagePath: string) {
    setDeletingVideoIds(prev => new Set(Array.from(prev).concat(videoId)));
    setVideoDeleteError(null);
    try {
      const res = await fetch("/api/videos/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId, storagePath }),
      });
      // Only drop it from the list once the server confirms — otherwise a
      // refused delete looks like it worked and the video returns on reload.
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? `Delete failed (${res.status})`);
      }
      // The video is gone from the portal either way. This only fires when the
      // published website page couldn't be rewritten — worth saying, because
      // until it is, the page still shows a player for a video that no longer
      // exists.
      if (data.siteWarning) {
        setVideoDeleteError(String(data.siteWarning) + " Re-publish the boat to fix it.");
      }
      setVideos(prev => prev.filter(v => v.id !== videoId));
    } catch (e) {
      setVideoDeleteError(`Couldn't delete that video — ${e instanceof Error ? e.message : "please try again"}.`);
    } finally {
      setDeletingVideoIds(prev => { const next = new Set(prev); next.delete(videoId); return next; });
    }
  }

  async function toggleVideoSlideshow(videoId: string, current: boolean) {
    setVideos(prev => prev.map(v => v.id === videoId ? { ...v, in_slideshow: !current } : v));
    await supabase.from("videos").update({ in_slideshow: !current }).eq("id", videoId);
  }

  // Drag-to-reorder. Writes display_order = position for every video, the
  // same way the photo grid saves its order; every reader sorts on it.
  async function moveVideo(activeId: string, overId: string) {
    const before = videos;
    const oldIndex = before.findIndex(v => v.id === activeId);
    const newIndex = before.findIndex(v => v.id === overId);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(before, oldIndex, newIndex).map((v, idx) => ({ ...v, display_order: idx }));
    setVideos(next);
    setVideoOrderError(null);
    // .select() so an update that RLS silently filters out (no error, zero
    // rows) is caught rather than looking saved.
    const results = await Promise.all(
      next.map((v, idx) => supabase.from("videos").update({ display_order: idx }).eq("id", v.id).select("id"))
    );
    if (results.some(r => r.error || !r.data || r.data.length === 0)) {
      setVideos(before);
      setVideoOrderError("Couldn't save the new video order — please try again.");
    }
  }

  async function downloadVideo(videoId: string, filename: string | null) {
    // Signed by the server so it works wherever the file lives, with the
    // download disposition baked into the link — the a.download attribute is
    // ignored for cross-origin URLs, so the header is what actually makes the
    // browser save rather than play.
    setVideoDeleteError(null);
    const res = await fetch("/api/videos/signed-urls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId, asDownload: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) {
      // Failing silently here left a broker staring at a button that "did
      // nothing" — and guessing at reasons. Name the actual failure.
      setVideoDeleteError(
        `Couldn't start that download — ${data.error ?? `the server answered ${res.status}`}. Downloading your videos is always free; this is a technical problem, not a billing one.`
      );
      return;
    }
    const a = window.document.createElement("a");
    a.href = data.url;
    a.download = filename ?? "video.mp4";
    a.click();
  }

  /**
   * Share from my phone: the video as a file for the phone's share menu. The
   * videos table stores no file size, so the size cap is enforced by
   * fetchVideoFile from the response's Content-Length (and a running byte
   * count) before the file can fill the phone's memory. Plain playback link,
   * not the download one: both are fetchable, this one isn't an attachment.
   */
  async function getVideoFile(videoId: string, filename: string | null): Promise<File> {
    const res = await fetch("/api/videos/signed-urls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) throw new Error(data.error ?? `HTTP ${res.status}`);
    return fetchVideoFile(data.url, filename ?? "video.mp4");
  }

  /** Update one recipient row. */
  function setRecipientField(index: number, field: "name" | "email", value: string) {
    setSendRecipients((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  }

  /** Several addresses typed or pasted into one Email box become separate rows
   *  (names blank), capped at SEND_TO_CLIENT_MAX. */
  function splitRecipientRow(index: number, text: string): boolean {
    const emails = parseRecipientEmails(text);
    if (emails.length < 2) return false;
    setSendRecipients((prev) => {
      const before = prev.slice(0, index);
      const after = prev.slice(index + 1);
      const current = prev[index] ?? { name: "", email: "" };
      const added = emails.map((email, i) => ({ name: i === 0 ? current.name : "", email }));
      return before.concat(added, after).slice(0, SEND_TO_CLIENT_MAX);
    });
    return true;
  }

  async function refreshClientSends() {
    const { data: sends } = await supabase.from("client_sends")
      .select("id, client_email, client_name, sent_at, included_slideshow, document_count, message, open_count, last_opened_at, bounced_at, bounce_reason")
      .eq("listing_id", id)
      .order("sent_at", { ascending: false });
    if (sends) setClientSends(sends);
  }

  async function sendToClient() {
    const recipients = sendRecipients
      .map((r) => ({ name: r.name.trim(), email: r.email.trim() }))
      .filter((r) => r.email);
    if (recipients.length === 0) return;
    setSending(true);
    setSendError("");
    setSendSuccessText("");
    try {
      const res = await fetch("/api/email/send-to-client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: id,
          recipients,
          message: sendMessage,
          includeSlideshow: sendSlideshow,
          documentIds: Array.from(sendDocIds),
          videoIds: Array.from(sendVideoIds),
        }),
      });
      const data = await res.json().catch(() => ({} as { error?: string })) as {
        error?: string; sent?: number; failed?: { email: string; error: string }[];
      };
      if (!res.ok) {
        console.error("Send to client failed:", res.status, data.error);
        setSendError(
          (res.status === 403 || res.status === 400 || res.status === 429) && data.error
            ? data.error // plan-ended, bad address, too many, slow down: all written for brokers
            : res.status === 401
              ? "Your session has ended. Please sign in again, then resend."
              : recipients.length > 1
                ? "The emails couldn't be sent just now. Check the addresses and try again."
                : "The email couldn't be sent just now. Check the address and try again."
        );
        setSending(false);
        return;
      }
      // Any that went out show up in Sent History right away.
      void refreshClientSends();
      const failed = Array.isArray(data.failed) ? data.failed : [];
      const sent = typeof data.sent === "number" ? data.sent : recipients.length - failed.length;
      if (failed.length > 0) {
        // Keep the modal open with just the ones that didn't go.
        const failedKeys = failed.map((f) => f.email.toLowerCase());
        const kept = recipients.filter((r) => failedKeys.indexOf(r.email.toLowerCase()) !== -1);
        setSendRecipients(kept.length > 0 ? kept : [{ name: "", email: "" }]);
        setSendError(`Sent to ${sent} ${sent === 1 ? "client" : "clients"}. These didn't go: ${failed.map((f) => f.email).join(", ")}`);
        setSending(false);
        return;
      }
      setSendSuccessText(sent === 1 ? "Email sent successfully" : `Sent to ${sent} clients`);
      setSendSuccess(true);
      setTimeout(() => {
        setSendModal(false);
        setSendSuccess(false);
        setSendSuccessText("");
        setSendRecipients([{ name: "", email: "" }]);
        setSendMessage("");
        setSendSlideshow(true);
        setSendDocIds(new Set());
        setSendVideoIds(new Set());
      }, 2000);
    } catch (err) {
      console.error("Send to client request failed:", err);
      setSendError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  async function publishSlideshow() {
    setSlideshowWorking(true);
    // Same change as everywhere else Create Slideshow exists (src/lib/slideshowPublish.ts).
    const update = slideshowPublishUpdate(listing?.slideshow_slug);
    const slug = update.slideshow_slug;
    await supabase.from("listings").update(update).eq("id", id);
    setListing((prev) => prev ? { ...prev, slideshow_slug: slug, slideshow_published: true } : prev);
    setSlideshowWorking(false);
  }

  async function unpublishSlideshow() {
    setSlideshowWorking(true);
    await supabase.from("listings").update({ slideshow_published: false }).eq("id", id);
    setListing((prev) => prev ? { ...prev, slideshow_published: false } : prev);
    setSlideshowWorking(false);
  }

  // Broker veto over the Recently Photographed showcase (pocket listings).
  async function toggleShowcaseOptOut() {
    if (!listing || optOutBusy) return;
    const next = !listing.showcase_opt_out;
    setOptOutBusy(true);
    setListing((prev) => prev ? { ...prev, showcase_opt_out: next } : prev); // optimistic
    try {
      const res = await fetch(`/api/listings/${id}/showcase-optout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optOut: next }),
      });
      if (!res.ok) throw new Error();
      setMessage(next
        ? "Marked as a pocket listing — kept out of Recently Photographed."
        : "This boat can now appear in Recently Photographed.");
      setTimeout(() => setMessage(""), 3000);
    } catch {
      setListing((prev) => prev ? { ...prev, showcase_opt_out: !next } : prev); // revert
      setMessage("Couldn't update that. Please try again.");
      setTimeout(() => setMessage(""), 3000);
    } finally {
      setOptOutBusy(false);
    }
  }

  async function toggleShare() {
    if (sharingBusy) return;
    const next = !isShared;
    setSharingBusy(true);
    setIsShared(next); // optimistic
    setListing((prev) => prev ? { ...prev, is_shared: next } : prev);
    try {
      const res = await fetch(`/api/listings/${id}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shared: next }),
      });
      if (!res.ok) throw new Error();
      setMessage(next ? "Shared with the brokerage." : "Removed from brokerage sharing.");
      setTimeout(() => setMessage(""), 3000);
    } catch {
      setIsShared(!next); // revert
      setListing((prev) => prev ? { ...prev, is_shared: !next } : prev);
      setMessage("Couldn't update sharing. Please try again.");
      setTimeout(() => setMessage(""), 3000);
    } finally {
      setSharingBusy(false);
    }
  }

  // Text / Email share links: on a boat waiting for a company admin's slot,
  // take it first, then open the link.
  function slotGuardedLink(e: React.MouseEvent<HTMLAnchorElement>) {
    // Soft mode: count the boat in the background, open the link at once.
    if (!coverSlot.pendingSlot) { void coverSlot.ensure(); return; }
    e.preventDefault();
    const href = e.currentTarget.href;
    coverSlot.withSlot(() => { window.location.href = href; });
  }

  async function copyLink() {
    if (!listing?.slideshow_slug) return;
    if (!(await coverSlot.ensure())) return;
    const url = `${window.location.origin}/s/${listing.slideshow_slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setSlideshowCopied(true);
      setTimeout(() => setSlideshowCopied(false), 2000);
    } catch {
      setMessage(`Couldn't copy automatically. The link is ${url}`);
      setTimeout(() => setMessage(""), 6000);
    }
  }

  const visiblePhotos = photos.filter(p => p.is_visible);
  const selectedPhotos = photos.filter(p => photoActions.selectedIds.has(p.id));

  // Send to Client is a paid feature and needs something to deliver
  // (a published slideshow, a document, or a video).
  // Assistant wording for every no-plan gate on this page (null for brokers).
  // brokerName only comes back when the viewer isn't this listing's broker, so
  // a brokerage admin or portal admin gets the same named wording.
  const assistantGate = (isAssistant || brokerName != null) && !hasAccess(accessStatus) ? assistantPlanCopy(brokerName) : null;
  // The client slideshow, Send to Client and the Seller Report: a plan, or this
  // boat's first-send window. Every other tool asks hasAccess(accessStatus).
  const slideshowOpen = firstSendAllows(hasAccess(accessStatus), { first_send_until: firstSendUntil });
  const canSendToClient = !!listing && slideshowOpen && (listing.slideshow_published || documents.length > 0 || videos.length > 0);

  // ── Shared by both layouts: these were inline in the page's markup.
  /** Open Send to Client with a clean "Include in Email" list. */
  function openSendModal() {
    setSendSlideshow(!!listing?.slideshow_published);
    setSendDocIds(new Set());
    setSendVideoIds(new Set());
    setSendModal(true);
  }

  /** The phone's (or browser's) own share menu, with the slideshow link. */
  async function shareSlideshow() {
    if (!listing) return;
    if (!(await coverSlot.ensure())) return;
    const url = `${window.location.origin}/s/${listing.slideshow_slug}`;
    navigator.share({
      title: listing.vessel_name ?? "Yacht Listing",
      text: `Check out this listing: ${listing.vessel_name ?? ""}`,
      url,
    }).catch(() => {});
  }

  const slideshowUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/s/${listing?.slideshow_slug}`;
  const slideshowSmsHref = `sms:?body=${encodeURIComponent(`${listing?.vessel_name ?? "Yacht listing"} — view photos here: ${slideshowUrl}`)}`;
  const slideshowMailHref = `mailto:?subject=${encodeURIComponent(`${listing?.vessel_name ?? "Yacht"} — Photo Gallery`)}&body=${encodeURIComponent(`Please find the photo gallery for ${listing?.vessel_name ?? "this vessel"} at the link below:\n\n${slideshowUrl}`)}`;

  async function openDocumentInTab(storagePath: string) {
    const { data } = await supabase.storage.from("listing-documents").createSignedUrl(storagePath, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
  }

  return {
    id, loading, loadFailed, listing, mounted,
    // who is looking, and what the listing's plan allows
    isAdmin, isAssistant, isBrokerageAdmin, carouselOpen, filmOpen, accessStatus, assistantGate, firstSendUntil, slideshowOpen, canSendToClient, coverSlot,
    // messages
    message, setMessage, messageTone, messageAction, setMessageAction, flash, downloadMessages,
    // page-level drag
    dragOver, handlePageDragEnter, handlePageDragLeave, handlePageDragOver, handlePageDrop,
    // gates in front of uploads and downloads
    requireRights, showRightsModal, handleRightsAccept, handleRightsCancel,
    requireDownloadLicense, showDownloadLicense, handleDownloadLicenseAccept, handleDownloadLicenseCancel,
    // photos
    photoState, photoActions, photos, thumbs, heroPhotoId, heroFit, updateHeroFit, visiblePhotos, selectedPhotos,
    downloads, lightboxIndex, setLightboxIndex,
    // reels
    reelAllowance, downloadedOk, reelNudgeDismissed, dismissReelNudge,
    // videos
    videos, setVideos, uploadingVideo, videoUploadProgress, deletingVideoIds, videoInputRef, youtubeLinks,
    videoDeleteError, setVideoDeleteError, videoUploadError, setVideoUploadError, videoOrderError, setVideoOrderError,
    videoCodecNotices, setVideoCodecNotices, handleVideoFiles, deleteVideo, toggleVideoSlideshow, moveVideo, downloadVideo, getVideoFile,
    pendingVideoDelete, setPendingVideoDelete,
    // documents
    documents, uploadingDoc, docError, deletingDocIds, docInputRef, handleDocFiles, deleteDocument, downloadDocument,
    openPdfViewer, openDocumentInTab, pdfViewer, setPdfViewer, pendingDocDelete, setPendingDocDelete,
    // slideshow
    slideshowWorking, publishSlideshow, unpublishSlideshow, slideshowCopied, copyLink, shareSlideshow, slotGuardedLink,
    slideshowUrl, slideshowSmsHref, slideshowMailHref, qrRevealed, setQrRevealed,
    // send to client
    sendModal, setSendModal, openSendModal, sendRecipients, setSendRecipients, setRecipientField, splitRecipientRow, sendRecipientCount,
    sendMessage, setSendMessage, sendSlideshow, setSendSlideshow, sendDocIds, setSendDocIds, sendVideoIds, setSendVideoIds,
    sending, sendSuccess, sendSuccessText, sendError, setSendError, sendToClient,
    // who has looked
    clientSends, viewTimestamps, leads, markLead, TRACKED_SINCE,
    // brokerage sharing, pocket listing
    isShared, sharingBusy, toggleShare, optOutBusy, toggleShowcaseOptOut,
  };
}

export type BrokerListing = ReturnType<typeof useBrokerListing>;
/** Once the listing has loaded: what both layouts and every piece receive. */
export type LoadedListing = Omit<BrokerListing, "listing"> & { listing: NonNullable<BrokerListing["listing"]> };
