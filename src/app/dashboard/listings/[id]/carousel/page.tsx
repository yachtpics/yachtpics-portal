import { redirect } from "next/navigation";
import CarouselTool from "@/components/carousel/CarouselTool";
import { carouselOpenFor } from "@/lib/carousel/config";
import { isDemoUser, isWritableDemoUser } from "@/lib/demo";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { createClient } from "@/lib/supabase/server";

/**
 * Carousel: a swipeable Instagram photo post from this listing's photos.
 * Open to brokers by CAROUSEL_FOR_BROKERS (src/lib/carousel/config.ts). Which
 * listing they may see is row-level security's business, as on the reel page.
 */
export default async function ListingCarouselPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/login");
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!carouselOpenFor({ isAdmin })) redirect(`/dashboard/listings/${params.id}`);

  const demo = isDemoUser(user);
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
      }}
    />
  );
}
