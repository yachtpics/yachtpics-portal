"use client";

import { useState } from "react";
import Link from "next/link";
import RowSendForm from "./RowSendForm";
import { STATUS_OPTIONS, useListingRow, type RowListing } from "./useListingRow";

const statusStyle: Record<string, string> = {
  active:   "bg-success-50 text-success-700",
  sold:     "bg-info-50 text-info-700",
  archived: "bg-ink-100 text-ink-500",
};

export default function ListingRow({ listing, showBroker, isCoBroker, locked, heroUrl = null, heroFit = "fit", shows }: { listing: RowListing; showBroker?: boolean; isCoBroker?: boolean; locked?: boolean; heroUrl?: string | null; heroFit?: "fit" | "fill"; shows?: string[] }) {
  const row = useListingRow(listing);
  const {
    status, statusOpen, setStatusOpen, saving, changeStatus, dropdownRef,
    downloading, downloadProgress, downloadDone, preparing, doneNote, noPhotos, separateLabel, cancelFolderSave,
    canFolder, folderAvail, restoreFolder, downloadMessages, rowSizeInfo, handleDownload,
    shareCopied, handleShare, isOpening, href, handleOpen,
    sendOpen, setSendOpen, setSendDone, setSendError, sendRef,
  } = row;

  // Hero photo — the listing's cover print on a paper ground. Resolved and
  // signed server-side in one batched pass (see listing_hero_photos), so the
  // list paints in a single shot instead of 2-3 round trips per row.
  const [heroLoaded, setHeroLoaded] = useState(false);

  const updated = new Date(listing.updated_at).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
  });

  const quickAction =
    "flex items-center gap-1 text-xs font-medium px-2.5 py-2.5 sm:py-1.5 rounded-ctl border transition-colors duration-fast ease-quiet " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";

  return (
    <div className="bg-white border border-hairline rounded-card shadow-elev-1 hover:shadow-elev-2 pr-3 sm:pr-4 flex items-stretch justify-between transition-shadow duration-base ease-quiet">
      {/* No overflow-hidden on the card: it clipped the Send and status menus,
          which open below the row. The photo clips itself (rounded-l-card). */}
      {/* Left — the photograph first, then the vessel */}
      <Link
        href={href}
        onClick={handleOpen}
        aria-busy={isOpening}
        className={`relative flex flex-1 min-w-0 items-stretch gap-3 sm:gap-4 pr-2 group transition-opacity duration-fast ease-quiet ${
          isOpening ? "opacity-55" : ""
        }`}
      >
        {/* Accent rule down the edge — the row's own "yes, I heard you". */}
        {isOpening && <span aria-hidden className="absolute left-0 top-0 bottom-0 w-0.5 bg-accent-500" />}
        {/* "fit" floats the whole print on the paper with its shadow; "fill" stays a
            flush edge-to-edge crop. Same hero_fit convention as the flyer. */}
        <div className="relative w-24 sm:w-32 shrink-0 self-stretch min-h-[4.5rem] bg-ink-50 border-r border-hairline overflow-hidden rounded-l-card flex items-center justify-center p-1">
          {/* Nothing to show at all — no photos, and no video still (an older
              video, or one the browser couldn't decode). A film icon reads
              better than an empty grey box. */}
          {!heroUrl && (
            <svg className="w-7 h-7 text-ink-300" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zM14.553 7.106A1 1 0 0014 8v4a1 1 0 00.553.894l2 1A1 1 0 0018 13V7a1 1 0 00-1.447-.894l-2 1z" />
            </svg>
          )}
          {heroUrl && (
            // Signed URL — raw <img> on purpose (never next/image).
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={heroUrl}
              alt={listing.vessel_name ?? "Listing photo"}
              loading="lazy"
              decoding="async"
              onLoad={() => setHeroLoaded(true)}
              ref={(el) => { if (el && el.complete && el.naturalWidth > 0) setHeroLoaded(true); }}
              className={`transition-opacity duration-base ease-quiet ${
                heroFit === "fit"
                  ? "max-h-full max-w-full object-contain rounded-[2px] shadow-print"
                  : "absolute inset-0 h-full w-full object-cover"
              } ${heroLoaded ? "opacity-100" : "opacity-0"}`}
            />
          )}
        </div>
        <div className="min-w-0 py-3.5 self-center">
          <p className="text-sm font-semibold text-ink-900 flex items-center gap-2 group-hover:text-ink-950">
            <span className="truncate">{listing.vessel_name ?? "Untitled vessel"}</span>
            {listing.is_shared && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-accent-500/10 text-accent-700 uppercase tracking-caps shrink-0">
                Shared
              </span>
            )}
            {isCoBroker && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-info-50 text-info-700 uppercase tracking-caps shrink-0">
                Co-broker
              </span>
            )}
            {(shows ?? []).map((sh) => (
              <span key={sh} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full border border-accent-300 text-accent-700 uppercase tracking-caps shrink-0">
                {sh}
              </span>
            ))}
          </p>
          {isOpening ? (
            <p className="text-xs text-accent-700 mt-0.5 flex items-center gap-1.5 font-medium">
              <svg className="w-3 h-3 animate-spin shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden>
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Opening…
            </p>
          ) : (
            <p className="text-xs text-ink-400 mt-0.5 truncate">
              {[
                listing.year,
                listing.make,
                listing.vessel_type,
                listing.length_ft ? `${listing.length_ft}′` : null,
                listing.location,
              ].filter(Boolean).join(" · ")}
            </p>
          )}
          {showBroker && listing.broker_name && (
            <p className="text-xs text-accent-700 mt-1 truncate">{listing.broker_name}</p>
          )}
        </div>
      </Link>

      {/* Right — quick actions + date + status */}
      <div className="flex items-center gap-2 shrink-0 py-3.5">

        {/* Share slideshow (only when published + active plan) */}
        {listing.slideshow_published && listing.slideshow_slug && !locked && (
          <button
            onClick={handleShare}
            title="Share the client slideshow link"
            className={`${quickAction} ${
              shareCopied
                ? "border-success-200 bg-success-50 text-success-700"
                : "border-hairline-strong bg-white text-ink-500 hover:border-accent-500 hover:text-ink-700"
            }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
            </svg>
            <span className="hidden sm:inline">{shareCopied ? "Copied" : "Share"}</span>
          </button>
        )}

        {/* Download Photos */}
        <div className="relative">
          <button
            onClick={() => handleDownload(canFolder ? "folder" : "zip")}
            disabled={downloading}
            title={downloadDone && doneNote ? doneNote : `${canFolder ? "Pick a folder — the photos are saved straight into it" : "Download all photos as ZIP"} · ${rowSizeInfo.label}. Change the size on the boat's page.`}
            className={`${quickAction}
              ${downloadDone
                ? "border-success-200 bg-success-50 text-success-700"
                : noPhotos
                  ? "border-warn-200 bg-warn-50 text-warn-700"
                  : "border-hairline-strong bg-white text-ink-500 hover:border-accent-500 hover:text-ink-700"
              }
              disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            {downloading ? (
              <>
                <svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span className="hidden sm:inline">{preparing ? "Preparing…" : `${downloadProgress}%`}</span>
              </>
            ) : downloadDone ? (
              <>
                <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
                <span className="hidden sm:inline">Done{doneNote ? <span className="font-normal"> · {doneNote.split(" ")[0]} at full size</span> : null}</span>
              </>
            ) : noPhotos ? (
              <>
                <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" /></svg>
                <span className="hidden sm:inline">No photos</span>
              </>
            ) : (
              <>
                <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                <span className="hidden sm:inline">Photos<span className="hidden lg:inline text-ink-400"> · {rowSizeInfo.short}</span></span>
              </>
            )}
          </button>
          {downloadMessages.element}
        </div>
        {!canFolder && folderAvail && !downloading && (
          // Plain downloads remembered on a browser that can save to a folder: the way back.
          <button
            onClick={restoreFolder}
            title="Save straight to a folder instead — Photos will ask for a folder again"
            className="text-xs text-ink-400 hover:text-ink-700 underline underline-offset-2 px-1"
          >
            folder
          </button>
        )}
        {canFolder && (
        // Chrome / Edge on a computer: "Photos" saves into a folder; this is
        // the zip instead — and Cancel while the folder save runs.
        <button
          onClick={() => (separateLabel !== null ? cancelFolderSave() : handleDownload("zip"))}
          disabled={downloading && separateLabel === null}
          title={separateLabel !== null ? "Cancel saving to the folder" : "Download all photos as one .zip instead"}
          className="text-xs text-ink-500 hover:text-ink-900 underline underline-offset-2 px-1 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <span className="hidden sm:inline">{separateLabel !== null ? `${separateLabel} · Cancel` : "zip"}</span>
          <span className="sm:hidden">{separateLabel !== null ? separateLabel : "zip"}</span>
        </button>
        )}

        {/* Send to Client — active plans only */}
        {!locked && (
        <div className="relative" ref={sendRef}>
          <button
            onClick={(e) => { e.preventDefault(); setSendOpen((o) => !o); setSendDone(false); setSendError(""); }}
            title="Send listing to a client"
            className={`${quickAction}
              ${sendOpen
                ? "border-accent-500 bg-accent-50 text-accent-700"
                : "border-hairline-strong bg-white text-ink-500 hover:border-accent-500 hover:text-ink-700"
              }`}
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path d="M2.003 5.884L10 9.882l7.997-3.998A2 2 0 0016 4H4a2 2 0 00-1.997 1.884z" />
              <path d="M18 8.118l-8 4-8-4V14a2 2 0 002 2h12a2 2 0 002-2V8.118z" />
            </svg>
            <span className="hidden sm:inline">Send</span>
          </button>

          {sendOpen && (
            <div className="absolute right-0 top-full mt-1.5 z-30 bg-white border border-hairline rounded-card shadow-elev-3 p-4 w-72">
              <RowSendForm row={row} includesSlideshow={!!listing.slideshow_published} />
            </div>
          )}
        </div>
        )}

        <p className="text-xs text-ink-400 hidden md:block">Updated {updated}</p>

        {/* Status badge */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={(e) => { e.preventDefault(); setStatusOpen((o) => !o); }}
            disabled={saving}
            className={`text-xs font-medium px-2.5 py-1 rounded-full transition-colors duration-fast cursor-pointer hover:opacity-80 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${statusStyle[status] ?? "bg-ink-100 text-ink-500"}`}
          >
            {saving ? "Saving…" : status}
          </button>

          {statusOpen && (
            <div className="absolute right-0 top-full mt-1.5 z-20 bg-white border border-hairline rounded-card shadow-elev-3 py-1 min-w-[110px]">
              {STATUS_OPTIONS.map((s) => (
                <button
                  key={s}
                  onClick={(e) => { e.preventDefault(); changeStatus(s); }}
                  className={`w-full text-left px-3 py-2 text-xs font-medium hover:bg-ink-50 transition-colors duration-fast ${s === status ? "text-accent-700" : "text-ink-700"}`}
                >
                  {s === status ? `✓ ${s}` : s}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
