/**
 * Finished recordings the Portal can put under a video, next to the music it
 * composes itself (src/lib/reelMusic.ts).
 *
 * A recording can't be rewritten to a length, so it is edited to one: the
 * places where it can jump from one bar line to another without being heard
 * were found once (scripts/build_music_track.py, in public/music-tracks/), and
 * planArrangement picks among them so the track opens as itself and its real
 * ending lands on the last moment of the video.
 *
 * Planning and sample math only: no DOM, no fetch (that is finishedTrackAudio.ts),
 * and nothing imported from reelMusic.ts, which imports this.
 */

/**
 * Finished recordings are for admins only until the provider's written
 * permission and a clean YouTube claim test are both in hand; see
 * docs/where-we-are.md.
 */
export const FINISHED_TRACKS_FOR_BROKERS = false;

export type FinishedMood = "breakthrough" | "golden_hour_drift" | "samba_pra_receba";
export type FinishedTrack = { mood: FinishedMood; slug: string; label: string; blurb: string };

export const FINISHED_TRACKS: Record<FinishedMood, FinishedTrack> = {
  breakthrough: { mood: "breakthrough", slug: "breakthrough", label: "Breakthrough", blurb: "Finished track: warm, driving, sunset feel" },
  golden_hour_drift: { mood: "golden_hour_drift", slug: "golden-hour-drift", label: "Golden Hour Drift", blurb: "Finished track: easy, golden-hour glide" },
  samba_pra_receba: { mood: "samba_pra_receba", slug: "samba-pra-receba", label: "Samba Pra Receba", blurb: "Finished track: upbeat samba groove" },
};
export const FINISHED_MOODS: FinishedMood[] = ["breakthrough", "golden_hour_drift", "samba_pra_receba"];

export function isFinishedMood(m: unknown): m is FinishedMood {
  return typeof m === "string" && FINISHED_MOODS.indexOf(m as FinishedMood) >= 0;
}

/** Whether this viewer may be offered finished recordings. */
export function finishedTracksOpenFor(isAdmin: boolean): boolean {
  return isAdmin || FINISHED_TRACKS_FOR_BROKERS;
}

/** Play up to `leave`, carry on from `land`. A cut jumps forward, a loop back. Lower cost = harder to hear. */
export type TrackJump = { leave: number; land: number; cost: number };
/** public/music-tracks/<slug>.json. Times are seconds in the decoded MP3. */
export type TrackManifest = {
  slug: string; file: string; sampleRate: number; duration: number;
  /** Where the music really stops; silence after it. */
  musicEnd: number;
  bpm: number; crossfade: number; cuts: TrackJump[]; loops: TrackJump[];
};

export type ArrangementSegment = { from: number; to: number };
/** Stretches of the recording that, played back to back, last `duration` seconds. */
export type Arrangement = {
  duration: number;
  segments: ArrangementSegment[];
  /** Seconds of equal-power crossfade at each join, ending at the join. */
  crossfade: number;
  fadeIn: number;
  fadeOut: number;
  /** Seconds of silence after the last segment (a video a hair longer than the track). */
  silence: number;
  /** The real ending couldn't be reached: the opening of the track, faded out. */
  fallback: boolean;
};

/** At most this much of the track's very start is skipped to hit a length exactly. */
export const MAX_SKIP_SEC = 2.5;
const END_SLACK_SEC = 0.05;
const SKIP_FADE_SEC = 0.04;
const END_FADE_SEC = 0.03;
/** What a second of skipped opening is worth against a jump's cost (0.3 to 2.5). */
const SKIP_PENALTY = 0.05;
/**
 * A cut should leave this much of the ending, but not at any price: each
 * second short of it counts this much against the cut. (Golden Hour Drift at
 * 30 s: the only cuts leaving 8 s of ending cost about 3; one leaving 4 s costs 1.2.)
 */
const FULL_ENDING_SEC = 8;
const MIN_ENDING_SEC = 3.5;
const SHORT_ENDING_PENALTY = 0.08;
/** No stretch between two jumps is shorter than this. */
const MIN_STRETCH_SEC = 4;
/** Plenty for a 15-minute video, even with the shortest loop (16 s). */
const MAX_LOOPS = 60;
const EPS = 1e-6;

const gain = (j: TrackJump) => j.leave - j.land;

/** The track with these jumps, in order, ending on its real ending; `skip` seconds come off the very start. */
function withJumps(m: TrackManifest, durationSec: number, jumps: TrackJump[], skip: number): Arrangement {
  const segments: ArrangementSegment[] = [];
  let from = skip;
  jumps.forEach((j) => { segments.push({ from, to: j.leave }); from = j.land; });
  segments.push({ from, to: m.musicEnd });
  return { duration: durationSec, segments, crossfade: m.crossfade, fadeIn: skip > 0 ? SKIP_FADE_SEC : 0, fadeOut: END_FADE_SEC, silence: 0, fallback: false };
}

/** The one cut that brings the track down to `durationSec`, or null. `ease` relaxes how much opening and ending must stay. */
function bestCut(m: TrackManifest, durationSec: number, ease: number): TrackJump | null {
  const opening = Math.min(6, 0.3 * durationSec) * ease;
  const ending = Math.min(MIN_ENDING_SEC, 0.35 * durationSec) * ease;
  const fullEnding = Math.min(FULL_ENDING_SEC, 0.35 * durationSec);
  let best: TrackJump | null = null, bestScore = Infinity;
  m.cuts.forEach((c) => {
    const skip = m.musicEnd + gain(c) - durationSec;
    if (skip < -EPS || skip > MAX_SKIP_SEC) return;
    if (c.leave < opening || m.musicEnd - c.land < ending) return;
    // Even relaxed, there has to be something to fade out of.
    if (c.leave - skip < 2 * m.crossfade) return;
    const score = c.cost + SKIP_PENALTY * skip + SHORT_ENDING_PENALTY * Math.max(0, fullEnding - (m.musicEnd - c.land));
    if (score < bestScore) { best = c; bestScore = score; }
  });
  return best;
}

/**
 * Longer than the track: one loop repeated, perhaps one other loop once, and
 * perhaps one cut, wholly after the loops or wholly before them, to take back
 * what they overshoot. The quietest set of jumps wins.
 */
function bestLoops(m: TrackManifest, durationSec: number): TrackJump[] | null {
  let best: TrackJump[] | null = null, bestScore = Infinity;
  const need = durationSec - m.musicEnd;
  const consider = (jumps: TrackJump[], cost: number, skip: number) => {
    const score = cost + SKIP_PENALTY * skip;
    if (score < bestScore) { best = jumps; bestScore = score; }
  };
  m.loops.forEach((main) => {
    ([null] as (TrackJump | null)[]).concat(m.loops).forEach((other) => {
      if (other && (other === main || other.leave - main.land < MIN_STRETCH_SEC)) return;
      const least = Math.max(1, Math.ceil((need - (other ? gain(other) : 0) - EPS) / gain(main)));
      for (let n = least; n <= least + 1 && n <= MAX_LOOPS; n++) {
        const over = n * gain(main) + (other ? gain(other) : 0) - need;
        const cost = n * main.cost + (other ? other.cost : 0);
        if (cost >= bestScore) return;
        const loops: TrackJump[] = [];
        for (let i = 0; i < n; i++) loops.push(main);
        if (other) loops.push(other);
        if (over <= MAX_SKIP_SEC) { consider(loops, cost, Math.max(0, over)); continue; }
        const last = loops[loops.length - 1];
        m.cuts.forEach((c) => {
          const skip = over + gain(c);
          if (skip < -EPS || skip > MAX_SKIP_SEC || c.leave < 6 || m.musicEnd - c.land < 8) return;
          if (c.leave >= last.leave) consider(loops.concat([c]), cost + c.cost, Math.max(0, skip));
          else if (c.land <= main.land) consider([c].concat(loops), cost + c.cost, Math.max(0, skip));
        });
      }
    });
  });
  return best;
}

/** How to play the track for exactly `durationSec`. The same inputs always give the same arrangement. */
export function planArrangement(m: TrackManifest, durationSec: number): Arrangement {
  const over = m.musicEnd - durationSec;
  // The whole thing; a video a hair longer than the track ends on that much silence.
  if (over <= 0 && over >= -END_SLACK_SEC) return { ...withJumps(m, durationSec, [], 0), silence: -over };
  // A little shorter than the track: starting a moment in beats any cut.
  if (over > 0 && over <= MAX_SKIP_SEC) return withJumps(m, durationSec, [], over);

  if (over > 0) {
    const cut = bestCut(m, durationSec, 1) ?? bestCut(m, durationSec, 0.5) ?? bestCut(m, durationSec, 0);
    if (cut) return withJumps(m, durationSec, [cut], Math.max(0, m.musicEnd + gain(cut) - durationSec));
  }
  // Longer; or just too close to the full length for a cut (the shortest takes
  // out two bars), where a loop and a cut together make the difference. Not
  // for a short video, which a loop could never help.
  if (over < MIN_STRETCH_SEC * 2) {
    const jumps = bestLoops(m, durationSec);
    if (jumps) return withJumps(m, durationSec, jumps, Math.max(0, jumps.reduce((s, j) => s + gain(j), m.musicEnd) - durationSec));
  }
  const played = Math.min(durationSec, m.musicEnd);
  return {
    duration: durationSec, segments: [{ from: 0, to: played }], crossfade: m.crossfade,
    fadeIn: 0, fadeOut: Math.min(1.5, durationSec / 3), silence: durationSec - played, fallback: true,
  };
}

/** The arrangement's length, and when each join is heard, in seconds of output. */
export function arrangementTiming(a: Arrangement): { total: number; joins: number[] } {
  const joins: number[] = [];
  let at = 0;
  a.segments.forEach((s, i) => { if (i > 0) joins.push(at); at += s.to - s.from; });
  return { total: at + a.silence, joins };
}

/**
 * Write one channel of the arrangement into `out`, whose first sample is
 * sample `outStart` of the whole output; so a long track can be written a
 * stretch at a time and the stretches meet exactly.
 */
export function fillArrangement(src: Float32Array, out: Float32Array, a: Arrangement, outStart: number, sampleRate: number): void {
  const outEnd = outStart + out.length;
  out.fill(0);
  // Each segment's place in the output, and what to add to an output position to get the source's.
  let at = 0;
  const spans = a.segments.map((s) => {
    const start = Math.round(at * sampleRate);
    at += s.to - s.from;
    return { start, end: Math.round(at * sampleRate), shift: Math.round(s.from * sampleRate) - start };
  });
  const last = spans[spans.length - 1];
  if (a.silence === 0) last.end = Math.round(a.duration * sampleRate);

  spans.forEach((sp, k) => {
    // Browsers decode an MP3 to slightly different lengths: past the end is silence.
    const lo = Math.max(sp.start, outStart), hi = Math.min(sp.end, outEnd, src.length - sp.shift);
    if (hi > lo) out.set(src.subarray(lo + sp.shift, hi + sp.shift), lo - outStart);
    if (k === spans.length - 1) return;
    const next = spans[k + 1];
    const x = Math.min(Math.round(a.crossfade * sampleRate), sp.end - sp.start, sp.end + next.shift);
    const from = sp.end - x;
    for (let n = Math.max(from, outStart); n < Math.min(sp.end, outEnd); n++) {
      const p = ((n - from) / x) * (Math.PI / 2);
      // Two alike passages can add up past full scale for a moment; hold them under it.
      out[n - outStart] = Math.max(-0.98, Math.min(0.98, (src[n + sp.shift] || 0) * Math.cos(p) + (src[n + next.shift] || 0) * Math.sin(p)));
    }
  });

  const fadeIn = Math.round(a.fadeIn * sampleRate);
  for (let n = outStart; n < Math.min(fadeIn, outEnd); n++) out[n - outStart] *= n / fadeIn;
  const fadeOut = Math.round(a.fadeOut * sampleRate);
  for (let n = Math.max(outStart, last.end - fadeOut); n < Math.min(last.end, outEnd); n++) out[n - outStart] *= (last.end - 1 - n) / fadeOut;
}
