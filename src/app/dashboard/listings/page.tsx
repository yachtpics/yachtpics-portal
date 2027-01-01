import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import Link from "next/link";
import ListingsBrowser from "./_components/ListingsBrowser";
import { getListingsAccess } from "@/lib/officeCoverSlots";
import { hasAccess } from "@/lib/subscriptionAccess";
import { firstSendUntilMany } from "@/lib/firstSendServer";
import { signDerivatives } from "@/lib/photoDerivatives";
import { getCurrentShows } from "@/lib/boatShows";
import ShowBanner from "./_components/ShowBanner";
import PlanNudgeBanner from "./_components/PlanNudgeBanner";
import { allowanceMessage, listingAllowance, officeCounterLine } from "@/lib/listingAllowance";
import { signResizedPaths } from "@/lib/photoStore";
import { claimedCountsByListing, remainingOf } from "@/lib/reelAllowance";
import { reelPromoActive } from "@/lib/reelPromo";
import { isDemoUser } from "@/lib/demo";
import { LAYOUT_CURRENT } from "@/lib/layoutV2/config";
import { layoutFor } from "@/lib/layoutV2/server";
import { youtubeNoticeLastDay } from "@/lib/publish/release";
import LayoutSwitch from "../_components/LayoutSwitch";
import YouTubeNotice from "../_components/YouTubeNotice";
import { loadMyListings } from "./_components/v2/loadMyListings";
import MyListingsV2 from "./_components/v2/MyListingsV2";
import PreviewStrip from "./_components/v2/PreviewStrip";

export default async function ListingsPage({ searchParams = {} }: { searchParams?: { show?: string; layout?: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  // Your role, the listings themselves, and which of them you're a co-broker
  // on are three independent reads. Fetched together so the page waits once
  // rather than three times.
  //
  // Row-level security decides what this user can see: their own boats, the
  // boats of brokers they assist / manage, plus any listing individually shared
  // into their brokerage. We just read listings and let RLS do the filtering.
  const [{ data: profile }, { data }, { data: coRows }, currentShows] = await Promise.all([
    supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single(),
    supabase
      .from("listings")
      .select("id, vessel_name, vessel_type, year, length_ft, location, status, updated_at, make, model, is_shared, slideshow_slug, slideshow_published, broker_id, profiles:broker_id(first_name, last_name, display_email)")
      .order("updated_at", { ascending: false }),
    supabase
      .from("listing_co_brokers")
      .select("listing_id")
      .eq("broker_id", user.id),
    // Boat shows still to come (FLIBS 2026). [] until the migration is applied.
    getCurrentShows(supabase),
  ]);

  const isAssistant = profile?.role === "assistant";

  type ListingItem = {
    id: string;
    vessel_name: string | null;
    vessel_type: string | null;
    year: number | null;
    length_ft: number | null;
    location: string | null;
    status: string;
    updated_at: string;
    make?: string | null;
    model?: string | null;
    broker_id?: string | null;
    broker_name?: string | null;
    is_shared?: boolean | null;
    slideshow_slug?: string | null;
    slideshow_published?: boolean | null;
  };

  const listings: ListingItem[] = (data ?? []).map((l) => {
    const p = (l.profiles as unknown as { first_name: string | null; last_name: string | null; display_email: string | null } | null);
    const brokerName = p?.first_name
      ? `${p.first_name} ${p.last_name ?? ""}`.trim()
      : p?.display_email ?? null;
    return { ...l, broker_name: brokerName };
  });

  // The new layout (src/lib/layoutV2/config.ts). It loads the rest of what it
  // needs itself; everything below is the previous page.
  const isAdmin = profile?.role === "admin";
  const youtubeLastDay = youtubeNoticeLastDay({ role: profile?.role, demo: isDemoUser(user), userId: user.id });
  const layout = await layoutFor("myListings", profile?.role, searchParams.layout === LAYOUT_CURRENT);
  if (layout.v2) {
    const boats = await loadMyListings({
      supabase, user, role: profile?.role ?? null, listings, currentShows,
      coBrokerIds: (coRows ?? []).map((r) => r.listing_id as string),
    });
    return <MyListingsV2 data={boats} preview={isAdmin} offer={layout.offer} note={layout.note} youtubeLastDay={youtubeLastDay} showParam={searchParams.show} />;
  }

  // Which listings are marked for a current show — read under the user's RLS
  // (listing_show_entries is readable by whoever can read the listing).
  const showChips: Record<string, string[]> = {};
  let markedForFirstShow = 0;
  if (currentShows.length > 0 && listings.length > 0) {
    const { data: entryRows } = await supabase
      .from("listing_show_entries")
      .select("listing_id, show_key")
      .in("show_key", currentShows.map((sh) => sh.key));
    const visible = new Set(listings.map((l) => l.id));
    const shortByKey = new Map(currentShows.map((sh) => [sh.key, sh.short_name] as [string, string]));
    (entryRows ?? []).forEach((r) => {
      const lid = r.listing_id as string;
      if (!visible.has(lid)) return;
      (showChips[lid] = showChips[lid] ?? []).push(shortByKey.get(r.show_key as string) ?? (r.show_key as string));
      if (r.show_key === currentShows[0].key) markedForFirstShow++;
    });
  }
  const bannerShow = currentShows[0] ?? null;

  // Which of these listings is the current user a co-broker on (vs. owner)?
  const coBrokerIds = new Set((coRows ?? []).map((r) => r.listing_id as string));

  // Rows without access get sharing/sending locked (downloads stay free).
  // Per BOAT, as this viewer sees it (src/lib/officeCoverSlots.ts): the
  // owner's plan, an Office plan, Reel Service, or a slot of a paying company
  // admin's plan — for that admin a boat her plan still has room for shows
  // unlocked too. Service client so we can read other brokers' access when an
  // assistant/admin is viewing their listings.
  const service = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const lockedIds = new Set<string>();

  // The access checks and the cover-photo lookup are unrelated, so they run
  // side by side rather than the photos waiting on the billing checks.
  const [, heroRowsRes] = await Promise.all([
    getListingsAccess(service, listings.map((l) => ({ id: l.id, broker_id: l.broker_id })), user.id).then((m) => {
      m.forEach((a, lid) => { if (!hasAccess(a.status)) lockedIds.add(lid); });
    }),
    listings.length > 0
      ? supabase.rpc("listing_hero_photos", { p_listing_ids: listings.map((l) => l.id) })
      : Promise.resolve({ data: [] }),
  ]);
  // Over the plan's listing range? A nudge only (src/lib/listingAllowance.ts):
  // the broker's own plan, or — for an assistant — each broker they work for.
  const nudgeTargets: { brokerId: string; firstName: string | null }[] =
    profile?.role === "broker"
      ? [{ brokerId: user.id, firstName: null }]
      : isAssistant
        ? (((await service.from("broker_assistants").select("broker_id, profiles:broker_id(first_name)").eq("assistant_id", user.id)).data ?? []) as unknown as { broker_id: string; profiles: { first_name: string | null } | null }[])
            .map((r) => ({ brokerId: r.broker_id, firstName: r.profiles?.first_name ?? "your broker" }))
        : [];
  // A paying company admin within her plan's range gets the plain counter
  // line instead ("3 of 5 boats in use on your Starter plan.") — office
  // cover slots, soft mode. Over the range, the nudge below says so.
  const counters: { brokerId: string; text: string }[] = [];
  const nudges = (await Promise.all(nudgeTargets.map(async (t) => {
    try {
      const a = await listingAllowance(service, t.brokerId);
      const counter = officeCounterLine(a, t.firstName);
      if (counter) counters.push({ brokerId: t.brokerId, text: counter });
      const message = allowanceMessage(a, t.firstName);
      return message && a.suggestedPlan ? { ...t, message, suggestedName: a.suggestedPlan.name } : null;
    } catch {
      return null;
    }
  }))).filter((n): n is { brokerId: string; firstName: string | null; message: string; suggestedName: string } => !!n);

  // Share and Send also work on a boat in its first-send window. lockedIds
  // itself stays plan-only: the free-reels count below depends on it.
  const firstSendOpen = await firstSendUntilMany(service, Array.from(lockedIds));
  const lockedListingIds = listings.filter((l) => l.broker_id && lockedIds.has(l.id) && !firstSendOpen.has(l.id)).map((l) => l.id);

  // Free reels waiting (Nov 3): two included reels per boat on active listings
  // whose owner has no plan (a plan is unlimited — nothing to count). Used
  // counts come from the allowance's own rule (src/lib/reelAllowance.ts), for
  // every boat in ONE query. Admins don't get the line; nor does anyone while
  // an open house makes reels free for all.
  let freeReels: { count: number; firstListingId: string } | null = null;
  if (profile?.role !== "admin" && !reelPromoActive()) {
    const freeActive = listings.filter((l) => l.status === "active" && l.broker_id && lockedIds.has(l.id));
    if (freeActive.length > 0) {
      try {
        const used = await claimedCountsByListing(service, freeActive.map((l) => l.id));
        let count = 0;
        let first: string | null = null;
        for (const l of freeActive) {
          const left = remainingOf(used.get(l.id) ?? 0);
          count += left;
          if (left > 0 && !first) first = l.id;
        }
        if (count > 0 && first) freeReels = { count, firstListingId: first };
      } catch {
        freeReels = null; // a nudge only — never break the page
      }
    }
  }

  // Cover photo per row, resolved server-side. One RPC (DISTINCT ON, honoring
  // the chosen hero_photo_id and falling back to the first visible photo) plus
  // signing — instead of 2-3 client round trips per row.
  //
  // These are signed WITH a resize. A cover thumbnail is a few hundred pixels
  // on screen; serving the full-size original meant a broker with 40 listings
  // downloaded the better part of 80 MB to look at a list. Supabase only
  // accepts a transform when signing one url at a time, so the signing is
  // per-photo — but it all happens in parallel, in one wave.
  const heroes: Record<string, { url: string; fit: "fit" | "fill" }> = {};
  const rows = ((heroRowsRes as { data: unknown }).data ?? []) as { listing_id: string; storage_path: string; hero_fit: string | null }[];
  if (rows.length > 0) {
    const paths = Array.from(new Set(rows.map((r) => r.storage_path)));
    const urlByPath = new Map<string, string>();
    // Oct 18: covers with stored derivatives get their 600px copy, all signed
    // in ONE batch call. The RPC returns no photo id, so one small read (under
    // the user's RLS, like the RPC) finds id + derivatives_at by path.
    const { data: heroPhotos } = await supabase
      .from("photos")
      .select("id, storage_path, derivatives_at")
      .in("listing_id", Array.from(new Set(rows.map((r) => r.listing_id))))
      .in("storage_path", paths);
    const { urls: derivedUrls } = await signDerivatives(supabase, (heroPhotos ?? []) as { id: string; storage_path: string; derivatives_at: string | null }[], 600, 3600);
    (heroPhotos ?? []).forEach((p) => {
      const u = derivedUrls[p.id as string];
      if (u) urlByPath.set(p.storage_path as string, u);
    });
    // Covers not backfilled yet: the per-photo transform, as before.
    // (Supabase resize; an original on R2 uses its stored copy — photoStore.)
    const resized = await signResizedPaths(supabase, paths.filter((path) => !urlByPath.has(path)), 3600, {
      width: 600, height: 600, resize: "contain", quality: 72,
    });
    resized.forEach((u, path) => urlByPath.set(path, u));
    for (const r of rows) {
      const url = urlByPath.get(r.storage_path);
      if (url) heroes[r.listing_id] = { url, fit: r.hero_fit === "fill" ? "fill" : "fit" };
    }
  }

  return (
    <div className="px-6 py-8 max-w-5xl mx-auto">
      {isAdmin && <PreviewStrip current />}
      <div className="mb-8 pb-6 border-b border-hairline flex items-center justify-between gap-4">
        <div>
          <h1 className="text-display text-ink-900">
            {isAssistant ? "Listings" : "My Listings"}
          </h1>
          <p className="text-ink-500 mt-1 text-sm">
            {isAssistant
              ? "Listings across all brokers you assist."
              : "View your photos, toggle visibility, and reorder your gallery."}
          </p>
        </div>
        <Link
          href="/dashboard/listings/new"
          className="shrink-0 bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-4 py-2.5 rounded-ctl transition-colors duration-fast ease-quiet whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2"
        >
          + New Listing
        </Link>
      </div>

      <YouTubeNotice lastDay={youtubeLastDay} className="mb-8" />

      {freeReels && (
        <p className="-mt-3 mb-5 text-sm text-ink-500">
          You have {freeReels.count} free reel{freeReels.count === 1 ? "" : "s"} waiting — two are included with every boat.{" "}
          <Link href={`/dashboard/listings/${freeReels.firstListingId}/reel`} className="font-medium text-accent-700 hover:text-accent-600 transition-colors duration-fast whitespace-nowrap">
            Make one &rarr;
          </Link>
        </p>
      )}

      {counters.map((c) => (
        <p key={`counter-${c.brokerId}`} className="mb-4 text-sm text-ink-500">{c.text}</p>
      ))}

      {nudges.map((n) => (
        <PlanNudgeBanner key={n.brokerId} brokerId={n.brokerId} message={n.message} suggestedName={n.suggestedName} assistantFor={n.firstName} />
      ))}

      {bannerShow && (
        <ShowBanner
          showKey={bannerShow.key}
          showShort={bannerShow.short_name}
          marked={markedForFirstShow}
          highlight={searchParams.show === bannerShow.key}
        />
      )}

      {listings.length === 0 ? (
        <div className="bg-white border border-hairline rounded-card shadow-elev-1 py-16 text-center">
          <p className="text-ink-500 text-sm">No listings yet.</p>
          <p className="text-ink-500 text-sm mt-1">
            {isAssistant
              ? "Listings will appear here once a broker you assist has active listings."
              : "Click '+ New Listing' to upload your own photos, or listings will appear here after a YachtPics shoot."}
          </p>
        </div>
      ) : (
        <>
          {/* Spotlight the newest boat (list is sorted newest-first) so a broker
              lands and can open their latest shoot in one click, without hunting.
              It still appears in the list below — this is just a fast path. */}
          {(() => {
            const top = listings[0];
            const hero = heroes[top.id];
            const specs = [top.year, top.make, top.model, top.length_ft ? `${top.length_ft}′` : null, top.location]
              .filter(Boolean)
              .join(" · ");
            return (
              <Link
                href={`/dashboard/listings/${top.id}`}
                className="group flex items-stretch mb-6 overflow-hidden rounded-card border border-hairline bg-white shadow-elev-1 hover:shadow-elev-2 hover:border-accent-500 transition-all duration-base ease-quiet"
              >
                <div className="relative w-40 sm:w-56 shrink-0 min-h-[8rem] bg-ink-100">
                  {hero?.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={hero.url}
                      alt={top.vessel_name ?? "Latest shoot"}
                      className={`absolute inset-0 h-full w-full ${hero.fit === "fill" ? "object-cover" : "object-contain"}`}
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-ink-300 text-xs">No photo yet</div>
                  )}
                </div>
                <div className="flex-1 min-w-0 p-5 sm:p-6 flex flex-col justify-center">
                  <p className="label-caps text-accent-700 mb-1.5">Latest shoot</p>
                  <h2 className="text-h2 text-ink-900 truncate">{top.vessel_name ?? "Untitled vessel"}</h2>
                  {specs && <p className="text-ink-500 text-sm mt-0.5 truncate">{specs}</p>}
                  <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent-700 group-hover:text-accent-600 transition-colors duration-fast">
                    View &amp; download photos <span aria-hidden>&rarr;</span>
                  </span>
                </div>
              </Link>
            );
          })()}
          <ListingsBrowser
            listings={listings}
            currentUserId={user.id}
            coBrokerIds={Array.from(coBrokerIds)}
            lockedListingIds={lockedListingIds}
            heroes={heroes}
            showChips={showChips}
          />
        </>
      )}
      <LayoutSwitch offer={layout.offer} />
    </div>
  );
}
