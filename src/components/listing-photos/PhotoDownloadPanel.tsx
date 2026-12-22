"use client";

import { Button } from "@/components/ui";
import { DownloadSizeSelect, FolderDownloadHint } from "./DownloadControls";
import type { SizedDownloads } from "./useDownloads";

const LINK = "inline-flex min-h-11 sm:min-h-0 items-center text-sm text-ink-600 hover:text-ink-900 underline underline-offset-2 disabled:opacity-50";

/** Everything beside a photo download: as a zip, cancel, and the ways back to a folder. */
export function PhotoDownloadExtras({ downloads, onZip }: { downloads: SizedDownloads; onZip: () => void }) {
  const d = downloads;
  return (
    <>
      {d.saveToFolder && !d.downloading && <button type="button" onClick={onZip} className={LINK}>or as a .zip</button>}
      {d.savingToFolder && <button type="button" onClick={d.cancelDownload} className={LINK}>Cancel</button>}
      {!d.downloading && d.restoreFolder && <button type="button" onClick={d.restoreFolder} className={LINK}>Save straight to a folder instead</button>}
      {!d.downloading && d.retryToFolder && <button type="button" onClick={d.retryToFolder} className={LINK}>Save to a folder instead</button>}
    </>
  );
}

/**
 * New listing layout (Dec 21, 2026): "Download photos · N", the page's one
 * gold button, with the size under it. Same downloads as PhotoToolbar's
 * Download All: into a folder where the browser can, a zip where it can't.
 * The extras step aside while photos are being selected (the select row has them).
 */
export function PhotoDownloadPanel({ downloads, count, selecting, onDownload, onZip }: {
  downloads: SizedDownloads;
  count: number;
  selecting: boolean;
  /** The browser's best way: a folder, or a zip. */
  onDownload: () => void;
  onZip: () => void;
}) {
  const d = downloads;
  return (
    <div>
      <Button
        variant="primary"
        size="lg"
        onClick={onDownload}
        disabled={d.downloading || count === 0}
        title={d.saveToFolder ? "Pick a folder. The photos are saved straight into it" : undefined}
        className="w-full"
      >
        {d.downloading ? d.downloadLabel ?? `Downloading... ${d.downloadProgress}%` : `Download photos \u00b7 ${count}`}
      </Button>
      <div className="mt-1 sm:mt-2 flex flex-wrap items-center justify-center gap-x-4 text-sm text-ink-600">
        <label className="inline-flex items-center gap-1">
          Size:
          <DownloadSizeSelect
            value={d.downloadSize}
            onChange={d.setDownloadSize}
            disabled={d.downloading}
            className="min-h-11 sm:min-h-8 cursor-pointer rounded-ctl border-0 bg-transparent py-0 pl-1 pr-1 text-sm font-semibold text-ink-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50"
          />
        </label>
        {!selecting && <PhotoDownloadExtras downloads={d} onZip={onZip} />}
      </div>
      {count > 0 && <FolderDownloadHint show={!!d.saveToFolder} buttonName="Download photos" />}
    </div>
  );
}
