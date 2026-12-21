"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fetchReelCredit } from "@/lib/listingReelSource";
import { loadCarouselSource, type CarouselSource } from "@/lib/carousel/source";
import CarouselMaker, { type CarouselViewer } from "./CarouselMaker";

/** Loads the listing's half of the carousel, then hands it to CarouselMaker. */
export default function CarouselTool({ listingId, viewer }: { listingId: string; viewer: CarouselViewer }) {
  const [source, setSource] = useState<CarouselSource | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading");

  useEffect(() => {
    let live = true;
    loadCarouselSource(createClient(), listingId).then(
      (s) => { if (live) { setSource(s); setState(s ? "ready" : "missing"); } },
      () => { if (live) setState("failed"); }
    );
    return () => { live = false; };
  }, [listingId]);

  // Admin's Credit chip, as on the reel page: the picked broker's card, nothing else changes.
  async function changeCredit(brokerId: string): Promise<boolean> {
    const c = await fetchReelCredit(listingId, brokerId);
    // The server credits the owner when it won't honor a pick; that isn't the pick.
    if (!c || c.creditBrokerId !== brokerId) return false;
    setSource((prev) => prev && { ...prev, broker: c.card, creditBrokerId: c.creditBrokerId });
    return true;
  }

  if (state === "ready" && source) return <CarouselMaker listingId={listingId} source={source} viewer={viewer} onCreditChange={changeCredit} />;
  return (
    <div className="flex items-center justify-center h-64 text-ink-400 text-sm">
      {state === "missing" ? "Listing not found." : state === "failed" ? "Couldn\u2019t load this listing. Refresh to try again." : "Loading\u2026"}
    </div>
  );
}
