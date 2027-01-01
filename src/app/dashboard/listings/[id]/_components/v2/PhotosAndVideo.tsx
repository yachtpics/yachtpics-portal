"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import ShareFromPhone from "@/components/ShareFromPhone";
import SortableVideoList from "@/components/SortableVideoList";
import VideoDetailsEditor from "@/components/VideoDetailsEditor";
import VideoYouTubeLink from "@/components/VideoYouTubeLink";
import { Button, Card, MenuButton, buttonClasses, cx } from "@/components/ui";
import { PhotoManageRow } from "@/components/listing-photos";
import { BILLING_PATH, PLAN_GATE_LINE, PLAN_GATE_LINK } from "@/lib/planValue";
import { hasAccess } from "@/lib/subscriptionAccess";
import ListingPhotoGrid from "../ListingPhotoGrid";
import VideoNotices from "../VideoNotices";
import VideoPublish from "../VideoPublish";
import type { LoadedListing } from "../useBrokerListing";
import { videoName, clock } from "./ListingHeader";
import { ANCHOR, TOUCH, TOUCH_INSIDE } from "./styles";

/** Photos shown before "Show all": enough to know the set, short enough to scroll past. */
const FIRST_PHOTOS = 8;
/** Area chips shown before the rest go under "More areas". */
const FIRST_AREAS = 6;

const TEXT = "text-sm text-ink-600";
const PLAN_LINK = "font-medium text-accent-700 hover:underline";

/** Section 1: everything that was delivered. */
export default function PhotosAndVideo({ m, durations, onDuration }: {
  m: LoadedListing;
  durations: Record<string, number>;
  onDuration: (videoId: string, seconds: number) => void;
}) {
  return (
    <section id="files" aria-labelledby="files-title" className={`mt-4 sm:mt-8 ${ANCHOR}`}>
      <Photos m={m} />
      {/* Video gets the full width: a player you can actually watch in the page (Charlie, Dec 29). */}
      <div className="mt-6 grid gap-4 items-start">
        <Videos m={m} durations={durations} onDuration={onDuration} />
        <Documents m={m} />
      </div>
    </section>
  );
}

function Photos({ m }: { m: LoadedListing }) {
  const {
    photos, photoState, photoActions, downloads, heroFit, updateHeroFit, accessStatus, assistantGate,
    requireRights, requireDownloadLicense, selectedPhotos,
  } = m;
  const hasPlan = hasAccess(accessStatus);
  const [area, setArea] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  // Areas in the order the photos run, so the chips follow the walk-through.
  const areas = useMemo(() => {
    const n: Record<string, number> = {};
    const order: string[] = [];
    photos.forEach((p) => {
      const c = p.category || "Other";
      if (!n[c]) order.push(c);
      n[c] = (n[c] ?? 0) + 1;
    });
    return order.map((name) => ({ name, n: n[name] }));
  }, [photos]);
  // The area emptied (relabeled, deleted): back to everything.
  const at = area !== null && areas.some((a) => a.name === area) ? area : null;
  // Selecting needs every photo in reach: "Select all" takes them all.
  const everything = photoActions.selectMode || all || photos.length <= FIRST_PHOTOS + 4;
  const only = useMemo(() => {
    if (photoActions.selectMode) return null;
    if (at !== null) return new Set(photos.filter((p) => (p.category || "Other") === at).map((p) => p.id));
    return everything ? null : new Set(photos.slice(0, FIRST_PHOTOS).map((p) => p.id));
  }, [photos, at, everything, photoActions.selectMode]);

  const chip = (on: boolean) => cx(
    "shrink-0 rounded-full border px-3.5 min-h-11 sm:min-h-9 text-sm font-medium whitespace-nowrap transition-colors duration-fast ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
    on ? "border-ink-950 bg-ink-950 text-white" : "border-hairline-strong bg-white text-ink-700 hover:border-ink-400"
  );
  const rest = areas.slice(FIRST_AREAS);

  return (
    <div id="photos" className={ANCHOR}>
      <div className="flex flex-wrap items-center justify-between gap-x-1 sm:gap-x-4 gap-y-1">
        <h2 id="files-title" className="text-lg sm:text-xl font-semibold tracking-tight text-ink-950">Photos and video</h2>
        {photos.length > 0 && (
          <PhotoManageRow
            actions={photoActions}
            photos={photos}
            customCategories={photoState.customCategories}
            aiConfigured={photoState.aiConfigured}
            downloads={downloads}
            heroFit={heroFit}
            onHeroFit={updateHeroFit}
            onAddFromFiles={hasPlan ? () => requireRights(() => photoActions.anyFileInputRef.current?.click()) : null}
            onDownloadSelected={() => requireDownloadLicense(() => (downloads.saveToFolder ? downloads.saveToFolder(selectedPhotos, "select") : downloads.downloadPhotos(selectedPhotos, { via: "select" })))}
            onZipSelected={() => requireDownloadLicense(() => downloads.downloadPhotos(selectedPhotos, { via: "select" }))}
          />
        )}
      </div>

      {photos.length === 0 ? (
        <Card className="mt-3 px-5 py-10 text-center">
          <p className="text-sm font-medium text-ink-900">No photos yet</p>
          {hasPlan ? (
            <>
              <p className={`mt-1 ${TEXT}`}>Use Add photos above, or drag them anywhere on this page. JPG, PNG or a zip, from any source.</p>
              <Button variant="ghost" className={`mt-2 ${TOUCH}`} onClick={() => requireRights(() => photoActions.anyFileInputRef.current?.click())}>Add from files or a zip</Button>
            </>
          ) : <OwnPhotosGate assistantGate={assistantGate} />}
        </Card>
      ) : (
        <>
          {!photoActions.selectMode && areas.length > 1 && (
            <div className="mt-3 flex items-center gap-2" role="group" aria-label="Show photos of">
              <div className="flex min-w-0 gap-2 overflow-x-auto max-sm:-mx-4 max-sm:px-4 [scrollbar-width:none]">
                <button type="button" aria-pressed={at === null} onClick={() => setArea(null)} className={chip(at === null)}>All {photos.length}</button>
                {areas.map((a, i) => (
                  <button
                    key={a.name}
                    type="button"
                    aria-pressed={at === a.name}
                    onClick={() => setArea(a.name)}
                    className={cx(chip(at === a.name), i >= FIRST_AREAS && at !== a.name && "sm:hidden")}
                  >
                    {a.name} {a.n}
                  </button>
                ))}
              </div>
              {rest.length > 0 && (
                <span className="hidden sm:block shrink-0">
                  <MenuButton label="More areas" items={rest.map((a) => ({ key: a.name, label: `${a.name} ${a.n}`, checked: at === a.name, onSelect: () => setArea(a.name) }))}>More areas</MenuButton>
                </span>
              )}
            </div>
          )}

          <div className="mt-3">
            <ListingPhotoGrid m={m} view={{ calm: true, only }} />
          </div>

          {!photoActions.selectMode && at === null && photos.length > FIRST_PHOTOS + 4 && (
            <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className={buttonClasses("secondary", "md", "mt-3 w-full min-h-11")}>
              {all ? "Show fewer photos" : `Show all ${photos.length} photos`}
            </button>
          )}
          {!photoActions.selectMode && (
            hasPlan
              ? <p className="mt-3 text-sm text-ink-600">Drag photos to set the order buyers see them in. The cover (★) is used on the spec sheet and social posts; if none is set, it&rsquo;s the first photo.</p>
              : <OwnPhotosGate assistantGate={assistantGate} />
          )}
        </>
      )}
    </div>
  );
}

function OwnPhotosGate({ assistantGate }: { assistantGate: LoadedListing["assistantGate"] }) {
  return (
    <p className={`mt-3 ${TEXT}`}>
      Upload your own photos for boats we didn&rsquo;t shoot.{" "}
      {assistantGate ? assistantGate.offUntil : <>{PLAN_GATE_LINE}{" "}<Link href={BILLING_PATH} className={PLAN_LINK}>{PLAN_GATE_LINK} &rarr;</Link></>}
    </p>
  );
}

function CardTitle({ title, action }: { title: string; action: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-base font-semibold text-ink-950">{title}</h3>
      {action}
    </div>
  );
}

function Videos({ m, durations, onDuration }: { m: LoadedListing; durations: Record<string, number>; onDuration: (videoId: string, seconds: number) => void }) {
  const {
    videos, setVideos, uploadingVideo, videoUploadProgress, deletingVideoIds, videoInputRef, youtubeLinks, handleVideoFiles,
    toggleVideoSlideshow, moveVideo, getVideoFile, setPendingVideoDelete, accessStatus, assistantGate, requireRights,
  } = m;
  const hasPlan = hasAccess(accessStatus);
  return (
    <Card id="videos" className={`min-w-0 p-5 ${ANCHOR}`}>
      <CardTitle
        title="Video"
        action={
          <Button variant="secondary" className={TOUCH} disabled={uploadingVideo || !hasPlan} onClick={() => hasPlan && requireRights(() => videoInputRef.current?.click())}>
            {uploadingVideo ? `Uploading… ${videoUploadProgress}%` : "Upload a video"}
          </Button>
        }
      />
      <input ref={videoInputRef} type="file" accept="video/mp4,video/quicktime,.mp4,.mov" multiple className="hidden" onChange={(e) => handleVideoFiles(e.target.files)} />
      <div className="mt-3">
        <VideoNotices m={m} floating />
        {videos.length === 0 ? (
          <p className={TEXT}>
            {assistantGate
              ? <>No videos on this listing yet. Downloading delivered videos is always free; uploading your own is off {assistantGate.untilPlan}.</>
              : !hasPlan
                ? <>No videos on this listing yet. Downloading delivered videos is always free &mdash; <Link href={BILLING_PATH} className={PLAN_LINK}>subscribing</Link> is only needed to upload your own.</>
                : "No videos yet. MP4 or MOV."}
          </p>
        ) : (
          <SortableVideoList items={videos.filter((v) => !deletingVideoIds.has(v.id))} onMove={moveVideo}>
            {(video, handle) => (
              <div className="flex flex-col gap-3">
                {video.url && (
                  <video
                    src={video.url}
                    poster={video.posterUrl ?? undefined}
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={videoName(video)}
                    onLoadedMetadata={(e) => { const s = e.currentTarget.duration; if (Number.isFinite(s) && s > 0) onDuration(video.id, s); }}
                    className="aspect-video w-full max-w-3xl rounded-ctl bg-ink-950 object-contain"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-1">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink-900" title={video.filename ?? undefined}>{video.filename ?? "video.mp4"}</p>
                      <p className="mt-0.5 text-sm text-ink-600">
                        {[
                          durations[video.id] > 0 ? clock(durations[video.id]) : null,
                          new Date(video.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
                          video.in_slideshow ? null : "Hidden from slideshow",
                        ].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {handle}
                    <MenuButton
                      label={`More for ${videoName(video)}`}
                      items={[
                        { key: "slideshow", label: video.in_slideshow ? "Hide from slideshow" : "Show in slideshow", onSelect: () => { void toggleVideoSlideshow(video.id, video.in_slideshow); } },
                        { key: "delete", label: "Delete video", danger: true, onSelect: () => setPendingVideoDelete({ id: video.id, storagePath: video.storage_path, name: video.filename ?? "this video" }) },
                      ]}
                    />
                  </div>
                  <div className={cx(TOUCH_INSIDE, "max-sm:[&_a]:inline-flex max-sm:[&_a]:min-h-11 max-sm:[&_a]:items-center")}>
                    <VideoDetailsEditor
                      quiet
                      videoId={video.id}
                      title={video.title ?? null}
                      description={video.description ?? null}
                      onSaved={(next) => setVideos((prev) => prev.map((v) => (v.id === video.id ? { ...v, ...next } : v)))}
                    />
                    <VideoYouTubeLink url={youtubeLinks[video.id]} copyLabel="Copy YouTube link" />
                    <VideoPublish m={m} video={video} />
                    <ShareFromPhone variant="compact" getFile={() => getVideoFile(video.id, video.filename)} />
                  </div>
                </div>
              </div>
            )}
          </SortableVideoList>
        )}
      </div>
    </Card>
  );
}

function Documents({ m }: { m: LoadedListing }) {
  const {
    documents, uploadingDoc, docError, deletingDocIds, docInputRef, handleDocFiles, downloadDocument, openPdfViewer, openDocumentInTab,
    setPendingDocDelete, accessStatus, assistantGate, requireRights,
  } = m;
  const hasPlan = hasAccess(accessStatus);
  return (
    <Card id="documents" className={`min-w-0 p-5 ${ANCHOR}`}>
      <CardTitle
        title="Documents"
        action={
          <Button variant="secondary" className={TOUCH} disabled={uploadingDoc || !hasPlan} onClick={() => hasPlan && requireRights(() => docInputRef.current?.click())}>
            {uploadingDoc ? "Uploading…" : "Upload a PDF"}
          </Button>
        }
      />
      <input ref={docInputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => handleDocFiles(e.target.files)} />
      {docError && <p role="alert" className="mt-3 rounded-ctl border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">{docError}</p>}
      {documents.length === 0 ? (
        <p className={`mt-3 ${TEXT}`}>
          {hasPlan
            ? "No documents yet. Brochures and spec PDFs go here."
            : <>Add brochures and spec PDFs to the listing. {assistantGate ? assistantGate.offUntil : <>{PLAN_GATE_LINE}{" "}<Link href={BILLING_PATH} className={PLAN_LINK}>{PLAN_GATE_LINK}</Link></>}</>}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-hairline">
          {documents.filter((d) => !deletingDocIds.has(d.id)).map((doc) => {
            const name = doc.filename ?? "document.pdf";
            return (
              <li key={doc.id} className="flex flex-wrap items-center gap-x-1 py-2">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-medium text-ink-900" title={name}>{name}</p>
                  <p className="text-sm text-ink-600">{new Date(doc.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>
                </div>
                <div className="flex items-center max-sm:-ml-4">
                  <Button variant="ghost" className={TOUCH} aria-label={`View ${name}`} onClick={() => openPdfViewer(doc.storage_path, doc.filename)}>View</Button>
                  <Button variant="ghost" className={TOUCH} aria-label={`Download ${name}`} onClick={() => downloadDocument(doc.storage_path, doc.filename)}>Download</Button>
                  <MenuButton
                    label={`More for ${name}`}
                    items={[
                      { key: "tab", label: "Open in a new tab", onSelect: () => { void openDocumentInTab(doc.storage_path); } },
                      { key: "delete", label: "Delete document", danger: true, onSelect: () => setPendingDocDelete({ id: doc.id, storagePath: doc.storage_path, name: doc.filename ?? "this document" }) },
                    ]}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
