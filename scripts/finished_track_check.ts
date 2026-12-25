/**
 * Assertions for finished recordings: how they are edited to a length
 * (src/lib/finishedTracks.ts), who is offered them, and how a film plays one.
 * Uses the real manifests; the audio is made up, since Node can't decode MP3.
 * Run: npx tsx scripts/finished_track_check.ts
 */
import fs from "fs";
import path from "path";
import {
  FINISHED_MOODS, FINISHED_TRACKS, FINISHED_TRACKS_FOR_BROKERS, MAX_SKIP_SEC, arrangementTiming, fillArrangement, isFinishedMood, planArrangement,
  type Arrangement, type TrackManifest,
} from "../src/lib/finishedTracks";
import { dropFinishedTracks, renderFinishedTrack } from "../src/lib/finishedTrackAudio";
import { PIECE_SEC, composeFilmMusic, planFilmMusic } from "../src/lib/listingFilm/music";
import {
  MUSIC_BLURB, MUSIC_CHOICES, MUSIC_LABEL, MUSIC_MOODS, allowedMusicChoice, composeReelMusic, isMusicChoice, moodForLook, musicChoicesFor, musicKey, musicMoodsFor, resolveMood,
} from "../src/lib/reelMusic";
import { REEL_STYLES, type StyleKey } from "../src/lib/reelStyles";

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, got?: unknown) {
  if (cond) { passed++; return; }
  failed++;
  console.error(`FAIL ${name}${got === undefined ? "" : `: got ${JSON.stringify(got)}`}`);
}
const eq = (name: string, got: unknown, want: unknown) => ok(name, JSON.stringify(got) === JSON.stringify(want), got);

const SR = 48000;
const dir = path.join(__dirname, "..", "public", "music-tracks");
const manifests = FINISHED_MOODS.map((m) => JSON.parse(fs.readFileSync(path.join(dir, `${FINISHED_TRACKS[m].slug}.json`), "utf8")) as TrackManifest);

// ── lengths ──
const durations: number[] = [14.3, 29.97, 61.5, 203.9, 211.2, 899.5];
for (let d = 5; d <= 600; d++) durations.push(d);
manifests.forEach((m) => {
  // Right around the full length, where a cut is too much and a loop too little.
  const near = [-9, -5, -4.05, -3, -2.51, -2.5, -1, -0.05, -0.01, 0, 0.01, 0.05, 0.06, 1, 3].map((x) => m.musicEnd + x);
  let fallbackMax = 0, mostJoins = 0, worst = 0;
  const fellBack: number[] = [];
  durations.concat(near).forEach((d) => {
    const name = `${m.slug} ${d}`;
    const a = planArrangement(m, d);
    const t = arrangementTiming(a);
    ok(`${name}: exactly as long as asked`, Math.abs(t.total - d) * SR < 1, t.total);
    ok(`${name}: inside the music`, a.segments.every((s) => s.from >= 0 && s.from < s.to && s.to <= m.musicEnd), a.segments);
    const jumps = a.segments.slice(1).map((s, i) => ({ leave: a.segments[i].to, land: s.from }));
    const known = jumps.map((j) => m.cuts.concat(m.loops).filter((c) => c.leave === j.leave && c.land === j.land)[0]);
    ok(`${name}: jumps only where the manifest says`, known.every((k) => !!k), jumps);
    ok(`${name}: room for every crossfade`, a.segments.every((s, i) => s.to - s.from >= 2 * a.crossfade && (i === 0 || s.from >= a.crossfade)), a.segments);
    ok(`${name}: little silence`, a.fallback || a.silence <= 0.05 + 1e-9, a.silence);
    eq(`${name}: the same every time`, planArrangement(m, d), a);
    if (a.fallback) { fellBack.push(d); fallbackMax = Math.max(fallbackMax, d); return; }
    eq(`${name}: ends on the real ending`, a.segments[a.segments.length - 1].to, m.musicEnd);
    ok(`${name}: opens near the start`, a.segments[0].from <= MAX_SKIP_SEC, a.segments[0].from);
    ok(`${name}: a skipped start fades in`, (a.segments[0].from > 0) === (a.fadeIn > 0));
    if (d < m.musicEnd - 5) ok(`${name}: one cut at most`, jumps.length <= 1, jumps);
    mostJoins = Math.max(mostJoins, jumps.length);
    worst = Math.max(worst, ...known.map((k) => k.cost));
  });
  ok(`${m.slug}: only very short videos lose the ending`, fallbackMax < 12, fallbackMax);
  console.log(`${m.slug}: falls back at ${fellBack.join(", ") || "none"} s; at most ${mostJoins} joins; costliest join ${worst}`);
});

// ── samples ──
/** Every sample says where it came from, and none is near zero. */
const ramp = (n: number) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.3 + (0.3 * i) / n; return x; };
manifests.forEach((m) => [6, 14.3, 29.97, 61.5, 203.9, 211.2, 420].forEach((d) => {
  const name = `${m.slug} samples ${d}`;
  const src = ramp(Math.round(m.duration * SR));
  const a: Arrangement = planArrangement(m, d);
  const N = Math.round(d * SR);
  const out = new Float32Array(N);
  fillArrangement(src, out, a, 0, SR);
  const joins = arrangementTiming(a).joins.map((j) => Math.round(j * SR));
  const x = Math.round(a.crossfade * SR);
  let bad = 0, wrong = 0, seg = 0, at = 0, blended = 0;
  const segStart = [0].concat(joins);
  for (let n = 0; n < N; n++) {
    if (!isFinite(out[n])) bad++;
    while (seg + 1 < segStart.length && n >= segStart[seg + 1]) seg++;
    at = n - segStart[seg] + Math.round(a.segments[seg].from * SR);
    const fading = n < a.fadeIn * SR || n >= N - Math.round(a.silence * SR) - Math.round(a.fadeOut * SR) - 1;
    if (seg + 1 < segStart.length && n >= segStart[seg + 1] - x) {
      blended++;
      // Two positive signals at equal power: never a hole, never over the sum's ceiling (or full scale).
      if (out[n] < 0.29 || out[n] > 0.6 * Math.SQRT2 + 1e-3) wrong++;
    } else if (!fading && out[n] !== src[at]) wrong++;
  }
  eq(`${name}: no NaN, right source everywhere, blended at the joins`, [bad, wrong, blended], [0, 0, joins.length * x]);
  ok(`${name}: ends at nothing`, Math.abs(out[N - 1]) < 0.01, out[N - 1]);
  if (a.fadeIn > 0) ok(`${name}: starts from nothing`, Math.abs(out[0]) < 0.01, out[0]);
  // Written in stretches, some edges inside a crossfade, it is the same sample for sample.
  const edges = [0, N].concat(joins.map((j) => j - 1000), joins, [Math.round(N / 3)]).sort((p, q) => p - q);
  let differs = 0;
  edges.slice(1).forEach((e, i) => {
    const part = new Float32Array(e - edges[i]);
    fillArrangement(src, part, a, edges[i], SR);
    part.forEach((v, k) => { if (v !== out[edges[i] + k]) differs++; });
  });
  eq(`${name}: stretches meet exactly`, differs, 0);
}));
{
  // A browser that decodes the MP3 a little short gives silence, not NaN.
  const m = manifests[0], out = new Float32Array(30 * SR);
  fillArrangement(ramp(Math.round((m.musicEnd - 0.1) * SR)), out, planArrangement(m, 30), 0, SR);
  ok("a short decode is silent at the end", out.every((v) => isFinite(v)) && out[out.length - 100] === 0);
}

// ── who is offered them ──
eq("brokers don't have them yet", FINISHED_TRACKS_FOR_BROKERS, false);
eq("brokers' moods leave them out", musicMoodsFor(false).filter(isFinishedMood), []);
eq("brokers' choices leave them out", musicChoicesFor(false).filter(isFinishedMood), []);
eq("brokers keep every composed mood", musicMoodsFor(false), MUSIC_MOODS.filter((m) => !isFinishedMood(m)));
eq("admins' moods have them", musicMoodsFor(true), MUSIC_MOODS);
eq("admins' choices have them", musicChoicesFor(true), MUSIC_CHOICES);
FINISHED_MOODS.forEach((m) => {
  eq(`${m}: a broker's remembered choice becomes Auto`, allowedMusicChoice(m, false), "auto");
  eq(`${m}: an admin's stays`, allowedMusicChoice(m, true), m);
  ok(`${m}: known, named and described`, isMusicChoice(m) && !!MUSIC_LABEL[m] && !!MUSIC_BLURB[m]);
  ok(`${m}: musicKey copes`, isFinite(musicKey(m, 7).tonicPc));
});
musicChoicesFor(false).forEach((c) => eq(`${c}: untouched for a broker`, allowedMusicChoice(c, false), c));
(Object.keys(REEL_STYLES) as StyleKey[]).forEach((look) => {
  ok(`auto is composed for ${look}`, !isFinishedMood(moodForLook(look)) && !isFinishedMood(resolveMood("auto", look)));
});

// ── through the renderer and the film, with a stand-in for the browser's audio ──
class FakeBuffer {
  length: number; numberOfChannels: number; sampleRate: number; private data: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
    this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate;
    this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
  }
  getChannelData(ch: number) { return this.data[ch]; }
  copyToChannel(src: Float32Array, ch: number) { this.data[ch].set(src); }
}
(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const m = manifests[0];
  let fetches = 0;
  g.AudioBuffer = FakeBuffer;
  g.fetch = async (url: string) => {
    fetches++;
    return url.endsWith(".json") ? new Response(JSON.stringify(m)) : new Response(new Uint8Array(8), { headers: { "content-length": "8" } });
  };
  g.window = { OfflineAudioContext: class {
    decodeAudioData() {
      const b = new FakeBuffer({ length: Math.round(m.duration * SR), numberOfChannels: 2, sampleRate: SR });
      // Half level, so nothing meets the film's own limit.
      [0, 1].forEach((ch) => b.getChannelData(ch).set(ramp(b.length).map((v) => v * (ch ? 0.2 : 0.3))));
      return Promise.resolve(b);
    }
  } };
  const seen: number[] = [];
  const reel = await composeReelMusic({ durationSec: 41.237, cutTimesSec: [3, 9], mood: "breakthrough", seed: 1, bpm: 120, engine: "classic", onLoadProgress: (f) => seen.push(f) });
  eq("a reel's track is its exact length, stereo, 48 kHz", [reel.length, reel.numberOfChannels, reel.sampleRate], [Math.round(41.237 * SR), 2, SR]);
  eq("progress ends at 1", seen[seen.length - 1], 1);
  await renderFinishedTrack("breakthrough", 20);
  eq("fetched and decoded once", fetches, 2);

  for (const sec of [23.4, 211.237, 402.5]) {
    const plan = planFilmMusic(sec, [5, 60, 61.3], "breakthrough", 3);
    const whole = await renderFinishedTrack("breakthrough", sec);
    const progress: number[] = [];
    let at = 0, differs = 0, longest = 0;
    await composeFilmMusic(plan, async (buf) => {
      longest = Math.max(longest, buf.length);
      [0, 1].forEach((ch) => { const w = whole.getChannelData(ch); buf.getChannelData(ch).forEach((v, i) => { if (v !== w[at + i]) differs++; }); });
      at += buf.length;
    }, (f) => progress.push(f));
    eq(`film ${sec}: one arrangement from end to end`, [at, differs], [Math.round(sec * SR), 0]);
    ok(`film ${sec}: about a minute at a time`, longest <= 1.5 * PIECE_SEC * SR && progress.length === plan.pieces.length && progress[progress.length - 1] === 1, [longest / SR, progress]);
  }

  // A file that can't be had: remembered as nothing, so a second try fetches again.
  dropFinishedTracks();
  g.fetch = async () => { fetches++; return new Response("", { status: 404 }); };
  const before = fetches;
  for (let i = 0; i < 2; i++) { let threw = false; try { await renderFinishedTrack("breakthrough", 20); } catch { threw = true; } ok("a missing file is an error", threw); }
  eq("and is asked for again", fetches - before, 2);

  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
