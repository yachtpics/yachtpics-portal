/**
 * Billing — "this broker's Portal account uses a different email" (Dec 2026).
 *
 * A billing client linked to a Portal broker (billing_clients.broker_profile_id)
 * keeps its own email and contacts. The link rules (20261111) only fill blanks,
 * so when a broker moves companies the Portal account can hold a new address
 * while billing still sends to the old one. These helpers find that case so
 * Billing can SHOW it; nothing here changes an email.
 *
 * "Portal email" = profiles.display_email when set, else the login email in
 * auth.users — the same choice billing_sync_client_from_profile makes.
 * A client "differs" when it is linked, the broker has a Portal email, and
 * that email is neither the client's email nor any of its contacts' emails
 * (a bookkeeper added beside the broker is fine).
 *
 * Server only, service role, billing staff only: login emails never leave
 * Billing.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PortalEmailHint } from "./types";

const norm = (v: string | null | undefined): string => (v ?? "").trim().toLowerCase();

type PortalAccount = { portalEmail: string; firstName: string | null };

/** Portal email + first name for each profile id that has one. */
export async function loadPortalAccounts(admin: SupabaseClient, profileIds: string[]): Promise<Record<string, PortalAccount>> {
  const out: Record<string, PortalAccount> = {};
  const ids: string[] = [];
  profileIds.forEach((id) => { if (id && ids.indexOf(id) === -1) ids.push(id); });
  if (!ids.length) return out;

  const firstNames: Record<string, string | null> = {};
  const needLogin: string[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await admin.from("profiles").select("id, first_name, display_email").in("id", ids.slice(i, i + 150));
    if (error) continue;
    ((data ?? []) as { id: string; first_name: string | null; display_email: string | null }[]).forEach((p) => {
      const first = (p.first_name ?? "").trim() || null;
      firstNames[p.id] = first;
      const disp = norm(p.display_email);
      if (disp) out[p.id] = { portalEmail: disp, firstName: first };
      else needLogin.push(p.id);
    });
  }
  if (!needLogin.length) return out;

  // No display email: the login email. A few → one lookup each; many → scan
  // the user list in big pages (a bare listUsers() returns only the first 50).
  const setLogin = (id: string, email: string | null | undefined) => {
    const e = norm(email);
    if (e) out[id] = { portalEmail: e, firstName: firstNames[id] ?? null };
  };
  if (needLogin.length <= 20) {
    await Promise.all(needLogin.map(async (id) => {
      try {
        const { data } = await admin.auth.admin.getUserById(id);
        setLogin(id, data?.user?.email);
      } catch {
        /* no hint for this one */
      }
    }));
    return out;
  }
  const want: Record<string, true> = {};
  needLogin.forEach((id) => { want[id] = true; });
  for (let page = 1; page <= 20; page++) {
    try {
      const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      const users = data?.users ?? [];
      users.forEach((u) => { if (want[u.id]) setLogin(u.id, u.email); });
      if (users.length < 1000) break;
    } catch {
      break;
    }
  }
  return out;
}

type ClientRow = { id: string; email: string | null; broker_profile_id: string | null };

/** Every email on these clients' contacts, by client id. Empty when the contacts table isn't there. */
async function contactEmails(admin: SupabaseClient, clientIds: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (let i = 0; i < clientIds.length; i += 150) {
    const { data, error } = await admin.from("billing_client_contacts").select("client_id, email").in("client_id", clientIds.slice(i, i + 150));
    if (error) return out;
    ((data ?? []) as { client_id: string; email: string | null }[]).forEach((k) => {
      const e = norm(k.email);
      if (!e) return;
      (out[k.client_id] = out[k.client_id] ?? []).push(e);
    });
  }
  return out;
}

/** Hints for the linked clients among these that differ, by client id. */
export async function portalEmailHints(admin: SupabaseClient, clients: ClientRow[]): Promise<Record<string, PortalEmailHint>> {
  const out: Record<string, PortalEmailHint> = {};
  const linked = clients.filter((c) => !!c.broker_profile_id);
  if (!linked.length) return out;
  const accounts = await loadPortalAccounts(admin, linked.map((c) => c.broker_profile_id as string));
  const candidates = linked.filter((c) => {
    const a = accounts[c.broker_profile_id as string];
    return !!a && norm(c.email) !== a.portalEmail;
  });
  if (!candidates.length) return out;
  const emails = await contactEmails(admin, candidates.map((c) => c.id));
  candidates.forEach((c) => {
    const a = accounts[c.broker_profile_id as string];
    if ((emails[c.id] ?? []).indexOf(a.portalEmail) !== -1) return;
    out[c.id] = { portalEmail: a.portalEmail, firstName: a.firstName };
  });
  return out;
}

/** The hint for one client, or null (not linked, no Portal email, or it already has it). */
export async function portalEmailHintFor(admin: SupabaseClient, clientId: string | null | undefined): Promise<PortalEmailHint | null> {
  if (!clientId) return null;
  const { data, error } = await admin.from("billing_clients").select("id, email, broker_profile_id").eq("id", clientId).maybeSingle();
  if (error || !data) return null;
  const hints = await portalEmailHints(admin, [data as ClientRow]);
  return hints[clientId] ?? null;
}
