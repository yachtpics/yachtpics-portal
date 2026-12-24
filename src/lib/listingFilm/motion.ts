import { isExterior } from "@/lib/reelStyles";
import { FILM_H, FILM_MARGIN, FILM_W, MOTION_AMOUNT, type FilmMotion } from "./config";

/**
 * How each photo moves while it is up. Pure: the plan picks a move for every
 * photo and photoAt() says where the photo is at any moment of it.
 *
 * Charlie's rule: show the entire photo. Every move has the whole photo on
 * screen at one end, and because a photo sits inside a margin, most never
 * lose anything at the other end either.
 */

export type MoveKind = "in" | "out" | "left" | "right" | "left-up" | "left-down" | "right-up" | "right-down";

/** A number from 0 up to 1 that is always the same for the same seed and words. */
export function pick01(seed: number, words: string): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 0x01000193) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const isDrift = (m: MoveKind) => m !== "in" && m !== "out";
const DRIFTS: MoveKind[] = ["left", "right", "left", "right", "left-up", "left-down", "right-up", "right-down"];

/**
 * One move per photo. The first and last carry the title: a push in only.
 * Between them, never the same move twice running and never two drifts side by
 * side (one sliding left into one sliding right reads as a mistake). Outside
 * leans toward pulling back, inside toward pushing in, as the reels do.
 */
export function chooseMoves(shots: { id: string; area: string }[], seed: number): MoveKind[] {
  const out: MoveKind[] = [];
  shots.forEach((s, i) => {
    if (i === 0 || i === shots.length - 1) { out.push("in"); return; }
    const before = out[i - 1];
    const lean: MoveKind = isExterior(s.area) ? "out" : "in";
    const other: MoveKind = lean === "in" ? "out" : "in";
    const r = pick01(seed, `move ${s.id}`);
    if (isDrift(before)) out.push(r < 0.7 ? lean : other);
    else if (r < 0.55) out.push(DRIFTS[Math.floor(pick01(seed, `drift ${s.id}`) * DRIFTS.length)]);
    else out.push(before === lean ? other : lean);
  });
  return out;
}

/** Eased at both ends but never at a standstill, so a photo is still moving while it dissolves. */
export function moveEase(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 0.55 * x + 0.45 * x * x * (3 - 2 * x);
}

export type Placed = { x: number; y: number; w: number; h: number; /** Its size against its resting size. */ k: number; /** How far its middle is from the middle of the frame. */ dx: number; dy: number };

/** Where a photo of iw × ih is, `t` (0 to 1) of the way through a move that lasts `sec`. */
export function photoAt(move: MoveKind, motion: FilmMotion, iw: number, ih: number, sec: number, t: number): Placed {
  const a = MOTION_AMOUNT[motion];
  const p = moveEase(t);
  const fit = Math.min((FILM_W - FILM_MARGIN * 2) / iw, (FILM_H - FILM_MARGIN * 2) / ih);
  const w0 = iw * fit, h0 = ih * fit;
  let k = 1, dx = 0, dy = 0;
  if (move === "in") k = 1 + a.zoom * p;
  else if (move === "out") k = 1 + a.zoom * (1 - p);
  else {
    k = 1 + a.drift * p;
    const travel = Math.min(a.zoom * w0, a.speed * sec);
    // Centered on the frame, unless that would start it past the edge: the whole photo is on screen at the start.
    const slide = (far: number, room: number) => { const back = Math.min(far / 2, room); return -back + far * p; };
    dx = (move.indexOf("left") === 0 ? -1 : 1) * slide(travel, (FILM_W - w0) / 2);
    if (move.indexOf("-") > 0) dy = (move.indexOf("up") > 0 ? -1 : 1) * slide(travel * 0.3, (FILM_H - h0) / 2);
  }
  const w = w0 * k, h = h0 * k;
  return { x: (FILM_W - w) / 2 + dx, y: (FILM_H - h) / 2 + dy, w, h, k, dx, dy };
}

/** The share of the photo's width or height (whichever is more) that is off the frame. */
export function lostShare(r: Placed): number {
  const off = (from: number, size: number, frame: number) => (Math.max(0, -from) + Math.max(0, from + size - frame)) / size;
  return Math.max(off(r.x, r.w, FILM_W), off(r.y, r.h, FILM_H));
}
