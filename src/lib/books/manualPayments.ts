/**
 * Recording a payment by hand — the one path for Record payment on an invoice
 * and for Confirm in Payments to match, so totals, the waived card fee, the
 * "Paid · Zelle" label and the receipt come out the same either way.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BillingStaff } from "./staff";
import { loadInvoice, recalcInvoice } from "./invoices";
import { loadClientContacts } from "./contacts";
import { sendReceiptEmail } from "./receiptEmail";
import { greetingFirstName, invoiceRecipients, type PaymentMethod } from "./types";

export type NewPayment = {
  invoiceId: string;
  method: PaymentMethod;
  amount: number;
  paidOn: string;
  reference: string | null;
  note: string | null;
  source: "manual" | "bank_alert";
  externalId?: string;
};

export type InsertedPayment = { id: string; invoice_id: string };

/**
 * Insert payments in ONE statement (all or none), then recalculate each
 * invoice. The caller has already checked that the invoices are this login's
 * own and open. billing_recalc_invoice decides paid / part paid and waives
 * the card fee.
 */
export async function insertPayments(
  admin: SupabaseClient,
  staff: BillingStaff,
  list: NewPayment[]
): Promise<{ rows: InsertedPayment[]; error: { code?: string; message?: string } | null; recalcError: string | null }> {
  const { data, error } = await admin.from("billing_payments").insert(list.map((p) => {
    const row: Record<string, unknown> = {
      invoice_id: p.invoiceId,
      owner_id: staff.profileId,
      method: p.method,
      amount: p.amount,
      paid_on: p.paidOn,
      reference: p.reference,
      note: p.note,
      source: p.source,
      created_by: staff.profileId,
    };
    if (p.externalId) row.external_id = p.externalId;
    return row;
  })).select("id, invoice_id");
  if (error) return { rows: [], error, recalcError: null };
  let recalcError: string | null = null;
  for (let i = 0; i < list.length; i++) recalcError = (await recalcInvoice(admin, list[i].invoiceId)) ?? recalcError;
  return { rows: (data ?? []) as InsertedPayment[], error: null, recalcError };
}

export type Receipt = { receipt_sent: boolean; receipt_failed: boolean; receipt_message: string };

/** Best-effort receipt after a manual payment. Never throws. */
export async function manualReceipt(
  admin: SupabaseClient,
  staff: BillingStaff,
  invoiceId: string,
  p: { amount: number; paidOn: string; method: PaymentMethod }
): Promise<Receipt> {
  try {
    const fresh = await loadInvoice(admin, staff, invoiceId);
    if (!("bundle" in fresh)) {
      return { receipt_sent: false, receipt_failed: true, receipt_message: "Payment recorded, but the receipt wasn't sent (the invoice couldn't be reloaded)." };
    }
    const b = fresh.bundle;
    if (b.invoice.is_test) return { receipt_sent: false, receipt_failed: false, receipt_message: "Payment recorded. Test invoice, so no receipt was sent." };
    if (b.invoice.status !== "paid") return { receipt_sent: false, receipt_failed: false, receipt_message: "Payment recorded. Still part paid, so no receipt was sent." };
    const to = invoiceRecipients(b.invoice);
    if (!to.length) return { receipt_sent: false, receipt_failed: true, receipt_message: "Payment recorded, but no receipt went out: this invoice was never emailed to anyone." };
    const contacts = await loadClientContacts(admin, b.invoice.client_id);
    const greet = greetingFirstName(to, b.client, contacts);
    // sendReceiptEmail logs to email_log (billing_receipt, sentBy billing_manual).
    const err = await sendReceiptEmail(b, to, { amount: p.amount, paidOn: p.paidOn, method: p.method, via: "", source: "manual" }, greet);
    if (err) {
      console.warn(`[billing-pay] manual receipt for ${invoiceId} failed: ${err}`);
      return { receipt_sent: false, receipt_failed: true, receipt_message: "Payment recorded, but the receipt email didn't go out. You can resend the invoice instead." };
    }
    return { receipt_sent: true, receipt_failed: false, receipt_message: `Payment recorded. Receipt emailed to ${to.join(", ")}.` };
  } catch (e) {
    console.warn(`[billing-pay] manual receipt for ${invoiceId} failed: ${e instanceof Error ? e.message : String(e)}`);
    return { receipt_sent: false, receipt_failed: true, receipt_message: "Payment recorded, but the receipt email didn't go out." };
  }
}
