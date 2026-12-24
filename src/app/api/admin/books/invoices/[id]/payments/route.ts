import { NextRequest, NextResponse } from "next/server";
import { cleanText, requireBillingStaff } from "@/lib/books/staff";
import { bad, dbError, isDate, isUuid } from "@/lib/books/api";
import { loadInvoice, recalcInvoice } from "@/lib/books/invoices";
import { insertPayments, manualReceipt } from "@/lib/books/manualPayments";
import { alertOfPayment, releaseAlert } from "@/lib/books/bankAlerts";
import { isHandRecorded, PAYMENT_METHODS, todayET, type PaymentMethod } from "@/lib/books/types";

export const runtime = "nodejs";

type Ctx = { params: { id: string } };

// POST — record a manual payment. Body: { method, amount, paid_on?, reference?, note?, email_receipt? }.
// email_receipt (default false when left out): if the payment leaves the
// invoice paid in full, email the receipt (paid PDF attached) to the people the
// invoice went to. Part payments and test invoices never send one. A failed
// email never fails the recording: the answer is { ok, receipt_sent,
// receipt_failed, receipt_message } and the dialog shows the message.
// A negative amount records a refund. Phase 3 (Stripe / PayPal) writes rows
// here with source 'stripe' | 'paypal' and then calls billing_recalc_invoice.
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = await requireBillingStaff();
  if (auth.error) return auth.error;
  const { admin, staff } = auth;
  const r = await loadInvoice(admin, staff, params.id);
  if ("notReady" in r) return dbError({ code: "42P01" });
  if ("notFound" in r) return bad("Invoice not found.", 404);
  if ("error" in r) return bad(r.error, 500);
  const inv = r.bundle.invoice;
  if (inv.status === "draft") return bad("Send the invoice (or mark it sent) before recording a payment.");
  if (inv.status === "void") return bad("This invoice is void.");

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("Invalid request body");
  const method = body.method as PaymentMethod;
  if (PAYMENT_METHODS.indexOf(method) === -1) return bad("Pick how it was paid.");
  const amount = Math.round(Number(String(body.amount ?? "").replace(/[$,\s]/g, "")) * 100) / 100;
  if (!isFinite(amount) || amount === 0 || Math.abs(amount) > 1e8) return bad("Enter the amount paid.");
  const paidOn = isDate(body.paid_on) ? (body.paid_on as string) : todayET();

  const rec = await insertPayments(admin, staff, [{
    invoiceId: inv.id,
    method,
    amount,
    paidOn,
    reference: cleanText(body.reference, 200),
    note: cleanText(body.note, 1000),
    source: "manual",
  }]);
  if (rec.error) return dbError(rec.error);
  if (rec.recalcError) return bad(rec.recalcError, 500);

  if (body.email_receipt !== true) return NextResponse.json({ ok: true, receipt_sent: false, receipt_failed: false, receipt_message: null });
  const receipt = await manualReceipt(admin, staff, inv.id, { amount, paidOn, method });
  return NextResponse.json({ ok: true, ...receipt });
}

// DELETE ?paymentId= — remove a manual payment recorded by mistake. One that
// came from a bank alert puts the alert back in Payments to match.
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = await requireBillingStaff();
  if (auth.error) return auth.error;
  const { admin, staff } = auth;
  const pid = req.nextUrl.searchParams.get("paymentId");
  if (!isUuid(pid)) return bad("Which payment?");
  const r = await loadInvoice(admin, staff, params.id);
  if ("notReady" in r) return dbError({ code: "42P01" });
  if ("notFound" in r) return bad("Invoice not found.", 404);
  if ("error" in r) return bad(r.error, 500);
  const p = r.bundle.payments.filter((x) => x.id === pid)[0];
  if (!p) return bad("Payment not found.", 404);
  if (!isHandRecorded(p.source)) return bad("Card and PayPal payments are removed by refunding them, not here.");
  const alertId = p.source === "bank_alert" ? await alertOfPayment(admin, staff, pid) : null;
  const { error } = await admin.from("billing_payments").delete().eq("id", pid).eq("invoice_id", r.bundle.invoice.id).eq("owner_id", staff.profileId);
  if (error) return dbError(error);
  const rc = await recalcInvoice(admin, r.bundle.invoice.id);
  if (rc) return bad(rc, 500);
  if (alertId) await releaseAlert(admin, staff, alertId, r.bundle.invoice.client_id);
  return NextResponse.json({ ok: true });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
