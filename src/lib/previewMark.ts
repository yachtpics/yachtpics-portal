/**
 * The mark across a film or carousel made without a plan (Dec 30, 2026).
 * Charlie, on the first one: "needs to be darker or more pronounced... it
 * really isn't a huge deterrent." So it is now three things at once: the whole
 * picture is dimmed, "PREVIEW" repeats across all of it, and the large mark in
 * the middle is nearly solid, with a dark edge so it reads on a white hull and
 * on a night sky alike. No part of the frame is clean enough to crop out and
 * use. Pure drawing, a few dozen fills: cheap enough for every frame of a film.
 */
type MarkCtx = {
  save(): void; restore(): void; translate(x: number, y: number): void; rotate(a: number): void;
  fillRect(x: number, y: number, w: number, h: number): void; fillText(t: string, x: number, y: number): void;
  fillStyle: unknown; font: string; textAlign: unknown; textBaseline: unknown;
};

export const PREVIEW_MARK_LINE = "Included with every Portal plan";

export function drawPlanPreviewMark(ctx: MarkCtx, o: { w: number; h: number; serif: string; sans: string; /** Height of the big word, in pixels. */ size: number }) {
  const { w, h, serif, sans, size } = o;
  ctx.save();
  // 1. Dim the whole picture.
  ctx.fillStyle = "rgba(5,11,20,0.34)";
  ctx.fillRect(0, 0, w, h);

  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // 2. The word, repeated corner to corner.
  const small = Math.round(size * 0.3);
  const stepX = small * 6.4, stepY = small * 3.1;
  const reach = Math.hypot(w, h) / 2 + stepX;
  ctx.font = `600 ${small}px ${sans}`;
  let row = 0;
  for (let y = -reach; y <= reach; y += stepY, row++) {
    // The middle belongs to the large mark.
    if (Math.abs(y) < size * 0.95) continue;
    const shift = row % 2 === 0 ? 0 : stepX / 2;
    for (let x = -reach + shift; x <= reach; x += stepX) {
      ctx.fillStyle = "rgba(5,11,20,0.38)";
      ctx.fillText("PREVIEW", x + 2, y + 2);
      ctx.fillStyle = "rgba(255,255,255,0.46)";
      ctx.fillText("PREVIEW", x, y);
    }
  }

  // 3. The large mark, with a dark edge under it.
  const lineSize = Math.round(size * 0.25);
  const edge = Math.max(2, Math.round(size * 0.025));
  ctx.font = `600 ${size}px ${serif}`;
  ctx.fillStyle = "rgba(5,11,20,0.62)";
  ctx.fillText("Preview", edge, -size * 0.2 + edge);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillText("Preview", 0, -size * 0.2);
  ctx.font = `600 ${lineSize}px ${sans}`;
  ctx.fillStyle = "rgba(5,11,20,0.62)";
  ctx.fillText(PREVIEW_MARK_LINE, edge / 2, size * 0.42 + edge / 2);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillText(PREVIEW_MARK_LINE, 0, size * 0.42);
  ctx.restore();
}
