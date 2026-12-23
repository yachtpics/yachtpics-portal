import { redirect } from "next/navigation";
import ListingFilmTool from "@/components/listing-film/ListingFilmTool";
import { isDemoUser, isWritableDemoUser } from "@/lib/demo";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { listingFilmOpenFor } from "@/lib/listingFilm/config";
import { createClient } from "@/lib/supabase/server";

/**
 * Listing film: a wide video from this listing's photos, for YouTube.
 * Admins only until LISTING_FILM_FOR_BROKERS (src/lib/listingFilm/config.ts).
 * Which listing they may see is row-level security's business, as on the
 * carousel page.
 */
export default async function ListingFilmPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/login");
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!listingFilmOpenFor({ isAdmin })) redirect(`/dashboard/listings/${params.id}`);

  return <ListingFilmTool listingId={params.id} viewer={{ isAdmin, previewOnly: isDemoUser(user) && !isWritableDemoUser(user) }} />;
}
