import { fillTrackedCentered, trackedWidth } from "@/lib/canvasText";
import { fitLogoOnPlate, logoPlateBox } from "@/lib/logoContrast";
import { PORTAL_CREDIT, YACHTPICS_CARD_LINES, type BrokerCard } from "@/lib/yachtpicsBrand";
import { CAROUSEL_PALETTE, SLIDE_H, SLIDE_W, type CarouselCover, type CarouselLook } from "./config";
import { emailParts, type CreditBlock } from "./logic";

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
  | { kind: "cover"; style: CarouselCover; image: SlideImage; focus: CoverFocus; name: string; spec: string[]; /** Branded as YachtPics: the logo, already the right one for its background. */ mark?: SlideImage | null; markIsWhite?: boolean }
  | { kind: "photo"; image: SlideImage; label: string | null }
  | {
      kind: "contact";
      card: Pick<BrokerCard, "name" | "brokerage" | "phone" | "email">;
      logo: SlideImage | null;
      /** The plate behind the logo, when it wouldn't read on the matte (logoPlateColor). */
      logoPlate: string | null;
    }
  | {
      /** The last slide of a carousel branded as YachtPics: the reel's branded end card. */
      kind: "yachtpics";
      logo: SlideImage;
      /** The number and the site. */
      contact: string[];
      credit: CreditBlock | null;
      /** May it say "Photographed for"? Only when every photo is ours. Default yes. */
      photographed?: boolean;
    };

type Ctx = CanvasRenderingContext2D;

const W = SLIDE_W;
const H = SLIDE_H;
/** No text comes closer to the sides than this. */
const MARGIN = 88;
const TEXT_W = W - MARGIN * 2;
const ELLIPSIS = "\u2026";
export { PORTAL_CREDIT };

/**
 * A copy of `img` halved until it is no wider than twice `width`. The logo
 * files are 2400 px wide with hairline lettering, which breaks up when it is
 * drawn at 300 px in one step. The caller supplies the canvas (this file has none).
 */
export function halved<C extends SlideImage & { getContext(t: "2d"): CanvasRenderingContext2D | null }>(
  img: SlideImage, width: number, makeCanvas: (w: number, h: number) => C,
): SlideImage {
  let cur = img;
  while (cur.width > width * 2) {
    const c = makeCanvas(Math.round(cur.width / 2), Math.round(cur.height / 2));
    const x = c.getContext("2d");
    if (!x) return cur;
    x.imageSmoothingEnabled = true;
    paint(x, cur, 0, 0, c.width, c.height);
    cur = c;
  }
  return cur;
}
/** The logo's widths on the card and on a cover, for `halved`. */
export const MARK_WIDTHS = { card: 620, cover: 300 };

/** The YachtPics logo on a cover: small, and quiet beside the boat's name. */
const MARK_W = MARK_WIDTHS.cover;
const markH = (m: SlideImage) => (MARK_W * m.height) / m.width;
const MARK_TOP = 76;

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
  const mark = s.mark ?? null;
  // Branded: the logo closes the block, beneath her name.
  const foot = mark ? 52 + markH(mark) : 0;
  const text = type.height + foot;
  const gap = type.height ? (mark ? 76 : 84) : 0;
  // A tall photo gives up size, never the room the type needs.
  const k = Math.min(W / s.image.width, (H - 72 - 96 - gap - text) / s.image.height);
  const w = s.image.width * k, h = s.image.height * k;
  // Between the two outer margins, so a full-height block sits a touch high.
  const y = 72 + (H - 72 - 96 - h - gap - text) / 2;
  paint(ctx, s.image, (W - w) / 2, y, w, h);
  type.draw(y + h + gap, p.text, p.soft);
  if (mark) paint(ctx, mark, (W - MARK_W) / 2, y + h + gap + type.height + 52, MARK_W, markH(mark));
}

/** The part of a "fill" cover photo that ends up behind the logo, in the photo's own pixels. */
export function markGround(img: SlideImage, focus: CoverFocus): { sx: number; sy: number; sw: number; sh: number } {
  const c = coverCrop(img, focus), k = c.sw / W;
  return { sx: c.sx + ((W - MARK_W) / 2) * k, sy: c.sy + (MARK_TOP - 10) * k, sw: MARK_W * k, sh: 66 * k };
}

function drawFillMark(ctx: Ctx, mark: SlideImage, white: boolean) {
  if (white) {
    // A breath of navy, so fine white lettering holds against a mid-blue sky.
    const g = ctx.createLinearGradient(0, 0, 0, 480);
    [0.42, 0.33, 0.19, 0.07, 0].forEach((a, i) => g.addColorStop(i / 4, `rgba(${FILL_NAVY},${a})`));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 480);
  }
  paint(ctx, mark, (W - MARK_W) / 2, MARK_TOP, MARK_W, markH(mark));
}

function drawFillCover(ctx: Ctx, s: CoverSlide, fonts: SlideFonts) {
  const c = coverCrop(s.image, s.focus);
  paint(ctx, s.image, c.sx, c.sy, c.sw, c.sh, 0, 0, W, H);
  if (s.mark) drawFillMark(ctx, s.mark, s.markIsWhite !== false);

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

/** A centered column: blocks are measured as they're added, then drawn as one, centered on the slide. */
function column(ctx: Ctx, fonts: SlideFonts) {
  const blocks: { h: number; gap: number; draw: (y: number) => void }[] = [];
  const add = (h: number, gap: number, draw: (y: number) => void) => { blocks.push({ h, gap, draw }); };
  const sans = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.sans}`;
  // 0.74 em is about cap height plus a little: a block's box hugs its type.
  const set = (lines: string[], font: string, size: number, track: number, color: string, lead: number, gap: number) =>
    add((lines.length - 1) * size * lead + size * 0.74, gap, (y) => {
      ctx.font = font;
      ctx.fillStyle = color;
      lines.forEach((l, i) => line(ctx, l, y + size * 0.74 + i * size * lead, track));
    });
  const text = (parts: string[], o: Omit<Parameters<typeof fit>[2], "sep">, color: string, lead: number, gap: number) => {
    const f = fit(ctx, parts, { ...o, sep: " " });
    set(f.lines, o.font(f.size), f.size, o.track, color, lead, gap);
  };
  return {
    text,
    name: (name: string[], max: number, color: string, gap: number) =>
      text(name, { font: (n) => `600 ${n}px ${fonts.serif}`, track: 0, max, oneLineMin: Math.min(72, max), twoLineMax: Math.min(84, max), min: 52 }, color, 1, gap),
    caps: (t: string, max: number, color: string, gap: number) =>
      text(words(t.toUpperCase()), { font: sans(600), track: 5, max, oneLineMin: max - 2, twoLineMax: max, min: 24 }, color, 1.5, gap),
    phone: (phone: string, max: number, color: string, gap: number) =>
      text(words(phone), { font: sans(500), track: 1, max, oneLineMin: 30, twoLineMax: max, min: 30 }, color, 1.3, gap),
    /** Never under 30 px, never cut short: a clipped address is a wrong one. */
    email: (email: string, max: number, color: string, gap: number) => {
      const font = sans(400), track = 0.5, MIN = 30;
      const wide = (t: string) => trackedWidth(ctx, t, track) > TEXT_W;
      let size = max, lines = [email];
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
      set(lines, font(size), size, track, color, 1.35, gap);
    },
    rule: (color: string, gap: number) => add(2, gap, (y) => { ctx.fillStyle = color; ctx.fillRect(W / 2 - 48, y, 96, 2); }),
    logo: (logo: SlideImage, plateColor: string | null, gap: number) => {
      // A wide wordmark gets the width it needs; a squarer crest stays a crest.
      const aspect = logo.width / logo.height;
      const k = Math.min((aspect > 3 ? 620 : 420) / logo.width, 190 / logo.height);
      let lw = logo.width * k, lh = logo.height * k;
      if (plateColor) {
        const f = fitLogoOnPlate(lw, lh, TEXT_W, 260);
        lw = f.lw; lh = f.lh;
        const box = logoPlateBox(lw, lh);
        add(box.h, gap, (y) => {
          plate(ctx, (W - box.w) / 2, y, box.w, box.h, box.radius, plateColor);
          paint(ctx, logo, (W - lw) / 2, y + box.pad, lw, lh);
        });
      } else {
        add(lh, gap, (y) => paint(ctx, logo, (W - lw) / 2, y, lw, lh));
      }
    },
    draw: () => {
      const total = blocks.reduce((a, b, i) => a + b.h + (i < blocks.length - 1 ? b.gap : 0), 0);
      let y = (H - total) / 2;
      blocks.forEach((b) => { b.draw(y); y += b.h + b.gap; });
    },
  };
}

function drawContact(ctx: Ctx, s: Extract<CarouselSlide, { kind: "contact" }>, look: CarouselLook, fonts: SlideFonts) {
  const p = CAROUSEL_PALETTE[look];
  const c = column(ctx, fonts);
  const name = words(s.card.name ?? ""), brokerage = (s.card.brokerage ?? "").trim();
  const phone = (s.card.phone ?? "").trim(), email = (s.card.email ?? "").trim();
  if (s.logo && s.logo.width > 0 && s.logo.height > 0) c.logo(s.logo, s.logoPlate, 84);
  if (name.length) c.name(name, 96, p.text, brokerage ? 48 : 58);
  if (brokerage) c.caps(brokerage, 30, p.soft, 58);
  if ((name.length || brokerage) && (phone || email)) c.rule(p.rule, 62);
  if (phone) c.phone(phone, 44, p.text, 36);
  if (email) c.email(email, 36, p.soft, 0);
  c.draw();

  // The reel's end card signs a broker's reel the same way, on every plan.
  ctx.font = `500 24px ${fonts.sans}`;
  ctx.fillStyle = p.quiet;
  line(ctx, PORTAL_CREDIT, H - 84, 0.5);
}

/**
 * Our card, in the reel's order and words (src/lib/reelEndCard.ts): our logo,
 * the broker credited first, then the Portal, our number and site, the hook.
 */
function drawYachtpics(ctx: Ctx, s: Extract<CarouselSlide, { kind: "yachtpics" }>, look: CarouselLook, fonts: SlideFonts) {
  const p = CAROUSEL_PALETTE[look];
  const c = column(ctx, fonts);
  c.logo(s.logo, null, 92);
  const b = s.credit;
  if (b) {
    if (s.photographed !== false) c.caps(YACHTPICS_CARD_LINES.photographedFor, 26, p.quiet, 40);
    if (b.name) c.name(words(b.name), 84, p.text, b.brokerage ? 44 : 46);
    if (b.brokerage) c.caps(b.brokerage, 28, p.soft, b.contact.length ? 46 : 70);
    b.contact.forEach((t, i) => {
      const gap = i === b.contact.length - 1 ? 70 : 28;
      if (t.indexOf("@") >= 0) c.email(t, 32, p.soft, gap); else c.phone(t, 34, p.text, gap);
    });
    c.rule(p.rule, 70);
  }
  c.caps(YACHTPICS_CARD_LINES.poweredBy, 28, p.accent, 38);
  if (s.contact.length) c.text([s.contact.join("   \u00b7   ")], { font: (n) => `500 ${n}px ${fonts.sans}`, track: 1, max: 36, oneLineMin: 30, twoLineMax: 36, min: 30 }, p.text, 1.3, 58);
  c.text(words(YACHTPICS_CARD_LINES.hook), { font: (n) => `italic 400 ${n}px ${fonts.serif}`, track: 0, max: 46, oneLineMin: 36, twoLineMax: 46, min: 36 }, p.text, 1.2, 0);
  c.draw();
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
  else if (slide.kind === "yachtpics") drawYachtpics(ctx, slide, o.look, o.fonts);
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
