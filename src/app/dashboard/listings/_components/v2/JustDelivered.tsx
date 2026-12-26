"use client";

import Link from "next/link";
import { Card } from "@/components/ui";
import { QUIET_LINK } from "../../[id]/_components/v2/styles";
import { useListingRow } from "../useListingRow";
import DownloadPhotosButton from "./DownloadPhotosButton";
import { filesLine, specLine } from "./words";
import type { Boat } from "./types";

/** The newest delivery, with the page's one gold button. */
export default function JustDelivered({ boat, on }: { boat: Boat; /** "December 18" */ on: string }) {
  const row = useListingRow(boat, "Download photos");
  const name = boat.vessel_name ?? "Untitled vessel";
  return (
    <Card className="mt-5 flex flex-col sm:flex-row sm:items-stretch">
      <Link href={row.href} onClick={row.handleOpen} tabIndex={-1} aria-hidden="true" className="block shrink-0 sm:w-[42%] lg:w-[390px] aspect-[3/2] overflow-hidden rounded-t-card sm:rounded-tr-none sm:rounded-l-card bg-ink-100">
        {boat.cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={boat.cover.url} alt="" className={`h-full w-full ${boat.cover.fit === "fill" ? "object-cover" : "object-contain"}`} />
        )}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col justify-center p-5 lg:px-8 lg:py-6">
        <p className="label-caps text-accent-700">Just delivered</p>
        <h2 className="mt-1.5 text-2xl sm:text-3xl font-light tracking-tight text-ink-950 [overflow-wrap:anywhere]">{name}</h2>
        <p className="mt-1 text-sm sm:text-base text-ink-600">{specLine(boat)}</p>
        <p className="mt-1 text-sm text-ink-700">{[filesLine(boat), `delivered ${on}`].filter(Boolean).join(" · ")}</p>
        <div className="mt-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-5 gap-y-1">
          <DownloadPhotosButton row={row} photos={boat.photos} label={`Download photos${boat.photos ? ` · ${boat.photos}` : ""}`} variant="primary" size="lg" className="w-full sm:w-auto lg:min-w-[230px]" />
          <Link href={row.href} onClick={row.handleOpen} aria-busy={row.isOpening} className={`${QUIET_LINK} justify-center`}>{row.isOpening ? "Opening…" : "Open listing"}</Link>
        </div>
        <p className="mt-1 sm:mt-2 text-xs text-ink-600 text-center sm:text-left">Size: {row.rowSizeInfo.label}</p>
      </div>
      {row.downloadMessages.element}
    </Card>
  );
}
