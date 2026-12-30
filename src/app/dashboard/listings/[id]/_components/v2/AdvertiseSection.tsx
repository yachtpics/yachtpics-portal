"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { reelAllowanceLine } from "@/components/ListingReadyStrip";
import ReelServiceListingCard from "@/components/ReelServiceListingCard";
import { Badge, Card } from "@/components/ui";
import { BILLING_PATH } from "@/lib/planValue";
import { reelPromoActive } from "@/lib/reelPromo";
import type { LoadedListing } from "../useBrokerListing";
import { ANCHOR, TOUCH_INSIDE } from "./styles";

/** Section 3: posts for the broker's own accounts. */
export default function AdvertiseSection({ m }: { m: LoadedListing }) {
  const { id, reelAllowance, carouselOpen, filmOpen, assistantGate, flash } = m;
  const base = `/dashboard/listings/${id}`;
  const reels = reelAllowanceLine(reelAllowance);
  return (
    <section id="advertise" aria-labelledby="advertise-title" className={`mt-12 ${ANCHOR}`}>
      <h2 id="advertise-title" className="text-xl font-semibold tracking-tight text-ink-950">Advertise</h2>
      <p className="mt-1 text-sm text-ink-600">Ready-made posts for your own accounts.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]">
        <Tool
          name="Reel"
          badge={reelPromoActive() ? <Badge tone="accent">Free</Badge> : null}
          line="A short vertical video with music, made from the photos."
          href={`${base}/reel`}
          action="Make a reel"
          note={
            <>
              {reels.text}
              {reels.more && (assistantGate
                ? <>. {assistantGate.needs}</>
                : <>. <Link href={BILLING_PATH} className="relative z-10 font-medium text-accent-700 hover:underline">More with a plan</Link></>)}
            </>
          }
        />
        {carouselOpen && (
          <Tool name="Carousel" line="A swipeable photo post with a cover and your contact card." href={`${base}/carousel`} action="Make a carousel" />
        )}
        {filmOpen && (
          <Tool name="Listing film" line="A wide listing video with music, for your own YouTube channel." href={`${base}/film`} action="Make a film" />
        )}
        <Tool name="Social Post" line="One finished image with the boat, her details and a caption." href={`${base}/social`} action="Make a post" />
        <ReelServiceListingCard
          tile
          listingId={id}
          onMessage={(text, kind) => flash(text, kind, kind === "error" ? 8000 : 6000)}
          className={`min-w-0 ${TOUCH_INSIDE}`}
        />
      </div>
    </section>
  );
}

/** The whole tile opens the tool. */
function Tool({ name, badge, line, note, href, action }: { name: string; badge?: ReactNode; line: string; note?: ReactNode; href: string; action: string }) {
  return (
    <Card className="relative flex min-w-0 flex-col p-5 hover:border-ink-300 transition-colors duration-fast ease-quiet">
      <h3 className="flex items-center gap-2 text-base font-semibold text-ink-900">{name}{badge}</h3>
      <p className="mt-1.5 text-sm text-ink-600">{line}</p>
      {note && <p className="mt-1.5 text-sm text-ink-600">{note}</p>}
      <Link
        href={href}
        className="mt-auto inline-flex min-h-11 sm:min-h-0 items-center self-start pt-3 text-sm font-semibold text-ink-950 after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent-500"
      >
        {action} &rarr;
      </Link>
    </Card>
  );
}
