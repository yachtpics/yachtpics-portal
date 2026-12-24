/**
 * Offline checks for the new sign-up notice (src/lib/signupNotice.ts,
 * Dec 22 2026). No network, no database, sends nothing.
 *
 *   npx tsx scripts/signup_notice_check.ts
 */
import { SELF_SIGNUP_WELCOME_SUBJECT, selfSignupWelcomeHtml } from "../src/lib/signupWelcome";
import {
  SIGNUP_BROKERAGE_MAX, SIGNUP_NAME_MAX, cleanSignupText, easternDateTime, howTheyFoundYou, isSelfSignup,
  signupNoticeHtml, signupNoticeSubject, typedSignupDetails, type PriorSend, type SignupAuthUser,
} from "../src/lib/signupNotice";

let failures = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got:  ${JSON.stringify(got)}\n     want: ${JSON.stringify(want)}`}`);
}
const has = (html: string, text: string) => html.indexOf(text) >= 0;

// ── cleaning ──
check("blank", cleanSignupText("", SIGNUP_NAME_MAX), "");
check("only whitespace", cleanSignupText(" \t\n ", SIGNUP_NAME_MAX), "");
check("not a string", [cleanSignupText(undefined, 80), cleanSignupText(null, 80), cleanSignupText({ a: 1 }, 80)], ["", "", ""]);
check("whitespace collapsed", cleanSignupText("  Mary \n  Ann ", SIGNUP_NAME_MAX), "Mary Ann");
check("200 characters capped", cleanSignupText(new Array(201).join("a"), SIGNUP_NAME_MAX).length, 80);
check("brokerage capped", typedSignupDetails({ user_metadata: { brokerage_name: new Array(201).join("b") } }).brokerage.length, SIGNUP_BROKERAGE_MAX);
check("no metadata", typedSignupDetails(null), { firstName: "", lastName: "", brokerage: "" });

// ── subject ──
const p = { firstName: "Pat", lastName: "Sample", brokerage: "Sample Yachts", email: "pat@example.com" };
check("subject, everything", signupNoticeSubject(p), "New Portal sign-up: Pat Sample, Sample Yachts");
check("subject, no last name", signupNoticeSubject({ ...p, lastName: "" }), "New Portal sign-up: Pat, Sample Yachts");
check("subject, no brokerage", signupNoticeSubject({ ...p, brokerage: "" }), "New Portal sign-up: Pat Sample");
check("subject, no name", signupNoticeSubject({ ...p, firstName: "", lastName: "" }), "New Portal sign-up: pat@example.com, Sample Yachts");
check("subject, only the email", signupNoticeSubject({ ...p, firstName: "", lastName: "", brokerage: "" }), "New Portal sign-up: pat@example.com");

// ── how they found you ──
const send = (day: number, over: Partial<PriorSend> = {}): PriorSend => ({
  senderName: "Alex Broker", vesselName: `Boat ${day}`, sentAt: `2026-12-${day}T17:00:00Z`, openCount: 2, includedSlideshow: true, ...over,
});
check("0 sends", howTheyFoundYou([]), ["No slideshow was sent to this address before they signed up."]);
check("1 send", howTheyFoundYou([send(10)]), ["Alex Broker sent them the slideshow for Boat 10 on Dec 10, 2026; opened 2 times"]);
check("opened once / never", [howTheyFoundYou([send(10, { openCount: 1 })])[0].slice(-13), howTheyFoundYou([send(10, { openCount: null })])[0].slice(-14)],
  ["opened 1 time", "opened 0 times"]);
check("4 sends: the latest three, newest first", howTheyFoundYou([send(11), send(14), send(12), send(13)]).map((l) => l.split(" on ")[1]),
  ["Dec 14, 2026; opened 2 times", "Dec 13, 2026; opened 2 times", "Dec 12, 2026; opened 2 times"]);
check("a send without a slideshow doesn't claim one", howTheyFoundYou([send(10, { includedSlideshow: false })]),
  ["Alex Broker emailed them about Boat 10 on Dec 10, 2026 (no slideshow in that email)"]);

// ── body ──
const base = { ...p, brokerId: "11111111-1111-4111-8111-111111111111", signedUpAt: "2026-12-22T22:28:00Z", trialEndsAt: "2027-01-05T22:28:00Z", sends: [] as PriorSend[] | null };
const html = signupNoticeHtml(base);
check("Eastern time", easternDateTime("2026-12-22T22:28:00Z"), "Dec 22, 2026 at 5:28 PM Eastern");
const order = ["Pat Sample", "Sample Yachts", "pat@example.com", "Signed up on their own at Dec 22, 2026 at 5:28 PM Eastern", "Free trial ends Jan 5, 2027",
  "No slideshow was sent", "If they reply to the welcome email", "/admin/brokers/11111111-1111-4111-8111-111111111111"].map((t) => html.indexOf(t));
check("body: everything present, in order", order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), true);
check("body: no trial line without a date", has(signupNoticeHtml({ ...base, trialEndsAt: null }), "trial"), false);
check("body: a failed lookup never says none", has(signupNoticeHtml({ ...base, sends: null }), "No slideshow was sent"), false);
const evil = signupNoticeHtml({ ...base, firstName: "<img src=x>", brokerage: "A & <b>B</b>", sends: [send(10, { senderName: "<i>S</i>", vesselName: "<u>V</u>" })] });
check("body: HTML is escaped", [has(evil, "<img"), has(evil, "<b>"), has(evil, "<i>"), has(evil, "<u>"), has(evil, "&lt;img src=x&gt;")], [false, false, false, false, true]);

// ── send it or not ──
const self: SignupAuthUser = {
  confirmation_sent_at: "2026-12-22T22:28:00Z", app_metadata: { provider: "email" },
  user_metadata: { role: "broker", first_name: "Pat", last_name: "Sample", brokerage_name: "Sample Yachts" },
};
const byAdmin: SignupAuthUser = { app_metadata: { provider: "email" }, user_metadata: {} };
const decide = (role: string, invitedBy: string | null, user: SignupAuthUser | null) => isSelfSignup({ role, invitedBy, user });
check("self sign-up", decide("broker", null, self), true);
check("self sign-up with no name typed", decide("broker", null, { ...self, user_metadata: {} }), true);
check("invited broker", decide("broker", "someone", { user_metadata: { role: "broker" } }), false);
check("sign-up already attributed to someone", decide("broker", "someone", self), false);
check("admin-created, Added by cleared", decide("broker", null, byAdmin), false);
check("office-created, Added by cleared", decide("broker", null, { user_metadata: { role: "broker" } }), false);
check("invited from the Supabase dashboard", decide("broker", null, { ...byAdmin, invited_at: "2026-12-01T00:00:00Z", confirmation_sent_at: "2026-12-01T00:00:00Z" }), false);
check("assistant / client / admin", [decide("assistant", null, self), decide("client", null, self), decide("admin", null, self)], [false, false, false]);
check("demo / filming / Meta review", [
  decide("broker", null, { ...self, app_metadata: { demo: true } }),
  decide("broker", null, { ...self, app_metadata: { demo: true, demo_rw: true } }),
  decide("broker", null, { ...self, app_metadata: { demo: true, meta_review: true } }),
], [false, false, false]);
check("auth user couldn't be read", decide("broker", null, null), false);

// The welcome email for a broker who signed up on their own (no boat yet).
{
  const html = selfSignupWelcomeHtml({ firstName: "Pete", trialDays: 14, benefits: "slideshows and reports" });
  check("self welcome: thanks them by name", html.includes("Welcome aboard, Pete, and thank you."), true);
  check("self welcome: tells them to upload their own photos", html.includes("Upload your photos") && html.includes("New Listing"), true);
  check("self welcome: both links go to New Listing", html.split("https://portal.yachtpics.com/dashboard/listings/new").length - 1, 2);
  check("self welcome: never says photos were delivered", /we delivered|are delivered|already in your portal/i.test(html), false);
  check("self welcome: trial length and benefits shown", html.includes("14-day trial") && html.includes("slideshows and reports"), true);
  check("self welcome: no price", /\$\d/.test(html), false);
  check("self welcome: no name on file", selfSignupWelcomeHtml({ firstName: "there", trialDays: 14, benefits: "x" }).includes("Welcome aboard, and thank you.</h1>"), true);
  check("self welcome: subject keeps the opening the owner notice quotes", SELF_SIGNUP_WELCOME_SUBJECT.indexOf("Welcome to YachtPics Portal"), 0);
}

console.log(failures ? `\n${failures} FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
