import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";
import { REVIEW_ACCOUNTS, isReviewKind } from "@/lib/demo";
import {
  REVIEW_DEFAULT_PERIOD, REVIEW_DEFAULT_PHOTOS, inputProblems, readReviewState, seedReviewAccount,
} from "@/lib/metaReview/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Copies up to 6 photos, then makes their thumbnails (none started after 90 s).
export const maxDuration = 300;

/**
 * /api/admin/meta-review/seed — the review accounts, Meta's and Google's
 * (admins only; driven from /admin/meta-review). See src/lib/metaReview/seed.ts.
 *   GET ?kind=meta|google            what exists now (no secrets)
 *   POST { kind, password, reelKey }  create or reset that account
 * The password is handed to the seed and nowhere else: never log the body,
 * never put it in an answer.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const kind = req.nextUrl.searchParams.get("kind");
  if (!isReviewKind(kind)) return NextResponse.json({ error: "Unknown account." }, { status: 400 });
  try {
    return NextResponse.json(await readReviewState(auth.admin, kind));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read the account." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as { kind?: unknown; password?: unknown; reelKey?: unknown } | null;
  const kind = body?.kind;
  if (!isReviewKind(kind)) return NextResponse.json({ ok: false, error: "Unknown account." }, { status: 400 });
  const inputs = {
    password: typeof body?.password === "string" ? body.password : "",
    reelKey: typeof body?.reelKey === "string" ? body.reelKey.trim() : "",
    photos: REVIEW_DEFAULT_PHOTOS,
    period: REVIEW_DEFAULT_PERIOD,
  };
  const problems = inputProblems(inputs);
  if (problems.length) return NextResponse.json({ ok: false, error: problems.join(" ") }, { status: 400 });

  try {
    const done = await seedReviewAccount({ kind, svc: auth.admin, ...inputs });
    return NextResponse.json({ ok: true, email: REVIEW_ACCOUNTS[kind].email, steps: done.steps, reelBytes: done.reelBytes });
  } catch (e) {
    const message = e instanceof Error ? e.message : "The account couldn't be set up.";
    // No message carries the password today; this keeps it that way if a service ever echoes it.
    return NextResponse.json({ ok: false, error: message.split(inputs.password).join("(password)") }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
