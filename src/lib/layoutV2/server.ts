import { cache } from "react";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { isDemoUser } from "@/lib/demo";
import { createClient } from "@/lib/supabase/server";
import {
  LISTING_LAYOUT_V2_FOR_BROKERS, MY_LISTINGS_V2_FOR_BROKERS, layoutChoice, layoutRules, mayChooseLayout, savedChoiceFrom,
  type LayoutChoice, type LayoutPage, type SavedLayoutChoice,
} from "./config";

export type { LayoutChoice } from "./config";

/**
 * The viewer's own saved choice, read under their own sign-in (RLS). null = it
 * can't be read, for instance because the table isn't there yet: the page then
 * treats them as having no choice, and offers no switch it couldn't save.
 * "*", not column names: naming a column that isn't there yet fails the read.
 */
const readPreference = cache(async (userId: string): Promise<SavedLayoutChoice | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("layout_preferences").select("*").eq("profile_id", userId).maybeSingle();
    return error ? null : savedChoiceFrom(data);
  } catch {
    return null;
  }
});

/** Which layout the signed-in viewer gets on this page. `role` is the one the caller read from their profile. */
export async function layoutFor(page: LayoutPage, role: string | null | undefined, wantsCurrent = false): Promise<LayoutChoice> {
  const rules = layoutRules(page);
  // The first test spares everyone without a choice the look-up of who they are.
  const user = mayChooseLayout(role, false, rules) ? await getCurrentUser() : null;
  const pref = user && mayChooseLayout(role, isDemoUser(user), rules) ? await readPreference(user.id) : null;
  const choice = layoutChoice({ isAdmin: role === "admin" }, pref, wantsCurrent, rules);
  // "The layout is new" is only true for someone who knew the old one: an
  // account opened after the day it went live never saw it (Charlie, Dec 30).
  if (choice.note && openedAfterGoLive(user?.created_at, rules.liveOn)) return { ...choice, note: false };
  return choice;
}

/** Was this account opened on a later Eastern day than the new layout went live? */
function openedAfterGoLive(createdAt: string | null | undefined, liveOn: string | null): boolean {
  if (!createdAt || !liveOn) return false;
  const t = Date.parse(createdAt);
  if (isNaN(t)) return false;
  return new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) > liveOn;
}

/**
 * Whether this viewer's Help describes the new layout: both screens are live
 * for brokers, and they haven't switched back. No read while either is off.
 */
export async function helpForLayoutV2(): Promise<boolean> {
  if (!LISTING_LAYOUT_V2_FOR_BROKERS || !MY_LISTINGS_V2_FOR_BROKERS) return false;
  const user = await getCurrentUser();
  if (!user) return true;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  return (await layoutFor("myListings", (data as { role: string | null } | null)?.role)).v2;
}
