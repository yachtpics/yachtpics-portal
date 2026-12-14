// Bundles render-ab.ts for the v2 instrument-pack experiment (Dec 14, 2026), against the CURRENT main tree.
//   orig     — git HEAD's reelSampler.ts + reelMusic.ts (before the MUSIC_PACKS switch existed)
//   main     — the working tree as is (MUSIC_PACKS = "v1")
//   mainv2   — the working tree with MUSIC_PACKS patched to "v2"
//   debug / debugv2 — + SOLO=<bus> / PROBE=1 / NOTES_OUT (solo buses, no level pass, note log)
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";

const REPO_SRC = "/home/claude/yachtpics-portal/src";
const H = "/home/claude/music-harness";

function must(s, a, b) { if (!s.includes(a)) throw new Error("patch anchor missing: " + a.slice(0, 70)); return s.replace(a, b); }

function plugin({ orig, v2, debug }) {
  return {
    name: "ab",
    setup(b) {
      b.onResolve({ filter: /^REEL_MUSIC$/ }, () => ({ path: orig ? path.join(H, "orig-main/reelMusic.ts") : path.join(REPO_SRC, "lib/reelMusic.ts") }));
      b.onResolve({ filter: /^@\// }, (a) => {
        if (orig && a.path === "@/lib/reelSampler") return { path: path.join(H, "orig-main/reelSampler.ts") };
        const p = path.join(REPO_SRC, a.path.slice(2));
        return { path: p.endsWith(".ts") || p.endsWith(".tsx") ? p : p + ".ts" };
      });
      b.onResolve({ filter: /^\.\/assetBase$/ }, () => ({ path: path.join(REPO_SRC, "lib/assetBase.ts") }));
      b.onLoad({ filter: /reelSampler\.ts$/ }, (a) => {
        let s = fs.readFileSync(a.path, "utf8");

        if (debug) {
          s = must(s, "  queueOf(ctx).push({ kind: \"note\", dest, o: { ...o } });",
            "  ((globalThis as any).__notes ||= []).push({ i: o.instrument, at: o.at, d: o.duration, r: o.release, v: o.velocity, m: o.midi });\n  queueOf(ctx).push({ kind: \"note\", dest, o: { ...o } });");
          s = must(s, "  queueOf(ctx).push({ kind: \"hit\", dest, o: { ...o } });",
            "  ((globalThis as any).__notes ||= []).push({ i: o.name, at: o.at, v: o.velocity, rev: !!o.reverse });\n  queueOf(ctx).push({ kind: \"hit\", dest, o: { ...o } });");
        }
        return { contents: s, loader: "ts" };
      });
      if (!debug && !v2) return;
      b.onLoad({ filter: /reelMusic\.ts$/ }, (a) => {
        let s = fs.readFileSync(a.path, "utf8");
        if (v2) {
          // Every mood (or ONLY_MOODS) on the v2 packs.
          const i = s.indexOf("export const MUSIC_PACKS_BY_MOOD");
          if (i < 0) throw new Error("MUSIC_PACKS_BY_MOOD missing");
          const j = s.indexOf("};", i);
          const want = process.env.V2_MOODS ? process.env.V2_MOODS.split(",") : null;
          const block = s.slice(i, j).replace(/(\w+): "v1"/g, (m, mood) => (!want || want.includes(mood) ? `${mood}: "v2"` : m));
          s = s.slice(0, i) + block + s.slice(j);
          if (process.env.V2_MIX_OFF) s = must(s, "const V2_MIX: Partial<Record<MusicMood, V2Mix>> = {", "const V2_MIX: Partial<Record<MusicMood, V2Mix>> = { /* off */ } as Partial<Record<MusicMood, V2Mix>>; const __unused = {");
          if (process.env.V2_SWAP_OFF) s = must(s, "const V2_SWAP: Partial<Record<MusicMood, Partial<Record<SampledInstrument, PackName>>>> = {", "const V2_SWAP: Partial<Record<MusicMood, Partial<Record<SampledInstrument, PackName>>>> = {} ; const __unused2 = {");
        }
        if (!debug) return { contents: s, loader: "ts" };
        const G = "(globalThis as any)";
        s = must(s, "const trim = (b: StudioBus) => STUDIO_TRIM[b] * Math.pow(10, (STUDIO_MIX[mood][b] ?? 0) / 20);",
          `const trim = (b: StudioBus) => STUDIO_TRIM[b] * Math.pow(10, (STUDIO_MIX[mood][b] ?? 0) / 20) * (${G}.__solo && ${G}.__solo !== b ? 0 : 1);`);
        s = must(s, "    const g = c.createGain(); g.gain.value = amt; from.connect(g); g.connect(to);",
          `    const g = c.createGain(); g.gain.value = amt * (${G}.__nofx ? 0 : 1); from.connect(g); g.connect(to);`);
        s = must(s, "drive.connect(shaper); shaper.connect(comp); comp.connect(fade);",
          `if (${G}.__probe) { drive.connect(fade); } else { drive.connect(shaper); shaper.connect(comp); comp.connect(fade); }`);
        s = must(s, "    if (live) levelLoud(", `    if (${G}.__probe) { /* probe: no level pass */ }\n    else if (live) levelLoud(`);
        return { contents: s, loader: "ts" };
      });
    },
  };
}

const BUNDLES = {
  orig: { orig: true }, main: {}, mainv2: { v2: true }, debug: { debug: true }, debugv2: { v2: true, debug: true },
};
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : Object.keys(BUNDLES);
for (const name of ONLY) {
  await esbuild.build({
    entryPoints: [path.join(H, "render-ab.ts")],
    bundle: true, platform: "node", format: "cjs", target: "node20",
    outfile: path.join(H, `dist/ab-${name}${process.env.SUFFIX || ""}.cjs`),
    external: ["node-web-audio-api"],
    nodePaths: [path.join(H, "node_modules")],
    define: { "process.env.NEXT_PUBLIC_ASSETS_BASE": '""' },
    plugins: [plugin(BUNDLES[name])],
    logLevel: "warning",
  });
}
console.log("built", ONLY.join(","));
