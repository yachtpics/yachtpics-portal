import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { dayKeyET } from "@/lib/datetime";
import { isDemoBroker, isDemoListing } from "@/lib/demoServer";
import { isBotUa, requestIp } from "@/lib/emailTracking";
import { notifyBrokerOfInquiry } from "@/lib/inquiryNotify";
import { rateLimited } from "@/lib/simpleRateLimit";
import {
  INQUIRY_MAX_BODY, INQUIRY_SOURCE, PAGE_BOT_UA, SITE_ORIGINS, VIEW_MAX_BODY, cleanSlug, parseInquiry, refClass,
} from "./siteWeb";

/**
 * POST /api/site/inquire and /api/site/view: called from boat pages on
 * yachtpics.com, by anyone. A boat is named by its page and slug only; who its
 * broker is always comes from the database. `on` is the feature's flag
 * (config.ts): off, both answer 404 and do nothing.
 */

const HOUR = 60 * 60 * 1000;
/** Inquiries: per visitor, and per boat from everyone together. */
export const INQUIRIES_PER_IP_HOUR = 5;
export const INQUIRIES_PER_BOAT_HOUR = 10;
/** Views: one visitor reloading one page. */
export const VIEWS_PER_IP_BOAT_HOUR = 10;

function originOf(req: NextRequest): string | null {
  const o = req.headers.get("origin");
  return o && SITE_ORIGINS.indexOf(o) >= 0 ? o : null;
}

function headersFor(origin: string | null): Record<string, string> {
  const h: Record<string, string> = { "Cache-Control": "no-store", Vary: "Origin" };
  if (origin) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

/** The browser's question before a cross-site POST. Any other origin gets a refusal without CORS headers. */
export function siteOptions(req: NextRequest, on: boolean): NextResponse {
  const origin = originOf(req);
  if (!on) return new NextResponse(null, { status: 404, headers: headersFor(null) });
  return new NextResponse(null, { status: origin ? 204 : 403, headers: headersFor(origin) });
}

/** The parsed JSON body, or the refusal to send. */
async function readBody(req: NextRequest, origin: string | null, max: number): Promise<Record<string, unknown> | NextResponse> {
  const no = (error: string, status: number) => NextResponse.json({ error }, { status, headers: headersFor(origin) });
  if (!origin) return no("Not allowed.", 403);
  if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) return no("Send JSON.", 415);
  if (Number(req.headers.get("content-length") ?? "0") > max) return no("That message is too long.", 413);
  const text = await req.text();
  if (text.length > max) return no("That message is too long.", 413);
  try {
    const b = JSON.parse(text) as unknown;
    if (b && typeof b === "object" && !Array.isArray(b)) return b as Record<string, unknown>;
  } catch { /* below */ }
  return no("Something went wrong. Please try again.", 400);
}

function service(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type SiteBoat = { id: string; vessel_name: string | null; broker_id: string };

/**
 * The boat live at yachtpics.com/{page}/{slug}/, by the publisher's own rule
 * for a live page. A boat published through its brokerage's page has no
 * site_page of its own: found by slug when nothing else has that slug.
 */
async function boatAt(svc: SupabaseClient, page: string, slug: string): Promise<SiteBoat | null> {
  const { data, error } = await svc
    .from("listings")
    .select("id, vessel_name, broker_id, site_page")
    .eq("site_slug", slug)
    .eq("publish_to_site", true)
    .eq("status", "active")
    .eq("showcase_opt_out", false)
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(10);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as (SiteBoat & { site_page: string | null })[];
  return rows.find((r) => r.site_page === page) ?? (rows.length === 1 && !rows[0].site_page ? rows[0] : null);
}

const isDemoBoat = async (svc: SupabaseClient, b: SiteBoat) => (await isDemoBroker(svc, b.broker_id)) || (await isDemoListing(svc, b.id));

export async function siteInquire(req: NextRequest, on: boolean): Promise<NextResponse> {
  if (!on) return NextResponse.json({ error: "Not found." }, { status: 404, headers: headersFor(null) });
  const origin = originOf(req);
  const answer = (body: { ok: true } | { error: string }, status = 200) => NextResponse.json(body, { status, headers: headersFor(origin) });
  try {
    const body = await readBody(req, origin, INQUIRY_MAX_BODY);
    if (body instanceof NextResponse) return body;
    const parsed = parseInquiry(body);
    if (!parsed.ok) return parsed.bot ? answer({ ok: true }) : answer({ error: parsed.error }, 400);
    const { page, slug, name, email, phone, message } = parsed.fields;

    const busy = "We already have your messages. Please try again in an hour.";
    if (rateLimited(`site-inquire:${requestIp(req.headers) ?? "unknown"}`, INQUIRIES_PER_IP_HOUR, HOUR)) return answer({ error: busy }, 429);

    const svc = service();
    const boat = await boatAt(svc, page, slug);
    if (!boat) return answer({ error: "This boat is no longer listed here." }, 404);
    // The sample accounts' boats: the normal thanks, nothing stored or sent.
    if (await isDemoBoat(svc, boat)) return answer({ ok: true });

    // Per boat, counted in the database: the limiter above is per server
    // instance, and this is what stops a script filling a broker's inbox.
    const { count, error: countError } = await svc
      .from("listing_leads")
      .select("id", { count: "exact", head: true })
      .eq("listing_id", boat.id)
      .eq("source", INQUIRY_SOURCE)
      .gte("created_at", new Date(Date.now() - HOUR).toISOString());
    if (countError || count === null) throw new Error(countError?.message ?? "no count");
    if (count >= INQUIRIES_PER_BOAT_HOUR) return answer({ error: "This boat has had a lot of messages this hour. Please try again a little later." }, 429);

    const { error } = await svc.from("listing_leads").insert({
      listing_id: boat.id,
      broker_id: boat.broker_id,
      name, email, phone: phone || null, message,
      source: INQUIRY_SOURCE,
    });
    if (error) throw new Error(error.message);
    await notifyBrokerOfInquiry(svc, boat, { name, email, phone, message }, "this boat&rsquo;s page on yachtpics.com");
    return answer({ ok: true });
  } catch (e) {
    console.error(`[site-inquire] ${e instanceof Error ? e.message : String(e)}`);
    return answer({ error: "Your message could not be sent. Please try again in a moment." }, 500);
  }
}

/** Stores the boat, the day and one word for where the visitor came from. Nothing about the visitor. */
export async function siteView(req: NextRequest, on: boolean): Promise<NextResponse> {
  if (!on) return new NextResponse(null, { status: 404, headers: headersFor(null) });
  const origin = originOf(req);
  const done = () => new NextResponse(null, { status: 204, headers: headersFor(origin) });
  try {
    const body = await readBody(req, origin, VIEW_MAX_BODY);
    if (body instanceof NextResponse) return body;
    const ua = req.headers.get("user-agent");
    if (!ua || isBotUa(ua) || PAGE_BOT_UA.test(ua)) return done();
    const page = cleanSlug(body.page), slug = cleanSlug(body.slug);
    if (!page || !slug) return done();
    // The address is used for this check only: kept in memory, never stored.
    if (rateLimited(`site-view:${requestIp(req.headers) ?? "unknown"}:${page}/${slug}`, VIEWS_PER_IP_BOAT_HOUR, HOUR)) return done();
    const svc = service();
    const boat = await boatAt(svc, page, slug);
    if (!boat || (await isDemoBoat(svc, boat))) return done();
    await svc.from("site_views").insert({ listing_id: boat.id, day: dayKeyET(), ref_class: refClass(body.ref) });
  } catch { /* a visitor's page never notices */ }
  return done();
}
