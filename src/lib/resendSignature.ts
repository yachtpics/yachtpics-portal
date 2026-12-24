import crypto from "crypto";

/**
 * Resend signs its webhooks with the Svix scheme. Shared by the bounce webhook
 * (/api/webhooks/resend) and the incoming-email one (/api/webhooks/resend-inbound);
 * each passes its own signing secret.
 */
export function verifyResendSignature(rawBody: string, headers: Headers, secret: string): boolean {
  const id = headers.get("svix-id");
  const ts = headers.get("svix-timestamp");
  const sigHeader = headers.get("svix-signature");
  if (!id || !ts || !sigHeader) return false;
  try {
    const secretBytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const expected = crypto.createHmac("sha256", secretBytes).update(`${id}.${ts}.${rawBody}`).digest("base64");
    const expectedBuf = Buffer.from(expected);
    // Header is a space-separated list of "v1,<signature>" entries.
    return sigHeader.split(" ").some((entry) => {
      const sig = entry.split(",")[1];
      if (!sig) return false;
      const sigBuf = Buffer.from(sig);
      return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    });
  } catch {
    return false;
  }
}
