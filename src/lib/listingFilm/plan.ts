import { CANONICAL_PHOTO_ORDER, categoryRank, orderPhotos } from "@/lib/photoOrder";
import {
  FILM_CAP, FILM_CARD_SEC, FILM_CREDIT_SEC, FILM_DISSOLVE, FILM_HOLD, FILM_TITLE_SEC, TRANSITION_SEC, type FilmMode, type FilmTransitions, type Transition,
} from "./config";
import { chooseMoves, type MoveKind } from "./motion";
import { chooseTransitions } from "./transitions";

/**
 * Which photos a listing film plays, in what order and for how long. Pure, so
 * scripts/listing_film_check.ts can test it under Node.
 *
 * The walk-through order (src/lib/photoOrder.ts) with the off-the-boat shots
 * taken out and spread: the film opens on one or two, shows one between the
 * major parts of the boat, and closes on one.
 */

export type FilmPhoto = {
  id: string;
  category?: string | null;
  display_order?: number | null;
  filename?: string | null;
  is_visible?: boolean | null;
};

export type FilmSection = "running" | "exterior" | "machinery" | "living" | "staterooms" | "rest";

export type FilmItem = {
  id: string;
  area: string;
  section: FilmSection;
  /** Seconds from the start of the film; the transition into this photo begins here. */
  start: number;
  /** Seconds until the next photo (or the closing card, or the end) starts. They add up to `photosSec`. */
  duration: number;
  /** How the film gets to this photo from the one before; null for the first. */
  into: Transition | null;
  move: MoveKind;
  /** Seconds from `start` until it is gone, the transition out included: how long its move takes. */
  onScreen: number;
};

export type LeftOutReason = "hidden" | "crew" | "length" | "removed";
export type LeftOut = { id: string; area: string; reason: LeftOutReason };

export type FilmPlan = {
  items: FilmItem[];
  /** Where the photos end. A closing card starts here. */
  photosSec: number;
  /** The whole film, closing card included. */
  totalSec: number;
  /** Photos per area, in the order the areas first appear. */
  areas: { area: string; count: number }[];
  leftOut: LeftOut[];
  /** Said on the page when the photo cap cut the film short; null otherwise. */
  capNote: string | null;
};

export type FilmPlanOptions = {
  mode: FilmMode;
  heroId?: string | null;
  /** The listing was sorted by hand: that order wins (as in the slideshow). */
  manual?: boolean;
  /** Photos taken out of this film by hand. Nothing takes their place. */
  removed?: string[];
  /** From the listing: the same listing and settings always give the same moves and transitions. */
  seed?: number;
  transitions?: FilmTransitions;
  /** Branded: a small credit after the opening title, a card after the last photo. */
  credit?: boolean;
  card?: boolean;
};

/** Off-the-boat shots, best first: the reel's own list (UNDERWAY_LEAD, src/lib/reelService.ts). */
const RUNNING = ["profiles running", "aerial", "profiles", "tower"];
const CREW = /crew|captain/i;

const key = (c: string | null | undefined) => (c ?? "").trim().toLowerCase();
const areaName = (c: string | null | undefined) => (c ?? "").trim() || "Other";
const isOther = (p: FilmPhoto) => key(areaName(p.category)) === "other";
const isRunning = (p: FilmPhoto) => RUNNING.indexOf(key(p.category)) >= 0;
/** A tower shot is as often OF the tower as from it: never the opening or the close if there is another. */
const isTower = (p: FilmPhoto) => key(p.category) === "tower";

const rankOf = (name: string) => CANONICAL_PHOTO_ORDER.indexOf(name);
const MACHINERY_FROM = rankOf("Engine Room");
const LIVING_FROM = rankOf("Salon");
const STATEROOMS_FROM = rankOf("Forward Cabin");
const SERVICE_FROM = rankOf("Laundry");

export function sectionOf(category: string | null | undefined): FilmSection {
  if (RUNNING.indexOf(key(category)) >= 0) return "running";
  const r = categoryRank(category);
  if (r >= SERVICE_FROM) return "rest";
  if (r >= STATEROOMS_FROM) return "staterooms";
  if (r >= LIVING_FROM) return "living";
  return r >= MACHINERY_FROM ? "machinery" : "exterior";
}

type Group = { area: string; photos: FilmPhoto[] };
function groupByArea(photos: FilmPhoto[]): Group[] {
  const out: Group[] = [];
  const at: Record<string, number> = {};
  photos.forEach((p) => {
    const k = `a:${key(areaName(p.category))}`;
    if (at[k] === undefined) { at[k] = out.length; out.push({ area: areaName(p.category), photos: [] }); }
    out[at[k]].photos.push(p);
  });
  return out;
}

/**
 * `slots` photos shared between the areas: one each first (the areas with the
 * most photos first, if there are more areas than slots), then in proportion
 * to how many each has. An area gives its first photos. Unlabeled photos only
 * get what the labeled ones leave.
 */
function shareOut(body: FilmPhoto[], slots: number, heroId: string | null | undefined): FilmPhoto[] {
  const take: Record<string, true> = {};
  const labeled = groupByArea(body.filter((p) => !isOther(p)));
  const got = labeled.map(() => 0);
  let left = slots;
  labeled.map((g, i) => ({ i, n: g.photos.length })).sort((a, b) => b.n - a.n || a.i - b.i).forEach(({ i }) => {
    if (left > 0) { got[i] = 1; left--; }
  });
  while (left > 0) {
    let best = -1, bestScore = 0;
    labeled.forEach((g, i) => {
      if (got[i] >= g.photos.length) return;
      const score = g.photos.length / (got[i] + 0.5);
      if (score > bestScore) { bestScore = score; best = i; }
    });
    if (best < 0) break;
    got[best]++; left--;
  }
  labeled.forEach((g, i) => {
    // The cover photo is a deliberate pick: it is the first its area gives.
    const list = g.photos.filter((p) => p.id === heroId).concat(g.photos.filter((p) => p.id !== heroId));
    list.slice(0, got[i]).forEach((p) => { take[p.id] = true; });
  });
  body.filter(isOther).slice(0, left).forEach((p) => { take[p.id] = true; });
  return body.filter((p) => take[p.id]);
}

/** Running shots, best first, taking turns between the kinds, so a few of them already show each kind. */
function runningQueue(runs: FilmPhoto[], heroId: string | null | undefined): FilmPhoto[] {
  const kinds = RUNNING.map((k) => runs.filter((p) => key(p.category) === k));
  const out = runs.filter((p) => p.id === heroId && !isTower(p));
  for (let n = 0; out.length < runs.length; n++) {
    kinds.forEach((list) => { if (list[n] && out.indexOf(list[n]) < 0) out.push(list[n]); });
  }
  return out;
}

/** Places (index into `body`) where a new major part of the boat begins. */
function sectionGaps(body: FilmPhoto[]): number[] {
  const seen: Record<string, true> = {};
  const out: number[] = [];
  body.forEach((p, i) => {
    const s = sectionOf(p.category);
    if (s === "rest" || seen[s]) return;
    seen[s] = true;
    if (i > 0) out.push(i);
  });
  return out;
}

/** Put the running shots among the rest: opening, close, between the major parts, then evenly between areas. */
function arrange(body: FilmPhoto[], queue: FilmPhoto[]): FilmPhoto[] {
  if (body.length === 0 || queue.length === 0) return body.concat(queue);
  const rest = queue.slice();
  const best = () => { const i = rest.findIndex((p) => !isTower(p)); return rest.splice(Math.max(0, i), 1); };
  const opening = best();
  const closing = rest.length ? best() : [];
  const parts = sectionGaps(body);
  if (rest.length > parts.length && rest.some((p) => !isTower(p))) opening.push(...best());

  // One running shot to a gap at most, so two never meet mid-film.
  const used: number[] = [];
  const areaGaps: number[] = [], anyGaps: number[] = [];
  for (let i = 1; i < body.length; i++) {
    anyGaps.push(i);
    if (key(areaName(body[i].category)) !== key(areaName(body[i - 1].category))) areaGaps.push(i);
  }
  const tiers = [parts, areaGaps, anyGaps];
  for (let t = 0; t < tiers.length; t++) {
    while (used.length < rest.length) {
      // The gap farthest from every running shot already placed.
      let pick = -1, far = 0;
      tiers[t].forEach((g) => {
        const d = used.concat([0, body.length]).reduce((m, u) => Math.min(m, Math.abs(u - g)), Infinity);
        if (d > far) { far = d; pick = g; }
      });
      if (pick < 0) break;
      used.push(pick);
    }
  }
  used.sort((a, b) => a - b);
  // More running shots than places to put them: they join the opening.
  const middle = rest.slice(0, used.length);
  const out = opening.concat(rest.slice(used.length));
  body.forEach((p, i) => {
    const u = used.indexOf(i);
    if (u >= 0) out.push(middle[u]);
    out.push(p);
  });
  return out.concat(closing);
}

export function planListingFilm(photos: FilmPhoto[], opts: FilmPlanOptions): FilmPlan {
  const { mode, heroId = null, manual = false, removed = [], seed = 0, transitions = "mixed", credit = false, card = false } = opts;
  const cap = FILM_CAP[mode];
  const leftOut: LeftOut[] = [];
  const drop = (p: FilmPhoto, reason: LeftOutReason) => leftOut.push({ id: p.id, area: areaName(p.category), reason });

  const eligible = photos.filter((p) => {
    if (p.is_visible === false || p.is_visible === null) { drop(p, "hidden"); return false; }
    if (CREW.test(p.category ?? "")) { drop(p, "crew"); return false; }
    return true;
  });
  // The cover opens the walk-through only when there is no running shot to open on.
  const anyRunning = eligible.some(isRunning);
  const walked = orderPhotos(eligible, { manual });
  const ordered = orderPhotos(
    walked.filter((p) => !isOther(p)).concat(walked.filter(isOther)).map((p, i) => ({ ...p, display_order: i })),
    { manual: true, heroId: anyRunning ? null : heroId });

  // ── Which ──
  const body = ordered.filter((p) => !isRunning(p));
  const queue = runningQueue(ordered.filter(isRunning), heroId);
  let nRuns = queue.length;
  if (ordered.length > cap) {
    const kinds = groupByArea(queue).length;
    const wanted = Math.max(3 + sectionGaps(body).length, kinds, mode === "every" ? Math.round((cap * queue.length) / ordered.length) : 0);
    nRuns = Math.min(queue.length, Math.max(wanted, cap - body.length));
  }
  const pickedBody = body.length <= cap - nRuns ? body : shareOut(body, cap - nRuns, heroId);
  // A tour never shows more running shots than it can keep apart.
  if (mode === "tour" && pickedBody.length > 0) nRuns = Math.min(nRuns, 3 + pickedBody.length - 1);
  const pickedRuns = queue.slice(0, nRuns);
  const inFilm: Record<string, true> = {};
  pickedBody.concat(pickedRuns).forEach((p) => { inFilm[p.id] = true; });
  const cut = ordered.filter((p) => !inFilm[p.id]);
  cut.forEach((p) => drop(p, "length"));

  // ── In what order ──
  const kept = (p: FilmPhoto) => {
    if (removed.indexOf(p.id) < 0) return true;
    drop(p, "removed");
    return false;
  };
  const sequence = arrange(pickedBody.filter(kept), pickedRuns.filter(kept));

  // ── For how long, and how one becomes the next ──
  // Photos change at the same moments whatever the transitions: a longer one
  // takes its time from the hold, so the length and the music never move.
  const shots = sequence.map((p) => ({ id: p.id, area: areaName(p.category), section: sectionOf(p.category) }));
  const into = chooseTransitions(shots, transitions, seed);
  const moves = chooseMoves(shots, seed);
  let at = 0;
  const items = shots.map((shot, i): FilmItem => {
    const last = i === shots.length - 1;
    const duration = (i === 0 || last ? FILM_TITLE_SEC : FILM_HOLD + FILM_DISSOLVE) + (i === 0 && credit ? FILM_CREDIT_SEC : 0);
    const out = last ? (card ? FILM_DISSOLVE : 0) : TRANSITION_SEC[into[i + 1] ?? "crossfade"];
    const item = { ...shot, start: round3(at), duration, into: into[i], move: moves[i], onScreen: duration + out };
    at += duration;
    return item;
  });

  return {
    items,
    photosSec: round3(at),
    totalSec: round3(at + (card && items.length > 0 ? FILM_CARD_SEC : 0)),
    areas: groupByArea(sequence).map((g) => ({ area: g.area, count: g.photos.length })),
    leftOut,
    capNote: mode === "every" && cut.length > 0
      ? `A film plays ${cap} photos at most. ${cut.length} of this boat\u2019s photos ${cut.length === 1 ? "is" : "are"} left out, a few from each area.`
      : null,
  };
}

function round3(n: number): number { return Math.round(n * 1000) / 1000; }

/** When the picture changes: every photo after the first, and the closing card. The music lands on these. */
export function filmCuts(p: FilmPlan): number[] {
  return p.items.slice(1).map((i) => i.start).concat(p.totalSec > p.photosSec ? [p.photosSec] : []);
}

/** "3:30" */
export function clock(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${s % 60 < 10 ? "0" : ""}${s % 60}`;
}
