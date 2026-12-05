"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { createPortal } from "react-dom";

export type LightboxPhoto = { id: string; filename: string | null; url: string | null; full?: string | null };

/**
 * Full-screen viewer for an admin gallery's photos. Render it only while open
 * (index !== null). Arrow keys and swipes page, Escape closes, F toggles the
 * browser's own full screen (where the browser offers it).
 *
 * Shows the stored 2000px copy the server page signed (`full`), falling back to
 * the grid tile (`url`) for a photo uploaded this visit, which is the local file.
 * Portal to document.body; layout in inline styles, like the listing lightbox.
 */
export function GalleryLightbox({ photos, index, setIndex }: {
  photos: LightboxPhoto[];
  index: number;
  setIndex: Dispatch<SetStateAction<number | null>>;
}) {
  const [mounted, setMounted] = useState(false);
  const [touchX, setTouchX] = useState<number | null>(null);
  const [isFull, setIsFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);

  const count = photos.length;
  const prev = useCallback(() => setIndex((i) => (i !== null ? Math.max(0, i - 1) : null)), [setIndex]);
  const next = useCallback(() => setIndex((i) => (i !== null ? Math.min(count - 1, i + 1) : null)), [setIndex, count]);
  const close = useCallback(() => {
    if (typeof document !== "undefined" && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setIndex(null);
  }, [setIndex]);

  const canFull = typeof document !== "undefined" && !!document.fullscreenEnabled;
  const toggleFull = useCallback(() => {
    if (typeof document === "undefined") return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else box.current?.requestFullscreen?.().catch(() => {});
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowLeft") prev();
      else if (e.key === "ArrowRight") next();
      // In the browser's full screen, Escape leaves full screen first (the browser does that itself).
      else if (e.key === "Escape") { if (!document.fullscreenElement) close(); }
      else if (e.key === "f" || e.key === "F") toggleFull();
    }
    function onFull() { setIsFull(!!document.fullscreenElement); }
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFull);
    // Stop the page behind from scrolling while the viewer is open.
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFull);
      document.body.style.overflow = was;
    };
  }, [prev, next, close, toggleFull]);

  // Warm the neighbours so paging feels instant.
  useEffect(() => {
    [index - 1, index + 1].forEach((i) => {
      const p = photos[i];
      const src = p ? (p.full ?? p.url) : null;
      if (src) { const img = new window.Image(); img.decoding = "async"; img.src = src; }
    });
  }, [index, photos]);

  if (!mounted) return null;
  const photo = photos[index];
  if (!photo) return null;
  const src = photo.full ?? photo.url;

  const btn: React.CSSProperties = {
    background: "rgba(255,255,255,0.12)", color: "#fff", border: "none", borderRadius: 999,
    minWidth: 44, height: 44, padding: "0 14px", fontSize: 15, cursor: "pointer", lineHeight: 1,
  };
  const arrow = (side: "left" | "right"): React.CSSProperties => ({
    ...btn, position: "absolute", top: "50%", transform: "translateY(-50%)", [side]: 12, fontSize: 24, padding: 0, width: 48, height: 48,
  });

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      onClick={close}
      onTouchStart={(e) => setTouchX(e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        if (touchX === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? touchX) - touchX;
        if (dx > 50) prev(); else if (dx < -50) next();
        setTouchX(null);
      }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#0b0d10", display: "flex", flexDirection: "column" }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", color: "#fff" }}
      >
        <div style={{ minWidth: 0, fontSize: 13, opacity: 0.85, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {index + 1} of {count}{photo.filename ? ` · ${photo.filename}` : ""}
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          {canFull && (
            <button type="button" onClick={toggleFull} style={btn}>{isFull ? "Exit full screen" : "Full screen"}</button>
          )}
          <button type="button" onClick={close} aria-label="Close" style={{ ...btn, padding: 0, width: 44, fontSize: 22 }}>×</button>
        </div>
      </div>
      <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={photo.id}
            src={src}
            alt={photo.filename ?? "Photo"}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", userSelect: "none" }}
            draggable={false}
          />
        ) : (
          <p style={{ color: "#fff", opacity: 0.7, fontSize: 14 }}>This photo isn&apos;t ready to view yet.</p>
        )}
        {index > 0 && (
          <button type="button" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); prev(); }} style={arrow("left")}>‹</button>
        )}
        {index < count - 1 && (
          <button type="button" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); next(); }} style={arrow("right")}>›</button>
        )}
      </div>
    </div>,
    document.body
  );
}
