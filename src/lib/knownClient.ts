/**
 * One-tap "Ask a question" for a client the broker sent the slideshow to
 * (Dec 30, 2026). Pure rules, no server imports: the public viewer uses the
 * labels, POST /api/s/[slug]/inquire uses inquiryFrom.
 *
 * A Send-to-Client link carries its own token, so the Portal knows who it was
 * sent to. The page is only told THAT the link is a known one (a boolean).
 * The short "Sending as …" name is asked for when the form opens, and is never
 * more than a first name or a masked address: links get forwarded.
 */

/** The send record behind a tracked link. */
export type KnownSend = { client_name: string | null; client_email: string };

/** listing_leads.source of a question asked with the short form. Set by the server only. */
export const KNOWN_CLIENT_SOURCE = "send";

/** Which form a viewer gets. `notMe`: they said the link wasn't sent to them, or we couldn't say who it was sent to. */
export function inquiryForm(knownClient: boolean, notMe: boolean): "ask" | "full" {
  return knownClient && !notMe ? "ask" : "full";
}

export function askLabel(brokerFirstName: string | null | undefined): string {
  const first = (brokerFirstName ?? "").trim();
  return first ? `Ask ${first} a question` : "Ask a question";
}

/** "jane@gmail.com" → "j•••@gmail.com". A one-letter address shows no letter; the dots never show the length. */
export function maskEmail(email: string): string {
  const e = email.trim();
  const at = e.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${at > 1 ? e.charAt(0) : ""}•••${e.slice(at)}`;
}

const TITLES = ["mr", "mrs", "ms", "miss", "dr", "capt", "captain", "sir", "the"];

/** Who the short form says it is sent as: a first name, else the masked address. */
export function sendingAs(send: KnownSend): string {
  const first = (send.client_name ?? "").trim().split(/\s+/)[0];
  // "Mr. Smith", "Smith, Jane" and an address typed as the name give no first name.
  const usable = !!first && !/[@,\d]/.test(first) && TITLES.indexOf(first.toLowerCase().replace(/\./g, "")) < 0;
  return usable ? first.slice(0, 40) : maskEmail(send.client_email);
}

export type Inquiry = { name: string; email: string; phone: string; message: string; source: string };

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/** True when the body came from the short form. */
export function isAsk(body: Record<string, unknown>): boolean {
  return body.ask === true;
}

/**
 * What to save. Short form: who it is comes from the send record alone, and
 * any name, email, phone or source in the body is ignored. Full form: what the
 * person typed, never the send record. A full form that arrived through a sent
 * link is saved as a plain "link", so "send" always means a known client.
 */
export function inquiryFrom(
  body: Record<string, unknown>,
  send: KnownSend | null
): { ok: true; inquiry: Inquiry } | { ok: false; error: string; needDetails?: true } {
  const message = text(body.message, 2000);
  if (isAsk(body)) {
    if (!message) return { ok: false, error: "Please write your question." };
    if (!send) return { ok: false, error: "Please add your name and email.", needDetails: true };
    const email = send.client_email.trim();
    return { ok: true, inquiry: { name: text(send.client_name, 120) || email, email, phone: "", message, source: KNOWN_CLIENT_SOURCE } };
  }
  const name = text(body.name, 120);
  const email = text(body.email, 160);
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: "Please enter your name and a valid email." };
  }
  const source = String(body.source ?? "slideshow").slice(0, 24).replace(/[^a-z0-9_-]/gi, "") || "slideshow";
  return {
    ok: true,
    inquiry: { name, email, phone: text(body.phone, 40), message, source: source.toLowerCase() === KNOWN_CLIENT_SOURCE ? "link" : source },
  };
}
