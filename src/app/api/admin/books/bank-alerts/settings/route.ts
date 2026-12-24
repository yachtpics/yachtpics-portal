import { NextRequest, NextResponse } from "next/server";
import { bad, dbError } from "@/lib/books/api";
import { requireBankAlerts } from "@/lib/books/bankAuth";
import { cleanSkipPrefixes } from "@/lib/books/bankMatch";

export const runtime = "nodejs";

// PATCH { skip_prefixes: string[] } — this login's own list. Applies to alerts that arrive from now on.
export async function PATCH(req: NextRequest) {
  const auth = await requireBankAlerts();
  if (auth.error) return auth.error;
  const body = (await req.json().catch(() => null)) as { skip_prefixes?: unknown } | null;
  const clean = cleanSkipPrefixes(body?.skip_prefixes);
  if ("error" in clean) return bad(clean.error);
  const { error } = await auth.admin.from("billing_bank_alert_settings")
    .update({ bank_alert_skip_prefixes: clean.list, updated_at: new Date().toISOString() })
    .eq("profile_id", auth.staff.profileId);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, skip_prefixes: clean.list });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
