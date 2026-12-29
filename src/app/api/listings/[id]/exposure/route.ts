import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { assertListingAccess } from "@/lib/assertListingAccess";
import { EXPOSURE_FOR_BROKERS } from "@/lib/exposure/config";
import { loadExposure } from "@/lib/exposure/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/listings/[id]/exposure: the "Who has looked" summary. Same viewers as Engagement; admins only while the flag is off. */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const service = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  if (!EXPOSURE_FOR_BROKERS) {
    const { data: me } = await service.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (me?.role !== "admin") return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const access = await assertListingAccess(service, params.id, user.id, { includeCoBroker: true });
  if (access instanceof NextResponse) return access;

  const all = await loadExposure(service, [params.id]);
  if (!all) return NextResponse.json({ error: "Couldn't be read" }, { status: 500 });
  return NextResponse.json({ exposure: all.get(params.id) ?? null });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
