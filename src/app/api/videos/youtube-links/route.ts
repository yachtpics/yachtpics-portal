import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { assertListingAccess } from "@/lib/assertListingAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/videos/youtube-links?listingId=  →  { links: { [videoId]: youtubeUrl } }
 *
 * The YouTube link of each video that has finished uploading, newest upload
 * winning when a video went up more than once. Lets the listing page show a
 * "Copy YouTube link" under every video, so a broker can share any of them —
 * not only the one link stored on the listing.
 *
 * youtube_uploads has no browser policy (server only), so this route reads it
 * with the service role after the same access check the videos use: broker,
 * assistants, co-brokers and admin. It returns links only — never tokens,
 * channel details or errors. Before the YouTube migration runs, or on any read
 * problem, it answers an empty list rather than an error.
 */
export async function GET(req: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const listingId = req.nextUrl.searchParams.get("listingId") ?? "";
  if (!UUID.test(listingId)) return NextResponse.json({ error: "Unknown listing." }, { status: 400 });

  const svc = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  const access = await assertListingAccess(svc, listingId, user.id, { includeCoBroker: true });
  if (access instanceof NextResponse) return access;

  const { data, error } = await svc
    .from("youtube_uploads")
    .select("video_id, youtube_url")
    .eq("listing_id", listingId)
    .eq("status", "done")
    .not("youtube_url", "is", null)
    .not("video_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ links: {} });

  const links: Record<string, string> = {};
  for (const row of data ?? []) {
    const r = row as { video_id: string | null; youtube_url: string | null };
    if (r.video_id && r.youtube_url && !(r.video_id in links)) links[r.video_id] = r.youtube_url;
  }
  return NextResponse.json({ links });
}
