import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { assertListingAccess } from "@/lib/assertListingAccess";
import { loadMediaCredit } from "@/lib/photoCreditServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/listings/[id]/media-credit → MediaCredit (src/lib/photoCredit.ts):
 * are this listing's visible photos, and its videos, all YachtPics uploads,
 * and which aren't. A broker can't read admins' profiles, so the browser asks.
 */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const service = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  const access = await assertListingAccess(service, params.id, user.id, { includeCoBroker: true });
  if (access instanceof NextResponse) return access;

  return NextResponse.json(await loadMediaCredit(service, { listingId: params.id, visibleOnly: true }));
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
