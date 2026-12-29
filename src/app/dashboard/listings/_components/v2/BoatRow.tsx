"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Badge, Button, MenuButton, cx, type BadgeTone, type MenuItem } from "@/components/ui";
import { TOUCH, TOUCH_INSIDE } from "../../[id]/_components/v2/styles";
import RowSendForm from "../RowSendForm";
import { STATUS_OPTIONS, useListingRow, type ListingRowState } from "../useListingRow";
import DownloadPhotosButton from "./DownloadPhotosButton";
import { filesLine, specLine } from "./words";
import type { Boat } from "./types";

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  sold: { label: "Sold", tone: "info" },
  archived: { label: "Archived", tone: "neutral" },
};

/** One boat: open her, download her photos, send her. Everything else is under More. */
export default function BoatRow({ boat }: { boat: Boat }) {
  const row = useListingRow(boat, "Download photos");
  const more = useMoreItems(boat, row);
  const status = STATUS[row.status] ?? { label: row.status, tone: "neutral" as BadgeTone };
  const files = filesLine(boat);

  return (
    // No overflow-hidden here: the Send box and the More menu open past the card's edge.
    <div className="rounded-card border border-hairline bg-white shadow-elev-1 transition-shadow duration-base ease-quiet hover:shadow-elev-2 lg:flex lg:items-stretch">
      <Link
        href={row.href}
        onClick={row.handleOpen}
        aria-busy={row.isOpening}
        className={cx(
          "group flex min-w-0 flex-1 items-stretch gap-3.5 sm:gap-4 pr-3 rounded-card transition-opacity duration-fast ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500",
          row.isOpening && "opacity-55"
        )}
      >
        <div className="relative flex w-28 sm:w-36 min-h-[5.5rem] shrink-0 items-center justify-center overflow-hidden rounded-tl-card lg:rounded-l-card border-r border-hairline bg-ink-50">
          {boat.cover ? (
            // Signed link: a plain <img> on purpose (never next/image).
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={boat.cover.url}
              alt=""
              loading="lazy"
              decoding="async"
              className={cx("absolute", boat.cover.fit === "fill" ? "inset-0 h-full w-full object-cover" : "inset-1 h-[calc(100%-0.5rem)] w-[calc(100%-0.5rem)] object-contain")}
            />
          ) : (
            <span className="text-xs text-ink-500">No photo</span>
          )}
        </div>
        <div className="min-w-0 flex-1 self-center py-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 text-base font-semibold text-ink-950 [overflow-wrap:anywhere]">{boat.vessel_name ?? "Untitled vessel"}</p>
            <Badge tone={status.tone}>{row.saving ? "Saving…" : status.label}</Badge>
            {boat.is_shared && <Badge>Shared</Badge>}
            {boat.isCoBroker && <Badge>Co-broker</Badge>}
            {boat.shows.map((s) => <Badge key={s} tone="accent" className="normal-case">{s}</Badge>)}
          </div>
          <p className="mt-0.5 truncate text-sm text-ink-600">{row.isOpening ? "Opening…" : specLine(boat)}</p>
          {boat.showBroker && boat.broker_name && <p className="text-sm text-ink-600 truncate">{boat.broker_name}</p>}
          {(files || boat.note) && (
            <p className="mt-0.5 text-sm text-ink-700">
              {files}
              {files && boat.note && <span className="max-sm:hidden"> · </span>}
              {boat.note && <span className={cx("max-sm:block", boat.note.good ? "font-semibold text-success-700" : "text-ink-600")}>{boat.note.text}</span>}
            </p>
          )}
          {boat.seen && <p className="mt-0.5 text-sm text-ink-600">{boat.seen}</p>}
        </div>
      </Link>

      <div className="flex flex-wrap items-center gap-2 border-t border-hairline p-3 lg:flex-nowrap lg:border-t-0 lg:pl-0">
        <DownloadPhotosButton row={row} photos={boat.photos} variant="secondary" className={cx("flex-1 lg:flex-none px-3 lg:min-w-[9.5rem]", TOUCH)} />
        {!boat.locked && <SendButton boat={boat} row={row} />}
        <MenuButton label={`More for ${boat.vessel_name ?? "this boat"}`} items={more} className="px-2 lg:min-h-10">
          <span aria-live="polite">{row.shareCopied ? "Link copied" : "More"}</span>
        </MenuButton>
      </div>
      {row.downloadMessages.element}
    </div>
  );
}

/** Send, and the short form it opens: under the buttons, inside the card, on a phone; a small box over the page on a computer. */
function SendButton({ boat, row }: { boat: Boat; row: ListingRowState }) {
  const { sendOpen, setSendOpen, setSendDone, setSendError, sendRef } = row;
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Low on the screen the form opens past the edge: bring all of it into view.
  useEffect(() => { if (sendOpen) box.current?.scrollIntoView({ block: "nearest" }); }, [sendOpen]);
  return (
    <div
      className="contents lg:block lg:relative"
      ref={sendRef}
      onKeyDown={(e) => { if (e.key === "Escape" && sendOpen) { setSendOpen(false); trigger.current?.focus(); } }}
    >
      <Button
        ref={trigger}
        variant="secondary"
        aria-expanded={sendOpen}
        className={cx("flex-1 lg:flex-none", TOUCH)}
        onClick={() => { setSendOpen((o) => !o); setSendDone(false); setSendError(""); }}
      >
        Send
      </Button>
      {sendOpen && (
        <div ref={box} className={cx("order-last w-full scroll-mb-24 md:scroll-mb-6 border-t border-hairline pt-4 mt-1 lg:absolute lg:right-0 lg:top-full lg:z-30 lg:mt-1.5 lg:w-80 lg:rounded-card lg:border lg:bg-white lg:p-4 lg:shadow-elev-3", TOUCH_INSIDE)}>
          <RowSendForm row={row} includesSlideshow={!!boat.slideshow_published} v2 />
        </div>
      )}
    </div>
  );
}

/** Everything else today's row can do, plus the boat's videos. */
function useMoreItems(boat: Boat, row: ListingRowState): MenuItem[] {
  const router = useRouter();
  const items: MenuItem[] = [];
  if (boat.slideshow_published && boat.slideshow_slug && !boat.locked) {
    items.push({ key: "share", label: "Share slideshow link", onSelect: () => { void row.handleShare(); } });
  }
  if (row.canFolder && boat.photos !== 0) {
    items.push({ key: "zip", label: "Download photos as a zip", hint: row.rowSizeInfo.label, disabled: row.downloading, onSelect: () => { void row.handleDownload("zip"); } });
  }
  if (!row.canFolder && row.folderAvail && !row.downloading) {
    items.push({ key: "folder", label: "Save photos to a folder again", hint: "Download photos will ask for a folder", onSelect: row.restoreFolder });
  }
  if (boat.videos.length === 1) {
    items.push({ key: "video", label: "Download video", onSelect: () => { void downloadVideo(boat.videos[0], row); } });
  } else if (boat.videos.length > 1) {
    items.push({ key: "video", label: `See ${boat.videos.length} videos`, hint: "Download them one at a time", onSelect: () => router.push(`${row.href}#videos`) });
  }
  STATUS_OPTIONS.forEach((s) => {
    items.push({ key: s, label: `${s === row.status ? "Marked" : "Mark as"} ${s}`, checked: s === row.status, disabled: row.saving, onSelect: () => { void row.changeStatus(s); } });
  });
  return items;
}

/** The listing page's video download: a link signed by the server that saves instead of playing. */
async function downloadVideo(video: Boat["videos"][number], row: ListingRowState) {
  const res = await fetch("/api/videos/signed-urls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoId: video.id, asDownload: true }),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as { url?: string; error?: string } | null;
  if (!res?.ok || !data?.url) {
    row.showDownloadError("The video couldn't be downloaded.", data?.error ?? "Please try again in a moment.");
    return;
  }
  const a = document.createElement("a");
  a.href = data.url;
  a.download = video.filename ?? "video.mp4";
  a.click();
}
