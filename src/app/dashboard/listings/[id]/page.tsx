import { Suspense } from "react";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { createClient } from "@/lib/supabase/server";
import { LAYOUT_CURRENT, LAYOUT_PARAM } from "@/lib/layoutV2/config";
import { AdminVerdict } from "./_components/AdminVerdict";
import BrokerListingPage from "./_components/BrokerListingPage";

/**
 * A boat's page. Everything on it lives in _components (state and actions in
 * useBrokerListing.ts, then one of two layouts).
 *
 * AdminCheck streams in on its own: the page never waits for it, so opening a
 * boat is as quick for a broker as it was before the new layout existed.
 */
export default function ListingPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return (
    <BrokerListingPage
      wantsCurrent={searchParams[LAYOUT_PARAM] === LAYOUT_CURRENT}
      adminCheck={<Suspense fallback={null}><AdminCheck /></Suspense>}
    />
  );
}

/** Is the viewer an admin? Asked and answered on the server, from the verified session. */
async function AdminCheck() {
  let isAdmin = false;
  try {
    const user = await getCurrentUser();
    if (user) {
      const supabase = await createClient();
      const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
      isAdmin = data?.role === "admin";
    }
  } catch { /* not confirmed: the current page */ }
  return <AdminVerdict isAdmin={isAdmin} />;
}
