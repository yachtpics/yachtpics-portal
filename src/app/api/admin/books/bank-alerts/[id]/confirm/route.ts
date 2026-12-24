import { NextRequest, NextResponse } from "next/server";
import { cleanText } from "@/lib/books/staff";
import { bad, isUuid } from "@/lib/books/api";
import { requireBankAlerts } from "@/lib/books/bankAuth";
import { confirmBankAlert } from "@/lib/books/bankAlerts";

export const runtime = "nodejs";

// POST { invoice_ids, part_payment?, email_receipt?, note? } — record this
// alert's payment on the invoice(s) picked. Method, amount, date and reference
// come from the alert; email_receipt and note work as on Record payment.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireBankAlerts();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return bad("Which alert?");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Array.isArray(body.invoice_ids)) return bad("Pick an invoice first.");
  const ids = body.invoice_ids as unknown[];
  if (!ids.every(isUuid)) return bad("Invoice not found.", 404);
  try {
    const r = await confirmBankAlert(auth.admin, auth.staff, params.id, {
      invoiceIds: ids as string[],
      partPayment: body.part_payment === true,
      emailReceipt: body.email_receipt === true,
      note: cleanText(body.note, 1000),
    });
    if ("error" in r) return bad(r.error, r.status);
    return NextResponse.json(r);
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Something went wrong.", 500);
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
