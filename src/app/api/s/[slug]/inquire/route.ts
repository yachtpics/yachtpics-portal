import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isDemoBroker, isDemoListing } from "@/lib/demoServer";
import { notifyBrokerOfInquiry } from "@/lib/inquiryNotify";
import { inquiryFrom, isAsk, sendingAs } from "@/lib/knownClient";
import { knownSend } from "@/lib/knownClientServer";

export const runtime = "nodejs";

function service() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

/** The published listing behind this slug. */
async function publishedListing(supabase: SupabaseClient, slug: string) {
  const { data } = await supabase
    .from("listings")
    .select("id, vessel_name, broker_id")
    .eq("slideshow_slug", slug)
    .eq("slideshow_published", true)
    .single();
  return data as { id: string; vessel_name: string | null; broker_id: string } | null;
}

/**
 * GET ?t={token}: who a tracked link's short form is sent as, asked for when
 * the form opens. A first name or a masked address, never more, because the
 * link may have been forwarded. `as: null` means show the full form.
 */
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  let as: string | null = null;
  try {
    const supabase = service();
    const listing = await publishedListing(supabase, params.slug);
    const send = listing ? await knownSend(supabase, listing, req.nextUrl.searchParams.get("t")) : null;
    if (send) as = sendingAs(send);
  } catch { /* the full form */ }
  return NextResponse.json({ as }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const parsed: unknown = await req.json().catch(() => ({}));
    const body = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const ask = isAsk(body);
    // The full form is checked before anything is read.
    if (!ask) {
      const typed = inquiryFrom(body, null);
      if (!typed.ok) return NextResponse.json({ error: typed.error }, { status: 400 });
    }

    const supabase = service();
    const listing = await publishedListing(supabase, params.slug);
    if (!listing) return NextResponse.json({ error: "Listing not found." }, { status: 404 });
    // The read-only demo's boat: the buyer sees the normal thanks, but no
    // lead is stored and nobody is emailed or pushed.
    if ((await isDemoBroker(supabase, listing.broker_id)) || (await isDemoListing(supabase, listing.id))) {
      return NextResponse.json({ success: true });
    }

    // Short form: who is asking comes from the send record, never the browser.
    const result = inquiryFrom(body, ask ? await knownSend(supabase, listing, body.sendToken) : null);
    if (!result.ok) {
      return NextResponse.json({ error: result.error, ...(result.needDetails ? { needDetails: true } : {}) }, { status: 400 });
    }
    const { name, email, phone, message, source } = result.inquiry;

    // Record the lead.
    await supabase.from("listing_leads").insert({
      listing_id: listing.id,
      broker_id: listing.broker_id,
      name, email, phone: phone || null, message: message || null,
      source,
    });

    // Notify the broker (and co-brokers / assistants) — best effort.
    await notifyBrokerOfInquiry(supabase, listing, { name, email, phone, message }, ask ? "the slideshow link sent to them" : undefined);

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
