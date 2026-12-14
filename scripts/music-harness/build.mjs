// Bundle render.ts against the repo's reelMusic.ts, against orig/reelMusic.ts (git HEAD copy),
// and a "debug" variant of the repo file (solo buses, a pre-saturation probe, section/chord/note logs).
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";

const REPO_SRC = "/home/claude/yachtpics-portal/src";
const H = "/home/claude/music-harness";

function must(s, a, b) { if (!s.includes(a)) throw new Error("debug patch anchor missing: " + a.slice(0, 60)); return s.replace(a, b); }

function aliasPlugin(reelMusicPath, debug, mix) {
  return {
    name: "alias",
    setup(b) {
      b.onResolve({ filter: /^REEL_MUSIC$/ }, () => ({ path: reelMusicPath }));
      b.onResolve({ filter: /^@\// }, (a) => {
        const p = path.join(REPO_SRC, a.path.slice(2));
        return { path: p.endsWith(".ts") || p.endsWith(".tsx") ? p : p + ".ts" };
      });
      if (!debug && !mix) return;
      if (!debug) {
        b.onLoad({ filter: /reelMusic\.ts$/ }, (a) => ({ contents: must(fs.readFileSync(a.path, "utf8"), 'const SUNLIT_MIX = "A" as "A" | "B";', `const SUNLIT_MIX = "${mix}" as "A" | "B";`), loader: "ts" }));
        return;
      }
      b.onLoad({ filter: /reelMusic\.ts$/ }, (a) => {
        let s = fs.readFileSync(a.path, "utf8");
        if (mix) s = must(s, 'const SUNLIT_MIX = "A" as "A" | "B";', `const SUNLIT_MIX = "${mix}" as "A" | "B";`);
        const G = "(globalThis as any)";
        s = must(s, "const trim = (b: StudioBus) => STUDIO_TRIM[b] * Math.pow(10, (STUDIO_MIX[mood][b] ?? 0) / 20);",
          `const trim = (b: StudioBus) => STUDIO_TRIM[b] * Math.pow(10, (STUDIO_MIX[mood][b] ?? 0) / 20) * (${G}.__solo && ${G}.__solo !== b ? 0 : 1);`);
        s = must(s, "drive.connect(shaper); shaper.connect(comp); comp.connect(fade);",
          `if (${G}.__probe) { drive.connect(fade); } else { drive.connect(shaper); shaper.connect(comp); comp.connect(fade); }`);
        s = must(s, "  /** The studio's arrangement plan (null in the classic engine). */",
          `  ${G}.__musicDebug?.(JSON.stringify({ bpm: grid.bpm, tonicPc, phase: grid.phase, firstBar, introEnd, buildStart, E, livePlan, segs: segs.map((sg) => ({ t: +sg.start.toFixed(3), root: sg.chord.root, pad: sg.chord.pad.join("-") })) }));\n  /** The studio's arrangement plan (null in the classic engine). */`);
        s = must(s, "    if (live) levelLoud(", `    if (${G}.__probe) { /* probe: no level pass */ }\n    else if (live) levelLoud(`);
        // Log the generated hook voices too (Sail's synth lead, Sunlit's pluck).
        s = must(s, "    const mix = c.createGain(); mix.gain.value = 0.33;", "    ((globalThis as any).__notes ||= []).push({ i: \"synthlead\", at: s0, m: midi, d: len, v: vel });\n    const mix = c.createGain(); mix.gain.value = 0.33;");
        s = s.replace(/\n(    const decay = clamp\(len \+ [^\n]*\);)/, (_m, line) => `\n${line}\n    ((globalThis as any).__notes ||= []).push({ i: "pluck", at: s0, m: midi, d: len, dec: decay, v: vel });`);
        return { contents: s, loader: "ts" };
      });
      b.onLoad({ filter: /reelSampler\.ts$/ }, (a) => {
        let s = fs.readFileSync(a.path, "utf8");
        s = must(s, "  queueOf(ctx).push({ kind: \"note\", dest, o: { ...o } });",
          "  ((globalThis as any).__notes ||= []).push({ i: o.instrument, at: o.at, d: o.duration, r: o.release, v: o.velocity, m: o.midi });\n  queueOf(ctx).push({ kind: \"note\", dest, o: { ...o } });");
        s = must(s, "  queueOf(ctx).push({ kind: \"hit\", dest, o: { ...o } });",
          "  ((globalThis as any).__notes ||= []).push({ i: o.name, at: o.at, v: o.velocity, rev: !!o.reverse });\n  queueOf(ctx).push({ kind: \"hit\", dest, o: { ...o } });");
        return { contents: s, loader: "ts" };
      });
    },
  };
}

const BUNDLES = [["repo", path.join(REPO_SRC, "lib/reelMusic.ts"), false], ["orig", path.join(H, "orig/reelMusic.ts"), false], ["debug", path.join(REPO_SRC, "lib/reelMusic.ts"), true],
  // Sunlit's mix B (SUNLIT_MIX = "B"): render-repoB.cjs / render-debugB.cjs. compare.py: BUNDLE=debugB.
  ["repoB", path.join(REPO_SRC, "lib/reelMusic.ts"), false, "B"], ["debugB", path.join(REPO_SRC, "lib/reelMusic.ts"), true, "B"]];
// An earlier Sunlit, for before/after numbers: put `git show <rev>:src/lib/reelMusic.ts` at v2/reelMusic.ts.
if (fs.existsSync(path.join(H, "v2/reelMusic.ts"))) BUNDLES.push(["debugv2", path.join(H, "v2/reelMusic.ts"), true]);
// ONLY=name1,name2 builds just those (so a running comparison's bundle isn't rewritten under it).
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
for (const [name, file, debug, mix] of BUNDLES.filter(([n]) => !ONLY || ONLY.includes(n))) {
  await esbuild.build({
    entryPoints: [path.join(H, "render.ts")],
    bundle: true, platform: "node", format: "cjs", target: "node20",
    outfile: path.join(H, `dist/render-${name}.cjs`),
    external: ["node-web-audio-api"],
    nodePaths: [path.join(H, "node_modules")],
    define: { "process.env.NEXT_PUBLIC_ASSETS_BASE": '""' },
    plugins: [aliasPlugin(file, debug, mix)],
    logLevel: "warning",
  });
}
console.log("built");
