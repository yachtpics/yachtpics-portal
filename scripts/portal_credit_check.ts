/**
 * Offline checks for the two credits (Dec 24, 2026). No network, no database.
 *   - the Portal credit ("Powered by the YachtPics Portal"): one spelling in
 *     src, once in every email that carries it, none where it must stay clean;
 *   - the photographer's credit: only on photos YachtPics uploaded
 *     (src/lib/photoCredit.ts).
 *
 *   npx tsx scripts/portal_credit_check.ts            checks
 *   npx tsx scripts/portal_credit_check.ts --write    also writes the emails to /tmp/portal-credit-emails
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { join } from "path";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as ts from "typescript";
import { ANNOUNCEMENT_CAMPAIGNS } from "../src/lib/announcementEmail";
import { emailShellHtml } from "../src/lib/books/invoiceEmail";
import type { CarouselListing } from "../src/lib/carousel/logic";
import { draftCaption } from "../src/lib/carousel/logic";
import { PORTAL_CREDIT as CAROUSEL_CREDIT } from "../src/lib/carousel/draw";
import { bounceNoticeHtml } from "../src/lib/clientSendBounce";
import { firstSendEndingEmail } from "../src/lib/firstSendEmail";
import { filmScreen, filmYouTubeDescription } from "../src/lib/listingFilm/words";
import { monthlyReportHtml, type MonthlyRecipient } from "../src/lib/monthlyReport";
import { digestEmailHtml } from "../src/lib/newsDigest";
import { UNKNOWN_CREDIT, allYachtPics, chosenAreOurs, isYachtPicsUpload, ownerOf, photographerCredit, type MediaCredit } from "../src/lib/photoCredit";
import { loadMediaCredit } from "../src/lib/photoCreditServer";
import { portalCreditFooterHtml, portalCreditHtml } from "../src/lib/portalCredit";
import { TIPS, tipEmailHtml } from "../src/lib/portalTips";
import { followUpHtml } from "../src/lib/reelFollowUpEmail";
import { reelServiceCaption } from "../src/lib/reelService";
import { reelServiceEmailHtml } from "../src/lib/reelServiceEmail";
import { signupNoticeHtml } from "../src/lib/signupNotice";
import { selfSignupWelcomeHtml } from "../src/lib/signupWelcome";
import { boatPage, type BoatPageData } from "../src/lib/siteTemplates";
import { slideshowReadyHtml } from "../src/lib/slideshowReadyCampaign";
import { trialDay7Email, trialEndedEmail, trialEndingEmail } from "../src/lib/trialEmails";
import { buyerViewEmailHtml } from "../src/lib/viewNotifyEmail";
import { PORTAL_CREDIT, PORTAL_CREDIT_URL, YACHTPICS_CARD_LINES } from "../src/lib/yachtpicsBrand";
import { YACHTPICS_CREDIT, cleanYouTubeDescription, descriptionForTick, youtubeCredit, youtubeDescription } from "../src/lib/youtube/metadata";
import { listingDescriptionLine } from "../src/components/ListingReadyStrip";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
let passed = 0, failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL  ${name}\n      got:  ${JSON.stringify(got)}\n      want: ${JSON.stringify(want)}`);
}
const count = (s: string, part: string) => s.split(part).length - 1;

// ── one spelling ────────────────────────────────────────────────────────────
eq("the line", PORTAL_CREDIT, "Powered by the YachtPics Portal");
eq("where it leads", PORTAL_CREDIT_URL, "https://portal.yachtpics.com/see");
eq("cards and carousel use it", [YACHTPICS_CARD_LINES.poweredBy, CAROUSEL_CREDIT], [PORTAL_CREDIT, PORTAL_CREDIT]);

const RETIRED: [string, RegExp][] = [
  ["Made with the YachtPics Portal", /made with the yachtpics portal/i],
  ["Delivered through the YachtPics Portal", /delivered through the yachtpics portal/i],
  ["Presented through the YachtPics Portal", /presented through the yachtpics portal/i],
  ["Powered by YachtPics", /powered by (<a[^>]*>)?\s*yachtpics/i],
  ["Presentation by YachtPics", /presentation by yachtpics/i],
  ["presented by YachtPics", /presented by yachtpics/i],
];
function files(dir: string): string[] {
  const out: string[] = [];
  readdirSync(dir).forEach((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.tsx?$/.test(n)) out.push(p);
  });
  return out;
}
/** The file without its comments. */
const code = (p: string) => ts.transpileModule(readFileSync(p, "utf8"), {
  fileName: p, compilerOptions: { removeComments: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const spelled: string[] = [];
files(join(ROOT, "src")).forEach((p) => {
  const c = code(p), rel = p.slice(ROOT.length + 1);
  RETIRED.forEach(([name, re]) => eq(`${rel}: no "${name}"`, re.test(c), false));
  if (/powered by the yachtpics portal/i.test(c)) spelled.push(rel);
});
eq("the line is typed out in one file only", spelled, ["src/lib/yachtpicsBrand.ts"]);
eq("the dock card carries the line", /const mark = PORTAL_CREDIT;/.test(read("src/lib/dockCardPdf.ts")), true);

// ── emails: once each ───────────────────────────────────────────────────────
const line = portalCreditHtml().replace(/^<p[^>]*>/, "").replace(/<\/p>$/, "");
eq("the email line is a link to the tour", line.indexOf(`<a href="${PORTAL_CREDIT_URL}"`) === 0 && line.indexOf(PORTAL_CREDIT) > 0, true);
eq("the footer holds one", count(portalCreditFooterHtml(), line), 1);

const who = { firstName: "Eleanor", unsubToken: "t" };
const stats = { views: 4, visitors: 3, scans: 0, downloads: 1, inquiries: 0, topPhoto: "Salon", ypSite: 0, ypSocial: 0, ypOther: 0, ypCard: 0, everSent: true };
const recipient = {
  key: "b:1", kind: "broker", id: "1", name: "Eleanor Whitfield", firstName: "Eleanor", email: "e@example.com", unsubToken: "t",
  blocks: [{ brokerId: "1", name: "Eleanor Whitfield", hasAccess: true, totals: { boats: 1, views: 4, downloads: 1, scans: 0 }, listings: [{ listingId: "l1", vessel: "Sea Lark", spec: "2019", stats }] }],
} as unknown as MonthlyRecipient;
const view = { firstName: "Eleanor", vesselName: "Sea Lark", listingId: "l1", sourceLabel: "Direct link", sourceDetail: "Opened from the link.", viewedAt: "Dec 24, 9:41 AM", who: "Pat Sample", whoEmail: "pat@example.com", openCount: 2, location: "Fort Lauderdale, FL", device: "iPhone \u00b7 Safari", views7d: 3, views30d: 9, viewsAll: 21, canSend: true };
const emails: Record<string, string> = {
  "welcome-self": selfSignupWelcomeHtml({ firstName: "Eleanor", trialDays: 14, benefits: "slideshows" }),
  "trial-day7": trialDay7Email({ ...who, endsOn: "Friday", rows: [], firstListingId: "l1" }).html,
  "trial-ending": trialEndingEmail({ ...who, endsOn: "Friday", daysLeft: 2 }).html,
  "trial-ended": trialEndedEmail({ ...who, endedOn: "Friday" }).html,
  tip: tipEmailHtml(TIPS[0], who),
  "monthly-report": monthlyReportHtml(recipient, "2026-11", new Map()),
  "reel-followup": followUpHtml("lastcall", { ...who, stats: { reels: 9, films: 1, total: 10, brokers: 6, boats: 8, taken: 7, topLook: null } }),
  "reel-week-one": followUpHtml("week1" as Parameters<typeof followUpHtml>[0], { ...who, stats: { reels: 9, films: 1, total: 10, brokers: 6, boats: 8, taken: 7, topLook: null } }),
  "slideshow-ready": slideshowReadyHtml({ ...who, vessel: "Sea Lark", slug: "sea-lark", readyCount: 1, hero: null }),
  "reel-service-ready": reelServiceEmailHtml({ ...who, jobs: [{ id: "j", listing_id: "l1", slot: 1, angle: "inside", caption: "c", status: "delivered", broker_id: "1", listings: { vessel_name: "Sea Lark" } }] as unknown as Parameters<typeof reelServiceEmailHtml>[0]["jobs"] }),
  "news-digest": digestEmailHtml({ ...who, digest: { title: "t", intro: "i", body_md: "b" } }),
  "view-alert": buyerViewEmailHtml(view),
  "send-bounced": bounceNoticeHtml({ vesselName: "Sea Lark", listingId: "l1", clientLabel: "Pat", reason: "No such mailbox." }),
  "first-send": firstSendEndingEmail({ vesselName: "Sea Lark", listingId: "l1", firstName: "Eleanor", until: "2027-01-02T00:00:00Z", daysLeft: 2, numbers: { recipients: 1, opened: 0, views: 0 } as unknown as Parameters<typeof firstSendEndingEmail>[0]["numbers"], unsubToken: "t" }).html,
};
const HOLIDAY = /christmas|thanksgiving|new_year_2027|happy_new_year/;
ANNOUNCEMENT_CAMPAIGNS.forEach((c) => {
  const html = c.html(who);
  if (HOLIDAY.test(c.type)) eq(`holiday note ${c.type}: no credit line`, count(html, PORTAL_CREDIT), 0);
  else emails[`campaign-${c.type}`] = html;
});
Object.keys(emails).forEach((k) => {
  eq(`${k}: the line, once`, count(emails[k], line), 1);
  eq(`${k}: and nowhere else`, count(emails[k], PORTAL_CREDIT), 1);
});
// The ones written inside their routes: one call per email in the file.
{
  // Buyer inquiries: one email for the slideshow's form and the boat page's.
  const s = read("src/lib/inquiryNotify.ts");
  eq("inquiryNotify: one line per email", [(s.match(/portalCredit(Footer)?Html\(/g) ?? []).length, count(s, "<!DOCTYPE html>")], [1, 1]);
}
const ROUTES: [string, number][] = [
  ["admin/invite-assistant", 1], ["admin/resend-invite", 1], ["admin/assistants", 1], ["admin/invite-broker", 3], ["auth/magic-link", 1],
  ["assistant/invite-broker", 1], ["email/welcome", 2], ["email/send-to-client", 1], ["email/notify-broker", 1], ["email/notify-assistant", 1],
  ["email/notify-brokerage-admin", 1], ["admin/download-links/send", 1], ["admin/galleries/[id]/send-slideshow", 1], ["admin/galleries/[id]/invite", 1],
  ["client/galleries/[id]/send-slideshow", 1], ["b/[slug]/lead", 1], ["listings/[id]/reel-link", 1],
];
ROUTES.forEach(([r, n]) => {
  const s = read(`src/app/api/${r}/route.ts`);
  eq(`${r}: one line per email`, [(s.match(/portalCredit(Footer)?Html\(/g) ?? []).length, count(s, "<!DOCTYPE html>")], [n, n]);
});
eq("office invites", count(read("src/lib/requireBrokerageAdmin.ts"), "portalCreditHtml("), 1);
eq("Reel Service: signed only to the broker", /toBroker \? portalCreditHtml\(6\) : ""/.test(read("src/lib/reelServiceStripe.ts")), true);

// ── must stay clean ─────────────────────────────────────────────────────────
const bill = emailShellHtml({ brand: { legal_name: "YPDesigns", website: "ypdesigns.co" } } as unknown as Parameters<typeof emailShellHtml>[0], "<p>Invoice</p>");
eq("billing emails", count(bill, PORTAL_CREDIT), 0);
["src/lib/books/invoiceEmail.ts", "src/lib/books/invoicePdf.ts", "src/lib/books/receiptEmail.ts", "src/lib/books/reminderEmail.ts", "src/app/inv/[token]/page.tsx",
  "src/components/ListingQRCode.tsx", "src/components/SlideshowBookends.tsx", "src/lib/logoBookends.ts", "src/app/dashboard/listings/[id]/social/page.tsx", "src/lib/showroomRender.ts",
].forEach((f) => eq(`${f}: no Portal credit`, /PORTAL_CREDIT|poweredBy|portalCredit|PresentedThrough/.test(read(f)), false));
eq("sign-up notice to ourselves", count(signupNoticeHtml({ firstName: "Pat", lastName: "S", brokerage: "", email: "p@example.com", brokerId: "b", signedUpAt: null, trialEndsAt: null, sends: [] } as unknown as Parameters<typeof signupNoticeHtml>[0]), PORTAL_CREDIT), 0);
const boat: CarouselListing = { vessel_name: "Sea Lark", year: 2019, make: "Viking", model: "65 Convertible", length_ft: 65, location: null };
const eleanor = { name: "Eleanor Whitfield", brokerage: "Harbor & Company" };
eq("carousel caption, the broker's", /yachtpics|portal/i.test(draftCaption(boat, eleanor, false)), false);
eq("carousel caption, ours", draftCaption(boat, eleanor, true).split("\n").slice(-1)[0], `${PORTAL_CREDIT}.`);
eq("Reel Service caption", /yachtpics|portal/i.test(reelServiceCaption({ ...boat, length_ft: 65, vessel_type: "Sportfish" }, "inside", 0)), false);
const film = { vessel_name: "Sea Lark", year: 2019, make: "Viking", model: "65", length_ft: 65 } as unknown as Parameters<typeof filmScreen>[0];
eq("unbranded film", /yachtpics|portal/i.test(JSON.stringify(filmScreen(film, { kind: "none" })) + filmYouTubeDescription(film, { kind: "none" })), false);

// ── who took the photos ─────────────────────────────────────────────────────
const ADMINS = ["admin"];
eq("ours: delivered, admin; not broker, assistant", [null, "admin", "broker", "assistant"].map((u) => isYachtPicsUpload(u, ADMINS)), [true, true, false, false]);
const rows = (...u: (string | null)[]) => u.map((x) => ({ uploaded_by: x }));
eq("sets: all ours, mixed, all theirs, none", [ownerOf(rows(null, "admin"), ADMINS), ownerOf(rows(null, "broker"), ADMINS), ownerOf(rows("broker"), ADMINS), ownerOf([], ADMINS)], ["ours", "theirs", "theirs", "none"]);
const TABLE: [MediaCredit["photos"], MediaCredit["videos"], string | null, boolean][] = [
  ["ours", "ours", "Photos and video by YachtPics", true],
  ["ours", "none", "Photos by YachtPics", true],
  ["ours", "theirs", "Photos by YachtPics", false],
  ["theirs", "ours", null, false],
  ["theirs", "theirs", null, false],
  ["theirs", "none", null, false],
  ["none", "ours", "Video by YachtPics", true],
  ["none", "theirs", null, false],
  ["none", "none", null, false],
];
TABLE.forEach(([photos, videos, words, all]) => eq(`photos ${photos}, video ${videos}`, [photographerCredit({ photos, videos }), allYachtPics({ photos, videos })], [words, all]));
const ours: MediaCredit = { photos: "ours", videos: "ours", theirPhotoIds: [], theirVideoIds: [] };
const mixed: MediaCredit = { photos: "theirs", videos: "theirs", theirPhotoIds: ["p2"], theirVideoIds: ["v2"] };
eq("what is in the piece decides", [chosenAreOurs(ours, ["p1", "p2"]), chosenAreOurs(mixed, ["p1"]), chosenAreOurs(mixed, ["p1", "p2"]), chosenAreOurs(mixed, ["p1"], ["v2"])], [true, true, false, false]);
eq("unread, or empty: nothing is claimed", [chosenAreOurs(null, ["p1"]), chosenAreOurs(JSON.parse(JSON.stringify(UNKNOWN_CREDIT)), ["p1"]), chosenAreOurs(ours, [])], [false, false, false]);

// YouTube, and the line for other sites
const facts = { vessel_name: "Sea Lark", year: 2019, make: "Viking", model: "65", length_ft: 65 };
const kelly = { first_name: "Eleanor", last_name: "Whitfield", brokerage_name: "Harbor & Company" };
eq("video credit: ours; their video; their photos", [youtubeCredit(ours, "v1"), youtubeCredit({ ...ours, videos: "theirs", theirVideoIds: ["v2"] }, "v2"), youtubeCredit({ ...ours, photos: "theirs", theirPhotoIds: ["p2"] }, "v1")], [YACHTPICS_CREDIT, null, null]);
eq("video credit: our video beside the broker's", youtubeCredit({ ...ours, videos: "theirs", theirVideoIds: ["v2"] }, "v1"), YACHTPICS_CREDIT);
const draft = youtubeDescription(facts, kelly, YACHTPICS_CREDIT);
const plain = youtubeDescription(facts, kelly, null);
eq("description: with, without", [count(draft, "YachtPics"), /yachtpics/i.test(plain)], [1, false]);
eq("clean tick on: no credit, site or link", cleanYouTubeDescription(`${draft}\n\nEvery photo: https://portal.yachtpics.com/yp/x`), plain);
eq("clean tick on, then off", descriptionForTick(descriptionForTick(draft, true, draft), false, draft), draft);
eq("clean tick keeps the admin's words", descriptionForTick(descriptionForTick(`Mine.\n\n${YACHTPICS_CREDIT}`, true, draft), false, draft), `Mine.\n\n${YACHTPICS_CREDIT}`);
eq("no Portal line on YouTube", count(draft, PORTAL_CREDIT), 0);
eq("copy line: ours", listingDescriptionLine("https://youtu.be/x", ours), "Photos and video by YachtPics\nhttps://youtu.be/x");
eq("copy line: the broker's photos", [listingDescriptionLine("https://youtu.be/x", mixed), listingDescriptionLine(null, null)], [null, null]);

// yachtpics.com boat pages
const page = (photographedByUs: boolean, siteDescription: string | null) => boatPage({
  label: "65 Viking Sea Lark", slug: "s", sitePage: "harbor", brokerageName: "Harbor & Company", vesselName: "Sea Lark", year: 2019, make: "Viking", model: "65", lengthFt: "65",
  vesselType: "Sportfish", location: null, brokerName: null, brokerEmail: null, brokerPhone: null, photos: ["https://x/1.jpg"], videos: [], siteDescription, photographedByUs,
} as BoatPageData);
const CLAIM = /photographed by YachtPics|photographed for|"creditText"|\u00a9 YachtPics"|"copyrightNotice"/;
eq("boat page: ours credits us, theirs doesn't", [CLAIM.test(page(true, null)), CLAIM.test(page(false, null)), CLAIM.test(page(false, "Sea Lark is a 2019 Viking, photographed by YachtPics."))], [true, false, false]);

// The loader, over an in-memory stand-in
type Row = Record<string, unknown>;
function fake(tables: Record<string, Row[]>, broken = false): SupabaseClient {
  const q = (list: Row[]) => {
    const api = {
      select: () => api, order: () => api,
      eq: (k: string, v: unknown) => { list = list.filter((r) => r[k] === v); return api; },
      range: (a: number, b: number) => Promise.resolve(broken ? { data: null, error: { message: "down" } } : { data: list.slice(a, b + 1), error: null }),
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: list, error: null }).then(ok),
    };
    return api;
  };
  return { from: (t: string) => q(tables[t] ?? []) } as unknown as SupabaseClient;
}
async function loader() {
  const photos: Row[] = Array.from({ length: 1500 }, (_, i) => ({ id: `p${i}`, listing_id: "l", is_visible: true, uploaded_by: null }));
  photos.push({ id: "last", listing_id: "l", is_visible: true, uploaded_by: "broker" }, { id: "hidden", listing_id: "h", is_visible: false, uploaded_by: "broker" }, { id: "shown", listing_id: "h", is_visible: true, uploaded_by: "admin" });
  const svc = fake({ profiles: [{ id: "admin", role: "admin" }, { id: "broker", role: "broker" }], photos, videos: [{ id: "v", listing_id: "l", uploaded_by: "admin" }] });
  eq("loader: finds the one past 1,000 rows", await loadMediaCredit(svc, { listingId: "l" }), { photos: "theirs", videos: "ours", theirPhotoIds: ["last"], theirVideoIds: [] });
  eq("loader: chosen ids only", (await loadMediaCredit(svc, { listingId: "l", photoIds: ["p1"], videoIds: [] })), { photos: "ours", videos: "none", theirPhotoIds: [], theirVideoIds: [] });
  eq("loader: hidden photos don't count for buyers", (await loadMediaCredit(svc, { listingId: "h", visibleOnly: true })).photos, "ours");
  const warn = console.warn; console.warn = () => {};
  eq("loader: a failed read claims nothing", await loadMediaCredit(fake({ profiles: [], photos: [], videos: [] }, true), { listingId: "l" }), UNKNOWN_CREDIT);
  console.warn = warn;
}

loader().then(() => {
  if (process.argv.indexOf("--write") >= 0) {
    const dir = "/tmp/portal-credit-emails";
    mkdirSync(dir, { recursive: true });
    Object.keys(emails).forEach((k) => writeFileSync(join(dir, `${k}.html`), emails[k]));
    console.log(`Emails written to ${dir}`);
  }
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
