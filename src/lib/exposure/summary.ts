import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToKey, dayKeyET } from "@/lib/datetime";
import { isYpSource } from "@/lib/ypShare";
import { WEBSITE_INQUIRY_ON_BOAT_PAGES } from "./config";
import { isMissingTable, readAll } from "./readAll";
import { DIGEST_SRC } from "./siteWeb";
import { EXPOSURE_DAYS, type BoatExposure } from "./words";

/**
 * How much each boat has been seen — SERVER ONLY (service client). One round
 * of reads for all the boats together. Views and visitors are counted as the
 * Engagement panel counts them (src/lib/engagement.ts).
 */

type View = { listing_id: string; source: string | null; session_id: string | null; viewed_at: string };
type SiteView = { listing_id: string; day: string };
type Lead = { listing_id: string; created_at: string };
type Boat = { id: string; status: string | null; slideshow_published: boolean | null; publish_to_site: boolean | null; site_slug: string | null; showcase_opt_out: boolean | null };

export type ExposureRows = {
  boats: Boat[];
  /** The last 30 days. */
  views: View[];
  /** null = views of yachtpics.com pages aren't being counted. */
  siteViews: SiteView[] | null;
  /** Addresses clicked in the weekly email, with when. */
  digestClicks: { url: string | null; created_at: string }[];
  /** All of them, ever. */
  leads: Lead[];
  /** Last view of the boats that had none in the 30 days, newest first. */
  older: { listing_id: string; day: string }[];
};

/** The boat a link in the weekly email was for. */
export function digestBoatOf(url: string | null): string | null {
  if (!url || url.indexOf(`src=${DIGEST_SRC}`) < 0) return null;
  const m = /[?&]boat=([0-9a-f-]{36})(?:&|$)/i.exec(url);
  return m ? m[1].toLowerCase() : null;
}

/** The arithmetic. */
export function summarize(rows: ExposureRows, now: Date): Map<string, BoatExposure> {
  const since = now.getTime() - EXPOSURE_DAYS * 86_400_000;
  const out = new Map<string, BoatExposure>();
  const sessions = new Map<string, Set<string>>();
  rows.boats.forEach((b) => {
    const live = b.publish_to_site === true && !!b.site_slug && b.status === "active" && b.showcase_opt_out !== true;
    out.set(b.id, {
      views: { slideshow: 0, yachtPicsLink: 0, website: rows.siteViews && live ? 0 : null, digest: 0, total: 0 },
      slideshowVisitors: 0, inquiries30: 0, inquiriesAll: 0, lastViewOn: null,
      onShow: b.slideshow_published === true || (live && !!rows.siteViews),
    });
    sessions.set(b.id, new Set<string>());
  });
  const seenOn = (e: BoatExposure, day: string) => { if (!e.lastViewOn || day > e.lastViewOn) e.lastViewOn = day; };

  rows.views.forEach((v) => {
    const e = out.get(v.listing_id);
    if (!e) return;
    if (isYpSource(v.source)) e.views.yachtPicsLink++; else e.views.slideshow++;
    e.views.total++;
    if (!v.session_id) e.slideshowVisitors++;
    else if (!sessions.get(v.listing_id)!.has(v.session_id)) { sessions.get(v.listing_id)!.add(v.session_id); e.slideshowVisitors++; }
    seenOn(e, dayKeyET(v.viewed_at));
  });
  (rows.siteViews ?? []).forEach((v) => {
    const e = out.get(v.listing_id);
    if (!e) return;
    e.views.website = (e.views.website ?? 0) + 1;
    e.views.total++;
    seenOn(e, v.day);
  });
  rows.digestClicks.forEach((c) => {
    const e = out.get(digestBoatOf(c.url) ?? "");
    if (!e) return;
    e.views.digest++;
    e.views.total++;
    seenOn(e, dayKeyET(c.created_at));
  });
  rows.leads.forEach((l) => {
    const e = out.get(l.listing_id);
    if (!e) return;
    e.inquiriesAll++;
    if (Date.parse(l.created_at) >= since) e.inquiries30++;
  });
  rows.older.forEach((v) => { const e = out.get(v.listing_id); if (e) seenOn(e, v.day); });
  return out;
}

/** More ids than this in one request makes the address too long; read them all and sort it out here. */
const IDS_MAX = 150;

/** By listing id. null when it couldn't be read: say nothing rather than zero. */
export async function loadExposure(
  svc: SupabaseClient,
  listingIds: string[],
  now: Date = new Date(),
  websiteCounts: boolean = WEBSITE_INQUIRY_ON_BOAT_PAGES
): Promise<Map<string, BoatExposure> | null> {
  if (listingIds.length === 0) return new Map();
  const since = new Date(now.getTime() - EXPOSURE_DAYS * 86_400_000).toISOString();
  const sinceDay = addDaysToKey(dayKeyET(now), -(EXPOSURE_DAYS - 1));
  const only = listingIds.length <= IDS_MAX ? listingIds : null;
  const wanted = new Set(listingIds);
  const siteViews = (days: { from?: string; before?: string }, ids: string[] | null) =>
    readAll<SiteView>("site_views", (a, b) => {
      let q = svc.from("site_views").select("listing_id, day");
      if (days.from) q = q.gte("day", days.from);
      if (days.before) q = q.lt("day", days.before);
      return (ids ? q.in("listing_id", ids) : q).order("id", { ascending: !days.before }).range(a, b);
    }).catch((e) => {
      if (isMissingTable(e)) return null;
      throw e;
    });
  try {
    const [boats, views, site, digestClicks, leads] = await Promise.all([
      readAll<Boat>("listings", (a, b) => {
        const q = svc.from("listings").select("id, status, slideshow_published, publish_to_site, site_slug, showcase_opt_out");
        return (only ? q.in("id", only) : q).order("id").range(a, b);
      }),
      readAll<View>("slideshow_views", (a, b) => {
        const q = svc.from("slideshow_views").select("listing_id, source, session_id, viewed_at").gte("viewed_at", since);
        return (only ? q.in("listing_id", only) : q).order("id").range(a, b);
      }),
      websiteCounts ? siteViews({ from: sinceDay }, only) : Promise.resolve(null),
      readAll<{ url: string | null; created_at: string }>("email_events", (a, b) =>
        svc.from("email_events").select("url, created_at").eq("kind", "click").gte("created_at", since)
          .like("url", `%src=${DIGEST_SRC}%`).order("id").range(a, b)),
      readAll<Lead>("listing_leads", (a, b) => {
        const q = svc.from("listing_leads").select("listing_id, created_at");
        return (only ? q.in("listing_id", only) : q).order("id").range(a, b);
      }),
    ]);

    // When a quiet boat was last seen: one more read for all of them.
    const rows: ExposureRows = { boats: boats.filter((b) => wanted.has(b.id)), views, siteViews: site, digestClicks, leads, older: [] };
    const quiet: string[] = [];
    summarize(rows, now).forEach((e, id) => { if (e.onShow && !e.lastViewOn) quiet.push(id); });
    if (quiet.length > 0) {
      const ids = quiet.length <= IDS_MAX ? quiet : null;
      const [before, siteBefore] = await Promise.all([
        readAll<{ listing_id: string; viewed_at: string }>("slideshow_views", (a, b) => {
          const q = svc.from("slideshow_views").select("listing_id, viewed_at").lt("viewed_at", since);
          return (ids ? q.in("listing_id", ids) : q).order("viewed_at", { ascending: false }).order("id").range(a, b);
        }),
        site ? siteViews({ before: sinceDay }, ids) : Promise.resolve(null),
      ]);
      rows.older = before.map((v) => ({ listing_id: v.listing_id, day: dayKeyET(v.viewed_at) })).concat(siteBefore ?? []);
    }
    return summarize(rows, now);
  } catch (e) {
    console.warn(`[exposure] ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
