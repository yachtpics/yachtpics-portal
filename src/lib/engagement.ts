import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToKey, dayKeyET } from "@/lib/datetime";

/**
 * Everything the portal knows about how a listing's slideshow is being looked
 * at: views and unique visitors, time on page, which photos buyers linger on
 * and save, named opens from tracked Send-to-Client links, tour clicks, video
 * plays, and inquiries. Feeds the Engagement panel on the listing page, the
 * Seller Report, and /api/listings/[id]/engagement.
 */
export type EngagementSummary = {
  views: number;
  uniqueVisitors: number;
  views7d: number;
  views30d: number;
  avgSeconds: number | null;
  avgPhotosSeen: number | null;
  bySource: { source: string; views: number }[];
  /** Last 30 days, oldest first; `day` is the Eastern calendar day, YYYY-MM-DD. */
  byDay: { day: string; views: number }[];
  sends: {
    id: string; client_email: string; client_name: string | null; sent_at: string;
    included_slideshow: boolean; open_count: number; last_opened_at: string | null; token: string | null;
  }[];
  topPhotos: { photo_id: string; category: string | null; filename: string | null; dwellSeconds: number; favorites: number; looks: number }[];
  favoritesTotal: number;
  tourClicks: number;
  videoPlays: number;
  detailsViews: number;
  leads: number;
  /** Dock-card QR scans per boat show (views whose source is a show key),
   * counted as distinct visits. Only shows with at least one scan. */
  showScans: { showKey: string; label: string; scans: number }[];
  /** Everyday dock-card QR scans (source "yp_card", Nov 1), distinct visits.
   * Counted separately from the show cards above. */
  cardScans: number;
  firstViewAt: string | null;
  lastViewAt: string | null;
};

export async function buildEngagement(
  service: SupabaseClient,
  listingId: string
): Promise<EngagementSummary> {
  const [{ data: views }, { data: sends }, { data: events }, { count: leads }, { data: photos }, { data: shows }] = await Promise.all([
    service.from("slideshow_views").select("viewed_at, source, session_id, duration_s, photos_seen").eq("listing_id", listingId).order("viewed_at", { ascending: true }),
    // A send that bounced never reached the buyer: leave it out rather than
    // show it as "Not yet opened" (Engagement panel, Seller Report).
    service.from("client_sends").select("id, client_email, client_name, sent_at, included_slideshow, open_count, last_opened_at, token").eq("listing_id", listingId).is("bounced_at", null).order("sent_at", { ascending: false }),
    service.from("slideshow_events").select("kind, photo_id, value, session_id").eq("listing_id", listingId),
    service.from("listing_leads").select("id", { count: "exact", head: true }).eq("listing_id", listingId),
    service.from("photos").select("id, category, filename").eq("listing_id", listingId),
    // Boat shows (20261019_boat_shows). Missing table → error → no show lines.
    service.from("boat_shows").select("key, short_name"),
  ]);

  const now = Date.now();
  const d7 = now - 7 * 86400000;
  const d30 = now - 30 * 86400000;

  const vs = views ?? [];
  const sessions = new Set<string>();
  let anonymous = 0;
  const durations: number[] = [];
  const seen: number[] = [];
  const bySourceMap = new Map<string, number>();
  const byDayMap = new Map<string, number>();
  let views7d = 0, views30d = 0;

  for (const v of vs) {
    const t = new Date(v.viewed_at).getTime();
    if (t >= d7) views7d++;
    if (t >= d30) views30d++;
    if (v.session_id) sessions.add(v.session_id); else anonymous++;
    if (typeof v.duration_s === "number" && v.duration_s > 0) durations.push(v.duration_s);
    if (typeof v.photos_seen === "number" && v.photos_seen > 0) seen.push(v.photos_seen);
    const src = v.source ?? "link";
    bySourceMap.set(src, (bySourceMap.get(src) ?? 0) + 1);
    // Bucket by the Eastern calendar day (the business timezone), not UTC:
    // an evening view in Florida is that day's view, not tomorrow's. A day or
    // so of slack here; only the 30 days filled in below are kept.
    if (t >= d30 - 2 * 86400000) {
      const day = dayKeyET(t);
      byDayMap.set(day, (byDayMap.get(day) ?? 0) + 1);
    }
  }

  // Fill the last 30 Eastern days (today back to 29 days ago) so the chart has
  // a bar (or a gap) for every day. `day` is YYYY-MM-DD in Eastern time.
  const byDay: { day: string; views: number }[] = [];
  const todayKey = dayKeyET(now);
  for (let i = 29; i >= 0; i--) {
    const day = addDaysToKey(todayKey, -i);
    byDay.push({ day, views: byDayMap.get(day) ?? 0 });
  }

  // "Scanned at FLIBS 2026: N" — distinct visits whose source is a show key.
  const showScans: { showKey: string; label: string; scans: number }[] = [];
  for (const sh of (shows ?? []) as { key: string; short_name: string }[]) {
    const sess = new Set<string>();
    let anon = 0;
    for (const v of vs) {
      if (v.source !== sh.key) continue;
      if (v.session_id) sess.add(v.session_id); else anon++;
    }
    const scans = sess.size + anon;
    if (scans > 0) showScans.push({ showKey: sh.key, label: sh.short_name, scans });
  }

  // Everyday dock card (source yp_card) — distinct visits, like the show lines.
  let cardScans = 0;
  {
    const sess = new Set<string>();
    for (const v of vs) {
      if (v.source !== "yp_card") continue;
      if (v.session_id) sess.add(v.session_id); else cardScans++;
    }
    cardScans += sess.size;
  }

  const photoMeta = new Map((photos ?? []).map((p) => [p.id, p]));
  const perPhoto = new Map<string, { dwell: number; favs: number; looks: number }>();
  let favoritesTotal = 0, tourClicks = 0, videoPlays = 0, detailsViews = 0;
  for (const e of events ?? []) {
    if (e.kind === "tour_click") tourClicks++;
    else if (e.kind === "video_play") videoPlays++;
    else if (e.kind === "details_view") detailsViews++;
    if (!e.photo_id || !photoMeta.has(e.photo_id)) continue;
    const row = perPhoto.get(e.photo_id) ?? { dwell: 0, favs: 0, looks: 0 };
    if (e.kind === "dwell") { row.dwell += e.value ?? 0; row.looks++; }
    if (e.kind === "favorite") { row.favs++; favoritesTotal++; }
    if (e.kind === "unfavorite") { row.favs = Math.max(0, row.favs - 1); favoritesTotal = Math.max(0, favoritesTotal - 1); }
    perPhoto.set(e.photo_id, row);
  }

  const topPhotos = Array.from(perPhoto.entries())
    .map(([photo_id, r]) => ({
      photo_id,
      category: photoMeta.get(photo_id)?.category ?? null,
      filename: photoMeta.get(photo_id)?.filename ?? null,
      dwellSeconds: r.dwell,
      favorites: r.favs,
      looks: r.looks,
    }))
    .sort((a, b) => (b.dwellSeconds + b.favorites * 15) - (a.dwellSeconds + a.favorites * 15))
    .slice(0, 8);

  return {
    views: vs.length,
    uniqueVisitors: sessions.size + anonymous,
    views7d,
    views30d,
    avgSeconds: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
    avgPhotosSeen: seen.length ? Math.round(seen.reduce((a, b) => a + b, 0) / seen.length) : null,
    bySource: Array.from(bySourceMap.entries()).map(([source, n]) => ({ source, views: n })).sort((a, b) => b.views - a.views),
    byDay,
    sends: (sends ?? []).map((s) => ({ ...s, open_count: s.open_count ?? 0 })),
    topPhotos,
    favoritesTotal,
    tourClicks,
    videoPlays,
    detailsViews,
    leads: leads ?? 0,
    showScans,
    cardScans,
    firstViewAt: vs.length ? vs[0].viewed_at : null,
    lastViewAt: vs.length ? vs[vs.length - 1].viewed_at : null,
  };
}

/**
 * One listing's last-N-days totals, for the trial day-7 email ("here's what
 * your listings did this week"). Same definitions as buildEngagement / the
 * Seller Report: views = slideshow_views rows, unique visitors = distinct
 * session ids plus sessionless views, photo looks = 'dwell' events, sends =
 * client_sends rows. Counts use head requests so a busy listing isn't capped
 * at the API's 1,000-row page.
 */
export type ListingPeriodTotals = {
  listingId: string;
  views: number;
  uniqueVisitors: number;
  photoLooks: number;
  sends: number;
};

export async function listingPeriodTotals(
  service: SupabaseClient,
  listingId: string,
  sinceIso: string
): Promise<ListingPeriodTotals> {
  const [{ count: views }, { data: sessions }, { count: looks }, { count: sends }] = await Promise.all([
    service.from("slideshow_views").select("id", { count: "exact", head: true }).eq("listing_id", listingId).gte("viewed_at", sinceIso),
    service.from("slideshow_views").select("session_id").eq("listing_id", listingId).gte("viewed_at", sinceIso).limit(1000),
    service.from("slideshow_events").select("id", { count: "exact", head: true }).eq("listing_id", listingId).eq("kind", "dwell").gte("created_at", sinceIso),
    service.from("client_sends").select("id", { count: "exact", head: true }).eq("listing_id", listingId).gte("sent_at", sinceIso),
  ]);
  const seen: Record<string, true> = {};
  let anonymous = 0;
  for (const r of (sessions ?? []) as { session_id: string | null }[]) {
    if (r.session_id) seen[r.session_id] = true; else anonymous++;
  }
  return {
    listingId,
    views: views ?? 0,
    uniqueVisitors: Object.keys(seen).length + anonymous,
    photoLooks: looks ?? 0,
    sends: sends ?? 0,
  };
}
