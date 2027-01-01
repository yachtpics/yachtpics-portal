/**
 * Offline checks for opening YouTube publishing to brokers
 * (src/lib/publish/release.ts): the dates, the plan rule, who gets the panel,
 * the Help lines and the announcement. Every date is passed in, so this keeps
 * passing once the real ones are set. No network, no database, no Google.
 *
 *   npx tsx scripts/youtube_brokers_check.ts
 */
import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { join } from "path";
import {
  ANNOUNCEMENT_CAMPAIGNS, ANNOUNCEMENT_YOUTUBE_SUBJECT, YOUTUBE_ANNOUNCEMENT_CAMPAIGN, announcementYouTubeHtml,
} from "../src/lib/announcementEmail";
import { filmDownload } from "../src/lib/listingFilm/config";
import { SOCIAL_PUBLISHING_FOR_BROKERS } from "../src/lib/meta/config";
import { publishAccess } from "../src/lib/publish/access";
import { YOUTUBE_HELP_OPEN, YOUTUBE_HELP_PLAN, YOUTUBE_HELP_QUICK, YOUTUBE_HELP_STEPS, youtubeHelpSection } from "../src/lib/publish/helpText";
import {
  YOUTUBE_BROKERS_OPEN_AT, YOUTUBE_EARLY_ACCESS, YOUTUBE_HELP_ID, YOUTUBE_PLAN_LINE, YOUTUBE_TRIAL_COUNTS_FROM, YOUTUBE_TRIAL_DAYS,
  brokerPublishProblem, youtubeAnnounceWindow, youtubeBrokersOpen, youtubeNoticeLastDay, youtubePublishFor, youtubeScheduledLastDayLabel,
  youtubeTrialLastDayLabel, youtubeTrialOn, type YouTubeRules,
} from "../src/lib/publish/release";

let passed = 0;
let failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL  ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}
const ok = (name: string, cond: boolean) => eq(name, cond, true);

const CHARLIE = "07037def-8133-4370-9cd7-026b2871518a";
const BROKER = "11111111-1111-4111-8111-111111111111";
const rules = (openAt: string | null, countsFrom: string | null = null): YouTubeRules => ({ openAt, countsFrom, trialDays: 14, earlyAccess: [CHARLIE] });
const at = (iso: string) => new Date(iso);
const state = (iso: string, r: YouTubeRules, hasPlan = false, userId = BROKER) => {
  const s = youtubePublishFor({ now: at(iso), userId, hasPlan }, r);
  return [s.open, s.trial, s.locked, s.lastDay];
};
const CLOSED = [false, false, false, null];

// ── the constants ───────────────────────────────────────────────────────────
eq("14 days", YOUTUBE_TRIAL_DAYS, 14);
eq("early access is Charlie's test broker and nobody else", YOUTUBE_EARLY_ACCESS, [CHARLIE]);
[YOUTUBE_BROKERS_OPEN_AT, YOUTUBE_TRIAL_COUNTS_FROM].forEach((d, i) =>
  ok(`date ${i + 1} is null or a full timestamp with its zone`, d === null || (/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(d) && !isNaN(Date.parse(d)))));

// ── no date ─────────────────────────────────────────────────────────────────
const none = rules(null);
eq("no date: closed for a broker", state("2027-01-02T15:00:00Z", none), CLOSED);
eq("no date: closed for a subscriber too", state("2027-01-02T15:00:00Z", none, true), CLOSED);
eq("no date: closed for nobody in particular", youtubeBrokersOpen(at("2027-01-02T15:00:00Z"), undefined, none), false);
eq("no date: an official day alone opens nothing", state("2027-01-05T15:00:00Z", rules(null, "2027-01-04T14:00:00Z")), CLOSED);
eq("no date: early access is open, as if from today", state("2027-01-01T18:00:00Z", none, false, CHARLIE), [true, true, false, "January 14"]);
eq("no date: early access still on day 1 weeks later", state("2027-02-10T18:00:00Z", none, false, CHARLIE), [true, true, false, "February 23"]);
eq("no date: early access counts the Eastern day (11 PM ET, next day in UTC)", state("2027-01-02T04:00:00Z", none, false, CHARLIE), [true, true, false, "January 14"]);
eq("no date: no last day for the email", youtubeScheduledLastDayLabel(none), null);
["2027-01-02", "2027-01-02T09:00:00", "January 2, 2027", "2027-13-02T09:00:00Z"].forEach((bad) => {
  eq(`a date that isn't a full timestamp never opens it: ${bad}`, state("2027-01-10T15:00:00Z", rules(bad)), CLOSED);
  eq(`nor for early access: ${bad}`, state("2027-01-10T15:00:00Z", rules(bad), false, CHARLIE), CLOSED);
});

// ── opens Sat Jan 2, 2027, 9:00 AM ET, counted from that day ────────────────
const jan = rules("2027-01-02T14:00:00Z");
eq("Jan 2: closed at 8:59:59 AM", state("2027-01-02T13:59:59Z", jan), CLOSED);
eq("Jan 2: early access follows the date once it is set", state("2027-01-02T13:59:59Z", jan, false, CHARLIE), CLOSED);
eq("Jan 2: open at 9:00 AM, last day January 15", state("2027-01-02T14:00:00Z", jan), [true, true, false, "January 15"]);
eq("day 14, 11:59 PM ET: still open to everyone", state("2027-01-16T04:59:59Z", jan), [true, true, false, "January 15"]);
eq("day 15, 12:00 AM ET: over, locked without a plan", state("2027-01-16T05:00:00Z", jan), [true, false, true, null]);
eq("day 15: unlocked with a plan", state("2027-01-16T05:00:00Z", jan, true), [true, false, false, null]);
eq("day 15: early access is locked like anyone", state("2027-01-16T05:00:00Z", jan, false, CHARLIE), [true, false, true, null]);
eq("the email's last day is known before it opens", youtubeScheduledLastDayLabel(jan), "January 15");

// ── the plan: opens Jan 2 quietly, counted from Mon Jan 4 ───────────────────
const plan = rules("2027-01-02T14:00:00Z", "2027-01-04T14:00:00Z");
eq("plan: closed before Jan 2, 9:00 AM ET", state("2027-01-02T13:59:59Z", plan), CLOSED);
eq("plan: on from Jan 2, 9:00 AM ET, last day January 17", state("2027-01-02T14:00:00Z", plan), [true, true, false, "January 17"]);
eq("plan: on through the quiet Sunday", state("2027-01-03T17:00:00Z", plan), [true, true, false, "January 17"]);
eq("plan: on Sun Jan 17, 11:59 PM ET", state("2027-01-18T04:59:59Z", plan), [true, true, false, "January 17"]);
eq("plan: over Mon Jan 18, 12:00 AM ET", state("2027-01-18T05:00:00Z", plan), [true, false, true, null]);
eq("plan: a subscriber carries on", state("2027-01-18T05:00:00Z", plan, true), [true, false, false, null]);
eq("plan: label functions agree", [youtubeTrialLastDayLabel(at("2027-01-02T14:00:00Z"), BROKER, plan), youtubeScheduledLastDayLabel(plan)], ["January 17", "January 17"]);
eq("an official day before the opening counts from the opening", youtubeScheduledLastDayLabel(rules("2027-01-02T14:00:00Z", "2026-12-20T14:00:00Z")), "January 15");
eq("announcement window: the official morning to the end of the last day", youtubeAnnounceWindow(plan), { after: "2027-01-04T05:00:00.000Z", before: "2027-01-18T05:00:00.000Z" });
eq("announcement window: never before it opens", youtubeAnnounceWindow(jan), { after: "2027-01-02T14:00:00.000Z", before: "2027-01-16T05:00:00.000Z" });
eq("announcement window: none without a date", youtubeAnnounceWindow(none), null);

// ── across the clock changes ────────────────────────────────────────────────
const mar = rules("2027-03-08T14:00:00Z"); // clocks go forward Sun Mar 14
eq("March: last day March 21", youtubeScheduledLastDayLabel(mar), "March 21");
eq("March: 11:59 PM EDT on day 14", youtubeTrialOn(at("2027-03-22T03:59:59Z"), BROKER, mar), true);
eq("March: 12:00 AM EDT on day 15", youtubeTrialOn(at("2027-03-22T04:00:00Z"), BROKER, mar), false);
eq("March: the window ends at midnight EDT", youtubeAnnounceWindow(mar)?.before, "2027-03-22T04:00:00.000Z");
const nov = rules("2027-11-01T13:00:00Z"); // clocks go back Sun Nov 7
eq("November: 11:59 PM EST on day 14, then over", [youtubeTrialOn(at("2027-11-15T04:59:59Z"), BROKER, nov), youtubeTrialOn(at("2027-11-15T05:00:00Z"), BROKER, nov)], [true, false]);

// ── the server's plan rule ──────────────────────────────────────────────────
const during = youtubePublishFor({ now: at("2027-01-05T15:00:00Z"), userId: BROKER, hasPlan: false }, plan);
const after = youtubePublishFor({ now: at("2027-02-05T15:00:00Z"), userId: BROKER, hasPlan: false }, plan);
const paid = youtubePublishFor({ now: at("2027-02-05T15:00:00Z"), userId: BROKER, hasPlan: true }, plan);
const before = youtubePublishFor({ now: at("2027-01-01T15:00:00Z"), userId: BROKER, hasPlan: true }, plan);
const SOURCES = [{ kind: "listing_video" as const, wide: false }, { kind: "listing_reel" as const, wide: true }];
SOURCES.forEach((s) => {
  const ask = (rule: typeof during, everything = false) => brokerPublishProblem({ ...s, rule, everything });
  eq(`${s.kind}: every broker during the open days`, ask(during), null);
  eq(`${s.kind}: needs a plan after them`, ask(after), { status: 402, error: "Publishing to YouTube is included with every Portal plan." });
  eq(`${s.kind}: a boat with a plan after them`, ask(paid), null);
  eq(`${s.kind}: refused before it opens`, ask(before)?.status, 403);
  eq(`${s.kind}: PUBLISH_FOR_BROKERS doesn't lift the plan rule`, ask(after, true)?.status, 402);
});
[{ kind: "reel_service_job" as const, wide: false }, { kind: "listing_reel" as const, wide: false }].forEach((s) =>
  [during, after, paid, before].forEach((rule, i) => eq(`reels stay closed: ${s.kind} ${i}`, brokerPublishProblem({ ...s, rule, everything: false })?.status, 403)));

// ── who gets the panel ──────────────────────────────────────────────────────
const who = (over: Partial<Parameters<typeof publishAccess>[0]>) => {
  const a = publishAccess({ isAdmin: false, isBroker: true, demo: false, review: null, socialAllowed: false, ...over });
  return [a.panel, a.types.youtube, a.types.facebook, a.types.instagram];
};
ok("Facebook and Instagram are closed to brokers", !SOCIAL_PUBLISHING_FOR_BROKERS);
eq("broker, closed", who({}), [false, false, false, false]);
eq("broker, open: YouTube only", who({ youtubeOpen: true }), [true, true, false, false]);
([
  ["admin", { isAdmin: true, isBroker: false, socialAllowed: true }, [true, true, true, true]],
  ["assistant", { isBroker: false }, [false, false, false, false]],
  ["read-only demo and filming account", { demo: true }, [false, false, false, false]],
  ["Meta review", { demo: true, review: "meta", socialAllowed: true }, [true, false, true, true]],
  ["Google review", { demo: true, review: "google" }, [true, true, false, false]],
] as [string, Partial<Parameters<typeof publishAccess>[0]>, boolean[]][]).forEach(([name, a, want]) =>
  [false, true].forEach((youtubeOpen) => eq(`${name}: the same, open ${youtubeOpen}`, who({ ...a, youtubeOpen }), want)));

// ── the notice on My Listings ───────────────────────────────────────────────
const notice = (role: string | null, demo = false, iso = "2027-01-05T15:00:00Z", r = plan) => youtubeNoticeLastDay({ role, demo, userId: BROKER }, at(iso), r);
eq("notice: brokers only", [notice("broker"), notice("assistant"), notice("admin"), notice("client"), notice(null), notice("broker", true)], ["January 17", null, null, null, null, null]);
eq("notice: gone when the open days end, and before they start", [notice("broker", false, "2027-01-18T05:00:00Z"), notice("broker", false, "2027-01-01T15:00:00Z"), notice("broker", false, undefined, none)], [null, null, null]);

// ── wiring, read from the source ────────────────────────────────────────────
const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
const route = read("src/app/api/publish/route.ts");
ok("POST /api/publish refuses before it publishes", route.indexOf("await publishRefusal(") > 0 && route.indexOf("await publishRefusal(") < route.indexOf("await publish(req"));
const maker = read("src/components/listing-film/ListingFilmMaker.tsx");
ok("a film is clean only while the server says the open days are on", /const clean = locked && viewer\.youtube\?\.trial === true;/.test(maker) && /previewMark: locked && !clean/.test(maker));
eq("download stays locked without a plan, whatever YouTube says", filmDownload({ isAdmin: false, previewOnly: false, hasPlan: false }), "locked");
ok("the house-channel line is for admins", /viewer\.isAdmin[^\n]*FILM_HOUSE_CHANNEL_NOTE/.test(maker));
ok("Share from my phone is never offered to a broker in the dialog", /shareFile && canShare && !t\.broker/.test(read("src/components/PublishDialog.tsx")));
ok("only a known non-demo broker gets an upload link for a film", /who\.demo !== false/.test(read("src/lib/videoUploadTarget.ts")));

// ── Help and the guide ──────────────────────────────────────────────────────
const open = youtubeHelpSection("January 17"), later = youtubeHelpSection(null);
ok("Help: the gate sentence", open.steps.join(" ").indexOf("Open to every broker through January 17. After that, it's included with every Portal plan.") >= 0);
ok("Help: no date left once the days have ended", later.steps.join(" ").indexOf("Open to every broker") < 0 && later.steps.indexOf(YOUTUBE_PLAN_LINE) >= 0);
ok("Help: no token left", (open.steps.join(" ") + later.steps.join(" ")).indexOf("{") < 0);
eq("Help: the notice's anchor", open.id, YOUTUBE_HELP_ID);
ok("Help: its number is free", read("src/app/dashboard/help/page.tsx").split(`num: "${open.num}"`).length === 2); // only Your Reels, which moves to 21
const words = YOUTUBE_HELP_STEPS.concat(YOUTUBE_HELP_OPEN, YOUTUBE_HELP_PLAN, YOUTUBE_HELP_QUICK).map((r) => r.join(" ")).join(" ")
  + ["src/components/PublishToYouTube.tsx", "src/app/dashboard/_components/YouTubeNotice.tsx"].map(read).join(" ");
ok("nothing a broker reads names Facebook or Instagram, a price, or says partnered", !/facebook|instagram|\$\d|partnered/i.test(words));
// The guide works out the same last day in Python.
const py = (o: string, c: string) => execFileSync("python3", ["-c",
  `import sys; sys.path.insert(0, ${JSON.stringify(__dirname)}); import build_user_guide as b
print(b.youtube_last_day('export const YOUTUBE_BROKERS_OPEN_AT: string | null = ${o};\\nexport const YOUTUBE_TRIAL_COUNTS_FROM: string | null = ${c};\\nexport const YOUTUBE_TRIAL_DAYS = 14;'))`],
  { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }).trim();
eq("guide: the same last days", [py("null", "null"), py('"2027-01-02T14:00:00Z"', "null"), py('"2027-01-02T14:00:00Z"', '"2027-01-04T14:00:00Z"')], ["None", "January 15", "January 17"]);

// ── the announcement ────────────────────────────────────────────────────────
const mail = (lastDay: string | null) => announcementYouTubeHtml({ firstName: "Marcus", lastDay });
ok("email: on /admin/announce", ANNOUNCEMENT_CAMPAIGNS.indexOf(YOUTUBE_ANNOUNCEMENT_CAMPAIGN) >= 0);
eq("email: subject", ANNOUNCEMENT_YOUTUBE_SUBJECT, "Publish to YouTube, straight from the Portal");
ok("email: names the last day", mail("January 17").indexOf("Every broker on the Portal has it through January 17. Subscribers keep it.") >= 0);
ok("email: without a date", mail(null).indexOf("has it for the first 14 days. Subscribers keep it.") >= 0);
ok("email: no price, no Facebook or Instagram", !/\$\d|facebook|instagram|partnered/i.test(mail("January 17")));
ok("email: with no date set, the schedule can't send it", YOUTUBE_BROKERS_OPEN_AT !== null || Date.parse(YOUTUBE_ANNOUNCEMENT_CAMPAIGN.sendAfter) > Date.parse("2090-01-01T00:00:00Z"));

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
