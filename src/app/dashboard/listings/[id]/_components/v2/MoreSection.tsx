"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import BoatShowCard from "@/components/BoatShowCard";
import DockCardButton from "@/components/DockCardButton";
import { useDescriptionLine } from "@/components/ListingReadyStrip";
import { Button, Card, cx } from "@/components/ui";
import { BILLING_PATH } from "@/lib/planValue";
import { hasAccess } from "@/lib/subscriptionAccess";
import type { LoadedListing } from "../useBrokerListing";
import { ANCHOR, PLAN_LINK, TOUCH, TOUCH_INSIDE } from "./styles";

const ListingQRCode = dynamic(() => import("@/components/ListingQRCode"), { ssr: false });

/** Section 4: the things needed now and then. */
export default function MoreSection({ m }: { m: LoadedListing }) {
  const {
    id, listing, videos, youtubeLinks, accessStatus, assistantGate, coverSlot, qrRevealed, setQrRevealed, flash,
    isBrokerageAdmin, isShared, sharingBusy, toggleShare, optOutBusy, toggleShowcaseOptOut,
  } = m;
  const hasPlan = hasAccess(accessStatus);
  const live = listing.slideshow_published && !!listing.slideshow_slug;
  const youtube = listing.youtube_url || null;
  // A video already on the page may carry the same link, with its own copy button.
  const youtubeOnVideo = !!youtube && videos.some((v) => youtubeLinks[v.id] === youtube);
  const line = useDescriptionLine(id, youtube);
  const onCopyFailed = (text: string) => flash(`Couldn't copy automatically. Here it is: ${text}`, "error", 8000);

  /** What stands where a slideshow tool would be. */
  const locked = !hasPlan
    ? assistantGate
      ? <span className="text-sm text-ink-600">{assistantGate.needs}</span>
      : <Link href={BILLING_PATH} className={PLAN_LINK}>With a plan &rarr;</Link>
    : !live
      ? <span className="text-sm text-ink-600">Publish the slideshow first</span>
      : null;

  const details = [
    listing.asking_price ? `$${listing.asking_price.toLocaleString("en-US")}` : "No asking price",
    listing.staterooms ? `${listing.staterooms} stateroom${listing.staterooms === 1 ? "" : "s"}` : null,
    listing.description ? "Description written" : "No description",
    listing.tour_url ? "360° tour linked" : "No 360° tour",
    youtube ? "YouTube link added" : "No YouTube link",
  ].filter(Boolean).join(" · ");

  return (
    <section id="more" aria-labelledby="more-title" className={`mt-12 ${ANCHOR}`}>
      <h2 id="more-title" className="text-xl font-semibold tracking-tight text-ink-950">More for this boat</h2>
      <Card className="mt-4 divide-y divide-hairline">
        <Row name="Dock card" line="Her photo, specs and a QR code, to print and leave aboard. Every scan is counted on the Seller Report.">
          {locked ?? <DockCardButton listingId={id} className="max-sm:[&>*]:min-h-11" />}
        </Row>

        <Row name="QR code" line="Opens the slideshow. For dock signs and flyers; every scan is tracked.">
          {locked ?? (coverSlot.pendingSlot && !qrRevealed
            ? <Button variant="secondary" className={TOUCH} onClick={() => coverSlot.withSlot(() => setQrRevealed(true))}>Show QR code</Button>
            : <div className={TOUCH_INSIDE}><ListingQRCode bare url={`https://portal.yachtpics.com/s/${listing.slideshow_slug}?src=qr`} vesselName={listing.vessel_name} /></div>)}
        </Row>

        {line && (
          <Row name="Description line" line={<span className="whitespace-pre-line [overflow-wrap:anywhere]">{`To paste into other listing sites:\n${line}`}</span>}>
            <CopyButton text={line} label="Copy line" onFailed={onCopyFailed} />
          </Row>
        )}

        {youtube && !youtubeOnVideo && (
          <Row name="YouTube link" line={<span className="[overflow-wrap:anywhere]">{youtube}</span>}>
            <CopyButton text={youtube} label="Copy YouTube link" onFailed={onCopyFailed} />
          </Row>
        )}

        {isBrokerageAdmin && (
          <Row name="Share with brokerage" line={isShared ? "Every broker in your brokerage can see this boat." : "Let every broker in your brokerage see this boat."}>
            <button
              type="button"
              role="switch"
              aria-checked={isShared}
              aria-label="Share with brokerage"
              onClick={toggleShare}
              disabled={sharingBusy}
              className="inline-flex h-11 w-14 items-center justify-center rounded-full disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              <span className={cx("relative inline-flex h-6 w-11 items-center rounded-full transition-colors", isShared ? "bg-ink-950" : "bg-ink-300")}>
                <span className={cx("inline-block h-5 w-5 rounded-full bg-white transition-transform", isShared ? "translate-x-[1.375rem]" : "translate-x-0.5")} />
              </span>
            </button>
          </Row>
        )}

        <label className="flex cursor-pointer items-center justify-between gap-4 px-5 py-4">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink-900">Pocket listing</span>
            <span className="mt-0.5 block text-sm text-ink-600">Keep this boat out of Recently Photographed and off yachtpics.com, even if YachtPics features it. Nothing else about your listing changes.</span>
          </span>
          <span className="flex h-11 w-14 shrink-0 items-center justify-center">
            <input
              type="checkbox"
              checked={listing.showcase_opt_out}
              disabled={optOutBusy}
              onChange={toggleShowcaseOptOut}
              className="h-5 w-5 rounded border-hairline-strong accent-ink-950 disabled:opacity-50"
            />
          </span>
        </label>

        <Row name="Boat details" line={details} />
      </Card>
      <BoatShowCard
        listingId={id}
        onMessage={(text, kind) => flash(text, kind, kind === "error" ? 8000 : 4000)}
        className={cx("mt-4", TOUCH_INSIDE, "max-sm:[&_a]:inline-flex max-sm:[&_a]:min-h-11 max-sm:[&_a]:items-center")}
      />
    </section>
  );
}

function Row({ name, line, children }: { name: string; line: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-x-6 gap-y-2 px-5 py-4">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-ink-900">{name}</h3>
        <p className="mt-0.5 text-sm text-ink-600">{line}</p>
      </div>
      {children && <div className="shrink-0 max-sm:flex max-sm:min-h-11 max-sm:items-center">{children}</div>}
    </div>
  );
}

function CopyButton({ text, label, onFailed }: { text: string; label: string; onFailed: (text: string) => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onFailed(text);
    }
  }
  return <Button variant="secondary" className={TOUCH} onClick={copy}>{copied ? "✓ Copied" : label}</Button>;
}
