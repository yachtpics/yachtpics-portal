import { createClient as createServiceClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { BoatShow } from "@/lib/boatShows";
import { formatDateET } from "@/lib/datetime";
import { isDemoUser } from "@/lib/demo";
import { firstSendUntilMany } from "@/lib/firstSendServer";
import { EXPOSURE_FOR_BROKERS } from "@/lib/exposure/config";
import { loadExposure } from "@/lib/exposure/summary";
import { seenLine } from "@/lib/exposure/words";
import { getEffectiveAccessStatus } from "@/lib/brokerAccess";
import { gettingStartedFor, type GettingStartedState } from "@/lib/gettingStarted";
import { allowanceMessage, listingAllowance, officeCounterLine } from "@/lib/listingAllowance";
import { getListingsAccess } from "@/lib/officeCoverSlots";
import { signDerivatives } from "@/lib/photoDerivatives";
import { signResizedPaths } from "@/lib/photoStore";
import { claimedCountsByListing, remainingOf } from "@/lib/reelAllowance";
import { reelPromoActive } from "@/lib/reelPromo";
import { hasAccess } from "@/lib/subscriptionAccess";
import type { RowListing } from "../useListingRow";
import type { Boat, BoatNote, MyListingsData, RecentBoat } from "./types";

type Listing = RowListing & { model?: string | null; broker_id?: string | null };

const DAY_MS = 86_400_000;
/** "This week": the last 7 days, as the Engagement panel counts them. */
const WEEK_DAYS = 7;
/** How long a delivery stays at the top of the page. */
const JUST_DELIVERED_DAYS = 21;
/** Boats in the strip, as on the dashboard. */
const RECENT_MAX = 12;
/** More ids than this in one request makes the address too long; read them all and sort it out here. */
const IDS_MAX = 150;
const PAGE = 1000;

/**
 * Everything the new My Listings shows beyond the boats themselves. One wave:
 * the pieces don't wait for each other, only for their own reads. The rules
 * (access, first-send window, plan range, free reels) are the same shared
 * functions today's page calls.
 */
export async function loadMyListings({ supabase, user, role, listings, coBrokerIds, currentShows }: {
  /** The viewer's own client: row-level security decides what it returns. */
  supabase: SupabaseClient;
  user: User;
  role: string | null;
  listings: Listing[];
  coBrokerIds: string[];
  currentShows: BoatShow[];
}): Promise<MyListingsData> {
  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const isAssistant = role === "assistant";
  const coSet = new Set(coBrokerIds);
  const now = Date.now();

  const mineP = loadMine(supabase, listings, coSet, user.id, role);

  const [access, covers, files, plan, shows, recent, gettingStarted, activity, exposure] = await Promise.all([
    loadAccess(svc, listings, user.id, role),
    loadCovers(supabase, listings.map((l) => l.id)),
    loadFiles(supabase, listings.length),
    loadPlanLines(svc, user.id, role),
    loadShows(supabase, listings, currentShows),
    // Not for the read-only demo: those are other brokers' boats.
    isDemoUser(user) ? Promise.resolve([] as RecentBoat[]) : loadRecent(supabase, svc),
    role === "broker" ? loadGettingStarted(supabase, svc, listings, user.id) : Promise.resolve(null),
    mineP.then((mine) => loadActivity(svc, mine, now)),
    // Only the boats whose Engagement opens for this viewer, as for the numbers.
    EXPOSURE_FOR_BROKERS || role === "admin" ? mineP.then((mine) => loadExposure(svc, mine.map((l) => l.id))) : Promise.resolve(null),
  ]);

  const boats: Boat[] = listings.map((l) => {
    const f = files?.get(l.id) ?? null;
    const photos = files ? f?.photos ?? 0 : null;
    const seen = seenLine(exposure?.get(l.id));
    return {
      ...l,
      cover: covers.get(l.id) ?? null,
      photos,
      videos: f?.videos ?? [],
      note: activity.ids.has(l.id) ? noteFor(l, photos, activity) : null,
      showBroker: l.broker_id !== user.id,
      isCoBroker: coSet.has(l.id),
      locked: access.locked.has(l.id),
      shows: shows.chips.get(l.id) ?? [],
      ...(seen ? { seen } : {}),
    };
  });

  const newest = activity.deliveries.find((d) => files ? (files.get(d.listing_id)?.photos ?? 0) > 0 : covers.has(d.listing_id));
  const numbers: MyListingsData["numbers"] = [];
  if (listings.length > 0) {
    const active = listings.filter((l) => l.status === "active" && activity.ids.has(l.id)).length;
    numbers.push({ value: active, label: active === 1 ? "Active listing" : "Active listings" });
    if (activity.opens) numbers.push({ value: activity.opens.size, label: activity.opens.size === 1 ? "Slideshow opened this week" : "Slideshows opened this week" });
    if (activity.inquiries) {
      let n = 0;
      activity.inquiries.forEach((c) => { n += c; });
      numbers.push({ value: n, label: n === 1 ? "New inquiry" : "New inquiries" });
    }
  }

  return {
    isAssistant,
    boats,
    recent,
    gettingStarted,
    delivered: newest ? { boatId: newest.listing_id, on: formatDateET(newest.sent_at, { month: "long", day: "numeric" }) } : null,
    numbers,
    freeReels: access.freeReels,
    counters: plan.counters,
    nudges: plan.nudges,
    show: currentShows[0] ? { key: currentShows[0].key, short: currentShows[0].short_name, marked: shows.marked } : null,
  };
}

/** The one line a row has to say, most useful first. */
function noteFor(l: Listing, photos: number | null, a: Activity): BoatNote | null {
  const inquiries = a.inquiries?.get(l.id) ?? 0;
  if (inquiries > 0) return { text: `${inquiries} new ${inquiries === 1 ? "inquiry" : "inquiries"}`, good: true };
  const opens = a.opens?.get(l.id) ?? 0;
  if (opens > 0) return { text: `Opened ${opens === 1 ? "once" : opens === 2 ? "twice" : `${opens} times`} this week`, good: true };
  if (l.status === "active" && !!photos && !l.slideshow_published) return { text: "Slideshow not published yet", good: false };
  const clients = a.clients?.get(l.id)?.size ?? 0;
  if (clients > 0) return { text: `Sent to ${clients} ${clients === 1 ? "client" : "clients"}`, good: false };
  return null;
}

/* ── plan and first-send window ─────────────────────────────────────── */

async function loadAccess(svc: SupabaseClient, listings: Listing[], userId: string, role: string | null): Promise<{ locked: Set<string>; freeReels: MyListingsData["freeReels"] }> {
  const noPlan = new Set<string>();
  const map = await getListingsAccess(svc, listings.map((l) => ({ id: l.id, broker_id: l.broker_id })), userId);
  map.forEach((a, id) => { if (!hasAccess(a.status)) noPlan.add(id); });
  const [open, freeReels] = await Promise.all([
    firstSendUntilMany(svc, Array.from(noPlan)),
    loadFreeReels(svc, listings, noPlan, role),
  ]);
  const locked = listings.filter((l) => l.broker_id && noPlan.has(l.id) && !open.has(l.id)).map((l) => l.id);
  return { locked: new Set(locked), freeReels };
}

/** Included reels still waiting on active boats without a plan. A nudge only: never breaks the page. */
async function loadFreeReels(svc: SupabaseClient, listings: Listing[], noPlan: Set<string>, role: string | null): Promise<MyListingsData["freeReels"]> {
  if (role === "admin" || reelPromoActive()) return null;
  const boats = listings.filter((l) => l.status === "active" && l.broker_id && noPlan.has(l.id));
  if (boats.length === 0) return null;
  try {
    const used = await claimedCountsByListing(svc, boats.map((l) => l.id));
    const left = boats.map((l) => ({ id: l.id, n: remainingOf(used.get(l.id) ?? 0) })).filter((x) => x.n > 0);
    return left.length > 0 ? { count: left.reduce((sum, x) => sum + x.n, 0), firstListingId: left[0].id } : null;
  } catch {
    return null;
  }
}

/** The plan-range nudge and the office counter: the broker's own plan, or each broker an assistant works for. */
async function loadPlanLines(svc: SupabaseClient, userId: string, role: string | null): Promise<Pick<MyListingsData, "counters" | "nudges">> {
  let targets: { brokerId: string; firstName: string | null }[] = [];
  if (role === "broker") targets = [{ brokerId: userId, firstName: null }];
  else if (role === "assistant") {
    const { data } = await svc.from("broker_assistants").select("broker_id, profiles:broker_id(first_name)").eq("assistant_id", userId);
    targets = ((data ?? []) as unknown as { broker_id: string; profiles: { first_name: string | null } | null }[])
      .map((r) => ({ brokerId: r.broker_id, firstName: r.profiles?.first_name ?? "your broker" }));
  }
  const out: Pick<MyListingsData, "counters" | "nudges"> = { counters: [], nudges: [] };
  const allowances = await Promise.all(targets.map((t) => listingAllowance(svc, t.brokerId).catch(() => null)));
  allowances.forEach((a, i) => {
    if (!a) return;
    const { brokerId, firstName } = targets[i];
    const counter = officeCounterLine(a, firstName);
    if (counter) out.counters.push({ brokerId, text: counter });
    const message = allowanceMessage(a, firstName);
    if (message && a.suggestedPlan) out.nudges.push({ brokerId, firstName, message, suggestedName: a.suggestedPlan.name });
  });
  return out;
}

/** The set-up steps and the mid-trial card, by the dashboard home's own rule. Brokers only, as there. */
async function loadGettingStarted(supabase: SupabaseClient, svc: SupabaseClient, listings: Listing[], userId: string): Promise<GettingStartedState> {
  const [{ data: subscription }, { data: details }, access] = await Promise.all([
    supabase.from("subscriptions").select("status, trial_ends_at").eq("broker_id", userId).maybeSingle(),
    supabase.from("broker_details").select("logo_url").eq("id", userId).maybeSingle(),
    getEffectiveAccessStatus(svc, userId),
  ]);
  return gettingStartedFor({
    listings: listings.filter((l) => l.broker_id === userId),
    logoUrl: (details as { logo_url: string | null } | null)?.logo_url ?? null,
    subscription: subscription as { status: string | null; trial_ends_at: string | null } | null,
    planCovered: access.status === "active",
  });
}

/* ── photos ─────────────────────────────────────────────────────────── */

type PhotoRow = { id: string; storage_path: string; derivatives_at: string | null };

/** Links to the stored 600px copies, signed in one call. Photos without one get a resized link. Never an original. */
async function signCovers(client: SupabaseClient, photos: PhotoRow[], paths: string[]): Promise<Map<string, string>> {
  const { urls } = await signDerivatives(client, photos, 600, 3600);
  const byPath = new Map<string, string>();
  photos.forEach((p) => { if (urls[p.id]) byPath.set(p.storage_path, urls[p.id]); });
  const missing = paths.filter((p) => !byPath.has(p));
  if (missing.length > 0) {
    const resized = await signResizedPaths(client, missing, 3600, { width: 600, height: 600, resize: "contain", quality: 72 });
    resized.forEach((u, p) => byPath.set(p, u));
  }
  return byPath;
}

async function loadCovers(supabase: SupabaseClient, ids: string[]): Promise<Map<string, NonNullable<Boat["cover"]>>> {
  const out = new Map<string, NonNullable<Boat["cover"]>>();
  if (ids.length === 0) return out;
  const { data } = await supabase.rpc("listing_hero_photos", { p_listing_ids: ids });
  const rows = (data ?? []) as { listing_id: string; storage_path: string; hero_fit: string | null }[];
  if (rows.length === 0) return out;
  const paths = Array.from(new Set(rows.map((r) => r.storage_path)));
  const { data: photos } = await supabase
    .from("photos")
    .select("id, storage_path, derivatives_at")
    .in("listing_id", Array.from(new Set(rows.map((r) => r.listing_id))))
    .in("storage_path", paths);
  const urls = await signCovers(supabase, (photos ?? []) as PhotoRow[], paths);
  rows.forEach((r) => {
    const url = urls.get(r.storage_path);
    if (url) out.set(r.listing_id, { url, fit: r.hero_fit === "fill" ? "fill" : "fit" });
  });
  return out;
}

/** Recently photographed: the dashboard strip's boats, under the dashboard strip's rules. */
async function loadRecent(supabase: SupabaseClient, svc: SupabaseClient): Promise<RecentBoat[]> {
  type Row = { listing_id: string; vessel_name: string | null; year: number | null; make: string | null; model: string | null; location: string | null; hero_storage_path: string | null };
  const { data } = await supabase.rpc("showcase_listings");
  const rows = ((data ?? []) as Row[]).slice(0, RECENT_MAX);
  const paths = Array.from(new Set(rows.map((r) => r.hero_storage_path).filter((p): p is string => !!p)));
  let urls = new Map<string, string>();
  if (paths.length > 0) {
    // Service client: these are other brokers' boats, already chosen by the showcase function.
    const { data: photos } = await svc.from("photos").select("id, storage_path, derivatives_at").in("storage_path", paths);
    urls = await signCovers(svc, (photos ?? []) as PhotoRow[], paths);
  }
  return rows.map((r) => ({
    id: r.listing_id,
    name: r.vessel_name ?? "Untitled Vessel",
    subtitle: [r.year, r.make, r.model].filter(Boolean).join(" "),
    location: r.location ?? "",
    coverUrl: r.hero_storage_path ? urls.get(r.hero_storage_path) ?? null : null,
  }));
}

type Files = { photos: number; videos: Boat["videos"] };

/** Visible photos and the videos of every boat, in one read. null = couldn't be read (the page then leaves the counts out). */
async function loadFiles(supabase: SupabaseClient, boats: number): Promise<Map<string, Files> | null> {
  if (boats === 0) return new Map();
  // `!listing_id`: photos and listings are linked twice (a listing also names its cover photo).
  const { data, error } = await supabase
    .from("listings")
    .select("id, photos!listing_id(count), videos!listing_id(id, filename)")
    .eq("photos.is_visible", true);
  if (error || !data) {
    console.warn(`[my-listings] photo counts: ${error?.message ?? "no data"}`);
    return null;
  }
  return new Map((data as unknown as { id: string; photos: { count: number }[] | null; videos: Boat["videos"] | null }[])
    .map((r) => [r.id, { photos: r.photos?.[0]?.count ?? 0, videos: r.videos ?? [] }] as [string, Files]));
}

/* ── boat shows ─────────────────────────────────────────────────────── */

async function loadShows(supabase: SupabaseClient, listings: Listing[], current: BoatShow[]): Promise<{ chips: Map<string, string[]>; marked: number }> {
  const chips = new Map<string, string[]>();
  let marked = 0;
  if (current.length === 0 || listings.length === 0) return { chips, marked };
  const { data } = await supabase.from("listing_show_entries").select("listing_id, show_key").in("show_key", current.map((s) => s.key));
  const visible = new Set(listings.map((l) => l.id));
  ((data ?? []) as { listing_id: string; show_key: string }[]).forEach((r) => {
    if (!visible.has(r.listing_id)) return;
    const short = current.find((s) => s.key === r.show_key)?.short_name ?? r.show_key;
    chips.set(r.listing_id, (chips.get(r.listing_id) ?? []).concat(short));
    if (r.show_key === current[0].key) marked++;
  });
  return { chips, marked };
}

/* ── who has looked, asked and been sent her ────────────────────────── */

/**
 * The boats whose buyers this viewer may hear about: the ones whose Engagement
 * panel opens for them (assertListingAccess: the broker, a co-broker, their
 * assistant, their office admin, an admin). That is every boat on the page,
 * except for a plain broker looking at one a colleague shared into the office.
 */
async function loadMine(supabase: SupabaseClient, listings: Listing[], co: Set<string>, userId: string, role: string | null): Promise<Listing[]> {
  if (role === "admin" || role === "assistant") return listings;
  const own = listings.filter((l) => l.broker_id === userId || co.has(l.id));
  if (own.length === listings.length) return own;
  const { data } = await supabase.from("profiles").select("is_brokerage_admin").eq("id", userId).maybeSingle();
  return (data as { is_brokerage_admin?: boolean | null } | null)?.is_brokerage_admin === true ? listings : own;
}

type Activity = {
  /** The boats these numbers are about. */
  ids: Set<string>;
  /** Per boat; null = couldn't be read, so say nothing rather than zero. */
  opens: Map<string, number> | null;
  inquiries: Map<string, number> | null;
  clients: Map<string, Set<string>> | null;
  /** "Photos ready" emails of the last three weeks, newest first. */
  deliveries: { listing_id: string; sent_at: string }[];
};

async function loadActivity(svc: SupabaseClient, mine: Listing[], now: number): Promise<Activity> {
  const list = mine.map((l) => l.id);
  const ids = new Set(list);
  if (list.length === 0) return { ids, opens: new Map(), inquiries: new Map(), clients: new Map(), deliveries: [] };
  const since = (days: number) => new Date(now - days * DAY_MS).toISOString();
  const only = list.length <= IDS_MAX ? list : null;

  const [views, leads, sends, deliveries] = await Promise.all([
    readAll<{ listing_id: string }>((a, b) => {
      const q = svc.from("slideshow_views").select("listing_id").gte("viewed_at", since(WEEK_DAYS));
      return (only ? q.in("listing_id", only) : q).order("id").range(a, b);
    }),
    readAll<{ listing_id: string }>((a, b) => {
      const q = svc.from("listing_leads").select("listing_id").eq("status", "new");
      return (only ? q.in("listing_id", only) : q).order("id").range(a, b);
    }),
    // A send that bounced never reached the client (as in Engagement).
    readAll<{ listing_id: string; client_email: string }>((a, b) => {
      const q = svc.from("client_sends").select("listing_id, client_email").is("bounced_at", null);
      return (only ? q.in("listing_id", only) : q).order("id").range(a, b);
    }),
    readAll<{ listing_id: string; sent_at: string }>((a, b) => {
      const q = svc.from("email_log").select("listing_id, sent_at")
        .in("email_type", ["photos_ready", "media_ready"]).eq("status", "sent").gte("sent_at", since(JUST_DELIVERED_DAYS));
      return (only ? q.in("listing_id", only) : q).order("sent_at", { ascending: false }).range(a, b);
    }),
  ]);

  const tally = (rows: { listing_id: string }[] | null) => {
    if (!rows) return null;
    const m = new Map<string, number>();
    rows.forEach((r) => { if (ids.has(r.listing_id)) m.set(r.listing_id, (m.get(r.listing_id) ?? 0) + 1); });
    return m;
  };
  let clients: Activity["clients"] = null;
  if (sends) {
    const m = new Map<string, Set<string>>();
    sends.forEach((s) => {
      if (!ids.has(s.listing_id)) return;
      m.set(s.listing_id, (m.get(s.listing_id) ?? new Set<string>()).add(s.client_email.trim().toLowerCase()));
    });
    clients = m;
  }
  return { ids, opens: tally(views), inquiries: tally(leads), clients, deliveries: (deliveries ?? []).filter((d) => ids.has(d.listing_id)) };
}

/** Every row of a read, 1,000 at a time (the API's limit). null if any part fails. */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[] | null> {
  let all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error || !data) {
      console.warn(`[my-listings] ${error?.message ?? "no data"}`);
      return null;
    }
    all = all.concat(data as T[]);
    if ((data as T[]).length < PAGE) return all;
  }
}
