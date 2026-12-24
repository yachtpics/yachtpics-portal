/**
 * A forwarded bank alert arriving by email (Resend inbound). Called by
 * /api/webhooks/resend-inbound after the signature check. Anything that isn't
 * a bank alert sent to a login's private address is ignored. This only files
 * alerts; it never touches an invoice.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { looksLikeAlertSubject, readAlertEmail } from "./bankMatch";
import { settingsByToken, storeAlert, storeUnreadable, type BankSettings } from "./bankAlerts";

export type InboundEvent = { email_id?: unknown; to?: unknown; cc?: unknown; bcc?: unknown; subject?: unknown };
export type InboundEmail = { to?: unknown; cc?: unknown; bcc?: unknown; subject?: string | null; text?: string | null; html?: string | null; headers?: unknown };

/** Every pay-<token>@ in these values (address lists, header values). */
export function addressTokens(values: unknown[]): string[] {
  const out: string[] = [];
  const all = JSON.stringify(values) ?? "";
  const re = /\bpay-([a-z0-9]{24,64})@/gi;
  let m = re.exec(all);
  while (m) {
    const t = m[1].toLowerCase();
    if (out.indexOf(t) === -1) out.push(t);
    m = re.exec(all);
  }
  return out;
}

async function findLogin(admin: SupabaseClient, tokens: string[]): Promise<BankSettings | null> {
  for (let i = 0; i < Math.min(tokens.length, 5); i++) {
    const s = await settingsByToken(admin, tokens[i]);
    if (s) return s;
  }
  return null;
}

/** Returns a short word for the log. Throws only on a database error (the route logs it and still answers 200). */
export async function handleInboundEmail(admin: SupabaseClient, ev: InboundEvent, fetchEmail: (id: string) => Promise<InboundEmail | null>): Promise<string> {
  const emailId = typeof ev.email_id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(ev.email_id) ? ev.email_id : null;
  if (!emailId) return "no email id";
  const subject = typeof ev.subject === "string" ? ev.subject : "";
  const tokens = addressTokens([ev.to, ev.cc, ev.bcc]);
  // A REDIRECTED email keeps the original To line, so the private address may
  // only be in the delivery headers. Worth a look only if it's titled like an alert.
  if (!tokens.length && !looksLikeAlertSubject(subject)) return "ignored: not for a billing address";
  let login = tokens.length ? await findLogin(admin, tokens) : null;
  if (tokens.length && !login) return "ignored: unknown address";

  const email = await fetchEmail(emailId);
  if (!email) {
    if (!login) return "could not fetch the email, and no known address on it";
    if (!looksLikeAlertSubject(subject)) return "could not fetch the email";
    const err = await storeUnreadable(admin, login.profileId, "A bank alert arrived, but its text couldn't be loaded. Find it in your inbox and add it by hand.", emailId);
    return err ? `could not save: ${err}` : "saved as unreadable (text not available)";
  }
  if (!login) login = await findLogin(admin, addressTokens([email.to, email.cc, email.bcc, email.headers]));
  if (!login) return "ignored: unknown address";

  const read = readAlertEmail({ subject: email.subject || subject, text: email.text, html: email.html });
  if (read.kind === "ignore") return "ignored: not a bank alert";
  if (read.kind === "unreadable") {
    const err = await storeUnreadable(admin, login.profileId, read.text, emailId);
    return err ? `could not save: ${err}` : "saved as unreadable";
  }
  const r = await storeAlert(admin, login, read.alert, read.text, emailId);
  return r.result === "error" ? `could not save: ${r.error.message}` : r.result;
}
