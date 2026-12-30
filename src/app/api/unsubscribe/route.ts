import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { WEEKLY_LIST } from "@/lib/unsubscribe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Marketing-email opt-out by token. Handles two callers:
//  1. Mail clients (Gmail/Yahoo) hitting List-Unsubscribe one-click → POST.
//  2. Our own /unsubscribe page button → POST (with optional action=resubscribe).
// GET intentionally does NOT change state, so link scanners that pre-fetch the
// footer link can't silently unsubscribe a broker.

function service() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

/** list=weekly is the weekly "Just photographed" email alone; anything else is tips, announcements and reminders. */
function columnFor(req: NextRequest): "digest_opt_out" | "email_opt_out" {
  return req.nextUrl.searchParams.get("list") === WEEKLY_LIST ? "digest_opt_out" : "email_opt_out";
}

async function setOptOut(token: string, optOut: boolean, column: "digest_opt_out" | "email_opt_out"): Promise<boolean> {
  if (!token) return false;
  const { data, error } = await service()
    .from("profiles")
    .update({ [column]: optOut })
    .eq("unsubscribe_token", token)
    .select("id")
    .maybeSingle();
  return !error && !!data;
}

export async function POST(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const action = req.nextUrl.searchParams.get("action");
  const optOut = action !== "resubscribe";
  const ok = await setOptOut(token, optOut, columnFor(req));
  if (!ok) return NextResponse.json({ error: "Invalid or expired link" }, { status: 400 });
  return NextResponse.json({ ok: true, optedOut: optOut });
}

// For convenience, a GET with a token returns current status without changing it.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  if (!token) return NextResponse.json({ error: "Missing token" }, { status: 400 });
  const { data } = await service()
    .from("profiles")
    .select("*")
    .eq("unsubscribe_token", token)
    .maybeSingle();
  if (!data) return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  return NextResponse.json({ optedOut: (data as Record<string, unknown>)[columnFor(req)] === true });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
