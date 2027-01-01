"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { BILLING_PATH, PLAN_GATE_LINE, PLAN_GATE_LINK } from "@/lib/planValue";
import { hasAccess } from "@/lib/subscriptionAccess";
import VideoDetailsEditor from "@/components/VideoDetailsEditor";
import { reelPromoActive } from "@/lib/reelPromo";
import ListingEngagement from "@/components/ListingEngagement";
import ListingReadiness from "@/components/ListingReadiness";
import ListingReadyStrip, { ReelAfterDownloadCard, reelNudgeApplies } from "@/components/ListingReadyStrip";
import BoatShowCard from "@/components/BoatShowCard";
import DockCardButton from "@/components/DockCardButton";
import ReelServiceListingCard from "@/components/ReelServiceListingCard";
import SortableVideoList from "@/components/SortableVideoList";
import VideoYouTubeLink from "@/components/VideoYouTubeLink";
import ShareFromPhone from "@/components/ShareFromPhone";
import CoverSlotNotice from "@/components/CoverSlotNotice";
import {
  PhotoToolbar, DownloadSizeSelect, FolderDownloadHint, PhotoFileInputs, UploadProgress, UploadFailedNotice, UncategorizedPrompt,
} from "@/components/listing-photos";
import InquiryList from "./InquiryList";
import ListingPhotoGrid from "./ListingPhotoGrid";
import SentHistoryList from "./SentHistoryList";
import SlideshowPlanNotice from "./SlideshowPlanNotice";
import VideoNotices from "./VideoNotices";
import VideoPublish from "./VideoPublish";
import type { LoadedListing } from "./useBrokerListing";

// The QR card sits well down the page and only shows once a slideshow is
// published, so its encoder library (qrcode) is loaded on demand rather than
// shipped with the page's first bundle.
const ListingQRCode = dynamic(() => import("@/components/ListingQRCode"), { ssr: false });

/**
 * The listing page as brokers and assistants see it today. Moved here from
 * page.tsx unchanged (Dec 21, 2026) while the new layout is previewed; delete
 * it once LISTING_LAYOUT_V2_FOR_BROKERS (src/lib/layoutV2/config.ts) has flipped.
 */
export default function CurrentLayout({ m }: { m: LoadedListing }) {
  const {
    id, listing, isBrokerageAdmin, carouselOpen, filmOpen, accessStatus, assistantGate, slideshowOpen, canSendToClient, coverSlot,
    message, setMessage, messageTone, messageAction, setMessageAction, flash, downloadMessages, requireRights, requireDownloadLicense,
    photoState, photoActions, photos, thumbs, heroPhotoId, heroFit, updateHeroFit, visiblePhotos, selectedPhotos, downloads,
    reelAllowance, downloadedOk, reelNudgeDismissed, dismissReelNudge,
    videos, setVideos, uploadingVideo, videoUploadProgress, deletingVideoIds, videoInputRef, youtubeLinks, handleVideoFiles,
    toggleVideoSlideshow, moveVideo, downloadVideo, getVideoFile, setPendingVideoDelete,
    documents, uploadingDoc, docError, deletingDocIds, docInputRef, handleDocFiles, downloadDocument, openPdfViewer, openDocumentInTab,
    setPendingDocDelete, slideshowWorking, publishSlideshow, unpublishSlideshow, slideshowCopied, copyLink, shareSlideshow, slotGuardedLink,
    slideshowSmsHref, slideshowMailHref, qrRevealed, setQrRevealed, openSendModal, viewTimestamps, leads,
    isShared, sharingBusy, toggleShare, optOutBusy, toggleShowcaseOptOut,
  } = m;
  return (
    <>
      {/* Header */}
      <div className="mb-8 pb-6 border-b border-hairline flex items-start justify-between flex-wrap gap-3">
        <div>
          <Link href="/dashboard/listings" className="label-caps text-ink-400 hover:text-ink-600 transition-colors duration-fast">← My Listings</Link>
          <div className="flex items-center gap-3 mt-2 flex-wrap">
            <h1 className="text-display text-ink-900">{listing.vessel_name ?? "Untitled vessel"}</h1>
            <Link href={`/dashboard/listings/${id}/edit`} className="text-xs font-medium text-ink-500 hover:text-ink-900 border border-hairline-strong hover:border-ink-400 px-2.5 py-1 rounded-ctl transition-colors duration-fast">
              Edit
            </Link>
            <a href={`/print/listing/${id}`} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-ink-500 hover:text-ink-900 border border-hairline-strong hover:border-ink-400 px-2.5 py-1 rounded-ctl transition-colors duration-fast">
              Spec Sheet
            </a>
            <Link href={`/dashboard/listings/${id}/social`} className="text-xs font-medium text-ink-500 hover:text-ink-900 border border-hairline-strong hover:border-ink-400 px-2.5 py-1 rounded-ctl transition-colors duration-fast">
              Social Post
            </Link>
            {/* Flagged while the open house runs — a tool nobody knows about
                gets used by nobody, and this is the fortnight it has to land. */}
            <Link
              href={`/dashboard/listings/${id}/reel`}
              className={`text-xs font-medium px-2.5 py-1 rounded-ctl transition-colors duration-fast border ${
                reelPromoActive()
                  ? "text-ink-900 bg-accent-50 border-accent-300 hover:border-accent-500"
                  : "text-ink-500 hover:text-ink-900 border-hairline-strong hover:border-ink-400"
              }`}
            >
              Reel
              {reelPromoActive() && <span className="ml-1.5 text-[10px] font-bold uppercase tracking-wide text-accent-700">Free</span>}
            </Link>
            {carouselOpen && (
              <Link href={`/dashboard/listings/${id}/carousel`} className="text-xs font-medium text-ink-500 hover:text-ink-900 border border-hairline-strong hover:border-ink-400 px-2.5 py-1 rounded-ctl transition-colors duration-fast">
                Carousel
              </Link>
            )}
            {filmOpen && (
              <Link href={`/dashboard/listings/${id}/film`} className="text-xs font-medium text-ink-500 hover:text-ink-900 border border-hairline-strong hover:border-ink-400 px-2.5 py-1 rounded-ctl transition-colors duration-fast">
                Listing film
              </Link>
            )}
          </div>
          <p className="text-ink-500 text-sm mt-1">{[listing.year, listing.make, listing.vessel_type, listing.length_ft ? `${listing.length_ft}′` : null, listing.location].filter(Boolean).join(" · ")}</p>
          {isBrokerageAdmin && (
            <button
              onClick={toggleShare}
              disabled={sharingBusy}
              title={isShared ? "This boat is visible to every broker in your brokerage" : "Share this boat with every broker in your brokerage"}
              className={`mt-2 inline-flex items-center gap-2 text-xs font-medium pl-1.5 pr-3 py-1.5 rounded-full border transition-colors disabled:opacity-50 ${
                isShared
                  ? "border-accent-500 bg-accent-500/10 text-accent-700"
                  : "border-hairline-strong bg-white text-ink-500 hover:border-accent-500"
              }`}
            >
              <span className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${isShared ? "bg-accent-500" : "bg-ink-300"}`}>
                <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${isShared ? "translate-x-3.5" : "translate-x-0.5"}`} />
              </span>
              {isShared ? "Shared with brokerage" : "Share with brokerage"}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!photoActions.selectMode && (
            <button
              onClick={openSendModal}
              disabled={!canSendToClient}
              title={canSendToClient ? "Email this listing to a client" : (!slideshowOpen ? `Send this listing to a client from the Portal. ${assistantGate ? `${assistantGate.needs}.` : PLAN_GATE_LINE}` : "Publish your slideshow first to send it to a client")}
              className="bg-ink-950 hover:bg-ink-800 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-ink-950 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors"
            >
              Send to Client
            </button>
          )}
          <PhotoToolbar
            variant="broker"
            actions={photoActions}
            photoCount={photos.length}
            customCategories={photoState.customCategories}
            downloadAllCount={visiblePhotos.length}
            downloadBusy={downloads.downloading}
            busyLabel={downloads.downloadLabel ?? `Downloading... ${downloads.downloadProgress}%`}
            onDownloadAll={() => requireDownloadLicense(() => downloads.downloadPhotos(visiblePhotos))}
            onDownloadSelected={() => requireDownloadLicense(() => downloads.downloadPhotos(selectedPhotos, { via: "select" }))}
            sizeSelect={<DownloadSizeSelect value={downloads.downloadSize} onChange={downloads.setDownloadSize} disabled={downloads.downloading} />}
            onSaveToFolder={downloads.saveToFolder && (() => requireDownloadLicense(() => downloads.saveToFolder?.(visiblePhotos)))}
            onSaveToFolderSelected={downloads.saveToFolder && (() => requireDownloadLicense(() => downloads.saveToFolder?.(selectedPhotos, "select")))}
            onCancelDownload={downloads.savingToFolder ? downloads.cancelDownload : null}
            onRetryToFolder={downloads.retryToFolder}
            onRestoreFolder={downloads.restoreFolder}
          />

          {hasAccess(accessStatus) ? (
            <span className="inline-flex items-center gap-3">
              <button onClick={() => requireRights(() => photoActions.fileInputRef.current?.click())}
                className="bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors">
                + Add Photos
              </button>
              <button onClick={() => requireRights(() => photoActions.anyFileInputRef.current?.click())}
                className="text-sm text-ink-500 hover:text-ink-900 underline underline-offset-2 transition-colors"
                title="Pick from your Files app — Downloads, folders or a zip">
                From files / zip
              </button>
            </span>
          ) : assistantGate ? (
            <span
              aria-disabled="true"
              className="bg-ink-100 text-ink-400 text-sm font-semibold px-4 py-2.5 rounded-lg cursor-not-allowed border border-hairline-strong"
              title={`Upload your own photos for boats we didn't shoot. ${assistantGate.needs}.`}>
              + Add Photos
            </span>
          ) : (
            <Link href="/dashboard/billing"
              className="bg-ink-100 text-ink-400 text-sm font-semibold px-4 py-2.5 rounded-lg cursor-not-allowed border border-hairline-strong"
              title={`Upload your own photos for boats we didn't shoot. ${PLAN_GATE_LINE}`}>
              + Add Photos
            </Link>
          )}
        </div>
        <PhotoFileInputs actions={photoActions} />
      </div>
      {visiblePhotos.length > 0 && (
        <div className="-mt-2 mb-4">
          <FolderDownloadHint show={!!downloads.saveToFolder} />
        </div>
      )}

      {/* Office cover slots (Nov 25 2026): whose plan covers this boat, or why it's locked. */}
      <CoverSlotNotice info={coverSlot.info} error={coverSlot.error} onDismissError={coverSlot.dismissError} />

      {/* Ready for this boat (Nov 3) — reels, slideshow, Seller Report, dock card, listing links */}
      <ListingReadyStrip
        listingId={id}
        hasPlan={hasAccess(accessStatus)}
        slideshowOpen={slideshowOpen}
        assistantGate={assistantGate}
        slideshowPublished={!!listing.slideshow_published}
        slideshowSlug={listing.slideshow_slug}
        youtubeUrl={listing.youtube_url ?? null}
        allowance={reelAllowance}
        slideshowCopied={slideshowCopied}
        onSend={openSendModal}
        onCopySlideshowLink={copyLink}
        onMessage={(text, tone) => flash(text, tone, tone === "error" ? 8000 : 4000)}
      />

      {downloadedOk && !reelNudgeDismissed && reelNudgeApplies(reelAllowance) && (
        <ReelAfterDownloadCard listingId={id} onDismiss={dismissReelNudge} />
      )}

      {/* Readiness — what's done, what would make the listing land better */}
      <ListingReadiness
        listingId={id}
        photoCount={photos.filter((p) => p.is_visible).length}
        uncategorized={photos.filter((p) => p.is_visible && (!p.category || p.category === "Other")).length}
        hasCover={!!heroPhotoId}
        published={!!listing.slideshow_published}
        hasVideo={videos.length > 0}
        hasDocs={documents.length > 0}
        hasTour={!!listing.tour_url}
        specs={{ year: listing.year, length_ft: listing.length_ft, make: listing.make, asking_price: listing.asking_price, vessel_type: listing.vessel_type, location: listing.location, staterooms: listing.staterooms, description: listing.description }}
      />

      {slideshowOpen && !listing.slideshow_published && (
        <div className="mb-5 px-4 py-3 rounded-lg text-sm bg-warn-50 border border-warn-200 text-warn-800">
          <span className="font-semibold">Publish your slideshow to send this listing to a client.</span>{" "}
          Scroll to the <span className="font-medium">Client Slideshow</span> section below and click Create Slideshow — then the Send to Client button turns on.
        </div>
      )}

      {downloadMessages.element}

      {message && (
        <div
          role={messageTone === "error" ? "alert" : "status"}
          className={`mb-5 px-4 py-3 rounded-lg text-sm ${
            messageTone === "error"
              ? "bg-danger-50 border border-danger-200 text-danger-700"
              : messageTone === "info"
                ? "bg-ink-50 border border-hairline-strong text-ink-700"
                : "bg-success-50 border border-success-200 text-success-700"
          }`}
        >
          {message}
          {messageAction && messageAction.text === message && (
            <>
              {" "}
              <button
                onClick={() => { const run = messageAction.run; setMessage(""); setMessageAction(null); run(); }}
                className="font-semibold underline underline-offset-2 hover:text-ink-950"
              >
                {messageAction.label}
              </button>
            </>
          )}
        </div>
      )}

      {/* Boat shows — only while a show is coming up (FLIBS 2026). Mark the boat,
          add her dock / slip, download the dock card. Messages use the banner above. */}
      <BoatShowCard listingId={id} onMessage={(text, kind) => flash(text, kind, kind === "error" ? 8000 : 4000)} />

      {/* Reel Service (Oct 24) — add it for this boat ($179/mo, Stripe), see
          this month's count, cancel, or fix a failed payment. */}
      <ReelServiceListingCard listingId={id} onMessage={(text, kind) => flash(text, kind, kind === "error" ? 8000 : 6000)} />

      {/* Pocket-listing veto — keep this boat out of the Recently Photographed showcase */}
      <label className="mb-5 flex items-start gap-3 px-4 py-3 rounded-lg bg-white border border-hairline cursor-pointer">
        <input
          type="checkbox"
          checked={listing.showcase_opt_out}
          disabled={optOutBusy}
          onChange={toggleShowcaseOptOut}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-hairline-strong text-accent-600 focus:ring-accent-500 disabled:opacity-50"
        />
        <span className="text-sm text-ink-700">
          <span className="font-medium text-ink-900">Keep this a pocket listing</span>
          <span className="block text-xs text-ink-500 mt-0.5">
            Hide this boat from the portal-wide <span className="font-medium">Recently Photographed</span> showcase and keep it off yachtpics.com, even if YachtPics features it. Nothing else about your listing changes.
          </span>
        </span>
      </label>

      <UploadProgress variant="broker" actions={photoActions} />
      <UploadFailedNotice variant="broker" actions={photoActions} />

      {/* Category prompt — shown when photos can't be auto-categorized from filename */}
      <UncategorizedPrompt actions={photoActions} />

      <div id="photos" className="scroll-mt-24" />
      {photos.length === 0 ? (
        <div
          onClick={() => hasAccess(accessStatus) && requireRights(() => photoActions.fileInputRef.current?.click())}
          className={`border-2 border-dashed rounded-xl p-16 text-center transition-colors ${hasAccess(accessStatus) ? "border-hairline-strong cursor-pointer hover:border-accent-500" : "border-hairline cursor-default"}`}
        >
          {hasAccess(accessStatus) ? (
            <>
              <p className="text-ink-400 text-sm">No photos yet — drag here or click to upload</p>
              <p className="text-ink-300 text-xs mt-1">JPG, PNG · Any source — your own or YachtPics delivered</p>
            </>
          ) : (
            <>
              <p className="text-ink-400 text-sm">Upload your own photos for boats we didn&rsquo;t shoot.</p>
              {assistantGate
                ? <p className="text-ink-400 text-xs mt-1">{assistantGate.offUntil}</p>
                : <p className="text-ink-400 text-xs mt-1">{PLAN_GATE_LINE}{" "}<Link href={BILLING_PATH} className="text-accent-700 font-medium hover:underline">{PLAN_GATE_LINK} &#8594;</Link></p>}
            </>
          )}
        </div>
      ) : (
        <div>
          {!photoActions.selectMode && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-ink-400 flex-1 min-w-[220px]">
                Tap the <span className="text-accent-700">★</span> on a photo to make it the cover — that&apos;s the image used on the spec sheet and social posts. If none is set, the first photo is used.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-ink-400">Flyer cover:</span>
                <div className="inline-flex rounded-lg border border-hairline-strong overflow-hidden">
                  {(["fit", "fill"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => updateHeroFit(m)}
                      title={m === "fit" ? "Show the whole photo (no cropping)" : "Fill the space edge-to-edge (may crop)"}
                      className={`text-xs font-medium px-3 py-1.5 transition-colors ${
                        heroFit === m ? "bg-ink-950 text-white" : "bg-white text-ink-500 hover:text-ink-700"
                      }`}
                    >
                      {m === "fit" ? "Fit (show all)" : "Fill (crop)"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {photos.length > 1 && (
            <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
              <p className="text-xs text-ink-400">Drag photos to set the order buyers see them in.</p>
              <div className="flex items-center gap-2 flex-wrap">
                {photoActions.labelNote && <span className="text-xs text-ink-500">{photoActions.labelNote}</span>}
                {photoState.aiConfigured && (
                  <button
                    onClick={() => photoActions.labelWithAi(undefined, photos.every((p) => p.category && p.category !== "Other"))}
                    disabled={photoActions.labeling}
                    title={photos.some((p) => !p.category || p.category === "Other") ? "Let the model label the photos still marked Other" : "Re-label the photos the portal labeled (never ones you set or that were named in the file)"}
                    className="text-xs font-medium px-3 py-1.5 rounded-ctl border border-hairline-strong bg-white text-ink-600 hover:border-accent-500 hover:text-ink-900 transition-colors duration-fast ease-quiet disabled:opacity-50"
                  >
                    {photoActions.labeling ? "Labeling…" : photos.some((p) => !p.category || p.category === "Other") ? "Label photos" : "Re-label photos"}
                  </button>
                )}
                <button
                  onClick={photoActions.sortToStandardOrder}
                  disabled={photoActions.sorting}
                  title="Rewrite the order to the standard walk-through: outside, up top, cockpit, engine room, then the interior"
                  className="text-xs font-medium px-3 py-1.5 rounded-ctl border border-hairline-strong bg-white text-ink-600 hover:border-accent-500 hover:text-ink-900 transition-colors duration-fast ease-quiet disabled:opacity-50"
                >
                  {photoActions.sorting ? "Sorting…" : "Sort to standard order"}
                </button>
              </div>
            </div>
          )}
          <ListingPhotoGrid m={m} />

          {/* Drop zone strip — same plan rule as + Add Photos */}
          <div
            onClick={() => hasAccess(accessStatus) && requireRights(() => photoActions.fileInputRef.current?.click())}
            className={`mt-3 border-2 border-dashed rounded-xl py-4 text-center transition-colors ${hasAccess(accessStatus) ? "border-hairline-strong cursor-pointer hover:border-accent-500" : "border-hairline cursor-default"}`}
          >
            {hasAccess(accessStatus)
              ? <p className="text-ink-400 text-xs">Drag photos anywhere on this page, or click here to add more</p>
              : assistantGate
              ? <p className="text-ink-400 text-xs">Upload your own photos for boats we didn&rsquo;t shoot. {assistantGate.offUntil}</p>
              : <p className="text-ink-400 text-xs">Upload your own photos for boats we didn&rsquo;t shoot. {PLAN_GATE_LINE}{" "}<Link href={BILLING_PATH} className="text-accent-700 font-medium hover:underline">{PLAN_GATE_LINK} &#8594;</Link></p>}
          </div>
        </div>
      )}

      {/* Video section */}
      <div id="videos" className="mt-8 bg-white border border-hairline rounded-card shadow-elev-1 p-6 scroll-mt-24">
        <div className="flex items-start justify-between flex-wrap gap-4 mb-5">
          <div>
            <h2 className="label-caps text-ink-600">Listing Videos</h2>
            <p className="text-ink-500 text-sm mt-0.5">Upload MP4 video for this listing. Videos have their own tab in the client slideshow, in the order shown here — drag the grip to reorder.</p>
          </div>
          <button
            onClick={() => hasAccess(accessStatus) && requireRights(() => videoInputRef.current?.click())}
            disabled={uploadingVideo || !hasAccess(accessStatus)}
            className="bg-accent-500 hover:bg-accent-400 disabled:opacity-50 text-ink-950 text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
          >
            {uploadingVideo ? `Uploading… ${videoUploadProgress}%` : "Upload MP4"}
          </button>
          <input ref={videoInputRef} type="file" accept="video/mp4,video/quicktime,.mp4,.mov" multiple className="hidden" onChange={(e) => handleVideoFiles(e.target.files)} />
        </div>

        <VideoNotices m={m} />

        {videos.length === 0 ? (
          <div
            onClick={() => hasAccess(accessStatus) && requireRights(() => videoInputRef.current?.click())}
            className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors ${hasAccess(accessStatus) ? "border-hairline-strong cursor-pointer hover:border-accent-500" : "border-hairline cursor-default"}`}
          >
            {assistantGate
              ? <p className="text-ink-400 text-sm">
                  No videos on this listing yet. Downloading delivered videos is always free; uploading your own is off {assistantGate.untilPlan}.
                </p>
              : !hasAccess(accessStatus)
              ? <p className="text-ink-400 text-sm">
                  No videos on this listing yet. Downloading delivered videos is always free —{" "}
                  <Link href="/dashboard/billing" className="text-accent-700 font-medium hover:underline">subscribing</Link>{" "}
                  is only needed to upload your own.
                </p>
              : <p className="text-ink-400 text-sm">No videos yet — click to upload an MP4</p>
            }
          </div>
        ) : (
          <SortableVideoList items={videos.filter(v => !deletingVideoIds.has(v.id))} onMove={moveVideo}>
            {(video, handle) => (
              <div className="rounded-xl overflow-hidden border border-hairline-strong bg-white">
                {video.url && (
                  <video
                    src={video.url}
                    poster={video.posterUrl ?? undefined}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-[420px] bg-black"
                  />
                )}
                <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-ink-50">
                  {handle}
                  <div className="flex-1 basis-40 min-w-0">
                    <p className="text-sm font-medium text-ink-800 truncate">
                      {video.filename ?? "video.mp4"}
                      {!video.in_slideshow && <span className="ml-2 text-[11px] font-semibold text-ink-500 bg-ink-100 border border-hairline-strong rounded-full px-2 py-0.5">Hidden from slideshow</span>}
                    </p>
                    <p className="text-xs text-ink-400 mt-0.5">
                      {new Date(video.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    </p>
                    {/* What this video IS. Shown as the heading above it on the
                        website — "Aerial Drone Footage" beats a filename. */}
                    <div className="mt-1.5">
                      <VideoDetailsEditor
                        videoId={video.id}
                        title={video.title ?? null}
                        description={video.description ?? null}
                        onSaved={(next) =>
                          setVideos((prev) => prev.map((v) => (v.id === video.id ? { ...v, ...next } : v)))
                        }
                      />
                    </div>
                    <VideoYouTubeLink url={youtubeLinks[video.id]} />
                    <VideoPublish m={m} video={video} />
                  </div>
                  <button
                    onClick={() => toggleVideoSlideshow(video.id, video.in_slideshow)}
                    title={video.in_slideshow ? "Hide this video from the client slideshow" : "Show this video in the client slideshow"}
                    className="text-xs font-medium text-ink-500 hover:text-accent-700 transition-colors shrink-0"
                  >
                    {video.in_slideshow ? "Hide from slideshow" : "Show in slideshow"}
                  </button>
                  <button
                    onClick={() => downloadVideo(video.id, video.filename)}
                    className="text-xs font-medium text-ink-400 hover:text-ink-600 transition-colors shrink-0"
                  >
                    Download
                  </button>
                  <ShareFromPhone
                    variant="compact"
                    className="shrink-0"
                    getFile={() => getVideoFile(video.id, video.filename)}
                  />
                  <button
                    onClick={() => setPendingVideoDelete({
                      id: video.id,
                      storagePath: video.storage_path,
                      name: video.filename ?? "this video",
                    })}
                    className="text-xs font-medium text-danger-500 hover:text-danger-600 transition-colors shrink-0"
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}
          </SortableVideoList>
        )}
      </div>

      {/* Slideshow section */}
      <div id="slideshow" className="mt-8 bg-white border border-hairline rounded-card shadow-elev-1 p-6 scroll-mt-24">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <h2 className="label-caps text-ink-600">Client Slideshow</h2>
            <p className="text-ink-500 text-sm mt-0.5">
              Share a branded, full-screen photo presentation with your client.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {listing.slideshow_published && listing.slideshow_slug ? (
              <>
                <a
                  href={`/s/${listing.slideshow_slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-accent-700 hover:text-accent-600 font-medium transition-colors"
                >
                  Preview ↗
                </a>
                <button
                  onClick={unpublishSlideshow}
                  disabled={slideshowWorking}
                  className="bg-white border border-hairline-strong hover:border-danger-300 text-ink-500 hover:text-danger-600 text-sm font-medium px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
                >
                  Unpublish
                </button>
              </>
            ) : (
              // Publishing + previewing stays open even after the trial — brokers
              // can build and view their slideshow; sharing it is what's gated.
              <button
                onClick={publishSlideshow}
                disabled={slideshowWorking || photos.filter(p => p.is_visible).length === 0}
                className="bg-accent-500 hover:bg-accent-400 disabled:opacity-50 text-ink-950 text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
              >
                {slideshowWorking ? "Creating..." : "Create Slideshow"}
              </button>
            )}
          </div>
        </div>

        {listing.slideshow_published && listing.slideshow_slug && slideshowOpen && (
          <>
            {/* Link display */}
            <div className="mt-4 bg-ink-50 rounded-lg px-4 py-3 flex items-center justify-between gap-3">
              <p className="text-sm text-ink-500 truncate">
                {typeof window !== "undefined" ? window.location.origin : ""}/s/{listing.slideshow_slug}
              </p>
              <span className="shrink-0 text-xs font-medium bg-success-50 text-success-700 px-2 py-0.5 rounded-full">
                Live
              </span>
            </div>

            {/* Share buttons */}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={openSendModal}
                disabled={!slideshowOpen}
                title={slideshowOpen ? "Email this listing to a client" : `Send this listing to a client from the Portal. ${assistantGate ? `${assistantGate.needs}.` : PLAN_GATE_LINE}`}
                className="flex items-center gap-2 bg-accent-500 hover:bg-accent-400 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-accent-500 text-ink-950 text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                Send to Client
              </button>
              {"share" in navigator && (
                <button
                  onClick={shareSlideshow}
                  className="flex items-center gap-2 bg-ink-950 hover:bg-ink-800 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                  </svg>
                  Share
                </button>
              )}
              <a
                onClick={slotGuardedLink}
                href={slideshowSmsHref}
                className="flex items-center gap-2 bg-white border border-hairline-strong hover:border-accent-500 text-ink-700 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
                Text
              </a>
              <a
                onClick={slotGuardedLink}
                href={slideshowMailHref}
                className="flex items-center gap-2 bg-white border border-hairline-strong hover:border-accent-500 text-ink-700 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                Email
              </a>
              <button
                onClick={copyLink}
                className="flex items-center gap-2 bg-white border border-hairline-strong hover:border-accent-500 text-ink-700 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                {slideshowCopied ? "✓ Copied" : "Copy Link"}
              </button>
            </div>
          </>
        )}

        {/* Dock card (Nov 1) — a plan feature on the broker page (Nov 3,
            consistent with the Ready strip, whose "With a plan" tile covers
            free users). The admin listing page keeps its button. */}
        {listing.slideshow_published && listing.slideshow_slug && hasAccess(accessStatus) && (
          <div className="mt-3 flex items-center gap-3 flex-wrap">
            <DockCardButton listingId={id} />
            <p className="text-xs text-ink-500">Print it and leave it aboard. Every scan is counted on her Seller Report.</p>
          </div>
        )}

        <SlideshowPlanNotice m={m} />
      </div>

      {/* QR code — only when the slideshow is live and the plan is active.
          A boat still waiting for a company admin's slot shows a button first:
          showing the code is using the tool. */}
      {listing.slideshow_published && listing.slideshow_slug && hasAccess(accessStatus) && (
        <div className="mt-8">
          {coverSlot.pendingSlot && !qrRevealed ? (
            <button
              type="button"
              onClick={() => coverSlot.withSlot(() => setQrRevealed(true))}
              className="text-sm font-medium text-ink-700 border border-hairline-strong hover:border-accent-500 bg-white px-4 py-2 rounded-lg transition-colors"
            >
              Show QR code
            </button>
          ) : (
            <ListingQRCode url={`https://portal.yachtpics.com/s/${listing.slideshow_slug}?src=qr`} vesselName={listing.vessel_name} />
          )}
        </div>
      )}

      {/* Documents section */}
      <div id="documents" className="mt-8 bg-white border border-hairline rounded-card shadow-elev-1 p-6 scroll-mt-24">
        <div className="flex items-start justify-between flex-wrap gap-4 mb-5">
          <div>
            <h2 className="label-caps text-ink-600">Listing Documents</h2>
            <p className="text-ink-500 text-sm mt-0.5">Upload PDF brochures or spec sheets for this listing.</p>
          </div>
          <button
            onClick={() => hasAccess(accessStatus) && requireRights(() => docInputRef.current?.click())}
            disabled={uploadingDoc || !hasAccess(accessStatus)}
            className="bg-accent-500 hover:bg-accent-400 disabled:opacity-50 text-ink-950 text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
          >
            {uploadingDoc ? "Uploading…" : "Upload PDF"}
          </button>
          <input ref={docInputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => handleDocFiles(e.target.files)} />
        </div>

        {docError && (
          <div className="mb-4 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">
            {docError}
          </div>
        )}

        {documents.length === 0 ? (
          <div
            onClick={() => hasAccess(accessStatus) && requireRights(() => docInputRef.current?.click())}
            className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors ${hasAccess(accessStatus) ? "border-hairline-strong cursor-pointer hover:border-accent-500" : "border-hairline cursor-default"}`}
          >
            {assistantGate
              ? <p className="text-ink-400 text-sm">Add brochures and spec PDFs to the listing. {assistantGate.offUntil}</p>
              : !hasAccess(accessStatus)
              ? <p className="text-ink-400 text-sm">Add brochures and spec PDFs to the listing. {PLAN_GATE_LINE} <Link href={BILLING_PATH} className="text-accent-700 font-medium hover:underline">{PLAN_GATE_LINK}</Link></p>
              : <p className="text-ink-400 text-sm">No documents yet — click to upload a PDF</p>
            }
          </div>
        ) : (
          <div className="space-y-2">
            {documents.filter(d => !deletingDocIds.has(d.id)).map((doc) => (
              <div key={doc.id} className="flex items-center gap-3 bg-ink-50 rounded-lg px-4 py-3">
                <svg className="w-4 h-4 text-ink-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m6.75 12H9m6.75 3H9m1.5-9H9M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                </svg>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-ink-800 truncate">{doc.filename ?? "document.pdf"}</p>
                  <p className="text-xs text-ink-400 mt-0.5">
                    {new Date(doc.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </p>
                </div>
                <button
                  onClick={() => openPdfViewer(doc.storage_path, doc.filename)}
                  className="text-xs font-medium text-accent-700 hover:text-accent-600 transition-colors shrink-0"
                >
                  View
                </button>
                <button
                  onClick={() => openDocumentInTab(doc.storage_path)}
                  className="text-xs font-medium text-ink-400 hover:text-ink-600 transition-colors shrink-0"
                >
                  Open ↗
                </button>
                <button
                  onClick={() => downloadDocument(doc.storage_path, doc.filename)}
                  className="text-xs font-medium text-ink-400 hover:text-ink-600 transition-colors shrink-0"
                >
                  Download
                </button>
                <button
                  onClick={() => setPendingDocDelete({
                    id: doc.id,
                    storagePath: doc.storage_path,
                    name: doc.filename ?? "this document",
                  })}
                  className="text-xs font-medium text-danger-500 hover:text-danger-600 transition-colors shrink-0"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inquiries section */}
      <div className="mt-8 bg-white border border-hairline rounded-card shadow-elev-1">
        <div className="flex items-center justify-between px-6 py-4 border-b border-hairline">
          <div>
            <h2 className="label-caps text-ink-600">Inquiries ({leads.length})</h2>
            <p className="text-xs text-ink-400 mt-0.5">Buyers who reached out from this boat&apos;s slideshow.</p>
          </div>
          {leads.some((l) => l.status === "new") && (
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-warn-50 text-warn-700 border border-warn-200">
              {leads.filter((l) => l.status === "new").length} new
            </span>
          )}
        </div>
        <InquiryList m={m} />
      </div>

      {/* Engagement — who's looking, how long, at what */}
      <ListingEngagement listingId={id} thumbs={thumbs} />

      {/* Sent History section */}
      <div className="mt-8 bg-white border border-hairline rounded-card shadow-elev-1">
        <div className="flex items-center justify-between px-6 py-4 border-b border-hairline">
          <div>
            <h2 className="label-caps text-ink-600">Sent History</h2>
            <p className="text-ink-500 text-xs mt-0.5">Tracks emails sent with the &ldquo;Send to Client&rdquo; button. The &ldquo;Email&rdquo; button opens your own mail app, so those aren&rsquo;t listed here.</p>
          </div>
          <div className="flex items-center gap-3">
            {viewTimestamps.length > 0 && (
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink-500 bg-ink-50 border border-hairline-strong px-3 py-1.5 rounded-full">
                <svg className="w-3.5 h-3.5 text-accent-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                </svg>
                {viewTimestamps.length} total {viewTimestamps.length === 1 ? "view" : "views"}
              </span>
            )}
          </div>
        </div>
        <SentHistoryList m={m} emptyHint={"Use the “Send to Client” button in the Client Slideshow section to send a tracked email."} />
      </div>
    </>
  );
}
