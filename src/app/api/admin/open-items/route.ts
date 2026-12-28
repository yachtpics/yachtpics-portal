import { NextResponse } from "next/server";
import { requireBillingStaff } from "@/lib/books/staff";
import { openItemsEmail } from "@/lib/openItems";
import { lastOpenItemsSentAt, loadOpenItems, sendOpenItems } from "@/lib/openItemsServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The "Portal open items" email, for /admin/open-items — OWNER ONLY (his clients and invoices; the two books stay separate).
 *
 * GET  → { subject, title, sections, footer, lastSentAt }, read live
 * POST → sends it to the owner now (no hour check, no once-a-day check)
 */
export async function GET() {
  const auth = await requireBillingStaff({ ownerOnly: true });
  if (auth.error) return auth.error;
  try {
    const [items, lastSentAt] = await Promise.all([
      loadOpenItems(auth.admin),
      lastOpenItemsSentAt(auth.admin).catch(() => null),
    ]);
    const { subject, title, sections, footer } = openItemsEmail(items);
    return NextResponse.json({ subject, title, sections, footer, lastSentAt }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: `Couldn't read the open items: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }
}

export async function POST() {
  const auth = await requireBillingStaff({ ownerOnly: true });
  if (auth.error) return auth.error;
  const result = await sendOpenItems(auth.admin, { trigger: "manual", sentBy: auth.staff.profileId });
  if (result.ok) return NextResponse.json(result);
  const error = result.emailError
    ? `The email didn't go out: ${result.emailError}`
    : `Couldn't read the open items, so a "could not be read" email went out instead: ${result.loadError}`;
  return NextResponse.json({ ...result, error }, { status: 500 });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
