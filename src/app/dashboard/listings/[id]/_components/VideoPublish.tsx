"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import PublishDialog, { PublishSummary } from "@/components/PublishDialog";
import PublishToYouTube from "@/components/PublishToYouTube";
import type { BrokerYouTube } from "@/lib/publish/release";
import type { LoadedListing } from "./useBrokerListing";

/** Set by BrokerListingPage; receives the server's answer about this boat and YouTube. */
export const ReportYouTubeContext = createContext<(youtube: BrokerYouTube | null) => void>(() => {});
/** The answer. null (also until it arrives): this viewer has no Publish to YouTube. */
export const ListingYouTubeContext = createContext<BrokerYouTube | null>(null);

/** Rendered by page.tsx on the server: carries its answer to the page. Draws nothing. */
export function YouTubeVerdict({ youtube }: { youtube: BrokerYouTube | null }) {
  const report = useContext(ReportYouTubeContext);
  useEffect(() => { report(youtube); }, [report, youtube]);
  return null;
}

/** Under each of the boat's videos, in both layouts: Publish to YouTube, and where it has gone. */
export default function VideoPublish({ m, video }: { m: LoadedListing; video: LoadedListing["videos"][number] }) {
  const youtube = useContext(ListingYouTubeContext);
  const [open, setOpen] = useState(false);
  if (!youtube) return null;

  async function publish() {
    // A plan feature, so it counts like the others; not while it's open to everyone.
    if (youtube && !youtube.trial && !(await m.coverSlot.ensure())) return;
    setOpen(true);
  }

  return (
    <div className="mt-2">
      <PublishToYouTube youtube={youtube} gate={m.assistantGate} onPublish={() => void publish()} />
      <PublishSummary kind="listing_video" id={video.id} className="mt-2" />
      {open && createPortal(
        // Out of the sortable card, whose transform would trap a fixed dialog.
        <PublishDialog
          source={{ kind: "listing_video", id: video.id }}
          title={`${m.listing.vessel_name ?? "Listing"} \u00b7 ${video.title || video.filename || "Video"}`}
          defaultCaption=""
          onClose={() => setOpen(false)}
        />, document.body)}
    </div>
  );
}
