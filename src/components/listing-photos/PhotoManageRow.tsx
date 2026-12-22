"use client";

import { Button, MenuButton, type MenuItem } from "@/components/ui";
import { DownloadSizeSelect } from "./DownloadControls";
import { PhotoDownloadExtras } from "./PhotoDownloadPanel";
import { BulkCategoryOptions } from "./PhotoToolbar";
import type { ListingPhoto } from "./types";
import type { SizedDownloads } from "./useDownloads";
import type { PhotoActions } from "./usePhotoActions";

const SELECT = "min-h-11 sm:min-h-0 text-sm border border-hairline-strong rounded-ctl px-3 py-2.5 bg-white text-ink-700 focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-50";
const TOUCH = "min-h-11 sm:min-h-0";

/**
 * New listing layout (Dec 21, 2026): "Select" and a quiet "Manage photos" menu
 * above the grid. Everything PhotoToolbar and the lines over the current grid
 * offer, minus the bulk download (PhotoDownloadPanel has it). Delete all sits
 * last in the menu, apart; Delete N sits on its own at the far end of the row.
 */
export function PhotoManageRow({
  actions, photos, customCategories, aiConfigured, downloads, heroFit, onHeroFit, onAddFromFiles,
  onDownloadSelected, onZipSelected,
}: {
  actions: PhotoActions;
  photos: ListingPhoto[];
  customCategories: string[];
  aiConfigured: boolean;
  downloads: SizedDownloads;
  /** How the cover photo sits on the spec sheet. */
  heroFit: "fit" | "fill";
  onHeroFit: (mode: "fit" | "fill") => void;
  /** Files app / zip picker; null when this viewer can't add photos. */
  onAddFromFiles: (() => void) | null;
  onDownloadSelected: () => void;
  onZipSelected: () => void;
}) {
  const a = actions;
  const n = a.selectedIds.size;

  if (a.selectMode) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-medium text-ink-900 tabular-nums" aria-live="polite">{n} selected</span>
        <Button variant="secondary" className={TOUCH} onClick={a.selectAll}>Select all</Button>
        <Button variant="ghost" className={TOUCH} onClick={a.clearSelection}>Cancel</Button>
        {n > 0 && (
          <>
            <select aria-label="Assign a category to the selected photos" value={a.bulkCategory} onChange={(e) => a.setBulkCategory(e.target.value)} className={`${SELECT} max-w-[12rem]`}>
              <BulkCategoryOptions customCategories={customCategories} />
            </select>
            {a.bulkCategory && (
              <Button variant="secondary" className={TOUCH} onClick={a.applyBulkCategory} disabled={a.bulkCategorizing}>
                {a.bulkCategorizing ? "Applying…" : `Apply to ${n}`}
              </Button>
            )}
            <DownloadSizeSelect value={downloads.downloadSize} onChange={downloads.setDownloadSize} disabled={downloads.downloading} className={SELECT} />
            <Button variant="strong" className={TOUCH} onClick={onDownloadSelected} disabled={downloads.downloading}>
              {downloads.downloading ? downloads.downloadLabel ?? `Downloading... ${downloads.downloadProgress}%` : `Download ${n}`}
            </Button>
            <PhotoDownloadExtras downloads={downloads} onZip={onZipSelected} />
            <button
              type="button"
              onClick={() => a.setConfirmDeleteSelected(true)}
              disabled={a.deleting}
              className="ml-auto inline-flex min-h-11 items-center px-3 text-sm font-medium text-danger-600 hover:text-danger-700 disabled:opacity-50"
            >
              {a.deleting ? "Deleting..." : `Delete ${n}`}
            </button>
          </>
        )}
      </div>
    );
  }

  const unlabeled = photos.some((p) => !p.category || p.category === "Other");
  const items: MenuItem[] = [];
  if (onAddFromFiles) items.push({ key: "files", label: "Add from files or a zip", onSelect: onAddFromFiles });
  if (photos.length > 1) {
    if (aiConfigured) {
      items.push({
        key: "label",
        label: unlabeled ? "Label photos" : "Re-label photos",
        hint: unlabeled ? "Names the ones still marked Other" : "Only ones the Portal labeled",
        disabled: a.labeling,
        onSelect: () => { void a.labelWithAi(undefined, photos.every((p) => p.category && p.category !== "Other")); },
      });
    }
    items.push({ key: "sort", label: "Sort to standard order", hint: "Outside, up top, cockpit, engine room, then the interior", disabled: a.sorting, onSelect: () => { void a.sortToStandardOrder(); } });
  }
  items.push(
    { key: "fit", label: "Spec sheet cover: whole photo", checked: heroFit === "fit", onSelect: () => onHeroFit("fit") },
    { key: "fill", label: "Spec sheet cover: fill (may crop)", checked: heroFit === "fill", onSelect: () => onHeroFit("fill") },
    { key: "delete-all", label: "Delete all photos", danger: true, onSelect: () => a.setConfirmDeleteAll(true) },
  );
  const note = a.labeling ? "Labeling…" : a.sorting ? "Sorting…" : a.labelNote;

  return (
    <div className="flex flex-wrap items-center gap-x-1">
      {note && <span role="status" className="mr-2 text-sm text-ink-600">{note}</span>}
      <Button variant="ghost" className={`${TOUCH} font-medium max-sm:px-2.5`} onClick={() => a.setSelectMode(true)}>Select</Button>
      <MenuButton label="Manage photos" items={items} className="max-sm:px-2.5 max-sm:-mr-2.5">Manage photos</MenuButton>
    </div>
  );
}
