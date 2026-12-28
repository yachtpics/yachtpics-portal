/**
 * Offline checks for the new Portal layout's switch, menu and Help text
 * (src/lib/layoutV2/, src/app/dashboard/_components/navItems.ts, Dec 28 2026).
 * No network, no database.
 *
 *   npx tsx scripts/layout_v2_check.ts
 */
import { readFileSync } from "fs";
import { join } from "path";
import { groupNavItems, navItemsFor } from "../src/app/dashboard/_components/navItems";
import { gettingStartedFor } from "../src/lib/gettingStarted";
import {
  LAYOUT_SWITCH_BACK_DAYS, LAYOUT_V2_LIVE_ON, LISTING_LAYOUT_V2_FOR_BROKERS, MY_LISTINGS_V2_FOR_BROKERS,
  effectiveLayout, switchBackOpen, type LayoutRules,
} from "../src/lib/layoutV2/config";
import {
  BROKERAGE_HELP_EDITS, BROKERAGE_HELP_QUICK_EDITS, HELP_ADDED_STEPS, HELP_EDITS, HELP_QUICK_ADDED, HELP_QUICK_EDITS,
  editQuickRef, editSections,
} from "../src/lib/layoutV2/helpText";

let passed = 0;
let failures = 0;
function check(label: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failures++;
  console.log(`FAIL ${label}\n     got:  ${JSON.stringify(got)}\n     want: ${JSON.stringify(want)}`);
}

// ── who gets which layout ──
const LIVE = "2027-01-15";
const at = (iso: string) => new Date(iso);
const off: LayoutRules = { forBrokers: false, liveOn: null, now: at("2027-01-01T17:00:00Z") };
const inside: LayoutRules = { forBrokers: true, liveOn: LIVE, now: at("2027-02-01T17:00:00Z") };
const after: LayoutRules = { forBrokers: true, liveOn: LIVE, now: at("2027-06-01T17:00:00Z") };
const prefs: { name: string; pref: { usePrevious: boolean } | null }[] = [
  { name: "no preference", pref: null },
  { name: "chose new", pref: { usePrevious: false } },
  { name: "chose previous", pref: { usePrevious: true } },
];
const RULES = [{ name: "off", r: off }, { name: "inside", r: inside }, { name: "after", r: after }];
RULES.forEach(({ name, r }) => {
  prefs.forEach((p) => {
    check(`admin, ${name}, ${p.name}`, effectiveLayout({ isAdmin: true }, p.pref, false, r), "v2");
    check(`admin ?layout=current, ${name}, ${p.name}`, effectiveLayout({ isAdmin: true }, p.pref, true, r), "previous");
    // Brokers and assistants follow one rule; the address bar never matters for them.
    ["broker", "assistant"].forEach((role) => [false, true].forEach((wants) => {
      const want = name === "off" ? "previous" : name === "inside" && p.pref?.usePrevious ? "previous" : "v2";
      check(`${role}, ${name}, ${p.name}, ?layout=current ${wants}`, effectiveLayout({ isAdmin: role === "admin" }, p.pref, wants, r), want);
    }));
  });
});
check("days", LAYOUT_SWITCH_BACK_DAYS, 60);
check("not open while off", switchBackOpen(off), false);
check("not open while the flag is off, even with a date", switchBackOpen({ ...inside, forBrokers: false }), false);
check("no date: no switching back", switchBackOpen({ ...inside, liveOn: null }), false);
check("no date: previous is not honored", effectiveLayout({ isAdmin: false }, { usePrevious: true }, false, { ...inside, liveOn: null }), "v2");
check("open on the first day (Eastern)", switchBackOpen({ ...inside, now: at("2027-01-15T05:01:00Z") }), true);
// Jan 15 is day 1, so day 60 is Mar 15; it closes at midnight Eastern.
check("open late on day 60", switchBackOpen({ ...inside, now: at("2027-03-16T03:59:00Z") }), true);
check("closed on day 61", switchBackOpen({ ...inside, now: at("2027-03-16T04:01:00Z") }), false);

// ── the constants agree with each other ──
check("both flags flip together", LISTING_LAYOUT_V2_FOR_BROKERS, MY_LISTINGS_V2_FOR_BROKERS);
check("LAYOUT_V2_LIVE_ON is set exactly when the flags are on", LAYOUT_V2_LIVE_ON !== null, MY_LISTINGS_V2_FOR_BROKERS as boolean);
check("LAYOUT_V2_LIVE_ON is a date", LAYOUT_V2_LIVE_ON === null || /^\d{4}-\d\d-\d\d$/.test(LAYOUT_V2_LIVE_ON), true);

// ── the menu ──
const PLAIN: Record<string, string[]> = {
  broker: ["Dashboard", "My Listings", "Website", "Recently Photographed", "Team", "Billing", "My Profile", "News", "Tips", "Help"],
  assistant: ["Listings", "Website", "Recently Photographed", "My Brokers", "My Profile", "News", "Tips", "Help"],
};
["broker", "assistant"].forEach((role) => {
  check(`${role}: plain menu`, navItemsFor({ role }).map((i) => i.label), PLAIN[role]);
  [false, true].forEach((isBrokerageAdmin) => [false, true].forEach((showReels) => [false, true].forEach((hideShowcase) => {
    const name = `${role}, office admin ${isBrokerageAdmin}, reels ${showReels}, demo ${hideShowcase}`;
    const items = navItemsFor({ role, isBrokerageAdmin, showReels, hideShowcase });
    const groups = groupNavItems(items);
    const grouped = groups.reduce((all: string[], g) => all.concat(g.items.map((i) => i.href)), []);
    check(`${name}: each item once, except the dashboard`, grouped.slice().sort(), items.map((i) => i.href).filter((h) => h !== "/dashboard").sort());
    check(`${name}: headings`, groups.map((g) => g.title), ["Your boats", "Your office", "You"]);
    check(`${name}: listings first`, grouped[0], "/dashboard/listings");
    check(`${name}: Brokerage only for an office admin`, grouped.indexOf("/dashboard/brokerage") >= 0, isBrokerageAdmin);
  })));
});
check("broker groups", groupNavItems(navItemsFor({ role: "broker", isBrokerageAdmin: true, showReels: true })).map((g) => g.items.map((i) => i.label)), [
  ["My Listings", "Your Reels", "Website", "Recently Photographed"], ["Brokerage", "Team", "Billing"], ["My Profile", "News", "Tips", "Help"],
]);
check("assistant groups", groupNavItems(navItemsFor({ role: "assistant" })).map((g) => g.items.map((i) => i.label)), [
  ["Listings", "Website", "Recently Photographed"], ["My Brokers"], ["My Profile", "News", "Tips", "Help"],
]);

// ── set-up steps and the mid-trial card ──
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000 - 60_000).toISOString();
const boat = { id: "a", vessel_name: "Reel Joy" };
const base = { listings: [boat], logoUrl: null, subscription: { status: "trialing", trial_ends_at: inDays(9) }, planCovered: false };
check("mid-trial with a boat", gettingStartedFor(base), { setUpSteps: null, trial: { daysLeft: 9, listing: boat } });
check("5 days left: no card", gettingStartedFor({ ...base, subscription: { status: "trialing", trial_ends_at: inDays(5) } }).trial, null);
check("6 days left: card", gettingStartedFor({ ...base, subscription: { status: "trialing", trial_ends_at: inDays(6) } }).trial?.daysLeft, 6);
check("covered by a plan: no card", gettingStartedFor({ ...base, planCovered: true }).trial, null);
check("paid: no card", gettingStartedFor({ ...base, subscription: { status: "active", trial_ends_at: inDays(9) } }).trial, null);
check("new account: 3 steps", gettingStartedFor({ ...base, listings: [] }).setUpSteps, 3);
check("new account with a plan: 2 steps", gettingStartedFor({ ...base, listings: [], planCovered: true }).setUpSteps, 2);
check("logo uploaded: no steps", gettingStartedFor({ ...base, listings: [], logoUrl: "x" }).setUpSteps, null);

// ── the Help text: every change still finds its place, exactly once ──
type Section = { num: string; steps: string[] };
function arrayIn(file: string, name: string): unknown[] {
  const m = readFileSync(join(__dirname, "..", file), "utf8").match(new RegExp(`const ${name} = (\\[\\n[\\s\\S]*?\\n\\]);`));
  if (!m) throw new Error(`${name} not found in ${file}`);
  return new Function(`return ${m[1]}`)() as unknown[];
}
function checkHelp(file: string, edits: string[][], quick: string[][], added: string[][] = [], quickAdded: string[][] = []) {
  const sections = arrayIn(file, "sections") as Section[];
  const rows = arrayIn(file, "quickRef") as string[][];
  const before = JSON.stringify([sections, rows]);
  edits.forEach(([num, from]) => {
    const steps = sections.filter((s) => s.num === num).reduce((all: string[], s) => all.concat(s.steps), []);
    check(`${file} ${num}: "${from.slice(0, 60)}"`, steps.reduce((n, s) => n + s.split(from).length - 1, 0), 1);
  });
  quick.forEach(([task]) => check(`${file} quick reference: "${task}"`, rows.filter((r) => r[0] === task).length, 1));
  added.forEach(([num]) => check(`${file}: section ${num} exists`, sections.filter((s) => s.num === num).length, 1));
  const now = JSON.stringify([editSections(sections, edits, added), editQuickRef(rows, quick, quickAdded)]);
  edits.concat(added.map((a) => [a[0], "", a[1]])).forEach((e) => check(`${file}: new words are in: "${e[2].slice(0, 60)}"`, now.indexOf(JSON.stringify(e[2]).slice(1, -1)) >= 0, true));
  ["Download All", "Client Slideshow", "Sent History", "Ready for this boat", "Upload MP4", "From files / zip"].forEach((old) =>
    check(`${file}: no "${old}" left`, now.indexOf(old), -1));
  check(`${file}: today's text untouched`, JSON.stringify([sections, rows]), before);
}
checkHelp("src/app/dashboard/help/page.tsx", HELP_EDITS, HELP_QUICK_EDITS, HELP_ADDED_STEPS, HELP_QUICK_ADDED);
checkHelp("src/app/dashboard/brokerage/help/page.tsx", BROKERAGE_HELP_EDITS, BROKERAGE_HELP_QUICK_EDITS);
check("Help says the right number of days", HELP_ADDED_STEPS.some((a) => a[1].indexOf(`for ${LAYOUT_SWITCH_BACK_DAYS} days`) >= 0), true);

console.log(`${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
