import { redirect } from "next/navigation";
import CarouselTool from "@/components/carousel/CarouselTool";
import { carouselOpenFor } from "@/lib/carousel/config";
import { isDemoUser, isWritableDemoUser } from "@/lib/demo";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { listingToolAccess } from "@/lib/listingToolAccess";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * Carousel: a swipeable Instagram photo post from this listing's photos.
 * Open to brokers by CAROUSEL_FOR_BROKERS (src/lib/carousel/config.ts). Which
 * listing they may see is row-level security's business, as on the reel page.
 * A plan feature (Charlie, Dec 30): whether this boat has a plan is answered
 * here on the server, as for the listing film.
 */
export default async function ListingCarouselPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/login");
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!carouselOpenFor({ isAdmin })) redirect(`/dashboard/listings/${params.id}`);

  const demo = isDemoUser(user);
  const { hasPlan, gate, slot } = await listingToolAccess(supabase, params.id, user.id, isAdmin);
  return (
    <CarouselTool
      listingId={params.id}
      viewer={{
        isAdmin,
        isAssistant: profile?.role === "assistant",
        // Same as a reel: the read-only demo looks, it doesn't take. AI
        // writing is refused to every demo account by its own route.
        previewOnly: demo && !isWritableDemoUser(user),
        canWriteWithAi: !demo,
        hasPlan, gate, slot,
      }}
    />
  );
}
