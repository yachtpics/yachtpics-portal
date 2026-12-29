import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isDemoBroker, isDemoListing } from "@/lib/demoServer";
import { notifyBrokerOfInquiry } from "@/lib/inquiryNotify";

export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = String(body.name ?? "").trim().slice(0, 120);
    const email = String(body.email ?? "").trim().slice(0, 160);
    const phone = String(body.phone ?? "").trim().slice(0, 40);
    const message = String(body.message ?? "").trim().slice(0, 2000);
    const source = (String(body.source ?? "slideshow").slice(0, 24).replace(/[^a-z0-9_-]/gi, "") || "slideshow");

    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return NextResponse.json({ error: "Please enter your name and a valid email." }, { status: 400 });
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // Resolve the published listing behind this slug.
    const { data: listing } = await supabase
      .from("listings")
      .select("id, vessel_name, broker_id")
      .eq("slideshow_slug", params.slug)
      .eq("slideshow_published", true)
      .single();
    if (!listing) return NextResponse.json({ error: "Listing not found." }, { status: 404 });
    // The read-only demo's boat: the buyer sees the normal thanks, but no
    // lead is stored and nobody is emailed or pushed.
    if ((await isDemoBroker(supabase, listing.broker_id)) || (await isDemoListing(supabase, listing.id))) {
      return NextResponse.json({ success: true });
    }

    // Record the lead.
    await supabase.from("listing_leads").insert({
      listing_id: listing.id,
      broker_id: listing.broker_id,
      name, email, phone: phone || null, message: message || null,
      source,
    });

    // Notify the broker (and co-brokers / assistants) — best effort.
    await notifyBrokerOfInquiry(supabase, listing, { name, email, phone, message });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
