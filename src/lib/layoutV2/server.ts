import { cache } from "react";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { isDemoUser } from "@/lib/demo";
import { createClient } from "@/lib/supabase/server";
import {
  LISTING_LAYOUT_V2_FOR_BROKERS, MY_LISTINGS_V2_FOR_BROKERS, effectiveLayout, layoutRules, switchBackOpen, type LayoutPage,
} from "./config";

export type LayoutChoice = {
  v2: boolean;
  /** Brokers and assistants, while switching back is open: which way the page's quiet line goes. null = no line. */
  offer: "previous" | "v2" | null;
};

/**
 * The viewer's own saved choice, read under their own sign-in (RLS). null = it
 * can't be read, for instance because the table isn't there yet: the page then
 * treats them as having no choice, and offers no switch it couldn't save.
 */
const readPreference = cache(async (userId: string): Promise<{ usePrevious: boolean } | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("layout_preferences").select("use_previous").eq("profile_id", userId).maybeSingle();
    if (error) return null;
    return { usePrevious: (data as { use_previous?: boolean } | null)?.use_previous === true };
  } catch {
    return null;
  }
});

/** Which layout the signed-in viewer gets on this page. `role` is the one the caller read from their profile. */
export async function layoutFor(page: LayoutPage, role: string | null | undefined, wantsCurrent = false): Promise<LayoutChoice> {
  const rules = layoutRules(page);
  const viewer = { isAdmin: role === "admin" };
  // Only a broker or assistant has a choice, and only while it's open. The
  // shared demo, filming and Meta review sign-ins never do.
  const user = (role === "broker" || role === "assistant") && switchBackOpen(rules) ? await getCurrentUser() : null;
  const pref = user && !isDemoUser(user) ? await readPreference(user.id) : null;
  const v2 = effectiveLayout(viewer, pref, wantsCurrent, rules) === "v2";
  return { v2, offer: pref ? (v2 ? "previous" : "v2") : null };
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
