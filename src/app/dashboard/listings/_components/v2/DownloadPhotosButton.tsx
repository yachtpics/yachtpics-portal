"use client";

import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui";
import type { ListingRowState } from "../useListingRow";

/**
 * "Download photos": today's row download (into a folder where the browser
 * can, a zip where it can't, at the size the broker last picked). While a
 * folder is being filled the same button cancels it.
 */
export default function DownloadPhotosButton({ row, photos, label = "Download photos", variant, size, className }: {
  row: ListingRowState;
  photos: number | null;
  label?: string;
  variant: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  const { downloading, separateLabel, preparing, downloadProgress, downloadDone, doneNote, noPhotos, canFolder, rowSizeInfo, handleDownload } = row;
  const text = separateLabel !== null ? `${separateLabel} · Cancel`
    : downloading ? (preparing ? "Preparing…" : `Downloading ${downloadProgress}%`)
      : downloadDone ? `✓ Done${doneNote ? ` · ${doneNote.split(" ")[0]} at full size` : ""}`
        : noPhotos ? "No photos"
          : label;
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      disabled={photos === 0 || (downloading && separateLabel === null)}
      title={downloadDone && doneNote ? doneNote : `${canFolder ? "Pick a folder. The photos are saved straight into it" : "All photos in one zip"} · ${rowSizeInfo.label}. Change the size on the boat's page.`}
      onClick={() => { void handleDownload(canFolder ? "folder" : "zip"); }}
    >
      {text}
    </Button>
  );
}
