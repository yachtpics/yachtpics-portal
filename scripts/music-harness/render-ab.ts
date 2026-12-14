// @ts-nocheck — a Node-only harness bundled by build.mjs (its imports resolve there, not in the app's tsconfig).
/**
 * Offline render harness for the Portal's reel composer (studio engine).
 *
 *   node build.mjs                      # bundles render.ts twice (repo + orig copy)
 *   node dist/render-repo.cjs  <out.wav> <mood> <seed> <dur> <endCard> <cuts,comma,sep> [engine]
 *   node dist/render-orig.cjs  ...      # same, using orig/reelMusic.ts (git HEAD copy)
 *
 * Shims: window/OfflineAudioContext from node-web-audio-api, and fetch for
 * "/music/..." reading the repo's public/music packs. Prints JSON stats.
 */
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import * as wa from "node-web-audio-api";

const PUBLIC_DIR = "/home/claude/yachtpics-portal/public";

const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
g.OfflineAudioContext = wa.OfflineAudioContext;
g.AudioContext = wa.AudioContext;
g.AudioBuffer = wa.AudioBuffer;
const realFetch = globalThis.fetch;
g.fetch = async (url: string, init?: unknown) => {
  const u = String(url);
  const m = u.match(/(?:^|\/)(music(?:-v2)?)\/(.+)$/);
  if (m) {
    const file = path.join(PUBLIC_DIR, m[1], m[2]);
    ((g.__fetched as string[] | undefined) ?? (g.__fetched = [])).push(m[1] + "/" + m[2]);
    if (!fs.existsSync(file)) return new Response("not found", { status: 404 });
    return new Response(fs.readFileSync(file));
  }
  void realFetch; void init;
  throw new Error("harness: blocked network fetch " + u);
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
import { composeReelMusic } from "REEL_MUSIC";

function writeWav(file: string, chans: Float32Array[], sr: number) {
  const n = chans[0].length, nc = chans.length, bps = 3;
  const data = Buffer.alloc(n * nc * bps);
  let o = 0;
  for (let i = 0; i < n; i++) for (let ch = 0; ch < nc; ch++) {
    const v = Math.max(-1, Math.min(1, chans[ch][i]));
    const x = Math.round(v * 8388607);
    data.writeIntLE(x, o, 3); o += 3;
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(nc, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * nc * bps, 28); h.writeUInt16LE(nc * bps, 32); h.writeUInt16LE(24, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}

async function main() {
  const [out, mood, seedS, durS, endS, cutsS, engine] = process.argv.slice(2);
  const cuts = cutsS ? cutsS.split(",").map(Number) : [];
  const logs: string[] = [];
  const origLog = console.log;
  // Capture debug lines the composer may print (SUNLIT_DEBUG).
  (globalThis as unknown as { __musicDebug?: (s: string) => void }).__musicDebug = (s: string) => logs.push(s);
  const gg = globalThis as unknown as Record<string, unknown>;
  if (process.env.SOLO) gg.__solo = process.env.SOLO; // debug bundle only
  if (process.env.PROBE) gg.__probe = true; // debug bundle only
  if (process.env.NOFX) gg.__nofx = true; // debug bundle only: no reverb/delay sends
  const t0 = Date.now();
  const buf = await composeReelMusic({
    durationSec: Number(durS), cutTimesSec: cuts, mood: mood as never, seed: Number(seedS),
    endCardStartSec: Number(endS), engine: (engine as "studio" | "classic") || "studio",
  });
  const chans: Float32Array[] = [];
  for (let ch = 0; ch < buf.numberOfChannels; ch++) chans.push(buf.getChannelData(ch));
  const hash = crypto.createHash("sha256");
  chans.forEach((d) => hash.update(Buffer.from(d.buffer, d.byteOffset, d.byteLength)));
  writeWav(out, chans, buf.sampleRate);
  if (process.env.NOTES_OUT) fs.writeFileSync(process.env.NOTES_OUT, JSON.stringify(gg.__notes ?? []));
  origLog(JSON.stringify({ fetched: Array.from(new Set((gg.__fetched as string[]) ?? [])), out, mood, seed: Number(seedS), sr: buf.sampleRate, channels: buf.numberOfChannels, seconds: buf.length / buf.sampleRate, sha256: hash.digest("hex"), ms: Date.now() - t0, debug: logs }));
}
main().catch((e) => { console.error(e); process.exit(1); });
