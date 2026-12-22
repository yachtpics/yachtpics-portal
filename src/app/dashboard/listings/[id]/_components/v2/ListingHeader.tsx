"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, buttonClasses, type BadgeTone } from "@/components/ui";
import { PhotoDownloadPanel, PhotoFileInputs } from "@/components/listing-photos";
import { BILLING_PATH, PLAN_GATE_LINE } from "@/lib/planValue";
import { hasAccess } from "@/lib/subscriptionAccess";
import type { LoadedListing } from "../useBrokerListing";
import { QUIET_LINK, TOUCH } from "./styles";

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  sold: { label: "Sold", tone: "info" },
  archived: { label: "Archived", tone: "neutral" },
};

/** Video rows shown before "Show all". Most boats have one or two. */
const VIDEO_ROWS = 3;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function videoName(v: { title?: string | null; filename: string | null }): string {
  return v.title?.trim() || v.filename || "Listing video";
}

export function clock(seconds: number): string {
  const s = Math.round(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h > 0 ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

/** What the boat is, what was delivered, and the way to get it. */
export default function ListingHeader({ m, durations }: { m: LoadedListing; durations: Record<string, number> }) {
  const {
    id, listing, accessStatus, assistantGate, photos, visiblePhotos, videos, deletingVideoIds, documents, deletingDocIds,
    photoActions, downloads, requireRights, requireDownloadLicense, downloadVideo,
  } = m;
  const [allVideos, setAllVideos] = useState(false);
  const hasPlan = hasAccess(accessStatus);
  const status = STATUS[listing.status] ?? { label: listing.status, tone: "neutral" as BadgeTone };
  const vids = videos.filter((v) => !deletingVideoIds.has(v.id));
  const rows = allVideos || vids.length <= VIDEO_ROWS + 1 ? vids : vids.slice(0, VIDEO_ROWS);
  const docs = documents.filter((d) => !deletingDocIds.has(d.id)).length;
  const hidden = photos.length - visiblePhotos.length;
  const delivered = [
    count(visiblePhotos.length, "photo") + (hidden > 0 ? ` (${hidden} more hidden)` : ""),
    vids.length > 0 ? count(vids.length, "video") : null,
    docs > 0 ? count(docs, "document") : null,
  ].filter(Boolean).join(" · ");

  const addPhotos = () => requireRights(() => photoActions.fileInputRef.current?.click());
  const zip = () => requireDownloadLicense(() => downloads.downloadPhotos(visiblePhotos));
  const download = downloads.saveToFolder
    ? () => requireDownloadLicense(() => downloads.saveToFolder?.(visiblePhotos))
    : zip;

  return (
    <>
      <Link href="/dashboard/listings" className={QUIET_LINK}>&larr; My Listings</Link>
      <Card className="sm:mt-3 p-4 sm:p-8 flex flex-col lg:flex-row lg:items-center gap-2 sm:gap-6 lg:gap-10">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="min-w-0 text-3xl sm:text-4xl font-light tracking-tight text-ink-950 [overflow-wrap:anywhere]">{listing.vessel_name ?? "Untitled vessel"}</h1>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
          <p className="mt-1.5 text-base text-ink-600">
            {[listing.year, listing.make, listing.vessel_type, listing.length_ft ? `${listing.length_ft}′` : null, listing.location].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-3 sm:mt-4 text-sm text-ink-700">{delivered}</p>
          <div className="mt-1 sm:mt-3 flex flex-wrap gap-x-5">
            <Link href={`/dashboard/listings/${id}/edit`} className={QUIET_LINK}>Edit details</Link>
            <a href={`/print/listing/${id}`} target="_blank" rel="noopener noreferrer" className={QUIET_LINK}>Spec sheet</a>
            {hasPlan ? (
              photos.length > 0 && <button type="button" onClick={addPhotos} className={QUIET_LINK}>Add photos</button>
            ) : assistantGate ? (
              <span aria-disabled="true" title={`Upload your own photos for boats we didn't shoot. ${assistantGate.needs}.`} className="inline-flex min-h-11 sm:min-h-0 items-center text-sm font-medium text-ink-400 cursor-not-allowed">Add photos</span>
            ) : (
              <Link href={BILLING_PATH} title={`Upload your own photos for boats we didn't shoot. ${PLAN_GATE_LINE}`} className={QUIET_LINK}>Add photos</Link>
            )}
          </div>
        </div>

        <div className="w-full lg:w-[340px] shrink-0">
          {photos.length > 0 ? (
            <PhotoDownloadPanel downloads={downloads} count={visiblePhotos.length} selecting={photoActions.selectMode} onDownload={download} onZip={zip} />
          ) : hasPlan ? (
            <Button size="lg" className="w-full" onClick={addPhotos}>Add photos</Button>
          ) : null}

          {rows.length > 0 && (
            <ul className={photos.length > 0 || hasPlan ? "mt-3 border-t border-hairline divide-y divide-hairline" : "divide-y divide-hairline"}>
              {rows.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-3 py-3 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink-900" title={videoName(v)}>{videoName(v)}</p>
                    {durations[v.id] > 0 && <p className="text-sm text-ink-600 tabular-nums">{clock(durations[v.id])}</p>}
                  </div>
                  <Button variant="secondary" className={`shrink-0 ${TOUCH}`} aria-label={`Download video: ${videoName(v)}`} onClick={() => downloadVideo(v.id, v.filename)}>Download video</Button>
                </li>
              ))}
            </ul>
          )}
          {rows.length < vids.length && (
            <button type="button" onClick={() => setAllVideos(true)} className={buttonClasses("ghost", "md", `mt-1 w-full ${TOUCH}`)}>Show all {vids.length} videos</button>
          )}
        </div>
      </Card>
      <PhotoFileInputs actions={photoActions} />
    </>
  );
}
