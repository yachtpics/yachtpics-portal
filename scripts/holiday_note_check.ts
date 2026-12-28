/**
 * Offline checks for the holiday notes (holidayNoteHtml / HolidayNote in
 * src/lib/announcementEmail.ts, Dec 22 2026). No network, no database, sends
 * nothing.
 *
 *   npx tsx scripts/holiday_note_check.ts
 */
import { createHash } from "crypto";
import {
  ANNOUNCEMENT_CAMPAIGNS, CHRISTMAS_2026_ANNOUNCEMENT_CAMPAIGN, CHRISTMAS_2026_NOTE,
  THANKSGIVING_ANNOUNCEMENT_CAMPAIGN, announcementApproveKey, announcementThanksgivingHtml,
  getAnnouncementCampaign, holidayNoteHtml,
} from "../src/lib/announcementEmail";

let failures = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got:  ${JSON.stringify(got)}\n     want: ${JSON.stringify(want)}`}`);
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const has = (html: string, text: string) => html.indexOf(text) >= 0;

// ── Thanksgiving: hashes of its output at fac7d16, before holiday notes existed ──
check("Thanksgiving unchanged (with unsubscribe footer)",
  sha(announcementThanksgivingHtml({ firstName: "Tom", unsubToken: "sample-token" })),
  "aafadf4ab737ae02a2a305d10330ab0cb0373e0cb33c2bc995ee515e7bb85d75");
check("Thanksgiving unchanged (no token)",
  sha(announcementThanksgivingHtml({ firstName: "Tom" })),
  "e353966e96e15cb3ab51d0b4f6508b32d7d60923306a3b3b3fd435e0763caa5d");

// ── wiring ──
const c = CHRISTMAS_2026_ANNOUNCEMENT_CAMPAIGN;
check("type", c.type, "announcement_christmas_2026");
check("approval key", announcementApproveKey(c), "announcement_christmas_2026_approved");
check("newest first on the page: the layout note, then Christmas, then New Year", ANNOUNCEMENT_CAMPAIGNS.slice(0, 3).map((x) => x.type),
  ["announcement_new_layout_2026_12", c.type, "announcement_new_year_2027"]);
check("found by type (test / approve / send now)", getAnnouncementCampaign(c.type) === c, true);
check("types are unique", new Set(ANNOUNCEMENT_CAMPAIGNS.map((x) => x.type)).size, ANNOUNCEMENT_CAMPAIGNS.length);
check("same audience as Thanksgiving",
  [c.audience, c.excludeSentTypes],
  [THANKSGIVING_ANNOUNCEMENT_CAMPAIGN.audience, THANKSGIVING_ANNOUNCEMENT_CAMPAIGN.excludeSentTypes]);

// ── window ──
const opens = Date.parse(c.sendAfter);
const closes = Date.parse(c.sendBefore);
const et = (ms: number) => new Date(ms).toLocaleString("en-US", {
  weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
});
check("window parses", [isNaN(opens), isNaN(closes)], [false, false]);
check("window is in order", opens < closes, true);
const runs: string[] = [];
for (let t = Date.parse("2026-12-20T13:00:00Z"); t < Date.parse("2027-01-05T00:00:00Z"); t += 86_400_000) {
  if (t >= opens && t <= closes) runs.push(et(t));
}
check("daily runs (13:00 UTC) inside the window", runs, ["Thursday, December 24 at 8:00 AM", "Friday, December 25 at 8:00 AM"]);

// ── rendered email ──
const html = c.html({ firstName: "Tom", unsubToken: "sample-token" });
check("first name replaced", [has(html, ">Hi Tom,</p>"), has(html, "{firstName}")], [true, false]);
check("both brands in the subject and the email",
  ["YachtPics", "YachtPics Portal"].map((b) => has(c.subject, b) && has(html, b)), [true, true]);
check("no price", has(html, "$"), false);
check("no button (only the unsubscribe link)", (html.match(/<a /g) ?? []).length, 1);
check("unsubscribe footer with a token", has(html, "/unsubscribe?token=sample-token"), true);
check("no unsubscribe footer without one", has(c.html({ firstName: "Tom" }), "unsubscribe"), false);
check("preheader", has(html, CHRISTMAS_2026_NOTE.preheader ?? "missing"), true);
check("images", (html.match(/src="[^"]+"/g) ?? []), [
  'src="https://portal.yachtpics.com/email/christmas-2026-banner.jpg"',
  'src="https://portal.yachtpics.com/email/christmas-2026-sprig.png"',
]);

// ── odd names ──
const odd = c.html({ firstName: "O'Brien <b>" });
check("odd name is escaped", [has(odd, "Hi O&#39;Brien &lt;b&gt;,"), has(odd, "<b>")], [true, false]);
check("replacement patterns in a name stay literal", has(c.html({ firstName: "A$&B" }), "Hi A$&amp;B,"), true);
check("divider and preheader are optional",
  (holidayNoteHtml({ note: { ...CHRISTMAS_2026_NOTE, divider: undefined, preheader: undefined }, firstName: "Tom" }).match(/<img |display:none/g) ?? []).length, 1);

console.log(failures ? `\n${failures} FAILED` : "\nAll holiday note checks passed.");
process.exit(failures ? 1 : 0);
