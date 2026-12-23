import { ease, fillTrackedCentered, trackedWidth } from "@/lib/canvasText";
import { REEL_STYLES, isExterior, rgba } from "@/lib/reelStyles";
import { MUSIC_SAMPLE_RATE, musicCanCompose } from "@/lib/reelMusic";
import { BlobSink } from "./blobSink";
import { FILM_DISSOLVE, FILM_FADE_OUT, FILM_FPS, FILM_H, FILM_PUSH, FILM_W } from "./config";
import { composeFilmMusic, type FilmMusicPlan } from "./music";
import type { FilmItem } from "./plan";

/**
 * Makes the listing film in the browser: canvas frames → WebCodecs (mediabunny)
 * → MP4, the way ReelMaker does. The picture is ReelMaker's Film format in the
 * Editorial look, "whole photo": the complete photograph on a blurred, darkened
 * copy of itself, growing very slightly.
 *
 * Built for 150 photos: at most two decoded photos exist at any moment (the one
 * on screen and the next, or the two in a dissolve), and the video leaves the
 * page's memory as it is encoded (BlobSink).
 */

export type FilmTitle = { name: string; line: string };
export type FilmProgress = { phase: "music" | "film"; pct: number; secondsLeft: number | null };
export type FilmResult = { blob: Blob; seconds: number; notes: string[]; hasMusic: boolean };

export class FilmCancelled extends Error {}

const LOOK = REEL_STYLES.editorial;
const MARGIN = 0.055 * FILM_H;
const TRIES = 3;

/** A photo ready to draw, with its backdrop (and the photo's shadow) already painted. */
type Slide = { bmp: ImageBitmap; back: HTMLCanvasElement; item: FilmItem; w: number; h: number };

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

function makeSlide(bmp: ImageBitmap, item: FilmItem): Slide {
  const fit = Math.min((FILM_W - MARGIN * 2) / bmp.width, (FILM_H - MARGIN * 2) / bmp.height);
  // The push stays inside the margin: the whole photo is always on screen.
  const w = bmp.width * fit, h = bmp.height * fit;
  const back = makeCanvas(FILM_W / 4, FILM_H / 4);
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
  b.shadowColor = "rgba(0,0,0,0.45)";
  b.shadowBlur = 10;
  b.shadowOffsetY = 3;
  b.fillStyle = "#000";
  b.fillRect((back.width - w / 4) / 2 + 1, (back.height - h / 4) / 2 + 1, w / 4 - 2, h / 4 - 2);
  return { bmp, back, item, w, h };
}

function release(s: Slide | null) {
  if (!s) return;
  try { s.bmp.close(); } catch { /* already released */ }
  s.back.width = 0; s.back.height = 0;
}

function drawSlide(ctx: CanvasRenderingContext2D, s: Slide, t: number) {
  // One slow move from the start of its dissolve in to the end of its dissolve out.
  const p = ease((t - s.item.start) / (s.item.duration + FILM_DISSOLVE));
  // Outside she settles back, inside the camera eases in, as in the Film format.
  const k = 1 + FILM_PUSH * (isExterior(s.item.area) ? 1 - p : p);
  ctx.drawImage(s.back, 0, 0, FILM_W, FILM_H);
  const w = s.w * k, h = s.h * k;
  ctx.drawImage(s.bmp, (FILM_W - w) / 2, (FILM_H - h) / 2, w, h);
}

/** Loaded faces, as CSS font-family lists. */
export type FilmFonts = { serif: string; sans: string };

/**
 * The boat's name with her facts under it, over a soft gradient at the foot of
 * the photo: the Editorial look's two faces. The facts are in the sans because
 * the serif's "1" reads as an "I" ("I35′").
 */
function drawTitle(ctx: CanvasRenderingContext2D, title: FilmTitle, fonts: FilmFonts, alpha: number) {
  if (alpha <= 0 || (!title.name && !title.line)) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(0, FILM_H * 0.42, 0, FILM_H);
  g.addColorStop(0, rgba(LOOK.ground, 0));
  g.addColorStop(1, rgba(LOOK.ground, 0.84));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FILM_W, FILM_H);
  ctx.textBaseline = "alphabetic";
  // One line each, however long: the type steps down until it fits.
  const line = (text: string, face: string, size: number, track: number, y: number, color: string) => {
    const room = FILM_W - 280;
    ctx.font = `600 ${size}px ${face}`;
    const k = Math.min(1, room / Math.max(1, trackedWidth(ctx, text, track)));
    ctx.font = `600 ${size * k}px ${face}`;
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
    line(title.line.toUpperCase(), fonts.sans, 30, 6, FILM_H - 116, LOOK.soft);
  }
  ctx.restore();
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
  totalSec: number;
  title: FilmTitle;
  fonts: FilmFonts;
  /** The photo at about the size of the frame. */
  loadPhoto: (id: string) => Promise<ImageBitmap>;
  music: FilmMusicPlan | null;
  onProgress: (p: FilmProgress) => void;
  cancelled: () => boolean;
}): Promise<FilmResult> {
  const { items, totalSec, title, fonts, loadPhoto, music, onProgress, cancelled } = opts;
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
      const into = (t - items[k].start) / FILM_DISSOLVE;
      if (into >= 1 || k === 0 || !prev) {
        if (prev) { release(prev); prev = null; }
        // Only now, with one photo in memory, is the next one fetched.
        if (!next && k + 1 < items.length) next = loadSlide(items[k + 1], loadPhoto, cancelled);
      }

      ctx.globalAlpha = 1;
      if (prev) {
        drawSlide(ctx, prev, t);
        drawSlide(sctx, cur, t);
        ctx.globalAlpha = ease(into);
        ctx.drawImage(scratch, 0, 0);
        ctx.globalAlpha = 1;
      } else {
        drawSlide(ctx, cur, t);
      }

      if (k === 0) {
        // Gone before the first dissolve begins.
        drawTitle(ctx, title, fonts, Math.min(ease((t - 0.4) / 0.8), 1 - ease((t - (items[0].duration - 1)) / 0.8)));
      } else if (k === items.length - 1) {
        drawTitle(ctx, title, fonts, Math.min(ease((t - items[k].start - FILM_DISSOLVE) / 0.8), 1 - ease((t - (totalSec - FILM_FADE_OUT)) / FILM_FADE_OUT)));
      }
      const dark = ease((t - (totalSec - FILM_FADE_OUT)) / (FILM_FADE_OUT - 1 / FILM_FPS));
      if (dark > 0) {
        ctx.globalAlpha = dark;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, FILM_W, FILM_H);
        ctx.globalAlpha = 1;
      }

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
    [canvas, scratch].forEach((c) => { c.width = 0; c.height = 0; });
  }
}
