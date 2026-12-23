/**
 * Assertions for the listing film's non-visual logic (src/lib/listingFilm/*).
 * Run: npx tsx scripts/listing_film_check.ts
 */
import { BlobSink } from "../src/lib/listingFilm/blobSink";
import { FILM_CAP, FILM_MUSIC_FADE, LISTING_FILM_FOR_BROKERS, listingFilmOpenFor } from "../src/lib/listingFilm/config";
import { OVERLAP_SEC, joinPiece, planFilmMusic } from "../src/lib/listingFilm/music";
import { clock, planListingFilm, sectionOf, type FilmPhoto, type FilmPlan } from "../src/lib/listingFilm/plan";
import { filmFileName, filmTitle, filmYouTubeDescription, filmYouTubeTitle } from "../src/lib/listingFilm/words";
import { MUSIC_MOODS, musicKey } from "../src/lib/reelMusic";

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, got?: unknown) {
  if (cond) { passed++; return; }
  failed++;
  console.error(`FAIL ${name}${got === undefined ? "" : `: got ${JSON.stringify(got)}`}`);
}
const eq = (name: string, got: unknown, want: unknown) => ok(name, JSON.stringify(got) === JSON.stringify(want), got);

const boat = (spec: [string | null, number][]): FilmPhoto[] => {
  const out: FilmPhoto[] = [];
  spec.forEach(([category, n]) => { for (let i = 0; i < n; i++) out.push({ id: `${category}-${i}`, category, display_order: out.length, is_visible: true }); });
  return out;
};
const ids = (p: FilmPlan) => p.items.map((i) => i.id);
/** Two running shots side by side, not counting the opening pair. */
const meets = (p: FilmPlan) => p.items.some((it, i) => i >= 2 && it.section === "running" && p.items[i - 1].section === "running");
function sound(name: string, p: FilmPlan, input: number) {
  let at = 0;
  ok(`${name}: starts line up`, p.items.every((it) => { const hit = Math.abs(it.start - at) < 0.002; at += it.duration; return hit; }));
  ok(`${name}: durations add up`, Math.abs(at - p.totalSec) < 0.002, [at, p.totalSec]);
  eq(`${name}: nothing repeated`, Array.from(new Set(ids(p))).length, p.items.length);
  eq(`${name}: every photo is in or accounted for`, p.items.length + p.leftOut.length, input);
  eq(`${name}: area counts`, p.areas.reduce((n, a) => n + a.count, 0), p.items.length);
}

// ── a big boat ──
const westport = boat([
  ["Profiles", 6], ["Profiles Running", 8], ["Aerial", 6], ["Flybridge", 14], ["Bow", 4], ["Aft Deck", 6], ["Engine Room", 7], ["Lazarette", 2],
  ["Salon", 14], ["Day Head", 2], ["Galley", 6], ["Dining", 4], ["Pilothouse", 6], ["Foyer", 3],
  ["Port Guest Stateroom", 3], ["Port Guest Stateroom Head", 2], ["VIP Stateroom", 5], ["Master Stateroom", 9], ["Master Stateroom Head", 5],
  ["Laundry", 1], ["Crew", 4], ["Crew Stateroom", 3], ["Captain's Stateroom", 2], ["Other", 5], [null, 2],
]);
westport.push({ id: "hid", category: "Salon", display_order: 0, is_visible: false });
const tour = planListingFilm(westport, { mode: "tour" });
sound("tour", tour, westport.length);
eq("tour fills its cap", tour.items.length, FILM_CAP.tour);
ok("tour runs about three and a half minutes", tour.totalSec > 195 && tour.totalSec < 225, clock(tour.totalSec));
ok("no crew or captain", !tour.items.some((i) => /crew|captain/i.test(i.area)));
eq("crew counted as left out", tour.leftOut.filter((x) => x.reason === "crew").length, 9);
eq("hidden photo left out", tour.leftOut.filter((x) => x.reason === "hidden").map((x) => x.id), ["hid"]);
const wanted = Array.from(new Set(westport.map((p) => p.category ?? "Other"))).filter((c) => !/crew|captain|^other$/i.test(c));
eq("every area is in the tour", wanted.filter((a) => !tour.areas.some((x) => x.area === a)), []);
const count = (p: FilmPlan, a: string) => p.areas.filter((x) => x.area === a)[0]?.count ?? 0;
ok("big rooms get more", count(tour, "Salon") > count(tour, "Foyer") && count(tour, "Flybridge") > count(tour, "Bow"), tour.areas);
ok("an area gives its first photos", ids(tour).indexOf("Salon-0") >= 0 && ids(tour).indexOf("Salon-13") < 0);
eq("opens on running", tour.items[0].id, "Profiles Running-0");
eq("closes off the boat", tour.items[tour.items.length - 1].section, "running");
ok("no two running shots together mid-film", !meets(tour), ids(tour));
const firstOf = (p: FilmPlan, s: string) => p.items.findIndex((i) => i.section === s);
["machinery", "living", "staterooms"].forEach((s) => eq(`a running shot before the ${s}`, tour.items[firstOf(tour, s) - 1].section, "running"));
const bodyIds = tour.items.filter((i) => i.section !== "running").map((i) => sectionOf(i.area));
eq("walk-through order kept", bodyIds.filter((s, i) => s !== bodyIds[i - 1]), ["exterior", "machinery", "living", "staterooms", "rest"]);
eq("same answer every time", planListingFilm(westport, { mode: "tour" }), tour);

const every = planListingFilm(westport, { mode: "every" });
sound("every", every, westport.length);
eq("every photo means every eligible one", every.items.length, westport.length - 10);
eq("no cap note under the cap", every.capNote, null);
ok("every: running shots kept apart", !meets(every), ids(every));
eq("unlabeled photos come last, before the closing shot", every.items.slice(-8, -1).map((i) => i.area), Array(7).fill("Other"));

const huge = boat([["Profiles Running", 20], ["Aerial", 20], ["Flybridge", 40], ["Salon", 50], ["Engine Room", 30], ["Master Stateroom", 40], ["Galley", 1]]);
const cut = planListingFilm(huge, { mode: "every" });
sound("over the cap", cut, 201);
eq("every photo is capped", cut.items.length, FILM_CAP.every);
ok("and says so", !!cut.capNote && cut.capNote.indexOf("51") >= 0, cut.capNote);
ok("one-photo area survives the cap", count(cut, "Galley") === 1);
ok("capped: running shots kept apart", !meets(cut));

// ── the cover, hand sorting, removing ──
eq("a running cover opens the film", planListingFilm(westport, { mode: "tour", heroId: "Aerial-4" }).items[0].id, "Aerial-4");
ok("an indoor cover is always in the tour", ids(planListingFilm(westport, { mode: "tour", heroId: "Salon-13" })).indexOf("Salon-13") > 0);
const dry = boat([["Flybridge", 3], ["Engine Room", 2], ["Salon", 3]]);
eq("no running shots: just the walk-through", ids(planListingFilm(dry, { mode: "tour" })), dry.map((p) => p.id));
eq("no running shots: the cover opens it", planListingFilm(dry, { mode: "tour", heroId: "Salon-1" }).items[0].id, "Salon-1");
const byHand = dry.map((p, i) => ({ ...p, display_order: dry.length - i }));
eq("hand-sorted order wins", ids(planListingFilm(byHand, { mode: "tour", manual: true })), dry.map((p) => p.id).reverse());
const gone = [tour.items[0].id, "Salon-0"];
const less = planListingFilm(westport, { mode: "tour", removed: gone });
sound("after removing", less, westport.length);
eq("removing takes out exactly those, and nothing takes their place", ids(less).sort(), ids(tour).filter((x) => gone.indexOf(x) < 0).sort());

// ── odd listings ──
["tour", "every"].forEach((m) => {
  const mode = m as "tour" | "every";
  eq(`${m}: no photos`, planListingFilm([], { mode }).items.length + planListingFilm([], { mode }).totalSec, 0);
  const one = planListingFilm(boat([["Salon", 1]]), { mode });
  eq(`${m}: one photo`, [one.items.length, one.totalSec], [1, 6]);
  const three = planListingFilm(boat([["Profiles Running", 1], ["Salon", 1], ["Aerial", 1]]), { mode });
  sound(`${m}: three`, three, 3);
  eq(`${m}: three photos open and close outside`, three.items.map((i) => i.section), ["running", "living", "running"]);
  const only = planListingFilm(boat([["Profiles", 5]]), { mode });
  eq(`${m}: only running shots`, only.items.length, 5);
  const plain = planListingFilm(boat([[null, 60]]), { mode });
  eq(`${m}: nothing labeled still makes a film`, plain.items.length, Math.min(60, FILM_CAP[mode]));
  eq(`${m}: crew only is empty`, planListingFilm(boat([["Crew", 3]]), { mode }).items.length, 0);
  // Many shapes of boat, all sound.
  for (let r = 0; r < 60; r++) {
    const b = boat([["Profiles Running", r % 9], ["Aerial", (r * 3) % 7], ["Tower", r % 4], ["Bow", 1 + (r % 5)], ["Engine Room", r % 6], ["Salon", (r * 5) % 40], ["Head", r % 3], ["VIP Stateroom", (r * 7) % 30], ["Crew", r % 3]]);
    const p = planListingFilm(b, { mode });
    sound(`${m} shape ${r}`, p, b.length);
    ok(`${m} shape ${r}: cap`, p.items.length <= FILM_CAP[mode], p.items.length);
    if (mode === "tour") ok(`tour shape ${r}: apart`, !meets(p), p.items.map((i) => i.area));
  }
});

// ── words ──
const chaos = { vessel_name: "Chaos", year: 2024, make: "Westport", model: null, length_ft: 135 };
eq("file name", filmFileName(chaos), "2024 Westport 135 Chaos - Listing film.mp4");
eq("file name, awkward characters", filmFileName({ vessel_name: "L'\u00c9toile: \"No/Name\"?", year: null, make: null, model: null, length_ft: null }), "L Etoile No Name - Listing film.mp4");
eq("file name, nothing known", filmFileName({ vessel_name: null, year: null, make: null, model: null, length_ft: null }), "Listing film.mp4");
eq("YouTube title", filmYouTubeTitle(chaos), "2024 Westport 135 \"Chaos\"");
eq("model already names the builder", filmYouTubeTitle({ ...chaos, model: "Westport 40M" }), "2024 Westport 40M \"Chaos\"");
eq("title on the picture", filmTitle({ ...chaos, model: "Raised Pilothouse" }), { name: "Chaos", line: "2024 \u00b7 135\u2032 \u00b7 Westport Raised Pilothouse" });
eq("missing facts are left out", filmTitle({ ...chaos, year: null, length_ft: null }), { name: "Chaos", line: "Westport" });
eq("no name: builder leads, once", filmTitle({ ...chaos, vessel_name: null, model: "40M" }), { name: "Westport 40M", line: "2024 \u00b7 135\u2032" });
// A real row carries more than the film asks for; none of it may come through.
const row = { ...chaos, location: "Palm Beach", asking_price: 21900000, broker: "Eleanor Whitfield" };
const said = [filmTitle(row).name, filmTitle(row).line, filmYouTubeTitle(row), filmYouTubeDescription(row), filmFileName(row)].join(" | ");
ok("no branding, broker, price, place or link", !/yachtpics|portal|powered|presented|offered|whitfield|palm beach|21,?900|\$|@|https?:|\.com|\d{3}-\d{4}/i.test(said), said);

// ── music ──
MUSIC_MOODS.forEach((mood) => [tour, every, cut].forEach((p, n) => {
  const cuts = p.items.slice(1).map((i) => i.start);
  for (let s = 1; s <= 5; s++) {
    const m = planFilmMusic(p.totalSec, cuts, mood, s * 7919);
    const name = `music ${mood} ${n} ${s}`;
    const keys = m.pieces.map((x) => musicKey(mood, x.seed));
    ok(`${name}: one key`, keys.every((k) => k.tonicPc === keys[0].tonicPc && k.minor === keys[0].minor));
    ok(`${name}: never the same progression twice running`, keys.every((k, i) => i === 0 || k.prog !== keys[i - 1].prog));
    eq(`${name}: every piece different`, Array.from(new Set(m.pieces.map((x) => x.seed))).length, m.pieces.length);
    ok(`${name}: pieces start on a cut and overlap`, m.pieces.every((x, i) => i === 0 || (cuts.indexOf(x.start) >= 0 && Math.abs(m.pieces[i - 1].start + m.pieces[i - 1].duration - x.start - OVERLAP_SEC) < 1e-6)));
    const last = m.pieces[m.pieces.length - 1];
    ok(`${name}: ends with the film`, Math.abs(last.start + last.duration - p.totalSec) < 1e-6);
    ok(`${name}: no piece long enough to loop`, m.pieces.every((x) => x.duration > 20 + FILM_MUSIC_FADE && x.duration < 80), m.pieces.map((x) => x.duration));
  }
}));
const a = joinPiece(Float32Array.from([1, 1, 1, 0.5, 0.25]).map((x) => x / 4), new Float32Array(0), 3);
const b = joinPiece(Float32Array.from([0.5, 0.5, 0.5]), a.tail, 3);
eq("the ring-out is laid under the next piece", Array.from(b.out), [0.625, 0.5625, 0.5]);

// ── who sees it ──
eq("brokers don't have it yet", LISTING_FILM_FOR_BROKERS, false);
eq("admins do", [listingFilmOpenFor({ isAdmin: true }), listingFilmOpenFor({ isAdmin: false })], [true, false]);

// ── the file, written in pieces with its front written last ──
(async () => {
  const sink = new BlobSink();
  sink.write(0, new Uint8Array([0, 0, 0, 0, 1, 2]));
  sink.write(6, new Uint8Array([3, 4, 5]));
  sink.write(1, new Uint8Array([9, 9]));
  sink.write(4, new Uint8Array([7, 7, 7]));
  eq("later writes win", Array.from(new Uint8Array(await sink.finish("video/mp4").arrayBuffer())), [0, 9, 9, 0, 7, 7, 7, 4, 5]);
  const holed = new BlobSink();
  holed.write(3, new Uint8Array([1]));
  let threw = false;
  try { holed.finish("video/mp4"); } catch { threw = true; }
  ok("a file with a hole is refused", threw);
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
