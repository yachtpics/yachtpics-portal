import { fillTrackedCentered, fillTrackedLeft, trackedWidth } from "@/lib/canvasText";
import { CAROUSEL_PALETTE } from "@/lib/carousel/config";
import { fitLogoOnPlate, logoPlateBox } from "@/lib/logoContrast";
import { drawLogoPlate, logoNeedsPlateOn } from "@/lib/logoPlateCanvas";
import { REEL_STYLES, rgba } from "@/lib/reelStyles";
import { FILM_H, FILM_W } from "./config";
import type { FilmCard, FilmCredit, FilmScreen } from "./words";

/**
 * The type on a listing film: the title, the small credit after it, and the
 * closing card. The cards are the carousel's (src/lib/carousel/draw.ts) in its
 * dark look, set wide, in the same two faces, order and words. That file is
 * laid out for a 4:5 slide, so the wide layout is its own.
 *
 * Sizes are for YouTube on a phone: nothing under 34 px, but for the quiet
 * Portal line at the foot of a broker's card (30).
 */

/** Loaded faces, as CSS font-family lists. */
export type FilmFonts = { serif: string; sans: string };
type Ctx = CanvasRenderingContext2D;
type Logo = CanvasImageSource & { width: number; height: number };

const LOOK = REEL_STYLES.editorial;
const CARD = CAROUSEL_PALETTE.dark;
/** Nothing is set closer to the sides than this. */
const SIDE = 140;
const ROOM = FILM_W - SIDE * 2;
/** Widest a logo is drawn: small in the credit, larger on the card. Files are shrunk to these first. */
export const FILM_LOGO_W = { small: 330, large: 720 };

/** The font string at `size`, or as much smaller as `text` needs to stay on one line. Sets it; returns the scale. */
function fitLine(ctx: Ctx, text: string, font: (px: number) => string, size: number, track: number): number {
  ctx.font = font(size);
  const k = Math.min(1, ROOM / Math.max(1, trackedWidth(ctx, text, track)));
  ctx.font = font(size * k);
  return k;
}

/**
 * The boat's name with her facts under it, over a soft gradient at the foot of
 * the photo: the Editorial look's two faces. The facts are in the sans because
 * the serif's "1" reads as an "I" ("I35′").
 */
export function drawTitle(ctx: Ctx, title: FilmScreen["title"], fonts: FilmFonts, alpha: number) {
  if (!(alpha > 0) || (!title.name && !title.line)) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(0, FILM_H * 0.42, 0, FILM_H);
  g.addColorStop(0, rgba(LOOK.ground, 0));
  g.addColorStop(1, rgba(LOOK.ground, 0.84));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FILM_W, FILM_H);
  ctx.textBaseline = "alphabetic";
  const line = (text: string, face: string, size: number, track: number, y: number, color: string) => {
    const k = fitLine(ctx, text, (px) => `600 ${px}px ${face}`, size, track);
    ctx.fillStyle = color;
    fillTrackedCentered(ctx, text, FILM_W / 2, y, track * k);
  };
  const nameY = title.line ? FILM_H - 208 : FILM_H - 150;
  if (title.name) line(title.name.toUpperCase(), fonts.serif, 116, LOOK.headTrack, nameY, LOOK.text);
  if (title.line) {
    if (title.name) {
      ctx.globalAlpha = alpha * 0.7;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(FILM_W / 2 - 48, nameY + 40, 96, 2);
      ctx.globalAlpha = alpha;
    }
    line(title.line.toUpperCase(), fonts.sans, 34, 6, FILM_H - 116, LOOK.soft);
  }
  ctx.restore();
}

/** Two quiet lines, lower left: the broker and brokerage, or our mark and "Photographed by YachtPics". */
export function drawCredit(ctx: Ctx, c: FilmCredit, logo: Logo | null, fonts: FilmFonts, alpha: number) {
  if (!(alpha > 0)) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  // A pool of shade under the words only: dark at the foot, gone by the middle of the frame.
  const g = ctx.createLinearGradient(0, FILM_H * 0.6, 0, FILM_H);
  g.addColorStop(0, rgba(LOOK.ground, 0));
  g.addColorStop(0.55, rgba(LOOK.ground, 0.5));
  g.addColorStop(1, rgba(LOOK.ground, 0.8));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FILM_W, FILM_H);
  ctx.textBaseline = "alphabetic";
  const foot = FILM_H - 116;
  const line = (text: string, font: (px: number) => string, size: number, track: number, y: number, color: string) => {
    const k = fitLine(ctx, text, font, size, track);
    ctx.fillStyle = color;
    fillTrackedLeft(ctx, text, SIDE, y, track * k);
  };
  const sans = (px: number) => `600 ${px}px ${fonts.sans}`;
  if (c.kind === "broker") {
    const name = c.name || c.brokerage;
    line(name, (px) => `600 ${px}px ${fonts.serif}`, 68, 0, c.name && c.brokerage ? foot - 62 : foot, LOOK.text);
    if (c.name && c.brokerage) line(c.brokerage.toUpperCase(), sans, 34, 5, foot, LOOK.soft);
  } else {
    line(c.line, sans, 36, 0.5, foot, LOOK.text);
    if (logo) {
      const w = FILM_LOGO_W.small, h = (w * logo.height) / logo.width;
      ctx.drawImage(logo, SIDE, foot - 62 - h, w, h);
    }
  }
  ctx.restore();
}

/** Across a film that can't be downloaded: the reel's and carousel's own mark, in the same words. */
export function drawPreviewMark(ctx: Ctx, fonts: FilmFonts) {
  ctx.save();
  ctx.translate(FILM_W / 2, FILM_H / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255,255,255,0.42)";
  ctx.font = `600 170px ${fonts.serif}`;
  ctx.fillText("Preview", 0, -34);
  ctx.font = `500 42px ${fonts.sans}`;
  ctx.fillText("Included with every Portal plan", 0, 70);
  ctx.restore();
}

/** The closing card, painted once: a centered column, measured as it is built and set as one block. */
export function paintCard(ctx: Ctx, card: FilmCard, logo: Logo | null, fonts: FilmFonts) {
  const blocks: { h: number; gap: number; draw: (y: number) => void }[] = [];
  const serif = (style: string) => (px: number) => `${style} ${px}px ${fonts.serif}`;
  const sans = (weight: number) => (px: number) => `${weight} ${px}px ${fonts.sans}`;
  const text = (t: string, font: (px: number) => string, size: number, track: number, color: string, gap: number) => {
    if (!t) return;
    // 0.74 em is about cap height: a block's box hugs its type.
    blocks.push({ h: size * 0.74, gap, draw: (y) => {
      const k = fitLine(ctx, t, font, size, track);
      ctx.fillStyle = color;
      fillTrackedCentered(ctx, t, FILM_W / 2, y + size * 0.74, track * k);
    } });
  };
  const rule = (gap: number) => blocks.push({ h: 2, gap, draw: (y) => { ctx.fillStyle = CARD.rule; ctx.fillRect(FILM_W / 2 - 48, y, 96, 2); } });
  const mark = (l: Logo, gap: number) => {
    const k = Math.min((l.width / l.height > 3 ? FILM_LOGO_W.large : 460) / l.width, 190 / l.height);
    let w = l.width * k, h = l.height * k;
    if (logoNeedsPlateOn(l, CARD.ground)) {
      const f = fitLogoOnPlate(w, h, ROOM, 250);
      w = f.lw; h = f.lh;
      const box = logoPlateBox(w, h);
      blocks.push({ h: box.h, gap, draw: (y) => {
        drawLogoPlate(ctx, (FILM_W - w) / 2, y + box.pad, w, h);
        ctx.drawImage(l, (FILM_W - w) / 2, y + box.pad, w, h);
      } });
    } else blocks.push({ h, gap, draw: (y) => ctx.drawImage(l, (FILM_W - w) / 2, y, w, h) });
  };

  if (logo && logo.width > 0 && logo.height > 0) mark(logo, 72);
  if (card.kind === "broker") {
    text(card.name, serif("600"), 104, 0, CARD.text, card.brokerage ? 44 : 54);
    text(card.brokerage.toUpperCase(), sans(600), 36, 5, CARD.soft, 54);
    if (card.phone || card.email) rule(58);
    text(card.phone, sans(500), 54, 1, CARD.text, 38);
    text(card.email, sans(400), 44, 0.5, CARD.soft, 70);
    text(card.ask, sans(500), 34, 6, CARD.quiet, 0);
  } else {
    const b = card.credit;
    if (b) {
      text(card.photographedFor.toUpperCase(), sans(600), 34, 5, CARD.quiet, 36);
      text(b.name, serif("600"), 90, 0, CARD.text, b.brokerage ? 40 : 46);
      text(b.brokerage.toUpperCase(), sans(600), 34, 5, CARD.soft, b.contact.length ? 40 : 54);
      text(b.contact.join("   \u00b7   "), sans(400), 38, 0.5, CARD.soft, 54);
      rule(56);
    }
    text(card.poweredBy.toUpperCase(), sans(600), 34, 5, CARD.accent, 36);
    text(card.contact.join("   \u00b7   "), sans(500), 44, 1, CARD.text, 48);
    text(card.hook, serif("italic 400"), 54, 0, CARD.text, 0);
  }

  ctx.save();
  ctx.fillStyle = CARD.ground;
  ctx.fillRect(0, 0, FILM_W, FILM_H);
  ctx.imageSmoothingQuality = "high";
  ctx.textBaseline = "alphabetic";
  const total = blocks.reduce((n, b, i) => n + b.h + (i < blocks.length - 1 ? b.gap : 0), 0);
  // A broker's card leaves the foot to the Portal's line, set as the carousel sets its own.
  const foot = card.kind === "broker" ? 60 : 0;
  let y = (FILM_H - foot - total) / 2;
  blocks.forEach((b) => { b.draw(y); y += b.h + b.gap; });
  if (card.kind === "broker") {
    ctx.font = sans(500)(30);
    ctx.fillStyle = CARD.quiet;
    fillTrackedCentered(ctx, card.poweredBy, FILM_W / 2, FILM_H - 72, 0.6);
  }
  ctx.restore();
}
