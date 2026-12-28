import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "No invoice needed" on one boat — ADMIN ONLY. Keeps a boat billed outside
 * the Portal off the daily open items email (src/lib/openItems.ts).
 *
 * POST { noInvoiceNeeded: boolean } → { noInvoiceNeeded }
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  let body: { noInvoiceNeeded?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body?.noInvoiceNeeded !== "boolean") {
    return NextResponse.json({ error: "noInvoiceNeeded must be true or false" }, { status: 400 });
  }
  const { data, error } = await auth.admin
    .from("listings")
    .update(body.noInvoiceNeeded
      ? { no_invoice_needed_at: new Date().toISOString(), no_invoice_needed_by: auth.userId }
      : { no_invoice_needed_at: null, no_invoice_needed_by: null })
    .eq("id", params.id)
    .select("no_invoice_needed_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Couldn't save that (has migration 20261228 been applied?)" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  return NextResponse.json({ noInvoiceNeeded: !!data.no_invoice_needed_at });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
