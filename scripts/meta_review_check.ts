/**
 * Offline checks for the REVIEW accounts, Meta's (Dec 21, 2026) and Google's
 * (Dec 28, 2026) — src/lib/demo.ts, META_REVIEW_ALLOW / GOOGLE_REVIEW_ALLOW;
 * docs/meta-setup.md, "Meta review account" and "Google review account". No
 * network, no database: the pure decisions the middleware and the routes use,
 * plus a scan of src/app/api for the routes that opt in. Every check runs for
 * both kinds: each reaches exactly its own routes and is refused on the
 * other's. (scripts/google_review_flow_check.ts runs the YouTube routes.)
 *
 *   npx tsx scripts/meta_review_check.ts
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";
import {
  DEMO_RW_ALLOW, GOOGLE_REVIEW_ALLOW, META_REVIEW_ALLOW, REVIEW_ACCOUNTS, REVIEW_CLAIM, REVIEW_KINDS, accessTokenDemoClaims,
  demoApiRequestAllowed, isDemoUser, isReviewKind, isWritableDemoUser, reviewAllowed, reviewKindOf, type DemoClaims, type ReviewKind,
} from "../src/lib/demo";
import { demoGuard, reviewKindOfRow } from "../src/lib/demoServer";
import { socialAccess } from "../src/lib/meta/access";
import { SOCIAL_PUBLISHING_FOR_BROKERS } from "../src/lib/meta/config";
import { publishAccess } from "../src/lib/publish/access";
import { PUBLISH_FOR_BROKERS } from "../src/lib/publish/config";
import { YOUTUBE_SCOPES } from "../src/lib/youtube/config";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`ok    ${name}`); }
  else { failed++; console.log(`FAIL  ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`); }
}

const ID = "0b9d3c1e-6f0a-4c55-9a51-2f3c4d5e6f70";
const ID2 = "7a1e2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b";
const other = (k: ReviewKind): ReviewKind => (k === "meta" ? "google" : "meta");

// ─── 1. each allowlist is exactly the intended routes + methods ─────────────

const PUBLISH_ROUTES: [string, string[]][] = [
  ["/api/publish/targets", ["GET"]],
  ["/api/publish", ["POST"]],
  ["/api/publish/status", ["GET"]],
];
const INTENDED: Record<ReviewKind, [string, string[]][]> = {
  meta: ([
    ["/api/meta/connect", ["GET"]],
    ["/api/meta/callback", ["GET"]],
    ["/api/social/connections", ["GET", "POST", "DELETE"]],
  ] as [string, string[]][]).concat(PUBLISH_ROUTES),
  google: ([
    ["/api/youtube/connect", ["GET"]],
    ["/api/youtube/callback", ["GET"]],
    ["/api/youtube/channels", ["GET", "DELETE"]],
  ] as [string, string[]][]).concat(PUBLISH_ROUTES),
};
const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];
const LOOKALIKES = [
  "/api/publish/", "/api/publishx", "/api/publish/targets/x", "/api/social/connections/x", "/api/social/connectionsx",
  "/api/meta/connect/x", "/api/meta/callbackx", "/api/meta/data-deletion", "/api/social/publish", "/api/social/posts",
  "/api/publish/status/x", "/x/api/publish", "/API/publish", "/api/youtube/channels/x", "/api/youtube/connectx", "/api/youtube/callback/x",
  "/api/youtube", "/api/admin/youtube/connect", "/api/admin/youtube/callback", "/api/admin/youtube/channels", "/api/admin/youtube/uploads",
];

check("META_REVIEW_ALLOW is the meta account's list", REVIEW_ACCOUNTS.meta.allow === META_REVIEW_ALLOW);
check("GOOGLE_REVIEW_ALLOW is the google account's list", REVIEW_ACCOUNTS.google.allow === GOOGLE_REVIEW_ALLOW);
REVIEW_KINDS.forEach((kind) => {
  const allow = REVIEW_ACCOUNTS[kind].allow;
  check(`${kind}: exactly the intended number of entries`, allow.length === INTENDED[kind].length, allow.length);
  INTENDED[kind].forEach(([path, methods]) => METHODS.forEach((m) => {
    const want = methods.indexOf(m) >= 0;
    check(`${kind}: ${want ? "allows" : "refuses"} ${m} ${path}`, reviewAllowed(kind, path, m) === want);
  }));
  // Each entry matches one intended path and nothing near it.
  allow.forEach((a) => {
    const hits = INTENDED[kind].filter(([p]) => a.pattern.test(p));
    check(`${kind}: entry ${a.pattern} matches exactly one intended path`, hits.length === 1, hits.map((h) => h[0]));
    const declared = a.methods.slice().sort().join(",");
    const intended = (hits[0]?.[1] ?? []).slice().sort().join(",");
    check(`${kind}: entry ${a.pattern} has exactly the intended methods`, declared === intended, { declared, intended });
    check(`${kind}: entry ${a.pattern} says why`, a.why.trim().length > 10);
  });
  LOOKALIKES.forEach((p) => METHODS.forEach((m) => check(`${kind}: refuses ${m} ${p}`, !reviewAllowed(kind, p, m))));
  // The other account's own routes (everything but the shared Publish ones).
  INTENDED[other(kind)].filter(([p]) => !INTENDED[kind].some(([q]) => q === p)).forEach(([p]) => METHODS.forEach((m) => {
    check(`${kind}: refuses the ${other(kind)} account's ${m} ${p}`, !reviewAllowed(kind, p, m));
  }));
  check(`${kind}: method is case-insensitive (post)`, reviewAllowed(kind, "/api/publish", "post"));
});

// ─── 2. the routes that opt in are exactly the allowlists ───────────────────

function walk(dir: string, out: string[] = []): string[] {
  readdirSync(dir).forEach((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n === "route.ts") out.push(p);
  });
  return out;
}
const root = join(__dirname, "..");
const apiDir = join(root, "src", "app", "api");
const optedIn: Record<ReviewKind, string[]> = { meta: [], google: [] };
walk(apiDir).forEach((file) => {
  const src = readFileSync(file, "utf8");
  const mentions = src.match(/allowReview/g) ?? [];
  if (!mentions.length) return;
  const path = "/" + relative(join(root, "src", "app"), file).split(sep).slice(0, -1).join("/").replace(/\[[^\]]+\]/g, ID);
  // Only a literal list may opt a route in, so this scan can't miss one.
  const lists = (src.match(/allowReview:\s*\[[^\]]*\]/g) ?? []).map((x) => (x.match(/"[a-z]+"/g) ?? []).map((k) => k.slice(1, -1)));
  check(`${path} opts in with literal lists only`, lists.length === mentions.length, { mentions: mentions.length, lists });
  check(`${path} uses the same list everywhere in the file`, lists.every((l) => l.join() === lists[0].join()), lists);
  check(`${path} names known kinds only`, lists[0].length > 0 && lists[0].every(isReviewKind), lists[0]);
  const methods: string[] = [];
  const re = /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) methods.push(m[1]);
  check(`${path}: every handler opts in`, lists.length >= methods.length, { methods, lists });
  lists[0].filter(isReviewKind).forEach((k) => methods.forEach((meth) => optedIn[k].push(`${meth} ${path}`)));
  check(`${path} ends with fetchCache force-no-store`, /export const fetchCache = "force-no-store";\s*$/.test(src));
});
REVIEW_KINDS.forEach((kind) => {
  const pairs: string[] = [];
  INTENDED[kind].forEach(([p, ms]) => ms.forEach((m) => pairs.push(`${m} ${p}`)));
  const missing = pairs.filter((x) => optedIn[kind].indexOf(x) < 0);
  const extra = optedIn[kind].filter((x) => pairs.indexOf(x) < 0);
  check(`${kind}: every allowlisted route + method opts in in its route file`, missing.length === 0, missing);
  check(`${kind}: no route opts in that isn't allowlisted`, extra.length === 0, extra);
});
["social/publish", "social/posts", "admin", "email", "stripe", "listings"].forEach((d) => {
  let files: string[] = [];
  try { files = walk(join(apiDir, ...d.split("/"))); } catch { files = []; }
  check(`api/${d}/** exists and never opts in`, files.length > 0 && files.every((f) => !/allowReview/.test(readFileSync(f, "utf8"))), files.length);
});

// ─── 3. reviewKindOf truth table ────────────────────────────────────────────

type Meta = Record<string, unknown> | null | undefined;
const u = (app_metadata: Meta) => ({ app_metadata });
const TABLE: [string, Meta, ReviewKind | null][] = [
  ["no user metadata", undefined, null],
  ["null metadata", null, null],
  ["plain broker", {}, null],
  ["demo only (read-only demo)", { demo: true }, null],
  ["demo + demo_rw (filming)", { demo: true, demo_rw: true }, null],
  ["demo + both review claims", { demo: true, meta_review: true, google_review: true }, null],
];
REVIEW_KINDS.forEach((k) => {
  const c = REVIEW_CLAIM[k];
  const o = REVIEW_CLAIM[other(k)];
  TABLE.push(
    [`${c} without demo`, { [c]: true }, null],
    [`demo + ${c}`, { demo: true, [c]: true }, k],
    [`demo + ${c} + the other claim false (as seeded)`, { demo: true, [c]: true, [o]: false, demo_rw: false }, k],
    [`demo + ${c} + demo_rw (both)`, { demo: true, [c]: true, demo_rw: true }, null],
    [`${c} as a string`, { demo: true, [c]: "true" }, null],
    [`demo as a string + ${c}`, { demo: "true", [c]: true }, null],
    [`${c} false`, { demo: true, [c]: false }, null],
  );
});
TABLE.forEach(([name, meta, want]) => check(`reviewKindOf: ${name} → ${want}`, reviewKindOf(u(meta)) === want));
check("reviewKindOf(null) → null", reviewKindOf(null) === null);
REVIEW_KINDS.forEach((k) => {
  const user = u({ demo: true, [REVIEW_CLAIM[k]]: true });
  check(`a ${k} review user is still a demo user`, isDemoUser(user));
  check(`a ${k} review user is not the writable demo`, !isWritableDemoUser(user));
  check(`reviewKindOfRow: the ${k} email → ${k}`, reviewKindOfRow({ email: REVIEW_ACCOUNTS[k].email.toUpperCase() }) === k);
});
check("reviewKindOfRow: the demo / nobody → null", reviewKindOfRow({ email: "demo@yachtpics.com" }) === null && reviewKindOfRow({ email: null }) === null && reviewKindOfRow(null) === null);
check("the two accounts have different emails", REVIEW_ACCOUNTS.meta.email !== REVIEW_ACCOUNTS.google.email);

// Token claims (the middleware's unverified read) agree with the table.
function token(payload: unknown): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
}
TABLE.forEach(([name, meta, want]) => {
  const c = accessTokenDemoClaims(token(meta === undefined ? {} : { app_metadata: meta }));
  check(`token claims: ${name} → review ${want}`, c.review === want, c);
});
check("token claims: malformed → no claims", JSON.stringify(accessTokenDemoClaims("x.y")) === JSON.stringify({ demo: false, demoRw: false, review: null }));

// ─── 4. layer 1 (middleware decision) ───────────────────────────────────────

const PLAIN: DemoClaims = { demo: true, demoRw: false, review: null };
const FILMING: DemoClaims = { demo: true, demoRw: true, review: null };
const BROKER: DemoClaims = { demo: false, demoRw: false, review: null };
const claimsOf = (k: ReviewKind): DemoClaims => ({ demo: true, demoRw: false, review: k });
const NOT_ALLOWED: [string, string][] = [
  ["POST", "/api/social/publish"], ["POST", "/api/social/posts"], ["PUT", "/api/social/connections"], ["PATCH", "/api/social/connections"],
  ["DELETE", "/api/publish"], ["POST", "/api/publish/targets"], ["POST", "/api/publish/status"],
  ["POST", "/api/meta/connect"], ["POST", "/api/meta/data-deletion"], ["POST", "/api/youtube/connect"], ["POST", "/api/youtube/channels"],
  ["POST", "/api/listings"], ["PATCH", `/api/listings/${ID}`], ["POST", "/api/photos/upload-target"], ["POST", "/api/photos/delete"],
  ["POST", "/api/videos/upload-url"], ["POST", `/api/reel-service/jobs/${ID}/caption`], ["POST", "/api/reels/claim"],
  // Email, billing, sending a boat to a client.
  ["POST", "/api/email/welcome"], ["POST", "/api/email/notify-broker"], ["POST", "/api/e/signin"], ["POST", `/api/listings/${ID}/send-to-client`],
  ["POST", "/api/billing/checkout"], ["POST", "/api/stripe/checkout"], ["POST", "/api/stripe/portal"],
  // Admin, the YachtPics channels included.
  ["POST", `/api/admin/listings/${ID}/publish-site`], ["POST", "/api/admin/meta-review/seed"], ["POST", "/api/admin/youtube/uploads"],
  ["DELETE", `/api/admin/youtube/channels/${ID}`], ["DELETE", `/api/admin/youtube/uploads/${ID}`], ["POST", "/api/admin/jobs"],
  ["POST", "/dashboard/reels"],
];
REVIEW_KINDS.forEach((kind) => {
  const me = claimsOf(kind);
  INTENDED[kind].forEach(([p, ms]) => ms.filter((m) => m !== "GET").forEach((m) => {
    check(`layer 1: ${kind} review may ${m} ${p}`, demoApiRequestAllowed(me, p, m));
    check(`layer 1: read-only demo refused ${m} ${p}`, !demoApiRequestAllowed(PLAIN, p, m));
    check(`layer 1: filming account refused ${m} ${p}`, !demoApiRequestAllowed(FILMING, p, m));
    check(`layer 1: broker unaffected ${m} ${p}`, demoApiRequestAllowed(BROKER, p, m));
    if (!INTENDED[other(kind)].some(([q]) => q === p)) {
      check(`layer 1: ${other(kind)} review refused ${m} ${p}`, !demoApiRequestAllowed(claimsOf(other(kind)), p, m));
    }
  }));
  NOT_ALLOWED.forEach(([m, p]) => check(`layer 1: ${kind} review refused ${m} ${p}`, !demoApiRequestAllowed(me, p, m)));
  // The filming account's own list is not opened to a review account.
  DEMO_RW_ALLOW.forEach((a) => {
    const sample = a.pattern.source.replace(/\\\//g, "/").replace(/^\^/, "").replace(/\$$/, "").replace(/\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}/g, ID2);
    a.methods.forEach((m) => check(`layer 1: ${kind} review refused filming route ${m} ${sample}`, !demoApiRequestAllowed(me, sample, m)));
  });
  // A token carrying demo_rw too gets the filming list only.
  check(`layer 1: demo_rw + ${kind} review refused POST /api/publish`, !demoApiRequestAllowed({ demo: true, demoRw: true, review: kind }, "/api/publish", "POST"));
  check(`layer 1: GET always passes for the ${kind} review account`, demoApiRequestAllowed(me, "/api/social/posts", "GET"));
});

// ─── 5. layer 3 (route guards) ──────────────────────────────────────────────

const plainUser = u({ demo: true });
const filmingUser = u({ demo: true, demo_rw: true });
const brokerUser = u({});
REVIEW_KINDS.forEach((kind) => {
  const me = u({ demo: true, [REVIEW_CLAIM[kind]]: true });
  const mixed = u({ demo: true, demo_rw: true, [REVIEW_CLAIM[kind]]: true });
  const allowReview = [kind];
  check(`demoGuard(${kind}) default → 403`, demoGuard(me)?.status === 403);
  check(`demoGuard(${kind}, allowWritableDemo) → 403`, demoGuard(me, { allowWritableDemo: true })?.status === 403);
  check(`demoGuard(${kind}, its own kind) → pass`, demoGuard(me, { allowReview }) === null);
  check(`demoGuard(${kind}, both kinds) → pass`, demoGuard(me, { allowReview: REVIEW_KINDS }) === null);
  check(`demoGuard(${kind}, the other kind only) → 403`, demoGuard(me, { allowReview: [other(kind)] })?.status === 403);
  check(`demoGuard(${kind}, no kinds) → 403`, demoGuard(me, { allowReview: [] })?.status === 403);
  check(`demoGuard(read-only demo, ${kind}) → 403`, demoGuard(plainUser, { allowReview })?.status === 403);
  check(`demoGuard(filming, ${kind}) → 403`, demoGuard(filmingUser, { allowReview })?.status === 403);
  check(`demoGuard(demo_rw + ${kind}, ${kind}) → 403`, demoGuard(mixed, { allowReview })?.status === 403);
  check(`demoGuard(broker, ${kind}) → pass`, demoGuard(brokerUser, { allowReview }) === null);
  check(`demoGuard 403 for ${kind} carries the demo header`, demoGuard(me)?.headers.get("x-demo-readonly") === "1");
});

// socialViewer's decision.
check("flags are still off (SOCIAL_PUBLISHING_FOR_BROKERS)", SOCIAL_PUBLISHING_FOR_BROKERS === false);
check("flags are still off (PUBLISH_FOR_BROKERS)", PUBLISH_FOR_BROKERS === false);
const sa = (over: Partial<Parameters<typeof socialAccess>[0]>) => socialAccess({
  metaConfigured: true, demo: false, reviewUser: null, role: "broker", allowReview: [], ...over,
});
const metaIn = { demo: true, reviewUser: "meta" as const, allowReview: ["meta"] as const };
const googleIn = { demo: true, reviewUser: "google" as const, allowReview: ["google"] as const };
check("social: Meta review on an opted-in route → allowed", sa(metaIn).allowed);
check("social: Meta review on an opted-in route → review meta, not admin", sa(metaIn).review === "meta" && !sa(metaIn).isAdmin);
check("social: Google review on its opted-in route → review google, Facebook / Instagram NOT allowed", sa(googleIn).review === "google" && !sa(googleIn).allowed && !sa(googleIn).isAdmin);
check("social: Google review where both kinds opt in → still not allowed", !sa({ ...googleIn, allowReview: REVIEW_KINDS }).allowed);
check("social: Google review on a Meta-only route → nothing", sa({ ...googleIn, allowReview: ["meta"] }).review === null && !sa({ ...googleIn, allowReview: ["meta"] }).allowed);
check("social: Meta review on a Google-only route → nothing", sa({ ...metaIn, allowReview: ["google"] }).review === null && !sa({ ...metaIn, allowReview: ["google"] }).allowed);
check("social: Meta review with Meta not configured → refused", !sa({ ...metaIn, metaConfigured: false }).allowed);
[metaIn, googleIn].forEach((x) => {
  const k = x.reviewUser;
  check(`social: ${k} review on any other route → refused`, !sa({ ...x, allowReview: [] }).allowed && sa({ ...x, allowReview: [] }).review === null);
  ["admin", "assistant", "client", null].forEach((role) => {
    check(`social: ${k} review whose profile role is ${role} → refused`, !sa({ ...x, role }).allowed && sa({ ...x, role }).review === null);
  });
  check(`social: ${k} claim without demo is just a broker (refused today)`, !sa({ ...x, demo: false }).allowed && sa({ ...x, demo: false }).review === null);
});
check("social: read-only demo on an opted-in route → refused", !sa({ demo: true, allowReview: REVIEW_KINDS }).allowed);
check("social: broker unchanged (refused while the flag is off)", !sa({ allowReview: REVIEW_KINDS }).allowed);
check("social: admin unchanged (allowed)", sa({ role: "admin" }).allowed && sa({ role: "admin", allowReview: REVIEW_KINDS }).allowed);
check("social: demo admin still refused", !sa({ role: "admin", demo: true, allowReview: REVIEW_KINDS }).allowed);

// publishViewer's decision.
const pa = (over: Partial<Parameters<typeof publishAccess>[0]>) => publishAccess({
  isAdmin: false, isBroker: true, demo: false, review: null, socialAllowed: false, ...over,
});
const rev = pa({ demo: true, review: "meta", socialAllowed: true });
check("publish: Meta review → panel, Facebook + Instagram, no YouTube", rev.panel && rev.types.facebook && rev.types.instagram && !rev.types.youtube, rev);
const revOff = pa({ demo: true, review: "meta", socialAllowed: false });
check("publish: Meta review with Meta not configured → panel only, no channels", revOff.panel && !revOff.types.facebook && !revOff.types.youtube, revOff);
[true, false].forEach((socialAllowed) => {
  const g = pa({ demo: true, review: "google", socialAllowed });
  check(`publish: Google review (socialAllowed ${socialAllowed}) → panel, YouTube only`, g.panel && g.types.youtube && !g.types.facebook && !g.types.instagram, g);
});
check("publish: a review kind without the demo claim → no panel", !pa({ review: "google" }).panel && !pa({ review: "meta" }).panel);
check("publish: read-only demo → no panel", !pa({ demo: true }).panel);
check("publish: filming / any demo without a review kind → no panel", !pa({ demo: true, isAdmin: true, socialAllowed: true }).panel);
check("publish: broker unchanged (no panel while the flag is off)", !pa({}).panel && !pa({}).types.youtube);
const adm = pa({ isAdmin: true, isBroker: false, socialAllowed: true });
check("publish: admin unchanged (panel, YouTube, Facebook)", adm.panel && adm.types.youtube && adm.types.facebook, adm);

// ─── 6. what Google is asked for ────────────────────────────────────────────

check("the scopes are the two submitted for verification", JSON.stringify(YOUTUBE_SCOPES) === JSON.stringify([
  "https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly",
]), YOUTUBE_SCOPES);

console.log("");
console.log(failed ? `${failed} check(s) FAILED` : `All ${passed} checks passed.`);
process.exit(failed ? 1 : 0);
