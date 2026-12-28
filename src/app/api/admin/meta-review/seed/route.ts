import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";
import { META_REVIEW_EMAIL } from "@/lib/demo";
import {
  META_REVIEW_DEFAULT_PERIOD, META_REVIEW_DEFAULT_PHOTOS, inputProblems, readMetaReviewState, seedMetaReviewAccount,
} from "@/lib/metaReview/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Copies up to 6 photos, then makes their thumbnails (none started after 90 s).
export const maxDuration = 300;

/**
 * /api/admin/meta-review/seed — the Meta review account (admins only; driven
 * from /admin/meta-review). See src/lib/metaReview/seed.ts.
 *   GET                       what exists now (no secrets)
 *   POST { password, reelKey } create or reset the account
 * The password is handed to the seed and nowhere else: never log the body,
 * never put it in an answer.
 */
export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  try {
    return NextResponse.json(await readMetaReviewState(auth.admin));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read the account." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as { password?: unknown; reelKey?: unknown } | null;
  const inputs = {
    password: typeof body?.password === "string" ? body.password : "",
    reelKey: typeof body?.reelKey === "string" ? body.reelKey.trim() : "",
    photos: META_REVIEW_DEFAULT_PHOTOS,
    period: META_REVIEW_DEFAULT_PERIOD,
  };
  const problems = inputProblems(inputs);
  if (problems.length) return NextResponse.json({ ok: false, error: problems.join(" ") }, { status: 400 });

  try {
    const done = await seedMetaReviewAccount({ svc: auth.admin, ...inputs });
    return NextResponse.json({ ok: true, email: META_REVIEW_EMAIL, steps: done.steps, reelBytes: done.reelBytes });
  } catch (e) {
    const message = e instanceof Error ? e.message : "The account couldn't be set up.";
    // No message carries the password today; this keeps it that way if a service ever echoes it.
    return NextResponse.json({ ok: false, error: message.split(inputs.password).join("(password)") }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
