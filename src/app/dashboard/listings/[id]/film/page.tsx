import { redirect } from "next/navigation";
import ListingFilmTool from "@/components/listing-film/ListingFilmTool";
import { isDemoUser, isWritableDemoUser } from "@/lib/demo";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { listingFilmOpenFor } from "@/lib/listingFilm/config";
import { listingToolAccess } from "@/lib/listingToolAccess";
import { brokerYouTubeForPage } from "@/lib/publish/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * Listing film: a wide video from this listing's photos, for YouTube.
 * Open to brokers by LISTING_FILM_FOR_BROKERS (src/lib/listingFilm/config.ts).
 * Which listing they may see is row-level security's business, as on the
 * carousel page. Whether this boat has a plan is answered here, on the server
 * (the same getListingAccess the reel and spec sheet ask), not by the browser;
 * so is whether a broker may publish the film to YouTube (src/lib/publish/release.ts).
 */
export default async function ListingFilmPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/login");
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!listingFilmOpenFor({ isAdmin })) redirect(`/dashboard/listings/${params.id}`);

  const [{ hasPlan, gate, slot }, youtube] = await Promise.all([
    listingToolAccess(supabase, params.id, user.id, isAdmin),
    brokerYouTubeForPage(params.id),
  ]);

  return <ListingFilmTool listingId={params.id} viewer={{ isAdmin, previewOnly: isDemoUser(user) && !isWritableDemoUser(user), hasPlan, gate, slot, youtube }} />;
}
