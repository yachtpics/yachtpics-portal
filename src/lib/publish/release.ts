/**
 * When publishing to YouTube opens to brokers (Jan 1, 2027). Pure and safe to
 * import anywhere: no secrets, no I/O, `now` is always passed or defaulted.
 *
 *   before YOUTUBE_BROKERS_OPEN_AT   admins only, as before
 *   from then, through the last of
 *   the YOUTUBE_TRIAL_DAYS days      every broker
 *   after that                       boats with a plan
 *
 * It can open quietly and be announced later: the days are then counted from
 * the official day (YOUTUBE_TRIAL_COUNTS_FROM), and the quiet days are free too.
 *
 * Covers a listing's videos and a listing film made from her photos, sent to
 * the broker's own (or office) YouTube channel. Reels and Facebook / Instagram
 * are not part of it (./config.ts, src/lib/meta/config.ts).
 *
 * TO OPEN IT: set the two dates below, then rebuild the PDF guide
 * (python3 scripts/build_user_guide.py). Everything else follows: the button,
 * the notice on My Listings, the Help section and the announcement's date.
 *
 * In a client component don't call these during render (the server and the
 * browser can sit on opposite sides of the instant): pages pass the answer down.
 */

/**
 * The moment it opens: a full timestamp WITH its zone, such as
 * "2027-01-02T14:00:00Z" (9:00 AM Eastern). null = not open. A value without a
 * zone, or one that isn't a date, counts as not open.
 */
export const YOUTUBE_BROKERS_OPEN_AT: string | null = "2027-01-02T14:00:00Z";

/**
 * The official day, day 1 of the days open to every broker (same format; only
 * its Eastern day matters). null, or earlier than the opening = the opening day.
 * It never opens anything by itself.
 */
export const YOUTUBE_TRIAL_COUNTS_FROM: string | null = "2027-01-04T14:00:00Z";

/** Eastern calendar days open to every broker, the official day being day 1. */
export const YOUTUBE_TRIAL_DAYS = 14;

/**
 * Sign-ins that have it before anyone else: Charlie's own test broker. While
 * the opening date is null it behaves as if it had opened at the start of today
 * (Eastern), so the open window can be tried. Once a date is set they follow it.
 */
export const YOUTUBE_EARLY_ACCESS: string[] = ["07037def-8133-4370-9cd7-026b2871518a"];

/** The constants above, as one value, so the check script can pass its own. */
export type YouTubeRules = { openAt: string | null; countsFrom: string | null; trialDays: number; earlyAccess: string[] };
export const YOUTUBE_RULES: YouTubeRules = {
  openAt: YOUTUBE_BROKERS_OPEN_AT, countsFrom: YOUTUBE_TRIAL_COUNTS_FROM, trialDays: YOUTUBE_TRIAL_DAYS, earlyAccess: YOUTUBE_EARLY_ACCESS,
};

/** The refusal, word for word, wherever the plan is what's missing. */
export const YOUTUBE_PLAN_LINE = "Publishing to YouTube is included with every Portal plan.";
/** The Help section's anchor on /dashboard/help. */
export const YOUTUBE_HELP_ID = "publish-to-youtube";
export const YOUTUBE_CONNECT_HREF = "/dashboard/profile#social-accounts";

/** "2027-01-02": the Eastern calendar day of an instant (as src/lib/layoutV2 counts days). */
function easternDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** A calendar day plus n days. Calendar arithmetic, so a clock change can't shift it. */
function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function instant(at: string | null): number | null {
  if (!at || !/T.*(Z|[+-]\d\d:\d\d)$/.test(at)) return null;
  const t = Date.parse(at);
  return isNaN(t) ? null : t;
}

/** Day 1, once an opening date is set: the official day, never before the opening. null without a date. */
export function youtubeOfficialDay(rules: YouTubeRules = YOUTUBE_RULES): string | null {
  const open = instant(rules.openAt);
  if (open === null) return null;
  const from = instant(rules.countsFrom);
  return easternDay(new Date(from === null ? open : Math.max(open, from)));
}

/** Day 1 for this person, or null while it hasn't opened for them. */
function dayOne(now: Date, userId: string | null | undefined, rules: YouTubeRules): string | null {
  const open = instant(rules.openAt);
  if (open !== null) return now.getTime() >= open ? youtubeOfficialDay(rules) : null;
  return rules.openAt === null && !!userId && rules.earlyAccess.indexOf(userId) >= 0 ? easternDay(now) : null;
}

/** "January 15" */
function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

/** Is publishing to YouTube open to brokers (to this one)? */
export function youtubeBrokersOpen(now: Date = new Date(), userId?: string | null, rules: YouTubeRules = YOUTUBE_RULES): boolean {
  return dayOne(now, userId, rules) !== null;
}

/** Are we inside the days it is open to every broker, plan or not? */
export function youtubeTrialOn(now: Date = new Date(), userId?: string | null, rules: YouTubeRules = YOUTUBE_RULES): boolean {
  const first = dayOne(now, userId, rules);
  return first !== null && easternDay(now) < addDays(first, rules.trialDays);
}

/** The last of those days, "January 15". null while it isn't open for this person. */
export function youtubeTrialLastDayLabel(now: Date = new Date(), userId?: string | null, rules: YouTubeRules = YOUTUBE_RULES): string | null {
  const first = dayOne(now, userId, rules);
  return first === null ? null : dayLabel(addDays(first, rules.trialDays - 1));
}

/** The same day for anyone, known as soon as the date is set (the email, the guide). null while it is null. */
export function youtubeScheduledLastDayLabel(rules: YouTubeRules = YOUTUBE_RULES): string | null {
  const first = youtubeOfficialDay(rules);
  return first === null ? null : dayLabel(addDays(first, rules.trialDays - 1));
}

/** Midnight Eastern at the start of a calendar day, as an instant. */
function easternMidnight(day: string): number {
  // 4 or 5 hours behind UTC; the later candidate only when the earlier is still the day before.
  const t = Date.parse(`${day}T04:00:00Z`);
  return easternDay(new Date(t)) === day ? t : t + 3_600_000;
}

/** When the announcement may go out: the official day (not before the opening) until the last open day ends. null without a date. */
export function youtubeAnnounceWindow(rules: YouTubeRules = YOUTUBE_RULES): { after: string; before: string } | null {
  const open = instant(rules.openAt);
  const first = youtubeOfficialDay(rules);
  if (open === null || first === null) return null;
  return {
    after: new Date(Math.max(open, easternMidnight(first))).toISOString(),
    before: new Date(easternMidnight(addDays(first, rules.trialDays))).toISOString(),
  };
}

export type YouTubePublish = {
  open: boolean;
  /** Open to every broker right now. */
  trial: boolean;
  /** Open, but only for boats with a plan, and this one has none. */
  locked: boolean;
  /** "January 15" while `trial`; null otherwise. */
  lastDay: string | null;
};

/** The one decision. `hasPlan` is hasAccess() of THIS boat, read on the server. */
export function youtubePublishFor(a: { now?: Date; userId?: string | null; hasPlan: boolean }, rules: YouTubeRules = YOUTUBE_RULES): YouTubePublish {
  const now = a.now ?? new Date();
  const open = youtubeBrokersOpen(now, a.userId, rules);
  const trial = open && youtubeTrialOn(now, a.userId, rules);
  return { open, trial, locked: open && !trial && !a.hasPlan, lastDay: trial ? youtubeTrialLastDayLabel(now, a.userId, rules) : null };
}

/** What a page tells its browser half about a broker and one boat. */
export type BrokerYouTube = YouTubePublish & {
  hasPlan: boolean;
  /** A channel of theirs or their office's is connected. */
  hasChannel: boolean;
};

/**
 * Why a BROKER may not send this to YouTube, or null (POST /api/publish and
 * the film's upload both ask). `wide`: a 16:9 listing render, the listing film.
 * `everything`: PUBLISH_FOR_BROKERS, which lets reels through too.
 */
export function brokerPublishProblem(a: {
  kind: "listing_video" | "reel_service_job" | "listing_reel"; wide: boolean; rule: YouTubePublish; everything: boolean;
}): { status: 402 | 403; error: string } | null {
  if (!a.everything) {
    if (!a.rule.open) return { status: 403, error: "Publishing from the Portal isn't open yet." };
    if (a.kind === "reel_service_job" || (a.kind === "listing_reel" && !a.wide)) return { status: 403, error: "That can't be published from here." };
  }
  return a.rule.locked ? { status: 402, error: YOUTUBE_PLAN_LINE } : null;
}

/** My Listings' notice: the last day to name in it, or null for no notice. Brokers only, never a demo or review sign-in. */
export function youtubeNoticeLastDay(who: { role: string | null | undefined; demo: boolean; userId: string }, now: Date = new Date(), rules: YouTubeRules = YOUTUBE_RULES): string | null {
  if (who.role !== "broker" || who.demo || !youtubeTrialOn(now, who.userId, rules)) return null;
  return youtubeTrialLastDayLabel(now, who.userId, rules);
}
