"use client";

import { useEffect, useState } from "react";
import { loadFilmSource, type FilmSource } from "@/lib/listingFilm/source";
import { fetchReelCredit } from "@/lib/listingReelSource";
import { createClient } from "@/lib/supabase/client";
import ListingFilmMaker, { type FilmViewer } from "./ListingFilmMaker";

/** Loads the listing's half of the film, then hands it to ListingFilmMaker. */
export default function ListingFilmTool({ listingId, viewer }: { listingId: string; viewer: FilmViewer }) {
  const [source, setSource] = useState<FilmSource | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading");

  useEffect(() => {
    let live = true;
    loadFilmSource(createClient(), listingId, { isAdmin: viewer.isAdmin }).then(
      (s) => { if (live) { setSource(s); setState(s ? "ready" : "missing"); } },
      () => { if (live) setState("failed"); }
    );
    return () => { live = false; };
  }, [listingId, viewer.isAdmin]);

  // Admin's Credit chip, as on the reel and carousel pages: the picked broker's card, nothing else changes.
  async function changeCredit(brokerId: string): Promise<boolean> {
    const c = await fetchReelCredit(listingId, brokerId);
    // The server credits the owner when it won't honor a pick; that isn't the pick.
    if (!c || c.creditBrokerId !== brokerId) return false;
    setSource((prev) => prev && { ...prev, broker: c.card, creditBrokerId: c.creditBrokerId });
    return true;
  }

  if (state === "ready" && source) return <ListingFilmMaker listingId={listingId} source={source} viewer={viewer} onCreditChange={changeCredit} />;
  return (
    <div className="flex items-center justify-center h-64 text-ink-400 text-sm">
      {state === "missing" ? "Listing not found." : state === "failed" ? "Couldn\u2019t load this listing. Refresh to try again." : "Loading\u2026"}
    </div>
  );
}
