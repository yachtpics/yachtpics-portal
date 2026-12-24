import { NextRequest, NextResponse } from "next/server";
import { booksServiceClient } from "@/lib/books/staff";
import { handleInboundEmail, type InboundEmail, type InboundEvent } from "@/lib/books/bankInbound";
import { verifyResendSignature } from "@/lib/resendSignature";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** The body isn't in the webhook; read it from Resend. Three tries, then null. */
async function fetchEmail(id: string): Promise<InboundEmail | null> {
  const key = process.env.RESEND_INBOUND_API_KEY || process.env.RESEND_API_KEY;
  if (!key) { console.error("[bank-alerts] no Resend API key to read incoming email"); return null; }
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, i * 1000));
    try {
      const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${key}` },
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return (await res.json()) as InboundEmail;
      console.error(`[bank-alerts] reading email ${id}: HTTP ${res.status}`);
    } catch (e) {
      console.error(`[bank-alerts] reading email ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return null;
}

// POST — Resend "email.received". Forwarded bank alerts are filed under
// Billing → Payments to match, where a person confirms them. Always 200 after
// logging, except a bad signature. With no signing secret set, nothing is
// accepted (unlike the bounce webhook, which predates its secret).
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
  if (!secret) console.error("[bank-alerts] RESEND_INBOUND_WEBHOOK_SECRET is not set; refusing incoming email.");
  if (!secret || !verifyResendSignature(rawBody, req.headers, secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  try {
    const event = JSON.parse(rawBody) as { type?: string; data?: InboundEvent } | null;
    if (event?.type === "email.received" && event.data) {
      // The private address is never written to the log.
      const outcome = await handleInboundEmail(booksServiceClient(), event.data, fetchEmail);
      console.log(`[bank-alerts] ${outcome}`);
    }
  } catch (e) {
    console.error(`[bank-alerts] incoming email failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return NextResponse.json({ ok: true });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
