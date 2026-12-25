import { FINISHED_TRACKS, fillArrangement, planArrangement, type FinishedMood, type TrackManifest } from "@/lib/finishedTracks";

/**
 * Plays out what finishedTracks.ts plans: fetches a finished recording, decodes
 * it and writes it at a video's length. Browser only.
 */

/** The same rate as reelMusic's MUSIC_SAMPLE_RATE (not imported: reelMusic imports this). */
const SR = 48000;
const BASE = "/music-tracks/";

type Source = { manifest: TrackManifest; channels: [Float32Array, Float32Array] };

/** Decoded recordings by slug, each fetched and decoded once per page load (about 80 MB apiece in memory). */
const sources = new Map<string, Promise<Source>>();

/** Let go of the decoded recordings. The next render fetches them again. */
export function dropFinishedTracks(): void {
  sources.clear();
}

async function download(url: string, onProgress?: (fraction: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  if (!onProgress || !res.body || !total) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) { chunks.push(value); got += value.length; onProgress(Math.min(1, got / total)); }
  }
  const all = new Uint8Array(got);
  let at = 0;
  chunks.forEach((c) => { all.set(c, at); at += c.length; });
  return all.buffer;
}

function decode(data: ArrayBuffer): Promise<AudioBuffer> {
  const w = window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const Ctor = w.OfflineAudioContext ?? w.webkitOfflineAudioContext;
  if (!Ctor) return Promise.reject(new Error("This browser can\u2019t make music (no Web Audio)."));
  // Decoding resamples to the context's rate, so the result is 48 kHz whatever the device plays at.
  const ctx = new Ctor(2, 1, SR);
  // Both forms: older Safari only calls back; everyone else also returns a promise.
  return new Promise<AudioBuffer>((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, (e) => reject(e ?? new Error("decode failed")));
    if (p && typeof p.then === "function") p.then(resolve, reject);
  });
}

function loadSource(mood: FinishedMood, onLoadProgress?: (fraction: number) => void): Promise<Source> {
  const { slug } = FINISHED_TRACKS[mood];
  const have = sources.get(slug);
  if (have) return have;
  const p = (async (): Promise<Source> => {
    const res = await fetch(`${BASE}${slug}.json`);
    if (!res.ok) throw new Error(`${slug}.json: HTTP ${res.status}`);
    const manifest = (await res.json()) as TrackManifest;
    const buf = await decode(await download(BASE + manifest.file, onLoadProgress));
    return { manifest, channels: [buf.getChannelData(0), buf.getChannelData(Math.min(1, buf.numberOfChannels - 1))] };
  })();
  sources.set(slug, p);
  // A failed download isn't remembered: the next try starts over.
  p.catch(() => { if (sources.get(slug) === p) sources.delete(slug); });
  return p;
}

/** Fetch and decode a recording ahead of time. Rejects if it can't be had. */
export async function loadFinishedTrack(mood: FinishedMood, onLoadProgress?: (fraction: number) => void): Promise<void> {
  await loadSource(mood, onLoadProgress);
  onLoadProgress?.(1);
}

/** `startSec` to `endSec` of the track as arranged for `durationSec`. Back-to-back ranges meet sample for sample. */
export async function renderFinishedRange(
  mood: FinishedMood, durationSec: number, startSec: number, endSec: number, onLoadProgress?: (fraction: number) => void,
): Promise<AudioBuffer> {
  const source = await loadSource(mood, onLoadProgress);
  onLoadProgress?.(1);
  const plan = planArrangement(source.manifest, durationSec);
  const start = Math.round(startSec * SR);
  const out = new AudioBuffer({ length: Math.max(1, Math.round(endSec * SR) - start), numberOfChannels: 2, sampleRate: SR });
  source.channels.forEach((src, ch) => fillArrangement(src, out.getChannelData(ch), plan, start, SR));
  return out;
}

/** The whole track at `durationSec`: stereo, 48 kHz, sized the way composeReelMusic sizes its own. */
export function renderFinishedTrack(mood: FinishedMood, durationSec: number, onLoadProgress?: (fraction: number) => void): Promise<AudioBuffer> {
  const dur = Math.max(2, durationSec);
  return renderFinishedRange(mood, dur, 0, dur, onLoadProgress);
}
