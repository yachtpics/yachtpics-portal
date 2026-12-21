"use client";

import { useEffect, useRef } from "react";
import { SLIDE_H, SLIDE_W, type CarouselLook } from "@/lib/carousel/config";
import { drawPreviewMark, drawSlide, type CarouselSlide, type SlideFonts } from "@/lib/carousel/draw";

/** Half size is sharp on any card we show, at a quarter of the memory. */
const SCALE = 0.5;

/** One finished slide, drawn by the same code that makes the file. */
export default function SlidePreview({ slide, look, fonts, marked, label }: {
  slide: CarouselSlide;
  look: CarouselLook;
  /** null until the Portal's fonts are ready to draw with. */
  fonts: SlideFonts | null;
  /** Preview only: "Preview" is written across it. */
  marked: boolean;
  label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !fonts) return;
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    drawSlide(ctx, slide, { look, fonts });
    if (marked) drawPreviewMark(ctx, slide, { look, fonts });
  }, [slide, look, fonts, marked]);
  return <canvas ref={ref} width={SLIDE_W * SCALE} height={SLIDE_H * SCALE} role="img" aria-label={label} className="block w-full h-full" />;
}
