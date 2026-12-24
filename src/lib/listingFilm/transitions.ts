import type { FilmTransitions, Transition } from "./config";
import { pick01 } from "./motion";
import type { FilmSection } from "./plan";

/**
 * How each photo becomes the next. Pure and always the same for the same
 * listing. Charlie's taste: slow crossfades between shots, longer film
 * dissolves for the dramatic ones, a few short dips to black or white. No
 * wipes, slides, spins or zooms.
 */

type Shot = { id: string; area: string; section: FilmSection };

/** At most one cut in this many dips to black. */
export const BLACK_EVERY = 8;
/** At most one cut in this many dips to white, and never more than WHITE_MAX. */
export const WHITE_EVERY = 16;
export const WHITE_MAX = 3;
/** Cuts between one dip to white and the next. */
const WHITE_APART = 5;

/** Out in the daylight, by its area. (Dusk pictures are caught when the film is made: see render.ts.) */
export function openAir(s: Shot): boolean {
  if (s.section === "running") return true;
  return s.section === "exterior" && !/enclosed|skylounge(?! aft)|command|bridge deck$|head$|storage/i.test(s.area);
}

/** transitions[i] is the way into shot i; the first has none. */
export function chooseTransitions(shots: Shot[], setting: FilmTransitions, seed: number): (Transition | null)[] {
  const n = shots.length, cuts = n - 1;
  const out: (Transition | null)[] = shots.map((_, i) => (i === 0 ? null : "crossfade"));
  if (setting === "crossfades" || cuts < 1) return out;
  /** Give a cut its transition, unless it has one or a neighbor has the same. */
  const give = (i: number, kind: Transition): boolean => {
    if (i < 1 || i > cuts || out[i] !== "crossfade" || out[i - 1] === kind || out[i + 1] === kind) return false;
    out[i] = kind;
    return true;
  };

  // Into the closing shot, and out of the opening one.
  give(cuts, "film");
  give(1, "film");

  // A new major part of the boat, the first time the film gets to it.
  const seen: Record<string, true> = {};
  const parts: { i: number; rank: number }[] = [];
  let any = false;
  shots.forEach((s, i) => {
    if (s.section === "running" || s.section === "rest" || seen[s.section]) return;
    seen[s.section] = true;
    if (any) parts.push({ i, rank: ["living", "staterooms", "machinery", "exterior"].indexOf(s.section) });
    any = true;
  });
  let blacks = Math.floor(cuts / BLACK_EVERY);
  parts.sort((a, b) => a.rank - b.rank).forEach(({ i }) => { if (blacks > 0 && give(i, "black")) blacks--; });

  // A running shot mid-film: a film dissolve on one side of it (two in a row would be one too many).
  shots.forEach((s, i) => {
    if (s.section !== "running") return;
    const first = pick01(seed, `film ${s.id}`) < 0.65 ? i : i + 1;
    // Never both sides: the second is tried only if the first can't have it.
    if (out[i] !== "film" && out[i + 1] !== "film" && !give(first, "film")) give(first === i ? i + 1 : i, "film");
  });

  let whites = Math.min(WHITE_MAX, Math.floor(cuts / WHITE_EVERY));
  const used: number[] = [];
  shots.map((s, i) => ({ i, r: pick01(seed, `white ${s.id}`) }))
    .filter(({ i }) => i > 1 && i < cuts && openAir(shots[i - 1]) && openAir(shots[i]) && shots[i - 1].area !== shots[i].area)
    .sort((a, b) => a.r - b.r)
    .forEach(({ i }) => {
      if (whites > 0 && used.every((u) => Math.abs(u - i) >= WHITE_APART) && give(i, "white")) { used.push(i); whites--; }
    });
  return out;
}
