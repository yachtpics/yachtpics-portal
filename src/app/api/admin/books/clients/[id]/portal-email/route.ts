import { NextRequest, NextResponse } from "next/server";
import { isMissingBillingTable, requireBillingStaff } from "@/lib/books/staff";
import { bad, isUuid } from "@/lib/books/api";
import { portalEmailHintFor } from "@/lib/books/portalEmail";
import { escapeLikePattern } from "@/lib/findExistingUser";

export const runtime = "nodejs";

/**
 * A linked client whose billing email isn't the broker's Portal email
 * (display email, else login email). Billing staff only.
 *
 * GET  → { hint: { portalEmail, firstName } | null }
 * POST → "Use it": the client's email AND its primary contact's email become
 *        the Portal email, with the same bookkeeping as an edit in
 *        Billing → Clients (updated_by, local_edited_at, so a Zoho re-pull
 *        keeps it). Body { email } = the address the screen showed; if the
 *        Portal email has changed since, nothing is written. Never touches
 *        an invoice. Refused when the address is already on another client.
 */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireBillingStaff();
  if (auth.error) return auth.error;
  if (!isUuid(params.id)) return bad("Client not found.", 404);
  const hint = await portalEmailHintFor(auth.admin, params.id);
  return NextResponse.json({ hint });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireBillingStaff();
  if (auth.error) return auth.error;
  const { admin, staff } = auth;
  if (!isUuid(params.id)) return bad("Client not found.", 404);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const shown = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

  const { data: client, error: cErr } = await admin.from("billing_clients").select("id, broker_profile_id").eq("id", params.id).maybeSingle();
  if (cErr) return bad(cErr.message, 500);
  if (!client) return bad("Client not found.", 404);
  if (!client.broker_profile_id) return bad("This client isn't linked to a Portal account.");

  // Worked out here, never taken from the browser.
  const hint = await portalEmailHintFor(admin, params.id);
  if (!hint) return NextResponse.json({ ok: true, unchanged: true });
  const email = hint.portalEmail;
  if (shown && shown !== email) {
    return bad(`The Portal account's email has just changed to ${email}. Check it, then try again.`, 409);
  }

  // Another billing client (its own email or one of its contacts) already has it.
  const pattern = escapeLikePattern(email);
  const { data: others } = await admin.from("billing_clients").select("id, display_name, email").ilike("email", pattern).neq("id", params.id).limit(10);
  let clash = ((others ?? []) as { id: string; display_name: string; email: string | null }[])
    .filter((o) => (o.email ?? "").trim().toLowerCase() === email)[0]?.display_name ?? null;
  if (!clash) {
    const { data: ks, error: kErr } = await admin.from("billing_client_contacts").select("client_id, email").ilike("email", pattern).neq("client_id", params.id).limit(10);
    if (!kErr) {
      const hit = ((ks ?? []) as { client_id: string; email: string | null }[]).filter((k) => (k.email ?? "").trim().toLowerCase() === email)[0];
      if (hit) {
        const { data: owner } = await admin.from("billing_clients").select("display_name").eq("id", hit.client_id).maybeSingle();
        clash = (owner?.display_name as string | undefined) ?? "another client";
      }
    }
  }
  if (clash) return bad(`That address is already on another billing client: ${clash}.`, 409);

  const now = new Date().toISOString();
  const { data: upd, error: upErr } = await admin
    .from("billing_clients")
    .update({ email, updated_at: now, updated_by: staff.profileId, local_edited_at: now })
    .eq("id", params.id)
    .select("id")
    .maybeSingle();
  if (upErr) return bad(upErr.message, 500);
  if (!upd) return bad("Client not found.", 404);

  // The database copies the client's email onto the primary contact
  // (20261108c trigger); do it here too so it holds even without the trigger.
  const { error: pErr } = await admin
    .from("billing_client_contacts")
    .update({ email, updated_at: now })
    .eq("client_id", params.id)
    .eq("is_primary", true);
  if (pErr && !isMissingBillingTable(pErr)) {
    return bad("Billing email updated, but the primary contact couldn't be: " + pErr.message, 500);
  }
  // No billing_relink_brokers here (the edit routes call it after an email
  // change): the client is already linked to this broker, and a display email
  // that happens to be someone else's login must not re-point the link.
  return NextResponse.json({ ok: true, email });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
