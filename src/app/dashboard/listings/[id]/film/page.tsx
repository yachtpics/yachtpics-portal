import { redirect } from "next/navigation";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import ListingFilmTool from "@/components/listing-film/ListingFilmTool";
import { isDemoUser, isWritableDemoUser } from "@/lib/demo";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { listingFilmOpenFor } from "@/lib/listingFilm/config";
import { getListingAccess } from "@/lib/officeCoverSlots";
import { assistantPlanCopy, type AssistantPlanCopy } from "@/lib/planValue";
import { hasAccess } from "@/lib/subscriptionAccess";
import { createClient } from "@/lib/supabase/server";
import type { ListingSlotInfo } from "@/lib/useCoverSlot";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * Listing film: a wide video from this listing's photos, for YouTube.
 * Open to brokers by LISTING_FILM_FOR_BROKERS (src/lib/listingFilm/config.ts).
 * Which listing they may see is row-level security's business, as on the
 * carousel page. Whether this boat has a plan is answered here, on the server
 * (the same getListingAccess the reel and spec sheet ask), not by the browser.
 */
export default async function ListingFilmPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/login");
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!listingFilmOpenFor({ isAdmin })) redirect(`/dashboard/listings/${params.id}`);

  let hasPlan = isAdmin;
  let gate: AssistantPlanCopy | null = null;
  let slot: ListingSlotInfo | null = null;
  if (!isAdmin) {
    // Their own read first: nothing is looked up about a boat they can't see.
    const { data: l } = await supabase.from("listings").select("broker_id").eq("id", params.id).maybeSingle();
    if (l) {
      const service = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
      const access = await getListingAccess(service, params.id, user.id);
      hasPlan = hasAccess(access.status);
      slot = {
        reason: access.reason, canTakeSlot: access.canTakeSlot, notice: access.notice,
        adminName: access.cover?.adminName ?? null, officeName: access.cover?.officeName ?? null, soft: access.soft,
      };
      // Anyone but the owner: the plan is that broker's, so the gate names them (as /api/subscription/status does).
      if (l.broker_id !== user.id) {
        const { data: owner } = await service.from("profiles").select("first_name, last_name").eq("id", l.broker_id).maybeSingle();
        gate = assistantPlanCopy({ first: owner?.first_name, last: owner?.last_name });
      }
    }
  }

  return <ListingFilmTool listingId={params.id} viewer={{ isAdmin, previewOnly: isDemoUser(user) && !isWritableDemoUser(user), hasPlan, gate, slot }} />;
}
