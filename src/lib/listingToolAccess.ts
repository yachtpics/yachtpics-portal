import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { getListingAccess } from "@/lib/officeCoverSlots";
import { assistantPlanCopy, type AssistantPlanCopy } from "@/lib/planValue";
import { hasAccess } from "@/lib/subscriptionAccess";
import type { ListingSlotInfo } from "@/lib/useCoverSlot";

/**
 * Does this boat have a plan, for a tool whose work happens in the browser
 * (the listing film, the carousel)? Answered on the server, by the same
 * getListingAccess the reel and spec sheet ask, so a failed or blocked request
 * in the browser can never unlock the tool. Server pages only.
 *
 * `gate` is set for anyone but the boat's own broker (an assistant, a
 * colleague): the plan is that broker's, so the lock names them.
 */
export type ListingToolAccess = { hasPlan: boolean; gate: AssistantPlanCopy | null; slot: ListingSlotInfo | null };

export async function listingToolAccess(supabase: SupabaseClient, listingId: string, userId: string, isAdmin: boolean): Promise<ListingToolAccess> {
  if (isAdmin) return { hasPlan: true, gate: null, slot: null };
  // Their own read first: nothing is looked up about a boat they can't see.
  const { data: l } = await supabase.from("listings").select("broker_id").eq("id", listingId).maybeSingle();
  if (!l) return { hasPlan: false, gate: null, slot: null };
  const service = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const access = await getListingAccess(service, listingId, userId);
  let gate: AssistantPlanCopy | null = null;
  if (l.broker_id !== userId) {
    const { data: owner } = await service.from("profiles").select("first_name, last_name").eq("id", l.broker_id).maybeSingle();
    gate = assistantPlanCopy({ first: owner?.first_name, last: owner?.last_name });
  }
  return {
    hasPlan: hasAccess(access.status),
    gate,
    slot: {
      reason: access.reason, canTakeSlot: access.canTakeSlot, notice: access.notice,
      adminName: access.cover?.adminName ?? null, officeName: access.cover?.officeName ?? null, soft: access.soft,
    },
  };
}
