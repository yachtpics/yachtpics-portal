/**
 * Seed (or re-assert) a REVIEW account, by hand:
 *   --kind=meta (the default)  Meta's App Review reviewers: Facebook / Instagram
 *   --kind=google              Google's OAuth verification reviewers: YouTube
 * See docs/meta-setup.md, "Meta review account" and "Google review account",
 * and META_REVIEW_ALLOW / GOOGLE_REVIEW_ALLOW in src/lib/demo.ts.
 *
 * The normal way is the Portal page /admin/meta-review, which runs the same code
 * where every key already is. This is the alternative, run by hand.
 *
 * Writes LIVE data with the service role. Idempotent: run it again to reset the password, the claims, the
 * profile and the reel; nothing is duplicated.
 *
 * Inputs (environment; nothing secret is ever printed or stored in plain text):
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   required
 *   (with --kind=google the next two are GOOGLE_REVIEW_PASSWORD and GOOGLE_REVIEW_REEL_KEY)
 *   META_REVIEW_PASSWORD   required, 12+ characters — the password the
 *                          reviewers get. Sent only to Supabase Auth (which
 *                          stores a hash). Never logged.
 *   META_REVIEW_REEL_KEY   required (or --reel-key=…) — the key of a finished
 *                          vertical 9:16 MP4, 3–90 s, in the private R2 VIDEO
 *                          bucket (R2_VIDEO_BUCKET), e.g.
 *                          reel-service/samples/sample-yacht.mp4
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_VIDEO_BUCKET
 *                          needed to check the reel exists, and to copy the
 *                          demo's photos when they live on R2 (R2_PHOTO_BUCKET
 *                          if the Portal sets it).
 * Flags:
 *   --kind=KIND      meta (default) or google
 *   --reel-key=KEY   instead of META_REVIEW_REEL_KEY / GOOGLE_REVIEW_REEL_KEY
 *   --photos=N       how many of the demo boat's photos to copy (default 6, max 12)
 *   --period=YYYY-MM the reel's Reel Service month (default 2025-01: before the
 *                    service existed, so it never shows on a current month of
 *                    Admin → Reel Service)
 *   --sign-out       also end every session of this account (e.g. after approval)
 *   --check-inputs   check the inputs above and stop (no network, no writes)
 *
 * Run from the portal root (Node 20.6+ reads the env file itself):
 *   npx tsx --env-file=.env.local scripts/meta_review_seed.ts --reel-key=reel-service/samples/sample-yacht.mp4
 *   npx tsx --env-file=.env.local scripts/meta_review_seed.ts --kind=google --reel-key=reel-service/samples/sample-yacht.mp4
 *
 * What it does, step by step: src/lib/metaReview/seed.ts (this file only reads
 * the inputs and prints).
 * It never writes to the read-only demo, the filming account or anyone else.
 */
import { createClient } from "@supabase/supabase-js";
import { REVIEW_ACCOUNTS, isReviewKind, type ReviewKind } from "../src/lib/demo";
import {
  REVIEW_DEFAULT_PERIOD, REVIEW_DEFAULT_PHOTOS, inputProblems, seedReviewAccount,
  type ReviewInputs, type ReviewInputWords,
} from "../src/lib/metaReview/seed";

type Inputs = ReviewInputs & { kind: ReviewKind; url: string; key: string; signOut: boolean; checkOnly: boolean };

const PASSWORD_ENV: Record<ReviewKind, string> = { meta: "META_REVIEW_PASSWORD", google: "GOOGLE_REVIEW_PASSWORD" };
const REEL_ENV: Record<ReviewKind, string> = { meta: "META_REVIEW_REEL_KEY", google: "GOOGLE_REVIEW_REEL_KEY" };

function wordsFor(kind: ReviewKind): ReviewInputWords {
  return {
    noPassword: `${PASSWORD_ENV[kind]} is not set.`,
    password: PASSWORD_ENV[kind],
    noReel: `No reel: set ${REEL_ENV[kind]} or pass --reel-key=KEY.`,
    photos: "--photos",
    period: "--period",
  };
}

function arg(name: string): string | null {
  const hit = process.argv.slice(2).filter((a) => a === `--${name}` || a.startsWith(`--${name}=`))[0];
  if (!hit) return null;
  return hit.indexOf("=") >= 0 ? hit.slice(hit.indexOf("=") + 1) : "";
}

function readInputs(): Inputs | null {
  const kind = arg("kind") ?? "meta";
  if (!isReviewKind(kind)) {
    console.error("input: --kind must be meta or google.");
    return null;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const seed: ReviewInputs = {
    password: process.env[PASSWORD_ENV[kind]] ?? "",
    reelKey: (arg("reel-key") || process.env[REEL_ENV[kind]] || "").trim(),
    photos: Number(arg("photos") ?? String(REVIEW_DEFAULT_PHOTOS)),
    period: arg("period") || REVIEW_DEFAULT_PERIOD,
  };
  const problems: string[] = [];
  if (!url) problems.push("NEXT_PUBLIC_SUPABASE_URL is not set.");
  if (!key) problems.push("SUPABASE_SERVICE_ROLE_KEY is not set.");
  problems.push(...inputProblems(seed, wordsFor(kind)));
  if (problems.length) {
    problems.forEach((p) => console.error(`input: ${p}`));
    return null;
  }
  return { ...seed, kind, url, key, signOut: arg("sign-out") !== null, checkOnly: arg("check-inputs") !== null };
}

async function main(): Promise<number> {
  const inputs = readInputs();
  if (!inputs) return 2;
  if (inputs.checkOnly) {
    console.log(`Inputs look right for the ${REVIEW_ACCOUNTS[inputs.kind].label}. Nothing was contacted or written (--check-inputs).`);
    return 0;
  }
  const svc = createClient(inputs.url, inputs.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const done = await seedReviewAccount({
    kind: inputs.kind, svc, password: inputs.password, reelKey: inputs.reelKey, photos: inputs.photos, period: inputs.period,
    signOut: inputs.signOut, log: (m) => console.log(`- ${m}`),
  });

  console.log("");
  console.log(`${REVIEW_ACCOUNTS[inputs.kind].label} ready.`);
  console.log(`  user     ${done.userId}`);
  console.log(`  listing  ${done.listingId}`);
  console.log(`  reel     ${done.reelJobId}`);
  console.log(`  sign in  https://portal.yachtpics.com/auth/login  as ${REVIEW_ACCOUNTS[inputs.kind].email} with ${PASSWORD_ENV[inputs.kind]}`);
  return 0;
}

if (require.main === module) {
  main().then((code) => process.exit(code), (e) => {
    console.error(`Stopped: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
