import { loadFinishedTrack, renderFinishedRange } from "@/lib/finishedTrackAudio";
import { isFinishedMood } from "@/lib/finishedTracks";
import { MUSIC_SAMPLE_RATE, composeReelMusic, musicKey, type MusicMood } from "@/lib/reelMusic";
import { FILM_DISSOLVE, FILM_HOLD, FILM_MUSIC_FADE } from "./config";

/**
 * Music for a film of several minutes.
 *
 * The Portal's composer (src/lib/reelMusic.ts) will write a piece of any
 * length, but it was made for reels: one opening progression, one contrasting
 * passage, an ending. Asked for five minutes it comes back to the same four
 * chords for most of them, which is a loop to anyone listening. So a film gets
 * a chain of different pieces of about a minute, the length the composer is
 * good at: same mood, key and tempo, never the same progression twice running.
 * Each piece resolves just before a photo changes, and the next one begins on
 * that change, under the last chord as it rings out.
 *
 * It is also what keeps memory flat: one piece is in memory at a time, and
 * goes to the encoder before the next is written.
 *
 * A finished recording (src/lib/finishedTracks.ts) is one arrangement across
 * the whole film instead. Its "pieces" are only the stretches it is written
 * in: they meet exactly, with no overlap and no music of their own.
 */

/** About how long each piece runs. */
export const PIECE_SEC = 60;
/** How long a piece rings on under the start of the next. Its final chord lands `FILM_MUSIC_FADE - OVERLAP_SEC` before the change. */
export const OVERLAP_SEC = 2.25;

export type MusicPiece = { start: number; duration: number; seed: number; cuts: number[] };
export type FilmMusicPlan = { mood: MusicMood; bpm: number; totalSec: number; pieces: MusicPiece[] };

export function planFilmMusic(totalSec: number, cuts: number[], mood: MusicMood, seed: number): FilmMusicPlan {
  const n = Math.max(1, Math.round(totalSec / PIECE_SEC));
  if (isFinishedMood(mood)) {
    const edge = (k: number) => (k * totalSec) / n;
    const pieces = Array.from({ length: n }, (_, k): MusicPiece => ({
      start: edge(k), duration: edge(k + 1) - edge(k), seed,
      cuts: cuts.filter((c) => c >= edge(k) && c < edge(k + 1)).map((c) => c - edge(k)),
    }));
    return { mood, bpm: 0, totalSec, pieces };
  }
  const starts = [0];
  for (let k = 1; k < n; k++) {
    const want = (k * totalSec) / n;
    starts.push(cuts.reduce((best, c) => (Math.abs(c - want) < Math.abs(best - want) ? c : best), Infinity));
  }
  const home = musicKey(mood, seed);

  // The tempo in the mood's range at which photos change closest to a beat.
  const step = FILM_HOLD + FILM_DISSOLVE;
  let bpm = home.tempo[0], off = Infinity;
  for (let b = home.tempo[0]; b <= home.tempo[1]; b++) {
    const beats = (step * b) / 60;
    const d = Math.abs(beats - Math.round(beats));
    if (d < off) { off = d; bpm = b; }
  }

  const used = [seed >>> 0];
  let prog = home.prog;
  const nextSeed = (): number => {
    let fallback = -1;
    for (let i = 1; i < 4000; i++) {
      const s = ((seed >>> 0) + Math.imul(i, 0x9e3779b1)) >>> 0;
      if (used.indexOf(s) >= 0) continue;
      const k = musicKey(mood, s);
      if (k.tonicPc !== home.tonicPc || k.minor !== home.minor) continue;
      if (k.prog !== prog) { prog = k.prog; used.push(s); return s; }
      if (fallback < 0) fallback = s;
    }
    const s = fallback >= 0 ? fallback : (seed + used.length) >>> 0;
    used.push(s);
    return s;
  };

  const pieces = starts.map((start, k): MusicPiece => {
    const end = k + 1 < starts.length ? starts[k + 1] + OVERLAP_SEC : totalSec;
    return {
      start, duration: end - start, seed: k === 0 ? used[0] : nextSeed(),
      cuts: cuts.filter((c) => c > start && c < end).map((c) => c - start),
    };
  });
  return { mood, bpm, totalSec, pieces };
}

/** The first `length` samples of `buf` with the last piece's ring-out laid over its start, and what rings on. */
export function joinPiece(buf: Float32Array, tail: Float32Array, length: number): { out: Float32Array<ArrayBuffer>; tail: Float32Array } {
  const out = new Float32Array(length);
  out.set(buf.subarray(0, Math.min(length, buf.length)));
  for (let i = 0; i < Math.min(tail.length, length); i++) out[i] = Math.max(-0.95, Math.min(0.95, out[i] + tail[i]));
  return { out, tail: buf.slice(Math.min(length, buf.length)) };
}

/** Where piece `index` hands over to the next, or the film ends. */
const pieceEnd = (plan: FilmMusicPlan, index: number) => (index + 1 < plan.pieces.length ? plan.pieces[index + 1].start : plan.totalSec);

export function composePiece(plan: FilmMusicPlan, index: number, onLoadProgress?: (f: number) => void): Promise<AudioBuffer> {
  const p = plan.pieces[index];
  if (isFinishedMood(plan.mood)) return renderFinishedRange(plan.mood, plan.totalSec, p.start, pieceEnd(plan, index), onLoadProgress);
  return composeReelMusic({
    durationSec: p.duration, cutTimesSec: p.cuts, mood: plan.mood, seed: p.seed, bpm: plan.bpm,
    // The composer lands its last chord here and fades from it to the end.
    endCardStartSec: p.duration - FILM_MUSIC_FADE,
    onLoadProgress,
  });
}

/** Write the whole track, handing over one stretch at a time, in order and without gaps. */
export async function composeFilmMusic(plan: FilmMusicPlan, emit: (buf: AudioBuffer) => Promise<void>, onProgress: (f: number) => void): Promise<void> {
  const SR = MUSIC_SAMPLE_RATE;
  const at = (sec: number) => Math.round(sec * SR);
  if (isFinishedMood(plan.mood)) {
    try {
      await loadFinishedTrack(plan.mood);
    } catch (err) {
      // As for a reel: a missing file means composed music, not a silent film.
      console.warn("Listing film music: the finished track is unavailable; composing Coastal Drive instead.", err);
      const cuts = plan.pieces.reduce((all, p) => all.concat(p.cuts.map((c) => c + p.start)), [] as number[]);
      plan = planFilmMusic(plan.totalSec, cuts, "coastal_drive", plan.pieces[0].seed);
    }
  }
  let tails = [new Float32Array(0), new Float32Array(0)];
  for (let k = 0; k < plan.pieces.length; k++) {
    const piece = await composePiece(plan, k);
    const length = at(pieceEnd(plan, k)) - at(plan.pieces[k].start);
    const stretch = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: SR });
    tails = [0, 1].map((ch) => {
      const j = joinPiece(piece.getChannelData(Math.min(ch, piece.numberOfChannels - 1)), tails[ch], length);
      stretch.copyToChannel(j.out, ch);
      return j.tail as Float32Array<ArrayBuffer>;
    });
    await emit(stretch);
    onProgress((k + 1) / plan.pieces.length);
  }
}
