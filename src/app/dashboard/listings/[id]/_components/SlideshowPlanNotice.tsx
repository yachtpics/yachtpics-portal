"use client";

import Link from "next/link";
import { BILLING_PATH, PLAN_GATE_LINE, PLAN_GATE_LINK } from "@/lib/planValue";
import { hasAccess, noPlanHeadline } from "@/lib/subscriptionAccess";
import { firstSendEndLabel } from "@/lib/firstSendWindow";
import type { LoadedListing } from "./useBrokerListing";

/** A published slideshow without a plan: what still works, and what's off. */
export default function SlideshowPlanNotice({ m }: { m: LoadedListing }) {
  const { listing, assistantGate, accessStatus, slideshowOpen, firstSendUntil } = m;
  // In the boat's first-send window the slideshow works, so say until when.
  if (slideshowOpen && firstSendUntil) {
    if (!listing.slideshow_published) return null;
    return (
      <p className="mt-4 text-sm text-ink-600">
        {listing.vessel_name ? `${listing.vessel_name}’s` : "This boat’s"} slideshow is live through {firstSendEndLabel(firstSendUntil)}. Send it to a buyer today.{" "}
        {assistantGate
          ? `${assistantGate.needs} to stay live after that.`
          : <Link href={BILLING_PATH} className="font-medium text-ink-900 underline underline-offset-4 hover:text-ink-950">Keep it live with a plan.</Link>}
      </p>
    );
  }
  return (
    <>
      {listing.slideshow_published && assistantGate && (
        <div className="mt-4 px-4 py-3 rounded-lg text-sm bg-danger-50 border border-danger-200 text-danger-700">
          <span className="font-semibold">{assistantGate.headline}</span>{" "}
          You can still <span className="font-medium">Preview</span> this slideshow, but sending, sharing links and the QR code are off, and the link won&rsquo;t open for clients until {assistantGate.choosesOne}.{" "}
          <span className="text-danger-600">Downloading delivered photos always stays free.</span>
        </div>
      )}
      {listing.slideshow_published && !hasAccess(accessStatus) && !assistantGate && (
        <div className="mt-4 px-4 py-3 rounded-lg text-sm bg-danger-50 border border-danger-200 text-danger-700">
          <span className="font-semibold">{noPlanHeadline(accessStatus)}</span>{" "}
          You can still <span className="font-medium">Preview</span> your slideshow, but sending, sharing links and the QR code are off, and the link won&rsquo;t open for clients until {accessStatus === "trial_expired" ? "a plan is back" : "you choose a plan"}. Buyer slideshows are branded to you, with video, and sent from the Portal. {PLAN_GATE_LINE}{" "}
          <Link href={BILLING_PATH} className="font-semibold underline">{PLAN_GATE_LINK} →</Link>{" "}
          <span className="text-danger-600">Downloading your delivered photos always stays free.</span>
        </div>
      )}
    </>
  );
}
