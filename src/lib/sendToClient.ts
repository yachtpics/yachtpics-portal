/**
 * Shared rules for "Send to Client" (several recipients per send). Used by the
 * route (src/app/api/email/send-to-client/route.ts), the listing page modal and
 * the quick Send popover on My Listings. No server imports: safe in client
 * components.
 *
 * Every recipient still gets their own email, their own client_sends row and
 * their own tracked slideshow link. Addresses are never put together in one
 * "to", cc or bcc.
 */

/** Most clients one send may go to. */
export const SEND_TO_CLIENT_MAX = 10;

const EMAILISH = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** A simple sanity check, not full RFC validation: something@domain.tld. */
export function isEmailish(s: string): boolean {
  return EMAILISH.test(s.trim());
}

/**
 * Split typed or pasted text into addresses: commas, semicolons, whitespace and
 * new lines all separate. Trimmed, blanks dropped, duplicates (ignoring case)
 * dropped, first one kept. Does not validate.
 */
export function parseRecipientEmails(text: string): string[] {
  const out: string[] = [];
  const seen: string[] = [];
  (text ?? "").split(/[,;\s]+/).forEach((part) => {
    const email = part.trim();
    if (!email) return;
    const key = email.toLowerCase();
    if (seen.indexOf(key) !== -1) return;
    seen.push(key);
    out.push(email);
  });
  return out;
}
