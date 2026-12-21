/**
 * Offline checks for the META REVIEW account (Dec 21, 2026 — src/lib/demo.ts,
 * META_REVIEW_ALLOW; docs/meta-setup.md, "Meta review account"). No network,
 * no database: the pure decisions the middleware and the routes use, plus a
 * scan of src/app/api for the routes that opt in.
 *
 *   npx tsx scripts/meta_review_check.ts
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";
import {
  DEMO_RW_ALLOW, META_REVIEW_ALLOW, accessTokenDemoClaims, demoApiRequestAllowed, isDemoUser, isMetaReviewUser,
  isWritableDemoUser, metaReviewAllowed,
} from "../src/lib/demo";
import { demoGuard } from "../src/lib/demoServer";
import { socialAccess } from "../src/lib/meta/access";
import { SOCIAL_PUBLISHING_FOR_BROKERS } from "../src/lib/meta/config";
import { publishAccess } from "../src/lib/publish/access";
import { PUBLISH_FOR_BROKERS } from "../src/lib/publish/config";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`ok    ${name}`);
  else { failed++; console.log(`FAIL  ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`); }
}

const ID = "0b9d3c1e-6f0a-4c55-9a51-2f3c4d5e6f70";
const ID2 = "7a1e2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b";

// ─── 1. the allowlist is exactly the intended routes + methods ──────────────

const INTENDED: [string, string[]][] = [
  ["/api/meta/connect", ["GET"]],
  ["/api/meta/callback", ["GET"]],
  ["/api/social/connections", ["GET", "POST", "DELETE"]],
  ["/api/publish/targets", ["GET"]],
  ["/api/publish", ["POST"]],
  ["/api/publish/status", ["GET"]],
];
const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

check("META_REVIEW_ALLOW has exactly the intended number of entries", META_REVIEW_ALLOW.length === INTENDED.length, META_REVIEW_ALLOW.length);
INTENDED.forEach(([path, methods]) => {
  METHODS.forEach((m) => {
    const want = methods.indexOf(m) >= 0;
    check(`${want ? "allows" : "refuses"} ${m} ${path}`, metaReviewAllowed(path, m) === want);
  });
});
// Each entry matches one intended path and nothing near it.
META_REVIEW_ALLOW.forEach((a) => {
  const hits = INTENDED.filter(([p]) => a.pattern.test(p));
  check(`entry ${a.pattern} matches exactly one intended path`, hits.length === 1, hits.map((h) => h[0]));
  const declared = a.methods.slice().sort().join(",");
  const intended = (hits[0]?.[1] ?? []).slice().sort().join(",");
  check(`entry ${a.pattern} has exactly the intended methods`, declared === intended, { declared, intended });
  check(`entry ${a.pattern} says why`, a.why.trim().length > 10);
});
const LOOKALIKES = [
  "/api/publish/", "/api/publishx", "/api/publish/targets/x", "/api/social/connections/x", "/api/social/connectionsx",
  "/api/meta/connect/x", "/api/meta/callbackx", "/api/meta/data-deletion", "/api/social/publish", "/api/social/posts",
  "/api/youtube/channels", "/api/youtube/connect", "/api/publish/status/x", "/x/api/publish", "/API/publish",
];
LOOKALIKES.forEach((p) => METHODS.forEach((m) => check(`refuses ${m} ${p}`, !metaReviewAllowed(p, m))));
check("method is case-insensitive (post)", metaReviewAllowed("/api/publish", "post"));

// ─── 2. the routes that opt in are exactly the allowlist ────────────────────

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
const optedIn: string[] = [];
walk(apiDir).forEach((file) => {
  const src = readFileSync(file, "utf8");
  if (!/allowMetaReview:\s*true/.test(src)) return;
  const path = "/" + relative(join(root, "src", "app"), file).split(sep).slice(0, -1).join("/").replace(/\[[^\]]+\]/g, ID);
  const methods: string[] = [];
  const re = /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) methods.push(m[1]);
  methods.forEach((meth) => optedIn.push(`${meth} ${path}`));
  check(`${path} ends with fetchCache force-no-store`, /export const fetchCache = "force-no-store";\s*$/.test(src));
});
const allowPairs: string[] = [];
INTENDED.forEach(([p, ms]) => ms.forEach((m) => allowPairs.push(`${m} ${p}`)));
const missing = allowPairs.filter((x) => optedIn.indexOf(x) < 0);
const extra = optedIn.filter((x) => allowPairs.indexOf(x) < 0);
check("every allowlisted route + method opts in in its route file", missing.length === 0, missing);
check("no route opts in that isn't allowlisted", extra.length === 0, extra);
["social/publish", "social/posts", "youtube"].forEach((d) => {
  const files = walk(join(apiDir, ...d.split("/")));
  check(`api/${d}/** never opts in`, files.every((f) => !/allowMetaReview/.test(readFileSync(f, "utf8"))));
});

// ─── 3. isMetaReviewUser truth table ────────────────────────────────────────

type Meta = Record<string, unknown> | null | undefined;
const u = (app_metadata: Meta) => ({ app_metadata });
const TABLE: [string, Meta, boolean][] = [
  ["no user metadata", undefined, false],
  ["null metadata", null, false],
  ["plain broker", {}, false],
  ["meta_review without demo", { meta_review: true }, false],
  ["demo only (read-only demo)", { demo: true }, false],
  ["demo + demo_rw (filming)", { demo: true, demo_rw: true }, false],
  ["demo + meta_review", { demo: true, meta_review: true }, true],
  ["demo + meta_review + demo_rw false", { demo: true, meta_review: true, demo_rw: false }, true],
  ["demo + meta_review + demo_rw (both)", { demo: true, meta_review: true, demo_rw: true }, false],
  ["meta_review as a string", { demo: true, meta_review: "true" }, false],
  ["demo as a string", { demo: "true", meta_review: true }, false],
  ["meta_review false", { demo: true, meta_review: false }, false],
];
TABLE.forEach(([name, meta, want]) => check(`isMetaReviewUser: ${name} → ${want}`, isMetaReviewUser(u(meta)) === want));
check("isMetaReviewUser(null) → false", isMetaReviewUser(null) === false);
check("a Meta review user is still a demo user", isDemoUser(u({ demo: true, meta_review: true })));
check("a Meta review user is not the writable demo", !isWritableDemoUser(u({ demo: true, meta_review: true })));

// Token claims (the middleware's unverified read) agree with the table.
function token(payload: unknown): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
}
TABLE.forEach(([name, meta, want]) => {
  const c = accessTokenDemoClaims(token(meta === undefined ? {} : { app_metadata: meta }));
  check(`token claims: ${name} → metaReview ${want}`, c.metaReview === want, c);
});
check("token claims: malformed → all false", JSON.stringify(accessTokenDemoClaims("x.y")) === JSON.stringify({ demo: false, demoRw: false, metaReview: false }));

// ─── 4. layer 1 (middleware decision) ───────────────────────────────────────

const PLAIN = { demo: true, demoRw: false, metaReview: false };
const FILMING = { demo: true, demoRw: true, metaReview: false };
const REVIEW = { demo: true, demoRw: false, metaReview: true };
const BROKER = { demo: false, demoRw: false, metaReview: false };

const allowedWrites: [string, string][] = [];
INTENDED.forEach(([p, ms]) => ms.filter((m) => m !== "GET").forEach((m) => allowedWrites.push([m, p])));
allowedWrites.forEach(([m, p]) => {
  check(`layer 1: Meta review may ${m} ${p}`, demoApiRequestAllowed(REVIEW, p, m));
  check(`layer 1: read-only demo refused ${m} ${p}`, !demoApiRequestAllowed(PLAIN, p, m));
  check(`layer 1: filming account refused ${m} ${p}`, !demoApiRequestAllowed(FILMING, p, m));
  check(`layer 1: broker unaffected ${m} ${p}`, demoApiRequestAllowed(BROKER, p, m));
});
const NOT_ALLOWED: [string, string][] = [
  ["POST", "/api/social/publish"],
  ["POST", "/api/social/posts"],
  ["PUT", "/api/social/connections"],
  ["PATCH", "/api/social/connections"],
  ["DELETE", "/api/publish"],
  ["POST", "/api/publish/targets"],
  ["POST", "/api/publish/status"],
  ["POST", "/api/meta/connect"],
  ["POST", "/api/meta/data-deletion"],
  ["POST", "/api/listings"],
  ["PATCH", `/api/listings/${ID}`],
  ["POST", "/api/photos/upload-target"],
  ["POST", "/api/photos/delete"],
  ["POST", "/api/videos/upload-url"],
  ["POST", `/api/reel-service/jobs/${ID}/caption`],
  ["POST", "/api/reels/claim"],
  ["DELETE", `/api/youtube/channels`],
  ["POST", "/api/youtube/connect"],
  ["POST", "/api/billing/checkout"],
  ["POST", "/api/e/signin"],
  ["POST", `/api/listings/${ID}/send-to-client`],
  ["POST", `/api/admin/listings/${ID}/publish-site`],
  ["POST", "/dashboard/reels"],
];
NOT_ALLOWED.forEach(([m, p]) => check(`layer 1: Meta review refused ${m} ${p}`, !demoApiRequestAllowed(REVIEW, p, m)));
// The filming account's own list is not opened to the Meta review account.
DEMO_RW_ALLOW.forEach((a) => {
  const sample = a.pattern.source.replace(/\\\//g, "/").replace(/^\^/, "").replace(/\$$/, "").replace(/\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}/g, ID2);
  a.methods.forEach((m) => check(`layer 1: Meta review refused filming route ${m} ${sample}`, !demoApiRequestAllowed(REVIEW, sample, m)));
});
// A token carrying both claims gets the filming list only, never the Meta review list.
check("layer 1: demo_rw + meta_review token refused POST /api/publish", !demoApiRequestAllowed({ demo: true, demoRw: true, metaReview: true }, "/api/publish", "POST"));
check("layer 1: GET always passes for the Meta review account", demoApiRequestAllowed(REVIEW, "/api/social/posts", "GET"));

// ─── 5. layer 3 (route guards) ──────────────────────────────────────────────

const plainUser = u({ demo: true });
const filmingUser = u({ demo: true, demo_rw: true });
const reviewUser = u({ demo: true, meta_review: true });
const bothUser = u({ demo: true, demo_rw: true, meta_review: true });
const brokerUser = u({});
check("demoGuard(review) default → 403", demoGuard(reviewUser)?.status === 403);
check("demoGuard(review, allowWritableDemo) → 403", demoGuard(reviewUser, { allowWritableDemo: true })?.status === 403);
check("demoGuard(review, allowMetaReview) → pass", demoGuard(reviewUser, { allowMetaReview: true }) === null);
check("demoGuard(read-only demo, allowMetaReview) → 403", demoGuard(plainUser, { allowMetaReview: true })?.status === 403);
check("demoGuard(filming, allowMetaReview) → 403", demoGuard(filmingUser, { allowMetaReview: true })?.status === 403);
check("demoGuard(demo_rw + meta_review, allowMetaReview) → 403", demoGuard(bothUser, { allowMetaReview: true })?.status === 403);
check("demoGuard(broker, allowMetaReview) → pass", demoGuard(brokerUser, { allowMetaReview: true }) === null);
check("demoGuard 403 carries the demo header", demoGuard(reviewUser)?.headers.get("x-demo-readonly") === "1");

// socialViewer's decision.
check("flags are still off (SOCIAL_PUBLISHING_FOR_BROKERS)", SOCIAL_PUBLISHING_FOR_BROKERS === false);
check("flags are still off (PUBLISH_FOR_BROKERS)", PUBLISH_FOR_BROKERS === false);
const sa = (over: Partial<Parameters<typeof socialAccess>[0]>) => socialAccess({
  metaConfigured: true, demo: false, metaReviewUser: false, role: "broker", allowMetaReview: false, ...over,
});
check("social: Meta review on an opted-in route → allowed", sa({ demo: true, metaReviewUser: true, allowMetaReview: true }).allowed);
check("social: Meta review on an opted-in route → metaReview, not admin",
  sa({ demo: true, metaReviewUser: true, allowMetaReview: true }).metaReview && !sa({ demo: true, metaReviewUser: true, allowMetaReview: true }).isAdmin);
check("social: Meta review on any other route → refused", !sa({ demo: true, metaReviewUser: true }).allowed);
check("social: Meta review with Meta not configured → refused", !sa({ demo: true, metaReviewUser: true, allowMetaReview: true, metaConfigured: false }).allowed);
check("social: Meta review whose profile is admin → refused", !sa({ demo: true, metaReviewUser: true, allowMetaReview: true, role: "admin" }).allowed);
check("social: Meta review whose profile is an assistant → refused", !sa({ demo: true, metaReviewUser: true, allowMetaReview: true, role: "assistant" }).allowed);
check("social: Meta review with no profile role → refused", !sa({ demo: true, metaReviewUser: true, allowMetaReview: true, role: null }).allowed);
check("social: read-only demo on an opted-in route → refused", !sa({ demo: true, allowMetaReview: true }).allowed);
check("social: meta_review claim without demo is just a broker (refused today)", !sa({ metaReviewUser: true, allowMetaReview: true }).allowed && !sa({ metaReviewUser: true, allowMetaReview: true }).metaReview);
check("social: broker unchanged (refused while the flag is off)", !sa({ allowMetaReview: true }).allowed);
check("social: admin unchanged (allowed)", sa({ role: "admin" }).allowed && sa({ role: "admin", allowMetaReview: true }).allowed);
check("social: demo admin still refused", !sa({ role: "admin", demo: true, allowMetaReview: true }).allowed);

// publishViewer's decision.
const pa = (over: Partial<Parameters<typeof publishAccess>[0]>) => publishAccess({
  isAdmin: false, isBroker: true, demo: false, metaReview: false, socialAllowed: false, ...over,
});
const rev = pa({ demo: true, metaReview: true, socialAllowed: true });
check("publish: Meta review → panel, Facebook + Instagram, no YouTube", rev.panel && rev.types.facebook && rev.types.instagram && !rev.types.youtube, rev);
const revOff = pa({ demo: true, metaReview: true, socialAllowed: false });
check("publish: Meta review with Meta not configured → panel only, no channels", revOff.panel && !revOff.types.facebook && !revOff.types.youtube, revOff);
check("publish: read-only demo → no panel", !pa({ demo: true }).panel);
check("publish: filming / any demo without metaReview → no panel", !pa({ demo: true, isAdmin: true, socialAllowed: true }).panel);
check("publish: broker unchanged (no panel while the flag is off)", !pa({}).panel);
const adm = pa({ isAdmin: true, isBroker: false, socialAllowed: true });
check("publish: admin unchanged (panel, YouTube, Facebook)", adm.panel && adm.types.youtube && adm.types.facebook, adm);

console.log("");
console.log(failed ? `${failed} check(s) FAILED` : "All checks passed.");
process.exit(failed ? 1 : 0);
