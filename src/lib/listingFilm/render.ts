import { ease } from "@/lib/canvasText";
import { MUSIC_SAMPLE_RATE, musicCanCompose } from "@/lib/reelMusic";
import { BlobSink } from "./blobSink";
import { drawCredit, drawPreviewMark, drawTitle, paintCard, type FilmFonts } from "./cards";
import { FILM_CREDIT_SEC, FILM_DISSOLVE, FILM_FADE_OUT, FILM_FPS, FILM_H, FILM_W, TRANSITION_SEC, type FilmMotion, type Transition } from "./config";
import { photoAt } from "./motion";
import { composeFilmMusic, type FilmMusicPlan } from "./music";
import type { FilmItem } from "./plan";
import type { FilmScreen } from "./words";

/**
 * Makes the listing film in the browser: canvas frames → WebCodecs (mediabunny)
 * → MP4, the way ReelMaker does. The picture is ReelMaker's Film format in the
 * Editorial look, "whole photo": the complete photograph on a blurred, darkened
 * copy of itself. How it moves is motion.ts, how one becomes the next is
 * transitions.ts, the words and cards are cards.ts; this file plays the plan.
 *
 * Built for 150 photos: at most two decoded photos exist at any moment (the one
 * on screen and the next, or the two in a dissolve), and the video leaves the
 * page's memory as it is encoded (BlobSink).
 */

export type FilmProgress = { phase: "music" | "film"; pct: number; secondsLeft: number | null };
export type FilmResult = { blob: Blob; seconds: number; notes: string[]; hasMusic: boolean };

export class FilmCancelled extends Error {}

const TRIES = 3;
/** The backdrop is painted at a quarter of the frame; it is a blur. */
const SOFT = 4;
/** Room around the photo's shadow, in quarter-size pixels. */
const SHADOW_PAD = 26;
/** The backdrop is this much larger than the frame, so it can follow the photo a little. */
const BACK_OVER = 1.06;
const BACK_FOLLOW = 0.35;
/** A photo darker than this (0 to 1) is dusk or night: a dip to white next to it would be a flashbulb. */
const BRIGHT = 0.34;

/** A photo ready to draw, with its backdrop and its shadow already painted. */
type Slide = { bmp: ImageBitmap; back: HTMLCanvasElement; shadow: HTMLCanvasElement; item: FilmItem; bright: number };

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

/** How bright a picture is, 0 to 1. */
function brightness(img: CanvasImageSource): number {
  const c = makeCanvas(16, 9);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, 16, 9);
  const d = x.getImageData(0, 0, 16, 9).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  c.width = 0; c.height = 0;
  return sum / (d.length / 4) / 255;
}

function makeSlide(bmp: ImageBitmap, item: FilmItem): Slide {
  const back = makeCanvas(FILM_W / SOFT, FILM_H / SOFT);
  const b = back.getContext("2d")!;
  const cover = (ctx: CanvasRenderingContext2D, cw: number, ch: number, img: CanvasImageSource, iw: number, ih: number, over: number) => {
    const s = Math.max(cw / iw, ch / ih) * over;
    ctx.drawImage(img, (cw - iw * s) / 2, (ch - ih * s) / 2, iw * s, ih * s);
  };
  if (typeof b.filter === "string") {
    b.filter = "blur(14px) brightness(0.55) saturate(0.85)";
    cover(b, back.width, back.height, bmp, bmp.width, bmp.height, 1.1);
    b.filter = "none";
  } else {
    // Older Safari has no canvas filter: a tiny copy scaled up is soft enough.
    const tiny = makeCanvas(24, 14);
    const tc = tiny.getContext("2d")!;
    cover(tc, 24, 14, bmp, bmp.width, bmp.height, 1.1);
    b.imageSmoothingQuality = "high";
    b.drawImage(tiny, 0, 0, back.width, back.height);
    b.fillStyle = "rgba(0,0,0,0.45)";
    b.fillRect(0, 0, back.width, back.height);
    tiny.width = 0; tiny.height = 0;
  }
  // The shadow moves with the photo, so it is its own small picture.
  const rest = photoAt("in", "still", bmp.width, bmp.height, 1, 0);
  const sw = rest.w / SOFT, sh = rest.h / SOFT;
  const shadow = makeCanvas(Math.ceil(sw) + SHADOW_PAD * 2, Math.ceil(sh) + SHADOW_PAD * 2);
  const s = shadow.getContext("2d")!;
  s.shadowColor = "rgba(0,0,0,0.45)";
  s.shadowBlur = 10;
  s.shadowOffsetY = 3;
  s.fillStyle = "#000";
  s.fillRect(SHADOW_PAD + 1, SHADOW_PAD + 1, sw - 2, sh - 2);
  return { bmp, back, shadow, item, bright: brightness(bmp) };
}

function release(s: Slide | null) {
  if (!s) return;
  try { s.bmp.close(); } catch { /* already released */ }
  [s.back, s.shadow].forEach((c) => { c.width = 0; c.height = 0; });
}

function drawSlide(ctx: CanvasRenderingContext2D, s: Slide, t: number, motion: FilmMotion) {
  // One slow move, from the start of its transition in to the end of its transition out.
  const r = photoAt(s.item.move, motion, s.bmp.width, s.bmp.height, s.item.onScreen, (t - s.item.start) / s.item.onScreen);
  // The backdrop comes along, but less: it sits farther away.
  const over = BACK_OVER * (1 + (r.k - 1) * BACK_FOLLOW);
  const bw = FILM_W * over, bh = FILM_H * over;
  ctx.drawImage(s.back, (FILM_W - bw) / 2 + r.dx * BACK_FOLLOW, (FILM_H - bh) / 2 + r.dy * BACK_FOLLOW, bw, bh);
  const q = SOFT * r.k;
  ctx.drawImage(s.shadow, r.x - SHADOW_PAD * q, r.y - SHADOW_PAD * q, s.shadow.width * q, s.shadow.height * q);
  ctx.drawImage(s.bmp, r.x, r.y, r.w, r.h);
}

function cover(ctx: CanvasRenderingContext2D, color: string, alpha: number) {
  if (alpha <= 0) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, FILM_W, FILM_H);
  ctx.globalAlpha = 1;
}

/** `x` (0 to 1) of the way from one photo to the next. Only a dissolve draws both. */
function drawChange(
  ctx: CanvasRenderingContext2D, kind: Transition, from: Slide, to: Slide, x: number, t: number, motion: FilmMotion,
  scratch: HTMLCanvasElement, sctx: CanvasRenderingContext2D,
) {
  if (kind === "black" || kind === "white") {
    drawSlide(ctx, x < 0.5 ? from : to, t, motion);
    // Solid at the very middle, where the photo changes.
    cover(ctx, kind === "black" ? "#000" : "#fff", ease(1 - Math.abs(x - 0.5) * 2));
    return;
  }
  drawSlide(ctx, from, t, motion);
  drawSlide(sctx, to, t, motion);
  ctx.globalAlpha = ease(x);
  ctx.drawImage(scratch, 0, 0);
  if (kind === "film") {
    // Two exposures build up on film: the picture lifts a little while both are
    // there. "screen", so a bright sky glows and never clips to a flat color.
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.3 * Math.pow(Math.sin(Math.PI * x), 2);
    ctx.drawImage(scratch, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  }
  ctx.globalAlpha = 1;
}

/** Lets the page breathe between frames. Unlike a timer, this isn't slowed down in a background tab. */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); resolve(); };
    c.port2.postMessage(null);
  });
}

async function loadSlide(item: FilmItem, load: (id: string) => Promise<ImageBitmap>, cancelled: () => boolean): Promise<Slide | null> {
  for (let n = 1; n <= TRIES && !cancelled(); n++) {
    try { return makeSlide(await load(item.id), item); } catch {
      if (n < TRIES) await new Promise((r) => setTimeout(r, 700 * n));
    }
  }
  return null;
}

export async function renderListingFilm(opts: {
  items: FilmItem[];
  /** Where the photos end and a closing card (if `screen` has one) begins. */
  photosSec: number;
  totalSec: number;
  motion: FilmMotion;
  screen: FilmScreen;
  /** The logo for the credit and the card: ours, or the brokerage's. */
  logo: { small: CanvasImageSource & { width: number; height: number }; large: CanvasImageSource & { width: number; height: number } } | null;
  fonts: FilmFonts;
  /** The photo at about the size of the frame. */
  loadPhoto: (id: string) => Promise<ImageBitmap>;
  music: FilmMusicPlan | null;
  /** "Preview" across every frame: a viewer without a plan. */
  previewMark: boolean;
  onProgress: (p: FilmProgress) => void;
  cancelled: () => boolean;
}): Promise<FilmResult> {
  const { items, photosSec, totalSec, motion, screen, logo, fonts, loadPhoto, music, previewMark, onProgress, cancelled } = opts;
  if (items.length === 0) throw new Error("There are no photos in this film.");
  const notes: string[] = [];
  const stop = () => { if (cancelled()) throw new FilmCancelled("Cancelled."); };

  const mb = await import("mediabunny");
  const codec = await mb.getFirstEncodableVideoCodec(["avc"], { width: FILM_W, height: FILM_H });
  if (!codec) throw new Error("This browser can\u2019t make video. Use Chrome, Edge, or Safari.");

  const canvas = makeCanvas(FILM_W, FILM_H);
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const scratch = makeCanvas(FILM_W, FILM_H);
  const sctx = scratch.getContext("2d", { alpha: false })!;
  ctx.imageSmoothingQuality = "high";
  sctx.imageSmoothingQuality = "high";
  const frames = Math.ceil(totalSec * FILM_FPS);
  const card = screen.card ? makeCanvas(FILM_W, FILM_H) : null;
  if (card && screen.card) paintCard(card.getContext("2d", { alpha: false })!, screen.card, logo?.large ?? null, fonts);

  const makeOutput = async (withAudio: boolean) => {
    const sink = new BlobSink();
    const out = new mb.Output({
      // Space for the index is set aside at the front, so the file starts playing at once and is never held whole.
      format: new mb.Mp4OutputFormat({ fastStart: "reserve" }),
      target: new mb.StreamTarget(new WritableStream({ write: (c) => sink.write(c.position, c.data) }), { chunked: true, chunkSize: 4 * 1024 * 1024 }),
    });
    const video = new mb.CanvasSource(canvas, { codec: "avc", quality: mb.QUALITY_HIGH, keyFrameInterval: 2 });
    out.addVideoTrack(video, { frameRate: FILM_FPS, maximumPacketCount: frames + 60 });
    const audio = withAudio ? new mb.AudioBufferSource({ codec: "aac", quality: mb.QUALITY_HIGH }) : null;
    // mediabunny's own advice: about one packet per 512 samples, and a third to spare.
    if (audio) out.addAudioTrack(audio, { maximumPacketCount: Math.ceil(((totalSec * MUSIC_SAMPLE_RATE) / 512) * 1.33) + 60 });
    await out.start();
    return { sink, out, video, audio };
  };

  let withMusic = false;
  if (music) {
    try { withMusic = musicCanCompose() && await mb.canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: MUSIC_SAMPLE_RATE, quality: mb.QUALITY_HIGH }); } catch { withMusic = false; }
    if (!withMusic) notes.push("This browser can\u2019t add music to a video, so this one is silent. Chrome or Edge on a computer can.");
  }

  let made = await makeOutput(withMusic);
  let cur: Slide | null = null, prev: Slide | null = null;
  let next: Promise<Slide | null> | null = null;
  let finished = false;
  try {
    if (music && made.audio) {
      const track = made.audio;
      onProgress({ phase: "music", pct: 0, secondsLeft: null });
      try {
        await composeFilmMusic(music, async (buf) => { stop(); await track.add(buf); }, (f) => onProgress({ phase: "music", pct: Math.round(f * 100), secondsLeft: null }));
        track.close();
      } catch (e) {
        if (e instanceof FilmCancelled) throw e;
        console.warn("Listing film music failed; rendering silent.", e);
        await made.out.cancel().catch(() => { /* already gone */ });
        withMusic = false;
        notes.push("The music couldn\u2019t be made, so this film is silent.");
        made = await makeOutput(false);
      }
    }
    stop();

    onProgress({ phase: "film", pct: 0, secondsLeft: null });
    cur = await loadSlide(items[0], loadPhoto, cancelled);
    stop();
    if (!cur) throw new Error("The first photo couldn\u2019t be loaded. Check the connection and try again.");
    next = items.length > 1 ? loadSlide(items[1], loadPhoto, cancelled) : null;

    let k = 0, missing = 0;
    const began = performance.now();
    for (let f = 0; f < frames; f++) {
      stop();
      const t = f / FILM_FPS;
      if (k + 1 < items.length && t >= items[k + 1].start - 1e-6) {
        k++;
        const loaded: Slide | null = next ? await next : null;
        next = null;
        stop();
        if (loaded) { prev = cur; cur = loaded; }
        // A photo that won't load leaves the one before it up a little longer.
        else missing++;
      }
      let kind = items[k].into ?? "crossfade";
      if (kind === "white" && prev && Math.min(prev.bright, cur.bright) < BRIGHT) kind = "crossfade";
      const x = (t - items[k].start) / TRANSITION_SEC[kind];
      if (x >= 1 || k === 0 || !prev) {
        if (prev) { release(prev); prev = null; }
        // Only now, with one photo in memory, is the next one fetched.
        if (!next && k + 1 < items.length) next = loadSlide(items[k + 1], loadPhoto, cancelled);
      }

      const last = k === items.length - 1;
      const toCard = card ? ease((t - photosSec) / FILM_DISSOLVE) : 0;
      ctx.globalAlpha = 1;
      if (toCard < 1) {
        if (prev) drawChange(ctx, kind, prev, cur, x, t, motion, scratch, sctx);
        else drawSlide(ctx, cur, t, motion);
      }

      // The title is gone before the photo starts to change; the closing one goes out with the picture, or before the card.
      const up = (from: number, to: number) => Math.min(ease((t - from) / 0.8), 1 - ease((t - to + 0.8) / 0.8));
      if (k === 0) {
        const end = items[0].duration - 0.2;
        const creditAt = end - FILM_CREDIT_SEC - 0.9;
        drawTitle(ctx, screen.title, fonts, up(0.4, screen.credit ? creditAt : end));
        if (screen.credit) drawCredit(ctx, screen.credit, logo?.small ?? null, fonts, up(creditAt - 0.3, end));
      }
      if (last && toCard < 1) {
        const from = k === 0 ? Infinity : items[k].start + TRANSITION_SEC[kind] - 0.4;
        drawTitle(ctx, screen.title, fonts, card ? up(from, photosSec) : Math.min(ease((t - from) / 0.8), 1 - ease((t - (totalSec - FILM_FADE_OUT)) / FILM_FADE_OUT)));
      }
      if (card && toCard > 0) {
        ctx.globalAlpha = toCard;
        ctx.drawImage(card, 0, 0);
        ctx.globalAlpha = 1;
      }
      cover(ctx, "#000", ease((t - (totalSec - FILM_FADE_OUT)) / (FILM_FADE_OUT - 1 / FILM_FPS)));
      if (previewMark) drawPreviewMark(ctx, fonts);

      await made.video.add(t, 1 / FILM_FPS);
      if (f % 10 === 0) {
        const done = f / frames;
        const spent = (performance.now() - began) / 1000;
        onProgress({ phase: "film", pct: Math.floor(done * 100), secondsLeft: spent > 5 && done > 0.02 ? (spent * (1 - done)) / done : null });
        await breathe();
      }
    }
    if (missing > 0) notes.push(missing === 1 ? "One photo couldn\u2019t be loaded, so the photo before it stays up longer." : `${missing} photos couldn\u2019t be loaded, so the photos before them stay up longer.`);

    await made.out.finalize();
    finished = true;
    return { blob: made.sink.finish("video/mp4"), seconds: frames / FILM_FPS, notes, hasMusic: withMusic };
  } finally {
    if (!finished) await made.out.cancel().catch(() => { /* already gone */ });
    release(cur);
    release(prev);
    if (next) void next.then(release, () => { /* nothing to release */ });
    [canvas, scratch, card].forEach((c) => { if (c) { c.width = 0; c.height = 0; } });
  }
}
