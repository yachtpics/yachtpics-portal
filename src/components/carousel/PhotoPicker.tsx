"use client";

import { useEffect } from "react";
import type { CarouselPhoto } from "@/lib/carousel/source";

/** Choose one photo, to swap a slide or add one. Photos already in the carousel can't be picked twice. */
export default function PhotoPicker({ title, photos, usedIds, onPick, onClose }: {
  title: string;
  photos: CarouselPhoto[];
  usedIds: string[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = was; };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-ink-950/50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="bg-white w-full sm:max-w-3xl max-h-[85vh] flex flex-col rounded-t-card sm:rounded-card shadow-elev-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-hairline">
          <h2 className="text-h2 text-ink-900">{title}</h2>
          <button type="button" autoFocus onClick={onClose} className="text-sm font-medium text-ink-600 hover:text-ink-900 px-2 py-2">Close</button>
        </div>
        {/* The scrolling box and the grid are two elements on purpose: a grid that is itself the
            squeezed, scrolling flex child has its rows crushed to fit, and the photos overlap. */}
        <div className="overflow-y-auto min-h-0 p-4">
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {photos.map((p) => {
            const used = usedIds.indexOf(p.id) >= 0;
            return (
              <button
                key={p.id}
                type="button"
                disabled={used}
                onClick={() => onPick(p.id)}
                aria-label={`${p.category || "Photo"}${used ? ", already in the carousel" : ""}`}
                className="relative aspect-square overflow-hidden rounded-sm bg-ink-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:cursor-not-allowed"
              >
                {p.thumbUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumbUrl} alt="" loading="lazy" className={`w-full h-full object-cover ${used ? "opacity-30" : ""}`} />
                )}
                {(used || p.category) && (
                  <span className="absolute inset-x-0 bottom-0 bg-ink-950/60 text-white text-[11px] px-1.5 py-1 truncate">
                    {used ? "In the carousel" : p.category}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        </div>
      </div>
    </div>
  );
}
