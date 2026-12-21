"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CarouselPhoto } from "@/lib/carousel/source";

export type PhotoStatus = "loading" | "ready" | "error";

/** Photos fetched at once. */
const LANES = 3;

/**
 * Holds the decoded photos for the slides on the page, and only those: a photo
 * that leaves the carousel is released, so swapping around never piles up
 * memory on a phone.
 */
export function usePhotoBitmaps(photos: CarouselPhoto[], ids: string[]) {
  const bitmaps = useRef<Record<string, ImageBitmap>>({});
  const wanted = useRef<string[]>([]);
  const running = useRef<Record<string, true>>({});
  const alive = useRef(false);
  const [status, setStatus] = useState<Record<string, PhotoStatus>>({});
  const failed = useRef<Record<string, true>>({});

  const pump = useCallback(() => {
    if (!alive.current) return;
    const next = wanted.current.filter((id) => !bitmaps.current[id] && !running.current[id] && !failed.current[id]);
    for (let i = 0; i < next.length && Object.keys(running.current).length < LANES; i++) {
      const id = next[i];
      const photo = photos.filter((p) => p.id === id)[0];
      if (!photo) continue;
      running.current[id] = true;
      setStatus((s) => ({ ...s, [id]: "loading" }));
      photo.load().then(
        (bmp) => {
          // Removed (or the page closed) while it was loading.
          if (!alive.current || wanted.current.indexOf(id) < 0) { bmp.close(); return; }
          bitmaps.current[id] = bmp;
          setStatus((s) => ({ ...s, [id]: "ready" }));
        },
        () => {
          failed.current[id] = true;
          if (alive.current) setStatus((s) => ({ ...s, [id]: "error" }));
        }
      ).then(() => {
        delete running.current[id];
        pump();
      });
    }
  }, [photos]);

  const joined = ids.join(",");
  useEffect(() => {
    alive.current = true;
    wanted.current = joined ? joined.split(",") : [];
    const gone = Object.keys(bitmaps.current).filter((id) => wanted.current.indexOf(id) < 0);
    gone.forEach((id) => { bitmaps.current[id].close(); delete bitmaps.current[id]; });
    // Taking a failed photo out and putting it back is a fresh try.
    Object.keys(failed.current).forEach((id) => { if (wanted.current.indexOf(id) < 0) delete failed.current[id]; });
    setStatus((s) => {
      const out: Record<string, PhotoStatus> = {};
      wanted.current.forEach((id) => { out[id] = bitmaps.current[id] ? "ready" : failed.current[id] ? "error" : s[id] === "ready" ? "loading" : s[id] ?? "loading"; });
      return out;
    });
    pump();
  }, [joined, pump]);

  useEffect(() => () => {
    alive.current = false;
    Object.keys(bitmaps.current).forEach((id) => bitmaps.current[id].close());
    bitmaps.current = {};
  }, []);

  const retry = useCallback((id: string) => {
    delete failed.current[id];
    setStatus((s) => ({ ...s, [id]: "loading" }));
    pump();
  }, [pump]);

  const bitmap = useCallback((id: string): ImageBitmap | null => bitmaps.current[id] ?? null, []);
  return { status, bitmap, retry };
}
