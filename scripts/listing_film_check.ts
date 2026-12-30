/**
 * Assertions for the listing film's non-visual logic (src/lib/listingFilm/*).
 * Run: npx tsx scripts/listing_film_check.ts
 */
import { BlobSink } from "../src/lib/listingFilm/blobSink";
import {
  FILM_CAP, FILM_CARD_SEC, FILM_CREDIT_SEC, FILM_MOTIONS, FILM_MUSIC_FADE, LISTING_FILM_FOR_BROKERS, MOTION_AMOUNT, TRANSITION_SEC,
  brandingNote, filmBrandingsFor, filmDownload, listingFilmOpenFor, type FilmMotion,
} from "../src/lib/listingFilm/config";
import { chooseMoves, isDrift, lostShare, photoAt, type MoveKind } from "../src/lib/listingFilm/motion";
import { BLACK_EVERY, WHITE_EVERY, WHITE_MAX, openAir } from "../src/lib/listingFilm/transitions";
import { OVERLAP_SEC, joinPiece, planFilmMusic } from "../src/lib/listingFilm/music";
import { clock, filmCuts, planListingFilm, sectionOf, type FilmPhoto, type FilmPlan } from "../src/lib/listingFilm/plan";
import { boatPageUrl, filmFileName, filmScreen, filmTitle, filmYouTubeDescription, filmYouTubeTitle, type FilmBrand } from "../src/lib/listingFilm/words";
import { YACHTPICS_CARD_LINES, YACHTPICS_PHONES } from "../src/lib/yachtpicsBrand";
import { isFinishedMood } from "../src/lib/finishedTracks";
import { MUSIC_MOODS, musicKey, musicMoodsFor } from "../src/lib/reelMusic";
import { hasAccess, type AccessStatus } from "../src/lib/subscriptionAccess";
import { readFileSync } from "fs";
import { join } from "path";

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
  ok(`${name}: durations add up`, Math.abs(at - p.photosSec) < 0.002 && p.totalSec >= p.photosSec, [at, p.photosSec, p.totalSec]);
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

// ── motion ──
const SHAPES: [string, number, number][] = [["3:2", 2000, 1333], ["4:3", 2000, 1500], ["portrait", 1333, 2000], ["tall", 1125, 2000], ["16:9", 2000, 1125], ["panorama", 2000, 700], ["wide panorama", 2000, 450], ["square", 1500, 1500]];
const MOVES: MoveKind[] = ["in", "out", "left", "right", "left-up", "left-down", "right-up", "right-down"];
const LIMIT: Record<FilmMotion, number> = { gentle: 0.08, more: 0.12, still: 0 };
FILM_MOTIONS.forEach(({ key: motion }) => SHAPES.forEach(([shape, w, h]) => MOVES.forEach((move) => [4.8, 5.2, 5.9, 7.6, 9.4].forEach((sec) => {
  const name = `motion ${motion} ${shape} ${move} ${sec}`;
  const path = Array.from({ length: 41 }, (_, i) => photoAt(move, motion, w, h, sec, i / 40));
  const lost = path.map(lostShare);
  ok(`${name}: whole photo at one end`, Math.min(lost[0], lost[40]) < 1e-9, [lost[0], lost[40]]);
  ok(`${name}: never loses more than the limit`, lost.every((x) => x <= LIMIT[motion] + 1e-9), Math.max(...lost));
  ok(`${name}: size change within the limit`, path.every((r) => r.k >= 1 - 1e-9 && r.k <= 1 + MOTION_AMOUNT[motion].zoom + 1e-9));
  ok(`${name}: shape kept`, path.every((r) => Math.abs(r.w / r.h - w / h) < 1e-6));
  // One way only: no bounce.
  const oneWay = (v: number[]) => v.every((x, i) => i === 0 || x >= v[i - 1] - 1e-9) || v.every((x, i) => i === 0 || x <= v[i - 1] + 1e-9);
  ok(`${name}: never turns back`, oneWay(path.map((r) => r.k)) && oneWay(path.map((r) => r.dx)) && oneWay(path.map((r) => r.dy)));
  if (motion === "still") { ok(`${name}: still is still`, path.every((r) => JSON.stringify(r) === JSON.stringify(path[0]))); return; }
  ok(`${name}: it moves`, Math.abs(path[40].k - path[0].k) > 0.02 && (!isDrift(move) || Math.abs(path[40].dx - path[0].dx) > 30));
  ok(`${name}: too slow to be a pan`, Math.abs(path[40].dx - path[0].dx) <= MOTION_AMOUNT[motion].speed * sec + 1e-6);
}))));

// ── moves and transitions, on every kind of film ──
const films: [string, FilmPlan][] = [["tour", tour], ["every", every], ["cut", cut], ["dry", planListingFilm(dry, { mode: "tour" })]];
for (let r = 0; r < 60; r++) {
  const b = boat([["Profiles Running", r % 9], ["Aerial", (r * 3) % 7], ["Bow", 1 + (r % 5)], ["Flybridge", r % 11], ["Aft Deck", r % 6], ["Engine Room", r % 6], ["Salon", (r * 5) % 40], ["VIP Stateroom", (r * 7) % 30], [null, r % 4]]);
  films.push([`shape ${r}`, planListingFilm(b, { mode: r % 2 ? "tour" : "every", seed: r * 104729 })]);
  // Sorted by hand into a jumble: the sections come and go.
  films.push([`jumble ${r}`, planListingFilm(b.map((p, i) => ({ ...p, display_order: (i * 37) % 101 })), { mode: "every", manual: true, seed: r * 7919 })]);
}
films.forEach(([name, p]) => {
  const n = p.items.length, cuts = n - 1;
  const into = p.items.map((i) => i.into), moves = p.items.map((i) => i.move);
  ok(`${name}: title photos push in`, moves[0] === "in" && moves[n - 1] === "in");
  ok(`${name}: never the same move twice, or two drifts together`, moves.every((m, i) => i === 0 || i === n - 1 || (m !== moves[i - 1] && !(isDrift(m) && isDrift(moves[i - 1])))), moves);
  ok(`${name}: the first photo has no way in, the rest do`, into[0] === null && into.slice(1).every((x) => x !== null));
  ok(`${name}: no two alike in a row but crossfades`, into.every((x, i) => i < 2 || x === "crossfade" || x !== into[i - 1]), into);
  const tally = (k: string) => into.filter((x) => x === k).length;
  ok(`${name}: dips to black, one in ${BLACK_EVERY} at most`, tally("black") <= cuts / BLACK_EVERY, [tally("black"), cuts]);
  ok(`${name}: dips to white are rare`, tally("white") <= Math.min(WHITE_MAX, cuts / WHITE_EVERY), [tally("white"), cuts]);
  ok(`${name}: closes on a film dissolve`, cuts < 1 || into[n - 1] === "film");
  ok(`${name}: opens on one`, cuts < 3 || into[1] === "film");
  p.items.forEach((it, i) => {
    if (it.into === "white") ok(`${name}: white only in daylight`, openAir(it) && openAir(p.items[i - 1]), [p.items[i - 1].area, it.area]);
    if (it.into === "black") ok(`${name}: black only into a new part of the boat`, it.section !== "running" && it.section !== "rest" && !p.items.slice(0, i).some((x) => x.section === it.section), it);
    if (it.into === "film" && i > 1 && i < cuts) ok(`${name}: film only around a running shot`, it.section === "running" || p.items[i - 1].section === "running");
    // Its transitions fit inside its time, with the photo standing on its own in between.
    ok(`${name}: time to be seen`, it.duration - (it.into ? TRANSITION_SEC[it.into] : 0) >= 2.6, it);
    const out = i < cuts ? TRANSITION_SEC[p.items[i + 1].into ?? "crossfade"] : 0;
    ok(`${name}: it moves until it is gone`, Math.abs(it.onScreen - it.duration - out) < 1e-9);
  });
});
const mix = tour.items.map((i) => i.into);
ok("tour: a real mix", ["film", "black", "white"].every((k) => mix.some((x) => x === k)), mix);
ok("tour: mostly crossfades", mix.filter((x) => x === "crossfade").length > mix.length * 0.6);
ok("tour: every mid-film running shot gets a film dissolve", tour.items.every((it, i) => it.section !== "running" || i < 2 || i > tour.items.length - 2 || it.into === "film" || tour.items[i + 1].into === "film"));
ok("tour: a mix of moves", MOVES.slice(0, 4).every((m) => tour.items.some((i) => i.move === m)));
const seeded = (seed: number, transitions: "mixed" | "crossfades" = "mixed") => planListingFilm(westport, { mode: "tour", seed, transitions });
eq("same listing, same film", seeded(1234), seeded(1234));
ok("another listing, another film", JSON.stringify(seeded(1234)) !== JSON.stringify(seeded(4321)));
eq("moves come from the listing alone", chooseMoves(tour.items, 5), chooseMoves(tour.items, 5));
ok("Crossfades only is all crossfades", seeded(1234, "crossfades").items.slice(1).every((i) => i.into === "crossfade"));
eq("transitions never change the timing", seeded(1234, "crossfades").items.map((i) => [i.start, i.duration]), seeded(1234).items.map((i) => [i.start, i.duration]));

// ── branding ──
const eleanor = { name: "Eleanor Whitfield", brokerage: "Harbor & Company", phone: "555-010-4477", email: "eleanor@harborandco.com", website: "harborandco.com", logoUrl: "https://x/logo.png" };
const PAGE = "https://www.yachtpics.com/motoryachts/135-westport-chaos/index.html";
const words = (brand: FilmBrand) => {
  const screen = filmScreen(row, brand);
  return { screen, all: [JSON.stringify(screen), filmYouTubeTitle(row), filmYouTubeDescription(row, brand), filmFileName(row, brand.kind)].join(" | ") };
};
const PLACE_PRICE = /palm beach|21,?900|\$/i;
const none = words({ kind: "none" });
eq("None: the title and nothing else", none.screen, { title: filmTitle(row), credit: null, card: null });
ok("None: says nothing of anyone", !/yachtpics|portal|powered|presented|photographed|showing|whitfield|harbor|@|https?:|\.com|\d{3}-\d{4}/i.test(none.all) && !PLACE_PRICE.test(none.all), none.all);
eq("None: description as it was", filmYouTubeDescription(row, { kind: "none" }), "A walk-through of Chaos.\n2024 \u00b7 135\u2032 \u00b7 Westport");
eq("None: file name as it was", filmFileName(row, "none"), "2024 Westport 135 Chaos - Listing film.mp4");
const br = words({ kind: "broker", card: eleanor });
ok("Broker: no price or place", !PLACE_PRICE.test(br.all), br.all);
eq("Broker: the Portal's line, once, and nothing else of ours", [br.all.split(YACHTPICS_CARD_LINES.poweredBy).length - 1, /yachtpics|portal/i.test(br.all.split(YACHTPICS_CARD_LINES.poweredBy).join(""))], [1, false]);
eq("the Portal's line, as Charlie wants it", YACHTPICS_CARD_LINES.poweredBy, "Powered by the YachtPics Portal");
ok("Broker: nothing of ours on the opening credit or on YouTube", !/yachtpics|portal/i.test(JSON.stringify(br.screen.credit) + filmYouTubeDescription(row, { kind: "broker", card: eleanor }) + filmFileName(row, "broker")));
eq("Broker: the card", br.screen.card, { kind: "broker", name: "Eleanor Whitfield", brokerage: "Harbor & Company", phone: "555-010-4477", email: "eleanor@harborandco.com", ask: "REQUEST A PRIVATE SHOWING", poweredBy: YACHTPICS_CARD_LINES.poweredBy });
eq("Broker: the credit", br.screen.credit, { kind: "broker", name: "Eleanor Whitfield", brokerage: "Harbor & Company" });
eq("Broker: description", filmYouTubeDescription(row, { kind: "broker", card: eleanor }).split("\n\n")[1], "Eleanor Whitfield, Harbor & Company\n555-010-4477\neleanor@harborandco.com");
eq("Broker: file name", filmFileName(row, "broker"), "2024 Westport 135 Chaos - Listing film (broker).mp4");
const blank = { name: "", brokerage: null, phone: null, email: null, website: null, logoUrl: null };
eq("Broker with an empty profile: no card", filmScreen(row, { kind: "broker", card: blank }).card, null);
const yp = words({ kind: "yachtpics", photographed: true, credit: eleanor, phone: "samantha", pageUrl: PAGE });
ok("YachtPics: no price or place", !PLACE_PRICE.test(yp.all.split(PAGE).join("")), yp.all);
const card = yp.screen.card;
ok("YachtPics: the card's lines are the reel's", card?.kind === "yachtpics" && card.poweredBy === YACHTPICS_CARD_LINES.poweredBy && card.hook === YACHTPICS_CARD_LINES.hook && card.photographedFor === YACHTPICS_CARD_LINES.photographedFor);
ok("YachtPics: our number and site", card?.kind === "yachtpics" && card.contact.join() === [YACHTPICS_PHONES.samantha.phone, "yachtpics.com"].join(), card);
ok("YachtPics: credits the broker", card?.kind === "yachtpics" && card.credit?.name === "Eleanor Whitfield" && card.credit?.brokerage === "Harbor & Company");
eq("YachtPics: the opening credit", yp.screen.credit, { kind: "yachtpics", line: "Photographed by YachtPics" });
eq("YachtPics: description", filmYouTubeDescription(row, { kind: "yachtpics", photographed: true, credit: eleanor, phone: "charlie", pageUrl: PAGE }).split("\n\n")[1],
  `Photographed for Eleanor Whitfield, Harbor & Company\nPhotography by YachtPics \u00b7 yachtpics.com\nSee her on our site: ${PAGE}`);
const uncredited = words({ kind: "yachtpics", photographed: true, credit: null, phone: "charlie", pageUrl: null });
ok("YachtPics, credit off: nobody is named", !/whitfield|harbor|photographed for /i.test([JSON.stringify(uncredited.screen.credit), filmYouTubeDescription(row, { kind: "yachtpics", photographed: true, credit: null, phone: "charlie", pageUrl: null })].join()) && uncredited.screen.card?.kind === "yachtpics" && uncredited.screen.card.credit === null);
ok("YachtPics, not on the site: no link", !/https?:/.test(uncredited.all));
eq("YachtPics: file name", filmFileName(row, "yachtpics"), "2024 Westport 135 Chaos - Listing film (YachtPics).mp4");
eq("only admins may brand as YachtPics", [filmBrandingsFor({ isAdmin: true }), filmBrandingsFor({ isAdmin: false })], [["none", "broker", "yachtpics"], ["none", "broker"]]);
ok("only None is offered for YachtWorld", /such as YachtWorld/.test(brandingNote("none")) && ["broker", "yachtpics"].every((b) => /not for YachtWorld or YATCO/.test(brandingNote(b as "broker"))));
const theirs: FilmBrand = { kind: "yachtpics", photographed: false, credit: eleanor, phone: "charlie", pageUrl: PAGE };
const notOurs = words(theirs), notOursCard = notOurs.screen.card;
ok("YachtPics, not all our photos: never says we took them", !/photograph|photos? by/i.test(notOurs.all.replace("\"photographedFor\":\"\"", "")), notOurs.all);
eq("YachtPics, not all our photos: the Portal's line, once", notOurs.all.split(YACHTPICS_CARD_LINES.poweredBy).length - 1, 1);
eq("YachtPics, not all our photos: no opening credit", notOurs.screen.credit, null);
ok("YachtPics, not all our photos: the rest of the card stays", notOursCard?.kind === "yachtpics" && notOursCard.credit?.name === "Eleanor Whitfield" && notOursCard.contact.length === 2 && notOursCard.hook === YACHTPICS_CARD_LINES.hook);
eq("YachtPics, not all our photos: description names the broker plainly", filmYouTubeDescription(row, theirs).split("\n\n")[1], `Eleanor Whitfield, Harbor & Company\nSee her on our site: ${PAGE}`);
eq("nothing about who took them reaches the other versions", [none.all, br.all].some((t) => /photograph/i.test(t)), false);
const live = { publish_to_site: true, status: "active", showcase_opt_out: false, site_page: "motoryachts", site_slug: "135-westport-chaos" };
eq("her page on the site", boatPageUrl(live), PAGE);
eq("no page unless she is live on it", [{ ...live, publish_to_site: false }, { ...live, status: "sold" }, { ...live, showcase_opt_out: true }, { ...live, site_slug: null }, { ...live, site_page: null }, null].map(boatPageUrl), [null, null, null, null, null, null]);

const branded = planListingFilm(westport, { mode: "tour", credit: true, card: true });
sound("branded", branded, westport.length);
eq("a card adds its seconds after the photos", Math.round((branded.totalSec - branded.photosSec) * 1000), FILM_CARD_SEC * 1000);
eq("unbranded, the film ends with the photos", tour.totalSec, tour.photosSec);
eq("the opening photo waits for the credit, and nothing else changes", branded.items.map((i, n) => i.duration - tour.items[n].duration), tour.items.map((_, n) => (n === 0 ? FILM_CREDIT_SEC : 0)));
eq("same photos, moves and transitions whatever the branding", branded.items.map((i) => [i.id, i.move, i.into]), tour.items.map((i) => [i.id, i.move, i.into]));
eq("the card is a cut for the music", filmCuts(branded).slice(-1)[0], branded.photosSec);
eq("no card, no extra cut", filmCuts(tour), tour.items.slice(1).map((i) => i.start));
eq("no photos, no card", planListingFilm([], { mode: "tour", credit: true, card: true }).totalSec, 0);

// ── music ── (composed moods; a finished recording is one arrangement: scripts/finished_track_check.ts)
MUSIC_MOODS.filter((m) => !isFinishedMood(m)).forEach((mood) => [tour, every, cut, branded].forEach((p, n) => {
  const cuts = filmCuts(p);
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
eq("admins, brokers and assistants may open it", [LISTING_FILM_FOR_BROKERS, listingFilmOpenFor({ isAdmin: true }), listingFilmOpenFor({ isAdmin: false })], [true, true, true]);

// ── who may download it ──
const takes = (status: AccessStatus, isAdmin = false, previewOnly = false) => filmDownload({ isAdmin, previewOnly, hasPlan: hasAccess(status) });
eq("a plan or a running trial downloads", (["active", "trial_active", "trial_expiring"] as AccessStatus[]).map((s) => takes(s)), ["open", "open", "open"]);
eq("no plan, or a trial that ended: preview only", (["no_access", "trial_expired"] as AccessStatus[]).map((s) => takes(s)), ["locked", "locked"]);
eq("an admin downloads on any boat", takes("no_access", true), "open");
eq("the read-only demo never downloads", [takes("active", false, true), takes("no_access", false, true)], ["demo", "demo"]);
eq("nine composed moods for a broker, no finished tracks", [musicMoodsFor(false).length, musicMoodsFor(false).some(isFinishedMood)], [9, false]);
const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
const page = read("src/app/dashboard/listings/[id]/film/page.tsx"), maker = read("src/components/listing-film/ListingFilmMaker.tsx");
// The film and the carousel ask the same server helper (src/lib/listingToolAccess.ts).
const toolAccess = read("src/lib/listingToolAccess.ts"), carouselPage = read("src/app/dashboard/listings/[id]/carousel/page.tsx"), carouselMaker = read("src/components/carousel/CarouselMaker.tsx");
ok("the server page answers the plan question, and the first-send window has no say", /listingToolAccess\(/.test(page) && /getListingAccess\(/.test(toolAccess) && !/firstSend/.test(page + maker + toolAccess));
ok("the carousel is a plan feature too: asked on the server, never the reel allowance", /listingToolAccess\(/.test(carouselPage) && !/useReelAllowance|reels\/claim/.test(carouselMaker) && /!viewer\.isAdmin && !viewer\.hasPlan/.test(carouselMaker));
ok("a locked film carries the mark, on every frame", /previewMark: locked/.test(maker) && /if \(previewMark\) drawPreviewMark\(ctx, fonts\);\s+await made\.video\.add/.test(read("src/lib/listingFilm/render.ts").replace(/\r/g, "")));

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
