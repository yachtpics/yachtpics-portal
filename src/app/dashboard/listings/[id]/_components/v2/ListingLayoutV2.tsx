"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import CoverSlotNotice from "@/components/CoverSlotNotice";
import { readinessItems } from "@/components/ListingReadiness";
import { ReelAfterDownloadCard, reelNudgeApplies } from "@/components/ListingReadyStrip";
import { DownloadToast, UncategorizedPrompt, UploadFailedNotice, UploadProgress } from "@/components/listing-photos";
import { hasAccess } from "@/lib/subscriptionAccess";
import type { LoadedListing } from "../useBrokerListing";
import NewLayoutNote from "../../../../_components/NewLayoutNote";
import AdvertiseSection from "./AdvertiseSection";
import JumpBar, { SECTIONS } from "./JumpBar";
import ListingHeader from "./ListingHeader";
import MoreSection from "./MoreSection";
import PhotosAndVideo from "./PhotosAndVideo";
import SendSection from "./SendSection";

/** Every place a link may point at, here and in emails already sent. */
const ANCHORS = SECTIONS.map((s) => s.id).concat(["photos", "videos", "documents", "slideshow", "sent-history", "inquiries", "engagement"]);

/**
 * The new listing page (Dec 21, 2026): what was delivered and one gold button,
 * then four parts with a jump bar. Same state and actions as CurrentLayout
 * (useBrokerListing), each job offered once.
 * Who gets it: src/lib/layoutV2/config.ts.
 */
export default function ListingLayoutV2({ m, note }: { m: LoadedListing; /** Say that the layout is new. */ note: boolean }) {
  const { id, reelAllowance, downloadedOk, reelNudgeDismissed, dismissReelNudge, photoActions, downloadMessages, coverSlot } = m;
  const root = useRef<HTMLDivElement>(null);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const onDuration = useCallback((videoId: string, seconds: number) => {
    setDurations((prev) => (prev[videoId] === seconds ? prev : { ...prev, [videoId]: seconds }));
  }, []);

  // The dashboard's <main> is overflow-auto, which would pin the jump bar to a
  // box that never scrolls. `clip` keeps wide content in without that; put back
  // on the way out, so no other page is touched.
  useEffect(() => {
    const main = root.current?.closest("main");
    if (!main) return;
    const before = { overflow: main.style.overflow, minWidth: main.style.minWidth };
    main.style.overflow = window.CSS?.supports?.("overflow", "clip") ? "clip" : "visible";
    main.style.minWidth = "0";
    return () => { main.style.overflow = before.overflow; main.style.minWidth = before.minWidth; };
  }, []);

  // Links into the page: #anything above, ?section=slideshow (emails), and
  // back from Stripe (?reel_service=started, whose note sits in Advertise).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash.slice(1);
    const target = params.get("section") === "slideshow" ? "slideshow"
      : params.get("reel_service") === "started" ? "advertise"
      : ANCHORS.indexOf(hash) !== -1 ? hash : null;
    if (!target) return;
    const t = window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    return () => window.clearTimeout(t);
  }, []);

  const showNudge = downloadedOk && !reelNudgeDismissed && reelNudgeApplies(reelAllowance);

  return (
    <div ref={root} className="mx-auto max-w-5xl max-sm:-mt-4">
      <NewLayoutNote show={note} className="mb-4 sm:mb-5" />
      <ListingHeader m={m} durations={durations} />

      {/* A refused slot is shown as a toast (below), wherever it happened. */}
      <CoverSlotNotice info={coverSlot.info} error={null} onDismissError={coverSlot.dismissError} className="mt-4" />
      {showNudge
        ? <div className="mt-4 [&>*]:mb-0"><ReelAfterDownloadCard quiet listingId={id} onDismiss={dismissReelNudge} /></div>
        : <NextStep m={m} />}

      <div className="sticky top-12 md:top-0 z-30 -mx-4 sm:-mx-6 mt-3 sm:mt-5 bg-ink-50 px-4 sm:px-6">
        <JumpBar />
        {/* Uploads can start from anywhere on the page, so their progress and questions stay in view. */}
        <div className="empty:hidden pt-3">
          <UploadProgress variant="broker" actions={photoActions} />
          <UploadFailedNotice variant="broker" actions={photoActions} />
          <UncategorizedPrompt actions={photoActions} quiet />
        </div>
      </div>

      <PhotosAndVideo m={m} durations={durations} onDuration={onDuration} />
      <SendSection m={m} />
      <AdvertiseSection m={m} />
      <MoreSection m={m} />

      {downloadMessages.element}
      <PageToast m={m} />
    </div>
  );
}

/** One quiet line, only while something essential is missing: the photos, then the slideshow. */
function NextStep({ m }: { m: LoadedListing }) {
  const { id, listing, visiblePhotos, heroPhotoId, videos, documents, accessStatus } = m;
  // Without a plan both are locked, and the page says so where they are.
  if (!hasAccess(accessStatus)) return null;
  const items = readinessItems({
    listingId: id,
    photoCount: visiblePhotos.length,
    uncategorized: 0,
    hasCover: !!heroPhotoId,
    published: !!listing.slideshow_published,
    hasVideo: videos.length > 0,
    hasDocs: documents.length > 0,
    hasTour: !!listing.tour_url,
    specs: listing,
  });
  const next = items.find((i) => !i.done && (i.key === "published" || (i.key === "photos" && visiblePhotos.length === 0)));
  if (!next) return null;
  return (
    <p className="mt-3 text-sm text-ink-600">
      Next: <Link href={next.href} className="inline-flex min-h-11 sm:min-h-0 items-center font-medium text-ink-900 underline underline-offset-4 hover:text-ink-950">{next.key === "photos" ? "Add the photos" : next.label}</Link>
    </p>
  );
}

/** After-action messages, fixed to the bottom of the screen like the download notes. One at a time. */
function PageToast({ m }: { m: LoadedListing }) {
  const { message, setMessage, messageTone, messageAction, setMessageAction, videoDeleteError, setVideoDeleteError, coverSlot } = m;
  if (message) {
    const action = messageAction && messageAction.text === message ? messageAction : null;
    return (
      <DownloadToast
        key={message}
        icon={messageTone !== "info"}
        message={{ kind: messageTone, text: message, action: action ? { label: action.label, run: action.run } : undefined }}
        onDismiss={() => { setMessage(""); setMessageAction(null); }}
      />
    );
  }
  if (videoDeleteError) return <DownloadToast key={videoDeleteError} message={{ kind: "error", text: videoDeleteError }} onDismiss={() => setVideoDeleteError(null)} />;
  if (coverSlot.error) return <DownloadToast key={coverSlot.error} message={{ kind: "error", text: coverSlot.error }} onDismiss={coverSlot.dismissError} />;
  return null;
}
