import { fillTrackedCentered, trackedWidth } from "@/lib/canvasText";
import { fitLogoOnPlate, logoPlateBox } from "@/lib/logoContrast";
import type { BrokerCard } from "@/lib/yachtpicsBrand";
import { CAROUSEL_PALETTE, SLIDE_H, SLIDE_W, type CarouselCover, type CarouselLook } from "./config";
import { emailParts } from "./logic";

/**
 * Draws one carousel slide, 1080 × 1350. Pure: a 2D context, images already
 * loaded, plain data. No DOM, no React, no fetch, so the browser and
 * scripts/carousel_samples.ts run the same code. For a smaller preview the
 * caller scales the context first.
 *
 * Sizes are set for a phone, where 1080 px is about 400 points wide: type a
 * buyer should read stays near 30 px or above.
 */

/** Anything drawImage takes, with its size (ImageBitmap in the browser, Image under Node). */
export type SlideImage = { width: number; height: number };

export type SlideFonts = { serif: string; sans: string };

/** Which part of a "fill" cover photo shows: 0 = left / top edge, 1 = right / bottom, 0.5 = centered. */
export type CoverFocus = { x: number; y: number };
export const CENTER_FOCUS: CoverFocus = { x: 0.5, y: 0.5 };

export type CarouselSlide =
  | { kind: "cover"; style: CarouselCover; image: SlideImage; focus: CoverFocus; name: string; spec: string[] }
  | { kind: "photo"; image: SlideImage; label: string | null }
  | {
      kind: "contact";
      card: Pick<BrokerCard, "name" | "brokerage" | "phone" | "email">;
      logo: SlideImage | null;
      /** The plate behind the logo, when it wouldn't read on the matte (logoPlateColor). */
      logoPlate: string | null;
    };

type Ctx = CanvasRenderingContext2D;

const W = SLIDE_W;
const H = SLIDE_H;
/** No text comes closer to the sides than this. */
const MARGIN = 88;
const TEXT_W = W - MARGIN * 2;
const ELLIPSIS = "\u2026";
export const PORTAL_CREDIT = "Delivered through the YachtPics Portal";

const paint = (ctx: Ctx, img: SlideImage, ...r: number[]) =>
  (ctx.drawImage as (i: CanvasImageSource, ...n: number[]) => void).call(ctx, img as unknown as CanvasImageSource, ...r);

// ─── type ───────────────────────────────────────────────────────────────────

type Fitted = { size: number; lines: string[] };

/** Cut `text` to `maxW` with an ellipsis, at the context's current font. */
function clip(ctx: Ctx, text: string, maxW: number, track: number): string {
  if (trackedWidth(ctx, text, track) <= maxW) return text;
  let t = text;
  while (t.length > 1 && trackedWidth(ctx, t + ELLIPSIS, track) > maxW) t = t.slice(0, -1);
  return t.replace(/[\s,.;:\u00b7-]+$/, "") + ELLIPSIS;
}

/** The split of `parts` into two lines whose longer line is shortest. */
function balance(ctx: Ctx, parts: string[], sep: string, track: number): { lines: string[]; width: number } {
  let best = { lines: [parts.join(sep)], width: trackedWidth(ctx, parts.join(sep), track) };
  for (let i = 1; i < parts.length; i++) {
    const lines = [parts.slice(0, i).join(sep), parts.slice(i).join(sep)];
    const width = Math.max(trackedWidth(ctx, lines[0], track), trackedWidth(ctx, lines[1], track));
    if (width < best.width) best = { lines, width };
  }
  return best;
}

/**
 * Fit `parts` (joined by `sep`) into TEXT_W: one line down to `oneLineMin`,
 * else two balanced lines from `twoLineMax` down to `min`, else cut short.
 */
function fit(ctx: Ctx, parts: string[], o: {
  sep: string; font: (size: number) => string; track: number;
  max: number; oneLineMin: number; twoLineMax: number; min: number;
}): Fitted {
  const whole = parts.join(o.sep);
  const canSplit = parts.length > 1;
  for (let size = o.max; size >= (canSplit ? o.oneLineMin : o.min); size -= 2) {
    ctx.font = o.font(size);
    if (trackedWidth(ctx, whole, o.track) <= TEXT_W) return { size, lines: [whole] };
  }
  if (canSplit) {
    for (let size = o.twoLineMax; size >= o.min; size -= 2) {
      ctx.font = o.font(size);
      const b = balance(ctx, parts, o.sep, o.track);
      if (b.width <= TEXT_W) return { size, lines: b.lines };
    }
  }
  ctx.font = o.font(o.min);
  return { size: o.min, lines: balance(ctx, parts, o.sep, o.track).lines.map((l) => clip(ctx, l, TEXT_W, o.track)) };
}

const words = (s: string) => s.split(/\s+/).filter(Boolean);

function line(ctx: Ctx, text: string, y: number, track: number) {
  ctx.textAlign = "left";
  fillTrackedCentered(ctx, text, W / 2, y, track);
}

// ─── cover ──────────────────────────────────────────────────────────────────

/** The part of a photo a "fill" cover shows, in the photo's own pixels. */
export function coverCrop(img: SlideImage, focus: CoverFocus): { sx: number; sy: number; sw: number; sh: number } {
  const k = Math.max(W / img.width, H / img.height);
  const sw = Math.min(img.width, W / k), sh = Math.min(img.height, H / k);
  const c = (n: number) => Math.min(1, Math.max(0, n));
  return { sx: (img.width - sw) * c(focus.x), sy: (img.height - sh) * c(focus.y), sw, sh };
}

/** Which ways the cover crop can move at all (a wide photo only slides sideways). */
export function coverSlack(img: SlideImage): { x: boolean; y: boolean } {
  const { sw, sh } = coverCrop(img, CENTER_FOCUS);
  return { x: img.width - sw > 1, y: img.height - sh > 1 };
}

type CoverSlide = Extract<CarouselSlide, { kind: "cover" }>;

const SPEC_TRACK = 1;
/** #0b1d36, the Portal's navy: ink-950 is so near black that it greys a pale photo. */
const FILL_NAVY = "11,29,54";

/** The name and the line under it, fitted; both covers set the same type. */
function coverType(ctx: Ctx, s: CoverSlide, fonts: SlideFonts) {
  const nameFont = (size: number) => `600 ${size}px ${fonts.serif}`;
  const specFont = (size: number) => `500 ${size}px ${fonts.sans}`;
  const name = words(s.name);
  const nm = name.length ? fit(ctx, name, { sep: " ", font: nameFont, track: 0, max: 136, oneLineMin: 100, twoLineMax: 116, min: 60 }) : null;
  const sp = s.spec.length ? fit(ctx, s.spec, { sep: "  \u00b7  ", font: specFont, track: SPEC_TRACK, max: 34, oneLineMin: 30, twoLineMax: 34, min: 28 }) : null;
  const specLead = sp ? sp.size * 1.45 : 0;
  const nameLead = nm ? nm.size * 0.98 : 0;
  // Capital tops to the last baseline.
  const nameH = nm ? (nm.lines.length - 1) * nameLead + nm.size * 0.7 : 0;
  const specH = sp ? (sp.lines.length - 1) * specLead + sp.size * 0.74 : 0;
  const gap = nm && sp ? 54 : 0;
  return {
    height: nameH + gap + specH,
    draw(top: number, nameColor: string, specColor: string) {
      if (nm) {
        ctx.font = nameFont(nm.size);
        ctx.fillStyle = nameColor;
        ctx.textAlign = "center";
        nm.lines.forEach((l, i) => ctx.fillText(l, W / 2, top + nm.size * 0.7 + i * nameLead));
      }
      if (sp) {
        ctx.font = specFont(sp.size);
        ctx.fillStyle = specColor;
        sp.lines.forEach((l, i) => line(ctx, l, top + nameH + gap + sp.size * 0.74 + i * specLead, SPEC_TRACK));
      }
    },
  };
}

/** The whole photo on the matte, her name beneath it, the two centered as one block. */
function drawWholeCover(ctx: Ctx, s: CoverSlide, look: CarouselLook, fonts: SlideFonts) {
  const p = CAROUSEL_PALETTE[look];
  const type = coverType(ctx, s, fonts);
  const gap = type.height ? 84 : 0;
  // A tall photo gives up size, never the room the type needs.
  const k = Math.min(W / s.image.width, (H - 72 - 96 - gap - type.height) / s.image.height);
  const w = s.image.width * k, h = s.image.height * k;
  // Between the two outer margins, so a full-height block sits a touch high.
  const y = 72 + (H - 72 - 96 - h - gap - type.height) / 2;
  paint(ctx, s.image, (W - w) / 2, y, w, h);
  type.draw(y + h + gap, p.text, p.soft);
}

function drawFillCover(ctx: Ctx, s: CoverSlide, fonts: SlideFonts) {
  const c = coverCrop(s.image, s.focus);
  paint(ctx, s.image, c.sx, c.sy, c.sw, c.sh, 0, 0, W, H);

  const type = coverType(ctx, s, fonts);
  if (!type.height) return;
  const textTop = H - 104 - type.height;

  // Brand navy, saturated enough that a pale photo turns blue beneath it, not
  // grey, and dark enough behind the type for white to read on a white hull.
  const top = Math.max(0, textTop - 300);
  const g = ctx.createLinearGradient(0, top, 0, H);
  const at = (y: number) => Math.min(1, Math.max(0, (y - top) / (H - top)));
  const navy = (a: number) => `rgba(${FILL_NAVY},${a})`;
  g.addColorStop(0, navy(0));
  g.addColorStop(at(textTop - 190), navy(0.12));
  g.addColorStop(at(textTop - 90), navy(0.46));
  g.addColorStop(at(textTop), navy(0.80));
  g.addColorStop(at(textTop + 130), navy(0.92));
  g.addColorStop(1, navy(0.97));
  ctx.fillStyle = g;
  ctx.fillRect(0, top, W, H - top);
  type.draw(textTop, "#ffffff", "rgba(255,255,255,0.88)");
}

// ─── photo ──────────────────────────────────────────────────────────────────

/** Room kept above and below every photo, so the label always has a place to sit. */
const LABEL_BAND = 130;

function drawPhoto(ctx: Ctx, s: Extract<CarouselSlide, { kind: "photo" }>, look: CarouselLook, fonts: SlideFonts) {
  const k = Math.min(W / s.image.width, (H - LABEL_BAND * 2) / s.image.height);
  const w = s.image.width * k, h = s.image.height * k;
  const y = (H - h) / 2;
  paint(ctx, s.image, (W - w) / 2, y, w, h);
  if (!s.label) return;
  const size = 28, track = 5;
  ctx.font = `500 ${size}px ${fonts.sans}`;
  ctx.fillStyle = CAROUSEL_PALETTE[look].soft;
  line(ctx, clip(ctx, s.label, TEXT_W, track), y + h + 50 + size * 0.72, track);
}

// ─── contact ────────────────────────────────────────────────────────────────

function plate(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawContact(ctx: Ctx, s: Extract<CarouselSlide, { kind: "contact" }>, look: CarouselLook, fonts: SlideFonts) {
  const p = CAROUSEL_PALETTE[look];
  const blocks: { h: number; gap: number; draw: (y: number) => void }[] = [];
  const add = (h: number, gap: number, draw: (y: number) => void) => blocks.push({ h, gap, draw });

  const logo = s.logo;
  if (logo && logo.width > 0 && logo.height > 0) {
    // A wide wordmark gets the width it needs; a squarer crest stays a crest.
    const aspect = logo.width / logo.height;
    const k = Math.min((aspect > 3 ? 620 : 420) / logo.width, 190 / logo.height);
    let lw = logo.width * k, lh = logo.height * k;
    const color = s.logoPlate;
    if (color) {
      const f = fitLogoOnPlate(lw, lh, TEXT_W, 260);
      lw = f.lw; lh = f.lh;
      const box = logoPlateBox(lw, lh);
      add(box.h, 84, (y) => {
        plate(ctx, (W - box.w) / 2, y, box.w, box.h, box.radius, color);
        paint(ctx, logo, (W - lw) / 2, y + box.pad, lw, lh);
      });
    } else {
      add(lh, 84, (y) => paint(ctx, logo, (W - lw) / 2, y, lw, lh));
    }
  }

  const text = (parts: string[], o: Omit<Parameters<typeof fit>[2], "sep">, color: string, lead: number, gap: number) => {
    const f = fit(ctx, parts, { ...o, sep: " " });
    const step = f.size * lead;
    // 0.74 em is about cap height plus a little: the block's box hugs the type.
    add((f.lines.length - 1) * step + f.size * 0.74, gap, (y) => {
      ctx.font = o.font(f.size);
      ctx.fillStyle = color;
      f.lines.forEach((l, i) => line(ctx, l, y + f.size * 0.74 + i * step, o.track));
    });
  };
  const sans = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.sans}`;

  const name = words(s.card.name ?? ""), brokerage = words(s.card.brokerage ?? "");
  const phone = (s.card.phone ?? "").trim(), email = (s.card.email ?? "").trim();
  const who = name.length > 0 || brokerage.length > 0;
  const reach = !!(phone || email);
  if (name.length) text(name, { font: (n) => `600 ${n}px ${fonts.serif}`, track: 0, max: 96, oneLineMin: 72, twoLineMax: 84, min: 52 }, p.text, 1, brokerage.length ? 48 : 58);
  if (brokerage.length) text(brokerage.map((w) => w.toUpperCase()), { font: sans(600), track: 5, max: 30, oneLineMin: 28, twoLineMax: 30, min: 24 }, p.soft, 1.5, 58);
  if (who && reach) add(2, 62, (y) => { ctx.fillStyle = p.rule; ctx.fillRect(W / 2 - 48, y, 96, 2); });
  if (phone) text(words(phone), { font: sans(500), track: 1, max: 44, oneLineMin: 30, twoLineMax: 44, min: 30 }, p.text, 1.3, 36);
  if (email) {
    // Never under 30 px, never cut short: a clipped address is a wrong one.
    const font = sans(400), track = 0.5, MIN = 30;
    const wide = (t: string) => trackedWidth(ctx, t, track) > TEXT_W;
    let size = 36, lines = [email];
    ctx.font = font(size);
    while (size > MIN && wide(email)) { size -= 2; ctx.font = font(size); }
    if (wide(email)) {
      lines = [];
      emailParts(email).forEach((part) => {
        let rest = part;
        while (wide(rest)) {
          let n = rest.length;
          while (n > 1 && wide(rest.slice(0, n))) n--;
          lines.push(rest.slice(0, n));
          rest = rest.slice(n);
        }
        lines.push(rest);
      });
    }
    const step = size * 1.35;
    add((lines.length - 1) * step + size * 0.74, 0, (y) => {
      ctx.font = font(size);
      ctx.fillStyle = p.soft;
      lines.forEach((l, i) => line(ctx, l, y + size * 0.74 + i * step, track));
    });
  }

  const total = blocks.reduce((a, b, i) => a + b.h + (i < blocks.length - 1 ? b.gap : 0), 0);
  let y = (H - total) / 2;
  blocks.forEach((b) => { b.draw(y); y += b.h + b.gap; });

  // The reel's end card signs a broker's reel the same way, on every plan.
  ctx.font = `500 24px ${fonts.sans}`;
  ctx.fillStyle = p.quiet;
  line(ctx, PORTAL_CREDIT, H - 84, 0.5);
}

// ─── the slide ──────────────────────────────────────────────────────────────

export function drawSlide(ctx: Ctx, slide: CarouselSlide, o: { look: CarouselLook; fonts: SlideFonts }) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.textBaseline = "alphabetic";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = CAROUSEL_PALETTE[o.look].ground;
  ctx.fillRect(0, 0, W, H);
  if (slide.kind === "cover" && slide.style === "whole") drawWholeCover(ctx, slide, o.look, o.fonts);
  else if (slide.kind === "cover") drawFillCover(ctx, slide, o.fonts);
  else if (slide.kind === "photo") drawPhoto(ctx, slide, o.look, o.fonts);
  else drawContact(ctx, slide, o.look, o.fonts);
  ctx.restore();
}

/** Across a preview that can't be downloaded: the reel's own mark, in the same words. */
export function drawPreviewMark(ctx: Ctx, slide: CarouselSlide, o: { look: CarouselLook; fonts: SlideFonts }) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = o.look === "light" && slide.kind === "contact" ? "rgba(20,26,33,0.26)" : "rgba(255,255,255,0.42)";
  ctx.font = `600 150px ${o.fonts.serif}`;
  ctx.fillText("Preview", 0, -28);
  ctx.font = `500 34px ${o.fonts.sans}`;
  ctx.fillText("Included with every Portal plan", 0, 62);
  ctx.restore();
}
