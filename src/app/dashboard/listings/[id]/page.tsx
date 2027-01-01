import { Suspense } from "react";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { createClient } from "@/lib/supabase/server";
import { LAYOUT_CURRENT, LAYOUT_PARAM } from "@/lib/layoutV2/config";
import { layoutFor, type LayoutChoice } from "@/lib/layoutV2/server";
import { brokerYouTubeForPage } from "@/lib/publish/server";
import { AdminVerdict } from "./_components/AdminVerdict";
import BrokerListingPage from "./_components/BrokerListingPage";
import { YouTubeVerdict } from "./_components/VideoPublish";

/**
 * A boat's page. Everything on it lives in _components (state and actions in
 * useBrokerListing.ts, then one of two layouts).
 *
 * AdminCheck streams in on its own: the page never waits for it, so opening a
 * boat is as quick for a broker as it was before the new layout existed.
 */
export default function ListingPage({ params, searchParams }: { params: { id: string }; searchParams: Record<string, string | string[] | undefined> }) {
  const wantsCurrent = searchParams[LAYOUT_PARAM] === LAYOUT_CURRENT;
  return (
    <BrokerListingPage
      wantsCurrent={wantsCurrent}
      adminCheck={
        <>
          <Suspense fallback={null}><AdminCheck wantsCurrent={wantsCurrent} /></Suspense>
          <Suspense fallback={null}><YouTubeCheck listingId={params.id} /></Suspense>
        </>
      }
    />
  );
}

/** Has this broker Publish to YouTube under the boat's videos? On its own, so nothing waits for it. */
async function YouTubeCheck({ listingId }: { listingId: string }) {
  return <YouTubeVerdict youtube={await brokerYouTubeForPage(listingId)} />;
}

/** Is the viewer an admin, and which layout is theirs? Asked and answered on the server, from the verified session. */
async function AdminCheck({ wantsCurrent }: { wantsCurrent: boolean }) {
  let role: string | null = null;
  let layout: LayoutChoice | null = null;
  try {
    const user = await getCurrentUser();
    if (user) {
      const supabase = await createClient();
      const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
      role = data?.role ?? null;
      layout = await layoutFor("listing", role, wantsCurrent);
    }
  } catch { /* not confirmed: what a broker without a saved choice gets */ }
  if (!layout) layout = await layoutFor("listing", null);
  return <AdminVerdict isAdmin={role === "admin"} v2={layout.v2} offer={layout.offer} note={layout.note} />;
}
