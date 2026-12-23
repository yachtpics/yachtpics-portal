"use client";

import { useEffect, useState } from "react";
import { loadFilmSource, type FilmSource } from "@/lib/listingFilm/source";
import { createClient } from "@/lib/supabase/client";
import ListingFilmMaker, { type FilmViewer } from "./ListingFilmMaker";

/** Loads the listing's half of the film, then hands it to ListingFilmMaker. */
export default function ListingFilmTool({ listingId, viewer }: { listingId: string; viewer: FilmViewer }) {
  const [source, setSource] = useState<FilmSource | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading");

  useEffect(() => {
    let live = true;
    loadFilmSource(createClient(), listingId).then(
      (s) => { if (live) { setSource(s); setState(s ? "ready" : "missing"); } },
      () => { if (live) setState("failed"); }
    );
    return () => { live = false; };
  }, [listingId]);

  if (state === "ready" && source) return <ListingFilmMaker listingId={listingId} source={source} viewer={viewer} />;
  return (
    <div className="flex items-center justify-center h-64 text-ink-400 text-sm">
      {state === "missing" ? "Listing not found." : state === "failed" ? "Couldn\u2019t load this listing. Refresh to try again." : "Loading\u2026"}
    </div>
  );
}
