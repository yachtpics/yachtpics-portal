import type { SupabaseClient } from "@supabase/supabase-js";
import { isDemoBroker, isDemoListing } from "@/lib/demoServer";
import type { KnownSend } from "@/lib/knownClient";

/**
 * The one client a tracked link was sent to, or null: no token, a token for
 * another boat, an email that bounced (whoever is reading isn't them), or a
 * demo / review account's boat (those keep the full form). Any error is null
 * too: the full form always works.
 */
export async function knownSend(
  svc: SupabaseClient,
  listing: { id: string; broker_id: string },
  rawToken: unknown
): Promise<KnownSend | null> {
  const token = typeof rawToken === "string" ? rawToken.slice(0, 40).replace(/[^a-z0-9]/gi, "") : "";
  if (!token) return null;
  try {
    const { data } = await svc
      .from("client_sends")
      .select("client_name, client_email, bounced_at")
      .eq("token", token)
      .eq("listing_id", listing.id)
      .maybeSingle();
    if (!data || !data.client_email || data.bounced_at) return null;
    if ((await isDemoBroker(svc, listing.broker_id)) || (await isDemoListing(svc, listing.id))) return null;
    return { client_name: data.client_name ?? null, client_email: data.client_email };
  } catch {
    return null;
  }
}
