import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { assertListingAccess } from "@/lib/assertListingAccess";
import { draftReelCopy, reviseReelCopy, isAiConfigured, REEL_DIRECTION_MAX, type AiUsage, type DescribableListing } from "@/lib/ai";
import { signResizedPath } from "@/lib/photoStore";
import { demoGuard } from "@/lib/demoServer";
import { resolveReelCredit } from "@/lib/reelCredit";
import { rateLimited } from "@/lib/simpleRateLimit";
import { REEL_STYLES, type StyleKey } from "@/lib/reelStyles";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/listings/[id]/reel-copy
 *   write:  { photoIds: string[], direction?, look?, fromStills?, hasMusic?, creditBrokerId? }
 *           → { configured, headline, caption, hashtags }
 *   revise: { mode: "revise", caption, hashtags, change, headline?, fromStills?, creditBrokerId? }
 *           → { configured, caption, hashtags }   (text only — no photographs sent)
 *
 * Writes the words for a reel from the photographs the broker actually chose,
 * in the order they'll appear. Nothing is saved: the headline lands in a field
 * they can edit and the caption in a box they can copy — the broker is still
 * the one who decides what goes out under their name.
 *
 * `direction` ("Tell it what you want") and `change` ("Change it") are the
 * broker's own words, at most REEL_DIRECTION_MAX characters after trimming.
 * The writer is told the reel's credited broker and brokerage (resolveReelCredit
 * — for an assistant, the broker they work for on this listing), and names them
 * only when the direction asks.
 *
 * The photo ids come from the client because the selection lives there and is
 * the whole point; they're re-read from the database against this listing, so a
 * caller can't reach photographs on a boat they don't have access to.
 *
 * Cost: one log line per AI call (no caption or direction text), and at most
 * CALLS_PER_HOUR calls per user per hour (per server instance).
 */
const CALLS_PER_HOUR = 40;
const CAPTION_MAX = 2000;
const TAG_MAX = 12;
const TAG_LEN_MAX = 60;

/** Trimmed text up to `max` characters; null = wrong type or too long. Absent = "". */
function boundedText(v: unknown, max: number): string | null {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > max ? null : t;
}

function logUsage(mode: "write" | "revise", u: { model: string; frames: number; direction: boolean; ms: number; inTok: number | null; outTok: number | null }) {
  console.log(`[reel-copy] ${JSON.stringify({ mode, model: u.model, frames: u.frames, direction: u.direction, ms: u.ms, in: u.inTok, out: u.outTok })}`);
}

/** Collects usage across a call (and its one quiet fall-back), for a single log line. */
function usageCollector() {
  const acc = { model: "", frames: 0, ms: 0, inTok: null as number | null, outTok: null as number | null };
  const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  return {
    acc,
    onUsage: (u: AiUsage & { frames: number; ms: number }) => {
      acc.model = u.model; acc.frames = u.frames; acc.ms = u.ms;
      acc.inTok = add(acc.inTok, u.inputTokens); acc.outTok = add(acc.outTok, u.outputTokens);
    },
  };
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  // Read-only demo (layer 3 — src/lib/demo.ts).
  { const demo = demoGuard(user); if (demo) return demo; }
  if (!isAiConfigured()) return NextResponse.json({ configured: false });

  const service = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  const access = await assertListingAccess(service, params.id, user.id, { includeCoBroker: true });
  if (access instanceof NextResponse) return access;

  const body = await req.json().catch(() => ({}));
  const revise = body?.mode === "revise";
  if (body?.mode !== undefined && body?.mode !== "write" && !revise) {
    return NextResponse.json({ error: "Unknown mode" }, { status: 400 });
  }
  const fromStills = typeof body?.fromStills === "boolean" ? (body.fromStills as boolean) : undefined;
  const hasMusic = body?.hasMusic === true;
  const lookKey = typeof body?.look === "string" && Object.prototype.hasOwnProperty.call(REEL_STYLES, body.look) ? (body.look as StyleKey) : null;
  const look = lookKey ? REEL_STYLES[lookKey].name : null;
  const creditRequested = typeof body?.creditBrokerId === "string" ? (body.creditBrokerId as string) : null;

  const { data: listing } = await service.from("listings")
    .select("vessel_name, vessel_type, year, make, model, length_ft, beam_ft, draft_ft, staterooms, heads, engines, engine_hours, fuel_type, cruising_speed_kn, max_speed_kn, hull_material, location, asking_price, description")
    .eq("id", params.id).single();
  if (!listing) return NextResponse.json({ error: "Listing not found" }, { status: 404 });

  // The reel's credited broker (an assistant's is the broker they work for;
  // `creditBrokerId` is honored for admins only). Best effort: without it the
  // writer just has no name to credit.
  const credit = await resolveReelCredit(service, params.id, user.id, creditRequested).catch(() => null);
  const brokerName = credit?.card.name || null;
  const brokerage = credit?.card.brokerage ?? null;

  if (revise) {
    const change = boundedText(body?.change, REEL_DIRECTION_MAX);
    if (change === null) return NextResponse.json({ error: `Keep the change to ${REEL_DIRECTION_MAX} characters or fewer.` }, { status: 400 });
    if (!change) return NextResponse.json({ error: "Say what you'd like changed." }, { status: 400 });
    const caption = boundedText(body?.caption, CAPTION_MAX);
    if (caption === null) return NextResponse.json({ error: "That caption is too long to revise." }, { status: 400 });
    if (!caption) return NextResponse.json({ error: "There's no caption to change yet." }, { status: 400 });
    const headline = boundedText(body?.headline, 200);
    if (headline === null) return NextResponse.json({ error: "That headline is too long." }, { status: 400 });
    const rawTags: unknown = body?.hashtags ?? [];
    if (!Array.isArray(rawTags) || rawTags.length > TAG_MAX
      || !rawTags.every((t) => typeof t === "string" && t.trim().length <= TAG_LEN_MAX)) {
      return NextResponse.json({ error: "Those hashtags can't be read." }, { status: 400 });
    }
    if (rateLimited(`reel-copy:${user.id}`, CALLS_PER_HOUR, 60 * 60 * 1000)) {
      return NextResponse.json({ error: "That's a lot of captions in one hour. Give it a few minutes and try again." }, { status: 429 });
    }
    const usage = usageCollector();
    try {
      const out = await reviseReelCopy({
        listing: listing as DescribableListing, caption, headline, change,
        hashtags: (rawTags as string[]).map((t) => t.trim()).filter(Boolean),
        brokerName, brokerage, fromStills, onUsage: usage.onUsage,
      });
      logUsage("revise", { ...usage.acc, direction: true });
      return NextResponse.json({ configured: true, ...out });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "AI request failed" }, { status: 502 });
    }
  }

  const direction = boundedText(body?.direction, REEL_DIRECTION_MAX);
  if (direction === null) return NextResponse.json({ error: `Keep what you tell it to ${REEL_DIRECTION_MAX} characters or fewer.` }, { status: 400 });

  // Ten is what the writer reads; signing more would be paid-for and ignored.
  const ids: string[] = Array.isArray(body?.photoIds)
    ? body.photoIds.filter((x: unknown) => typeof x === "string").slice(0, 10)
    : [];
  if (ids.length === 0) return NextResponse.json({ error: "Choose some photos first." }, { status: 400 });

  // Scoped to this listing — the ids are a selection, not an authorisation.
  const { data: rows } = await service.from("photos")
    .select("id, storage_path, category")
    .eq("listing_id", params.id)
    .in("id", ids);
  if (!rows || rows.length === 0) return NextResponse.json({ error: "Those photos aren't on this listing." }, { status: 400 });

  // Back into the broker's chosen order — the model should read the reel the
  // way a buyer will watch it.
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  const ordered = ids.map((i) => byId.get(i)).filter((r): r is NonNullable<typeof r> => !!r);

  // Supabase resize, or the stored copy for an original on R2 (photoStore).
  const photos = (await Promise.all(ordered.map(async (p) => {
    const url = await signResizedPath(service, p.storage_path as string, 600, { width: 800, height: 800, resize: "contain", quality: 70 }, { ensure: true });
    return url ? { url, category: (p.category as string | null) ?? null } : null;
  }))).filter(Boolean) as { url: string; category: string | null }[];

  if (photos.length === 0) return NextResponse.json({ error: "Couldn't read those photos." }, { status: 502 });

  if (rateLimited(`reel-copy:${user.id}`, CALLS_PER_HOUR, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "That's a lot of captions in one hour. Give it a few minutes and try again." }, { status: 429 });
  }
  const usage = usageCollector();
  try {
    const copy = await draftReelCopy(listing as DescribableListing, photos, {
      direction, brokerName, brokerage, look, fromStills, hasMusic, onUsage: usage.onUsage,
    });
    logUsage("write", { ...usage.acc, direction: !!direction });
    return NextResponse.json({ configured: true, ...copy });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "AI request failed" }, { status: 502 });
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
