import { NextRequest, NextResponse } from "next/server";
import { cleanText } from "@/lib/books/staff";
import { bad, isUuid } from "@/lib/books/api";
import { requireBankAlerts } from "@/lib/books/bankAuth";
import { moveAlert } from "@/lib/books/bankAlerts";

export const runtime = "nodejs";

// PATCH { action: "dismiss" | "restore", note? } — "Not an invoice", or bring one back.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireBankAlerts();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return bad("Which alert?");
  const body = (await req.json().catch(() => null)) as { action?: unknown; note?: unknown } | null;
  const action = body?.action;
  if (action !== "dismiss" && action !== "restore") return bad("Invalid request body");
  const r = await moveAlert(auth.admin, auth.staff, params.id, action, cleanText(body?.note, 500));
  if ("error" in r) return bad(r.error, r.status);
  return NextResponse.json({ ok: true });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
