/**
 * Assertions for the carousel's non-visual logic (src/lib/carousel/logic.ts)
 * and its crop maths. Run: npx tsx scripts/carousel_check.ts
 */
import { CAROUSEL_FOR_BROKERS, CAROUSEL_MAX_SLIDES, carouselOpenFor, parseChoices, yachtpicsBranded } from "../src/lib/carousel/config";
import { coverCrop, coverSlack, markGround } from "../src/lib/carousel/draw";
import {
  carouselZipName, coverName, creditBlock, creditChoices, draftCaption, emailParts, meanHex, yachtpicsContact, yachtpicsMark, hasContact, logoPlateColor, pickDefaultPhotos, slideFileName, slideLabel, specSegments,
  type CarouselListing, type PickablePhoto,
} from "../src/lib/carousel/logic";

import React from "react";
import type { resolveReelCredit as Resolve } from "../src/lib/reelCredit";

let passed = 0, failed = 0;
function ok(name: string, cond: boolean, got?: unknown) {
  if (cond) { passed++; return; }
  failed++;
  console.error(`FAIL ${name}${got === undefined ? "" : `: got ${JSON.stringify(got)}`}`);
}
const eq = (name: string, got: unknown, want: unknown) => ok(name, JSON.stringify(got) === JSON.stringify(want), got);

// ── first pick ──
const cats = [
  "Profiles", "Profiles", "Profiles Running", "Aerial", "Flybridge", "Bow", "Cockpit", "Aft Deck", "Engine Room", "Engine Room",
  "Electrical Panel", "Salon", "Salon", "Day Head", "Galley", "Pilothouse", "Companionway", "Guest Stateroom", "Guest Stateroom Head",
  "Master Stateroom", "Master Stateroom Head", "Laundry", "Other",
];
const boat: PickablePhoto[] = cats.map((category, i) => ({ id: `p${i}`, category, is_visible: true }));
const catOf = (list: PickablePhoto[], id: string) => list.filter((p) => p.id === id)[0]?.category ?? null;
const pick = pickDefaultPhotos(boat, "p0");
eq("eight photos by default", pick.length, 8);
eq("cover first", pick[0], "p0");
const picked = pick.map((id) => catOf(boat, id));
["Salon", "Galley", "Pilothouse", "Master Stateroom", "Cockpit", "Engine Room", "Profiles Running"].forEach((c) =>
  ok(`shows the ${c}`, picked.indexOf(c) >= 0, picked));
const rest = pick.slice(1).map((id) => Number(id.slice(1)));
eq("after the cover, the listing's own order", rest, rest.slice().sort((a, b) => a - b));
eq("same answer every time", pickDefaultPhotos(boat, "p0"), pick);
eq("no repeats", Array.from(new Set(pick)).length, pick.length);

const hiddenSalon = boat.map((p) => (p.category === "Salon" || p.id === "p0" ? { ...p, is_visible: false } : p));
const h = pickDefaultPhotos(hiddenSalon, "p0");
ok("hidden photos never picked, hidden cover included", h.every((id) => hiddenSalon.filter((p) => p.id === id)[0].is_visible !== false), h);
eq("a hidden cover falls back to the first shown photo", h[0], "p1");
eq("hero from the middle leads", pickDefaultPhotos(boat, "p11")[0], "p11");
eq("unknown hero: first photo", pickDefaultPhotos(boat, "gone")[0], "p0");
eq("count respected", pickDefaultPhotos(boat, "p0", 3).length, 3);
ok("never more than the cap", pickDefaultPhotos(boat, "p0", CAROUSEL_MAX_SLIDES).length <= CAROUSEL_MAX_SLIDES);
eq("a small listing gives all it has", pickDefaultPhotos(boat.slice(0, 3), "p1"), ["p1", "p0", "p2"]);
eq("no photos", pickDefaultPhotos([], null), []);
eq("all hidden", pickDefaultPhotos(boat.map((p) => ({ ...p, is_visible: false })), "p0"), []);
const plain: PickablePhoto[] = Array.from({ length: 40 }, (_, i) => ({ id: `u${i}`, category: null }));
const up = pickDefaultPhotos(plain, "u0").map((id) => Number(id.slice(1)));
eq("unlabeled listing: eight", up.length, 8);
ok("unlabeled listing: spread through the boat, not the first eight", up[7] > 30, up);
ok("heads and panels only when nothing else is left", picked.every((c) => !/Head$|Panel|Laundry|Other/.test(c ?? "")), picked);

// ── words ──
const full: CarouselListing = { vessel_name: "Family Tradition", year: 2019, make: "Viking", model: "72 Convertible", length_ft: 72, location: "Palm Beach, Florida" };
const none: CarouselListing = { vessel_name: null, year: null, make: null, model: null, length_ft: null, location: null };
eq("full spec", specSegments(full), ["2019 Viking 72 Convertible", "72\u2032", "Palm Beach, Florida"]);
eq("no location: nothing in its place", specSegments({ ...full, location: null }), ["2019 Viking 72 Convertible", "72\u2032"]);
eq("blank location: nothing in its place", specSegments({ ...full, location: "   " }), ["2019 Viking 72 Convertible", "72\u2032"]);
eq("year only", specSegments({ ...none, vessel_name: "A", year: 2001 }), ["2001"]);
eq("nothing at all", specSegments(none), []);
eq("zero year and length are missing, not shown", specSegments({ ...none, vessel_name: "A", year: 0, length_ft: 0 }), []);
eq("decimal length from the database as text", specSegments({ ...none, vessel_name: "A", length_ft: "105.50" }), ["105.5\u2032"]);
eq("builder not said twice", specSegments({ ...none, vessel_name: "A", make: "Viking", model: "Viking 72" }), ["Viking 72"]);
eq("no name: headline is builder and model", coverName({ ...full, vessel_name: null }), "Viking 72 Convertible");
eq("no name: the line doesn't repeat it", specSegments({ ...full, vessel_name: null }), ["2019", "72\u2032", "Palm Beach, Florida"]);

// Every combination of missing fields, with a price on the row the way the database returns it.
const keys = ["vessel_name", "year", "make", "model", "length_ft", "location"] as const;
for (let m = 0; m < 64; m++) {
  const l = { ...full, asking_price: 4250000 } as CarouselListing & { asking_price: number };
  keys.forEach((k, i) => { if (m & (1 << i)) (l as Record<string, unknown>)[k] = null; });
  const seg = specSegments(l), cap = draftCaption(l, { name: "Pat Kelly", brokerage: null });
  const all = `${coverName(l)}|${seg.join("|")}|${cap}`;
  ok(`mask ${m}: no empty segment`, seg.every((s) => !!s.trim() && s === s.trim()), seg);
  ok(`mask ${m}: no stray separator or blank line`, !/^\s*\u00b7|\u00b7\s*$|\u00b7\s*\u00b7|null|undefined|NaN/m.test(cap) && !/\n{3}|^\n|\n$/.test(cap), cap);
  ok(`mask ${m}: never a price`, !/\$|4,?250|4250000/.test(all), all);
  ok(`mask ${m}: location only when present`, (all.indexOf("Palm Beach") >= 0) === !!l.location, all);
}

eq("draft caption", draftCaption(full, { name: "Pat Kelly", brokerage: "HMY Yachts" }),
  "Family Tradition\n2019 Viking 72 Convertible \u00b7 72\u2032\nPalm Beach, Florida\n\nPresented by Pat Kelly, HMY Yachts.");
eq("caption without a broker", draftCaption({ ...none, vessel_name: "Solo" }, null), "Solo");
eq("caption with only a brokerage", draftCaption(none, { name: "", brokerage: "HMY Yachts" }), "Presented by HMY Yachts.");
eq("caption with nothing", draftCaption(none, null), "");

eq("label", slideLabel("Engine Room"), "ENGINE ROOM");
eq("label: profiles", slideLabel("Profiles"), "PROFILE");
eq("label: running", slideLabel("Profiles Running"), "RUNNING");
eq("label: a broker's own category is shown as written", slideLabel("Tackle Room"), "TACKLE ROOM");
[null, "", "  ", "Other", "other"].forEach((c) => eq(`no label for ${JSON.stringify(c)}`, slideLabel(c), null));

const blank = { name: "", brokerage: null, phone: null, email: null, website: null, logoUrl: null };
eq("empty card can't sign the post", hasContact(blank), false);
eq("a phone is enough", hasContact({ ...blank, phone: "561-555-0142" }), true);

// ── long emails ──
eq("email breaks after the @", emailParts("eleanor@harborandco.com"), ["eleanor@", "harborandco.com"]);
eq("email: the last @ is the one", emailParts('"a@b"@c.com'), ['"a@b"@', "c.com"]);
eq("nothing is lost", emailParts("alexander.m-f@yachts.example").join(""), "alexander.m-f@yachts.example");
["no-at-sign", "@only", "only@", ""].forEach((e) => eq(`left whole: ${JSON.stringify(e)}`, emailParts(e), [e]));

// ── remembered choices ──
const fresh = { look: "dark", cover: "whole", contact: true };
[null, "", "{}", "null", "not json", '{"cover":"zoom","look":7}'].forEach((r) => eq(`defaults for ${JSON.stringify(r)}: whole photo`, parseChoices(r), fresh));
eq("saved before cover styles existed", parseChoices('{"look":"light","contact":false}'), { look: "light", cover: "whole", contact: false });
eq("fill is remembered", parseChoices('{"look":"dark","cover":"fill","contact":true}').cover, "fill");

// ── files ──
eq("file names", [0, 8, 9].map(slideFileName), ["01.jpg", "09.jpg", "10.jpg"]);
eq("zip name", carouselZipName(full), "family-tradition-carousel.zip");
eq("zip: accents and apostrophes", carouselZipName({ ...none, vessel_name: "L\u2019\u00c9toile d'Or" }), "letoile-dor-carousel.zip");
eq("zip: slashes can't make folders", carouselZipName({ ...none, vessel_name: "M/Y ../Ulysses" }), "m-y-ulysses-carousel.zip");
eq("zip: no name", carouselZipName(none), "listing-carousel.zip");

// ── crop ──
const wide = { width: 2000, height: 1333 }, tall = { width: 1333, height: 2000 };
const c0 = coverCrop(wide, { x: 0, y: 0.5 }), c1 = coverCrop(wide, { x: 1, y: 0.5 });
ok("crop stays inside the photo", c0.sx === 0 && Math.abs(c1.sx + c1.sw - 2000) < 0.01 && c0.sh <= 1333.01, [c0, c1]);
ok("crop keeps 4:5", Math.abs(c0.sw / c0.sh - 0.8) < 0.001, c0);
eq("a wide photo only slides sideways", coverSlack(wide), { x: true, y: false });
eq("a tall photo only slides up and down", coverSlack(tall), { x: false, y: true });
ok("focus out of range is held at the edge", coverCrop(wide, { x: 9, y: -3 }).sx === c1.sx);

// ── logo plate ──
const solid = (v: number[]) => { const d: number[] = []; for (let i = 0; i < 40 * 40; i++) d.push(...(i % 3 ? [0, 0, 0, 0] : v)); return d; };
const white = solid([255, 255, 255, 255]), navy = solid([19, 35, 60, 255]);
eq("white logo on Dark: no plate", logoPlateColor(white, 40, 40, "#050b14"), null);
ok("navy logo on Dark: plate", !!logoPlateColor(navy, 40, 40, "#050b14"));
ok("white logo on Light: plate", !!logoPlateColor(white, 40, 40, "#f6f4ef"));
eq("navy logo on Light: no plate", logoPlateColor(navy, 40, 40, "#f6f4ef"), null);

// ── who ──
eq("admins may open it", carouselOpenFor({ isAdmin: true }), true);
eq("brokers and assistants may too", [CAROUSEL_FOR_BROKERS, carouselOpenFor({ isAdmin: false })], [true, true]);

// ── YachtPics branding: admins only, whatever the broker switch says ──
eq("admin, switched on", yachtpicsBranded({ isAdmin: true }, true), true);
eq("admin, off by default", yachtpicsBranded({ isAdmin: true }, false), false);
[true, false].forEach((w) => eq(`a broker never gets it (${w})`, yachtpicsBranded({ isAdmin: false }, w), false));

const pat = { name: "Pat Kelly", brokerage: "HMY Yachts", phone: "561-555-0142", email: "pat@hmy.example" };
eq("credit block", creditBlock(pat), { name: "Pat Kelly", brokerage: "HMY Yachts", contact: ["561-555-0142", "pat@hmy.example"] });
eq("credit: no phone", creditBlock({ ...pat, phone: null })?.contact, ["pat@hmy.example"]);
eq("credit: blank email", creditBlock({ ...pat, email: "  " })?.contact, ["561-555-0142"]);
eq("credit: neither", creditBlock({ ...pat, phone: null, email: null })?.contact, []);
eq("credit: no brokerage", creditBlock({ ...pat, brokerage: null })?.brokerage, "");
eq("nobody to name: no block over a bare number", creditBlock({ ...pat, name: "", brokerage: null }), null);
eq("no card: no block", creditBlock(null), null);
eq("our contact line", [yachtpicsContact("charlie"), yachtpicsContact("samantha")], [["561-602-9710", "yachtpics.com"], ["561-252-1488", "yachtpics.com"]]);
eq("branded caption credits the broker, then the Portal", draftCaption(full, pat, true),
  "Family Tradition\n2019 Viking 72 Convertible \u00b7 72\u2032\nPalm Beach, Florida\n\nPresented by Pat Kelly, HMY Yachts.\nPowered by the YachtPics Portal.");
ok("a broker's own caption has no Portal line", draftCaption(full, pat).indexOf("Portal") < 0);

const two = [{ id: "o", name: "Pat Kelly", isOwner: true }, { id: "c", name: "John Varga", isOwner: false }];
eq("admin chooses between owner and co-broker", creditChoices({ isAdmin: true }, two), two);
eq("nothing to choose with one", creditChoices({ isAdmin: true }, two.slice(0, 1)), []);
eq("nothing when the lookup failed", creditChoices({ isAdmin: true }, null), []);
eq("a broker never gets the picker", creditChoices({ isAdmin: false }, two), []);

eq("logo by background", ["#050b14", "#4f8fc4", "#f6f4ef", "#ffffff"].map(yachtpicsMark), ["white", "white", "dark", "dark"]);
eq("mean color", meanHex([0, 0, 0, 255, 255, 255, 255, 255]), "#808080");
const mg = markGround(wide, { x: 0, y: 0.5 });
ok("logo background is read from inside the shown crop", mg.sx > c0.sx && mg.sx + mg.sw < c0.sx + c0.sw && mg.sy > 0 && mg.sy + mg.sh < 1333, mg);

// Who the server credits (src/lib/reelCredit.ts), against a stand-in database.
const db: Record<string, Record<string, unknown>[]> = {
  listings: [{ id: "L", broker_id: "owner" }],
  listing_co_brokers: [{ listing_id: "L", broker_id: "co", created_at: "1" }],
  profiles: ["owner", "co", "stranger", "boss"].map((id) => ({ id, role: id === "boss" ? "admin" : "broker", first_name: id, last_name: "" })),
  broker_details: [], broker_assistants: [], brokerages: [],
};
const fake = { from(t: string) {
  let rows = (db[t] ?? []).slice();
  const q: Record<string, unknown> = {
    select: () => q, order: () => q, limit: () => q,
    eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
    in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.indexOf(r[k]) >= 0); return q; },
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    then: (f: (v: unknown) => unknown, r: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(f, r),
  };
  return q;
} } as unknown as Parameters<typeof Resolve>[0];

async function credits() {
// React's per-request cache() exists only inside Next's server; plain here.
const r = React as unknown as { cache?: unknown };
if (!r.cache) r.cache = (f: unknown) => f;
const { resolveReelCredit } = await import("../src/lib/reelCredit");
const who = async (user: string, asked?: string) => (await resolveReelCredit(fake, "L", user, asked))?.creditBrokerId ?? null;
eq("admin: owner unless they pick", await who("boss"), "owner");
eq("admin picks the co-broker", await who("boss", "co"), "co");
eq("admin can't credit someone not on the boat", await who("boss", "stranger"), "owner");
eq("owner asking for the co-broker still gets themselves", await who("owner", "co"), "owner");
eq("co-broker credits themselves", await who("co", "owner"), "co");
eq("a stranger gets nothing", await who("stranger", "owner"), null);
eq("only admins are sent the choices", [(await resolveReelCredit(fake, "L", "boss"))?.options?.length, (await resolveReelCredit(fake, "L", "owner"))?.options], [2, null]);
}

credits().then(() => {
console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
}, (e) => { console.error(e); process.exit(1); });
