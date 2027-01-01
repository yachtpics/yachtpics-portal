"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { PhotoLightbox } from "@/components/listing-photos";
import { LAYOUT_CURRENT, LAYOUT_PARAM, LISTING_LAYOUT_V2_FOR_BROKERS, layoutRules, switchBackOpen } from "@/lib/layoutV2/config";
import LayoutSwitch from "../../../_components/LayoutSwitch";
import { AdminVerdictContext, type Verdict } from "./AdminVerdict";
import CurrentLayout from "./CurrentLayout";
import ListingDialogs from "./ListingDialogs";
import ListingSkeleton from "./ListingSkeleton";
import { useBrokerListing } from "./useBrokerListing";
import ListingLayoutV2 from "./v2/ListingLayoutV2";
import { ListingYouTubeContext, ReportYouTubeContext } from "./VideoPublish";
import type { BrokerYouTube } from "@/lib/publish/release";

/** How long a page that has to wait for the server's answer does, before settling for the layout brokers have by default. */
const VERDICT_WAIT_MS = 6000;

/**
 * The broker listing page: one set of state and actions (useBrokerListing),
 * one set of dialogs, and one of two layouts. Brokers and assistants get the
 * new one (LISTING_LAYOUT_V2_FOR_BROKERS) unless they have switched back; an
 * admin, once the server has confirmed it, gets it too (or ?layout=current). The rule: effectiveLayout in config.ts.
 */
export default function BrokerListingPage({ wantsCurrent, adminCheck }: {
  wantsCurrent: boolean;
  /** Server-rendered, streamed: reports through AdminVerdictContext and ReportYouTubeContext. */
  adminCheck: ReactNode;
}) {
  const m = useBrokerListing();
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [youtube, setYoutube] = useState<BrokerYouTube | null>(null);
  // Who waits, and only if the page's data beat the server's answer: an admin,
  // and everyone while they may switch back (their saved choice is the answer).
  const waiting = verdict === null && (m.isAdmin ? !wantsCurrent : switchBackOpen(layoutRules("listing")));
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => setVerdict((v) => v ?? { isAdmin: false, v2: LISTING_LAYOUT_V2_FOR_BROKERS, offer: null, note: false }), VERDICT_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [waiting]);

  return (
    <AdminVerdictContext.Provider value={setVerdict}>
      <ReportYouTubeContext.Provider value={setYoutube}>{adminCheck}</ReportYouTubeContext.Provider>
      <ListingYouTubeContext.Provider value={youtube}>{page()}</ListingYouTubeContext.Provider>
    </AdminVerdictContext.Provider>
  );

  function page() {
    const { listing, lightboxIndex } = m;
    // This — not loading.tsx — is what people actually see after clicking a boat.
    // It used to be the word "Loading..." in a small box, which is easy to read as
    // nothing having happened.
    if (m.loading) return <ListingSkeleton />;
    if (!listing) {
      if (!m.loadFailed) return null;
      return (
        <div className="px-4 sm:px-6 py-16 max-w-md mx-auto text-center">
          <h1 className="text-h2 text-ink-900">This listing isn&apos;t available</h1>
          <p className="text-sm text-ink-500 mt-2">It may have been removed, or it hasn&apos;t been shared with your account.</p>
          <Link href="/dashboard/listings" className="mt-6 inline-block text-sm font-medium text-accent-700 hover:text-accent-600 transition-colors duration-fast">
            &larr; Back to My Listings
          </Link>
        </div>
      );
    }
    if (waiting) return <ListingSkeleton />;

    const isAdmin = verdict?.isAdmin === true;
    const v2 = verdict?.v2 ?? LISTING_LAYOUT_V2_FOR_BROKERS;
    const loaded = { ...m, listing };
    const path = `/dashboard/listings/${m.id}`;

    return (
      <div
        className="px-4 sm:px-6 py-8 max-w-6xl mx-auto relative"
        onDragEnter={m.handlePageDragEnter}
        onDragLeave={m.handlePageDragLeave}
        onDragOver={m.handlePageDragOver}
        onDrop={m.handlePageDrop}
      >
        {/* Lightbox — shared with the admin page (src/components/listing-photos/Lightbox.tsx).
            A print on paper (ink-50); shows the stored 2000px copy, signed on demand. */}
        {lightboxIndex !== null && (
          <PhotoLightbox
            variant="broker"
            photos={m.photos}
            index={lightboxIndex}
            setIndex={m.setLightboxIndex}
            displayCopies={m.photoState.originals}
            signDisplayCopies={m.photoState.signDisplayCopies}
          />
        )}

        {/* Full-page drop overlay */}
        {m.dragOver && (
          <div className="absolute inset-0 z-50 bg-ink-950/85 border border-accent-500/60 rounded-card flex items-center justify-center pointer-events-none backdrop-blur-[2px]">
            <p className="text-accent-300 text-lg font-semibold tracking-wide">Drop photos to upload</p>
          </div>
        )}

        {isAdmin && (
          <PreviewStrip
            className={v2 ? "mx-auto max-w-5xl" : ""}
            text={LISTING_LAYOUT_V2_FOR_BROKERS
              ? (v2 ? "This is the page brokers see now." : "This is the previous layout.")
              : (v2 ? "New layout preview. Brokers still see the current page." : "This is the page brokers see today.")}
            href={v2 ? `${path}?${LAYOUT_PARAM}=${LAYOUT_CURRENT}` : path}
            link={!v2 ? "Back to the new layout" : LISTING_LAYOUT_V2_FOR_BROKERS ? "View the previous layout" : "View the current layout"}
          />
        )}

        {v2 ? <ListingLayoutV2 m={loaded} note={verdict?.note ?? false} /> : <CurrentLayout m={loaded} />}
        <LayoutSwitch offer={verdict?.offer ?? null} />

        <ListingDialogs m={loaded} />
      </div>
    );
  }
}

/** Admins only: which layout this is, and the way to the other one. */
function PreviewStrip({ text, href, link, className }: { text: string; href: string; link: string; className: string }) {
  return (
    <div className={`${className} mb-5 flex flex-wrap items-center justify-between gap-x-4 rounded-ctl border border-hairline bg-ink-100 px-3 sm:py-1.5 text-xs text-ink-600`}>
      <span className="pt-2 sm:pt-0">{text}</span>
      <Link href={href} scroll={false} className="inline-flex min-h-11 sm:min-h-0 items-center font-semibold text-ink-800 underline underline-offset-2 hover:text-ink-950">{link}</Link>
    </div>
  );
}
