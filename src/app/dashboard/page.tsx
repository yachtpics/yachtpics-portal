import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import Link from "next/link";
import { PLAN_BENEFITS_SENTENCE, PLAN_FROM_LINE, PLAN_ONE_LINER, PLAN_PUTS_TO_WORK } from "@/lib/planValue";
import HelpTip from "@/components/HelpTip";
import EnableNotifications from "@/components/EnableNotifications";
import FeaturedStrip, { type FeaturedBoat } from "@/components/FeaturedStrip";
import { Badge, Card } from "@/components/ui";
import type { BadgeTone } from "@/components/ui";
import { planLabel } from "@/lib/subscriptionAccess";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { getEffectiveAccessStatus } from "@/lib/brokerAccess";
import { signResizedPaths } from "@/lib/photoStore";
import { isDemoUser } from "@/lib/demo";
import { MY_LISTINGS_V2_FOR_BROKERS } from "@/lib/layoutV2/config";

function statusTone(status: string): BadgeTone {
  if (status === "active") return "success";
  if (status === "sold") return "info";
  return "neutral";
}

type NewsCardRow = {
  id: string;
  url: string;
  title: string | null;
  source: string | null;
};

/**
 * Three headlines from the trade press, featured first. Renders nothing at all
 * when there's nothing to show — an empty card is worse than no card.
 */
function LatestInYachting({ items }: { items: NewsCardRow[] }) {
  if (items.length === 0) return null;
  return (
    <Card className="mb-8">
      <div className="flex items-center justify-between px-6 py-4 border-b border-hairline">
        <p className="label-caps">Latest in yachting</p>
        <Link href="/dashboard/news" className="text-accent-700 hover:text-accent-600 text-sm font-medium transition-colors duration-fast">
          View all &rarr;
        </Link>
      </div>
      <ul className="divide-y divide-hairline">
        {items.map((n) => (
          <li key={n.id}>
            <a
              href={n.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group block px-6 py-3.5 hover:bg-ink-50 transition-colors duration-fast"
            >
              <p className="text-sm text-ink-900 group-hover:text-accent-700 transition-colors duration-fast">{n.title}</p>
              {n.source && <p className="text-xs text-ink-400 mt-0.5">{n.source}</p>}
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect("/auth/login");
  const demo = isDemoUser(user);

  // Who you are and the Recently Photographed strip don't depend on each
  // other, so they're fetched together rather than one waiting on the other.
  const [{ data: profile }, { data: scData }, { data: newsData }] = await Promise.all([
    supabase
      .from("profiles")
      .select("first_name, last_name, role, welcomed_at")
      .eq("id", user.id)
      .single(),
    // Recently Photographed rotating strip (shared by broker + assistant views).
    // Not for the read-only demo: those are other brokers' boats (M1).
    demo ? Promise.resolve({ data: [] as unknown[] }) : supabase.rpc("showcase_listings"),
    // Latest in yachting — three headlines, asked for on the same trip as the rest.
    supabase
      .from("industry_news")
      .select("id, url, title, source, featured, published_at")
      .eq("hidden", false)
      .order("featured", { ascending: false })
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(3),
  ]);

  // Once the new My Listings is on for brokers, it takes the place of this page.
  if (MY_LISTINGS_V2_FOR_BROKERS && (profile?.role === "broker" || profile?.role === "assistant")) redirect("/dashboard/listings");

  const isAssistant = profile?.role === "assistant";
  const firstName = profile?.first_name ?? "there";
  // First visit: the layout stamps welcomed_at on first login (possibly while
  // this page is rendering), so "not yet stamped" or "stamped minutes ago"
  // both mean this is the person's first look at the portal.
  const welcomedAt = (profile as { welcomed_at?: string | null } | null)?.welcomed_at ?? null;
  const isFirstVisit = !welcomedAt || Date.now() - new Date(welcomedAt).getTime() < 30 * 60 * 1000;
  const greeting = isFirstVisit ? `Welcome, ${firstName}` : `Welcome back, ${firstName}`;
  // Null when the news table isn't there yet; the card simply doesn't render.
  const latestNews = ((newsData ?? []) as NewsCardRow[]).filter((n) => !!n.title);

  type ScRow = { listing_id: string; vessel_name: string | null; year: number | null; make: string | null; model: string | null; location: string | null; broker_name: string | null; hero_storage_path: string | null };
  const scRows = ((scData ?? []) as ScRow[]).slice(0, 12);
  // Signing the strip's photos runs in the same Promise.all as the
  // role-specific reads below, so those reads happen while the photos are being
  // signed instead of waiting for the signing to finish first.
  const loadFeatured = async (): Promise<FeaturedBoat[]> => {
    if (scRows.length === 0) return [];
    const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const paths = Array.from(new Set(scRows.map((r) => r.hero_storage_path).filter(Boolean))) as string[];
    const urls = new Map<string, string>();
    // Signed WITH a resize. This strip shows up to 12 boats on every dashboard
    // load; at full size that was tens of megabytes fetched to fill a row of
    // small cards. Supabase only accepts a transform when signing one url at a
    // time, so these are signed individually — but all at once.
    if (paths.length > 0) {
      // (Supabase resize; an original on R2 uses its stored copy — photoStore.)
      const resized = await signResizedPaths(svc, paths, 3600, { width: 800, height: 800, resize: "contain", quality: 72 });
      resized.forEach((u, path) => urls.set(path, u));
    }
    return scRows.map((r) => ({
      id: r.listing_id,
      vesselName: r.vessel_name ?? "Untitled Vessel",
      subtitle: [r.year, r.make, r.model].filter(Boolean).join(" "),
      location: r.location ?? "",
      heroUrl: r.hero_storage_path ? (urls.get(r.hero_storage_path) ?? null) : null,
      brokerName: r.broker_name,
    }));
  };

  // ── Assistant dashboard ──────────────────────────────────────────────────
  if (isAssistant) {
    const loadAssistantData = async () => {
      const { data: links } = await supabase
        .from("broker_assistants")
        .select("broker_id, profiles:broker_id(first_name, last_name, display_email)")
        .eq("assistant_id", user.id);

      const brokers = (links ?? []).map((l) => {
        const p = (l.profiles as unknown as { first_name: string | null; last_name: string | null; display_email: string | null } | null);
        return {
          id: l.broker_id as string,
          name: p?.first_name ? `${p.first_name} ${p.last_name ?? ""}`.trim() : p?.display_email ?? "Broker",
        };
      });

      // Fetch recent listings across all linked brokers
      const brokerIds = brokers.map((b) => b.id);
      if (brokerIds.length === 0) return { brokers, recentListings: [], activeListings: 0 };
      // The active count is its own query: the list below stops at 5 rows.
      const [{ data: recentListings }, { count: activeListings }] = await Promise.all([
        supabase
          .from("listings")
          .select("id, vessel_name, location, status, broker_id")
          .in("broker_id", brokerIds)
          .order("updated_at", { ascending: false })
          .limit(5),
        supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .in("broker_id", brokerIds)
          .eq("status", "active"),
      ]);
      return { brokers, recentListings, activeListings: activeListings ?? 0 };
    };

    const [featured, { brokers, recentListings, activeListings }] = await Promise.all([
      loadFeatured(),
      loadAssistantData(),
    ]);

    const brokerMap = Object.fromEntries(brokers.map((b) => [b.id, b.name]));

    return (
      <div className="px-4 sm:px-6 py-8 max-w-5xl mx-auto">
        <div className="mb-8 pb-6 border-b border-hairline">
          <h1 className="text-display text-ink-900">{greeting}</h1>
          <p className="text-ink-500 mt-1.5 text-sm">
            You&apos;re assisting {brokers.length} broker{brokers.length !== 1 ? "s" : ""}.
          </p>
        </div>

        <FeaturedStrip boats={featured} />

        <Card className="mb-8 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
          <div className="px-6 py-5">
            <p className="label-caps mb-2">Brokers</p>
            <p className="text-3xl font-light tabular-nums text-ink-900">{brokers.length}</p>
          </div>
          <div className="px-6 py-5">
            <p className="label-caps mb-2">Active Listings</p>
            <p className="text-3xl font-light tabular-nums text-ink-900">
              {activeListings}
            </p>
          </div>
        </Card>

        <Link
          href="/dashboard/listings"
          className="group block bg-white border border-hairline rounded-card shadow-elev-1 p-6 mb-8 transition-all duration-base ease-quiet hover:shadow-elev-2 hover:border-hairline-strong"
        >
          <h3 className="text-h2 text-ink-900 mb-1">Listings</h3>
          <p className="text-ink-500 text-sm">View and manage listings across all your brokers.</p>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent-700 transition-colors duration-fast group-hover:text-accent-600">
            View listings <span aria-hidden>&rarr;</span>
          </span>
        </Link>

        <LatestInYachting items={latestNews} />

        <Card>
          <div className="px-6 py-4 border-b border-hairline">
            <p className="label-caps">Recent Listings</p>
          </div>
          {recentListings && recentListings.length > 0 ? (
            <ul className="divide-y divide-hairline">
              {recentListings.map((listing) => (
                <li key={listing.id}>
                  <Link href={`/dashboard/listings/${listing.id}`} className="px-6 py-4 flex items-center justify-between gap-3 hover:bg-ink-50 transition-colors duration-fast block">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink-900 truncate">{listing.vessel_name ?? "Untitled vessel"}</p>
                      <p className="text-xs text-accent-700 mt-0.5">{brokerMap[listing.broker_id] ?? "—"}</p>
                      <p className="text-xs text-ink-400 mt-0.5">{listing.location ?? ""}</p>
                    </div>
                    <Badge tone={statusTone(listing.status)}>{listing.status}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-center py-12 text-ink-400 text-sm">
              No listings yet across your brokers.
            </div>
          )}
        </Card>
      </div>
    );
  }

  // ── Broker dashboard ─────────────────────────────────────────────────────
  // Independent reads — issued together, not queued behind one another,
  // and alongside the strip's photo signing.
  const service = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const [
    featured,
    { data: listings },
    { count: activeCount },
    { data: subscription },
    { data: brokerDetails },
    effectiveAccess,
  ] = await Promise.all([
    loadFeatured(),
    supabase
      .from("listings")
      .select("id, vessel_name, location, status, updated_at")
      .eq("broker_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(5),
    // Its own query: the list above stops at 5 rows.
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("broker_id", user.id)
      .eq("status", "active"),
    supabase
      .from("subscriptions")
      .select("status, trial_ends_at, stripe_subscription_id, stripe_price_id")
      .eq("broker_id", user.id)
      .single(),
    supabase
      .from("broker_details")
      .select("brokerage_name, logo_url")
      .eq("id", user.id)
      .single(),
    // Same rule the layout uses to unlock the portal: own paid plan OR an
    // active Office plan on the broker's brokerage. Covered brokers shouldn't
    // be asked to choose a plan or told their trial is ending.
    getEffectiveAccessStatus(service, user.id),
  ]);
  const planCovered = effectiveAccess.status === "active";

  const activeListings = activeCount ?? 0;

  const trialDaysLeft = subscription?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(subscription.trial_ends_at).getTime() - Date.now()) / 86400000))
    : null;

  const isNewAccount = (!listings || listings.length === 0) && !brokerDetails?.logo_url;

  return (
    <div className="px-4 sm:px-6 py-8 max-w-5xl mx-auto">
      <div className="mb-8 pb-6 border-b border-hairline">
        <h1 className="text-display text-ink-900">{greeting}</h1>
        <p className="text-ink-500 mt-1.5 text-sm">Manage your listings and create buyer presentations.</p>
      </div>

      <FeaturedStrip boats={featured} />

      {isNewAccount && (() => {
        const steps = planCovered ? 2 : 3;
        return (
        <div className="bg-ink-950 rounded-card px-6 py-6 mb-6 shadow-elev-2">
          <p className="text-white font-semibold text-sm">Get set up in {steps} steps</p>
          <p className="text-ink-400 text-xs mt-1">Complete these before your first shoot delivery.</p>
          <div className="rule-inverse my-4" />
          <div className={`grid grid-cols-1 ${steps === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-3`}>
            <Link href="/dashboard/profile" className="bg-white/[0.03] hover:bg-white/[0.07] border border-hairline-inverse-soft rounded-ctl px-4 py-3 transition-colors duration-base ease-quiet block">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-bold text-accent-300 border border-accent-300/40 w-5 h-5 rounded-full flex items-center justify-center shrink-0">1</span>
                <p className="text-white text-xs font-semibold">Complete your profile</p>
              </div>
              <p className="text-ink-400 text-xs leading-relaxed mb-2">Add your contact info and brokerage details.</p>
              <span className="text-accent-300 text-xs font-medium">Go to Profile</span>
            </Link>
            <Link href="/dashboard/profile" className="bg-white/[0.03] hover:bg-white/[0.07] border border-hairline-inverse-soft rounded-ctl px-4 py-3 transition-colors duration-base ease-quiet block">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-bold text-accent-300 border border-accent-300/40 w-5 h-5 rounded-full flex items-center justify-center shrink-0">2</span>
                <p className="text-white text-xs font-semibold">Upload your logo</p>
              </div>
              <p className="text-ink-400 text-xs leading-relaxed mb-2">It appears in every client slideshow footer.</p>
              <span className="text-accent-300 text-xs font-medium">Upload Logo</span>
            </Link>
            {!planCovered && (
            <Link href="/dashboard/billing" className="bg-white/[0.03] hover:bg-white/[0.07] border border-hairline-inverse-soft rounded-ctl px-4 py-3 transition-colors duration-base ease-quiet block">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-bold text-accent-300 border border-accent-300/40 w-5 h-5 rounded-full flex items-center justify-center shrink-0">3</span>
                <p className="text-white text-xs font-semibold">Choose a plan</p>
              </div>
              <p className="text-ink-400 text-xs leading-relaxed mb-2">{PLAN_PUTS_TO_WORK} {PLAN_FROM_LINE}</p>
              <span className="text-accent-300 text-xs font-medium">See plans</span>
            </Link>
            )}
          </div>
        </div>
        );
      })()}

      {/* Only during an active trial (6+ days). The expiring/ended states are
          owned by the top TrialBanner, so this no longer duplicates it.
          Trial onboarding (Oct 24) leads with the Seller Report on the
          broker's first listing (most recently updated). */}
      {!planCovered && subscription?.status === "trialing" && trialDaysLeft !== null && trialDaysLeft > 5 && (
        <div className="bg-accent-50 border border-accent-200 rounded-card px-5 py-4 mb-6 flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0 flex-1">
            <p className="text-accent-800 font-medium text-sm">
              Start with your first listing: publish the slideshow, send it to one buyer, and read its Seller Report tomorrow.
            </p>
            <p className="text-ink-500 text-xs mt-1">
              {listings && listings.length > 0 ? (
                <>
                  <Link href={`/dashboard/listings/${listings[0].id}`} className="font-medium text-accent-700 hover:text-accent-600">
                    Open {listings[0].vessel_name ?? "your listing"}
                  </Link>
                  {" · "}
                  <Link href={`/report/listing/${listings[0].id}`} className="font-medium text-accent-700 hover:text-accent-600">
                    Seller Report
                  </Link>
                  {" · "}
                </>
              ) : (
                <>
                  <Link href="/dashboard/listings" className="font-medium text-accent-700 hover:text-accent-600">My Listings</Link>
                  {" · "}
                </>
              )}
              Your free trial ends in {trialDaysLeft} days.
            </p>
          </div>
          <Link href="/dashboard/billing" className="bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-4 py-2 rounded-ctl transition-colors duration-fast ease-quiet whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2">
            See plans
          </Link>
        </div>
      )}

      {/* Nudge brokers to enable buyer-view + photo-ready push alerts (hides once on) */}
      <div className="mb-6">
        <EnableNotifications onlyWhenOff />
      </div>

      <Card className="mb-8 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
        <div className="px-6 py-5">
          <div className="flex items-center gap-1.5 mb-2">
            <p className="label-caps">Active Listings</p>
            <HelpTip text="Listings marked Active are live and shareable with clients." position="below" />
          </div>
          <p className="text-3xl font-light tabular-nums text-ink-900">{activeListings}</p>
        </div>
        <div className="px-6 py-5">
          <div className="flex items-center gap-1.5 mb-2">
            <p className="label-caps">Plan</p>
            <HelpTip text={`Your current plan. ${PLAN_ONE_LINER}`} detail={`Every plan includes ${PLAN_BENEFITS_SENTENCE}. Change or manage it under Billing.`} position="below" />
          </div>
          <p className="text-3xl font-light text-ink-900 capitalize">
            {effectiveAccess.officeCovered
              ? "Your brokerage’s plan"
              : effectiveAccess.officeAdminCover
                ? `${effectiveAccess.officeAdminCover.adminName}’s plan`
                : planLabel(subscription ?? null)}
          </p>
        </div>
      </Card>

      <div className="mb-8">
        <Link
          href="/dashboard/listings"
          className="group block bg-white border border-hairline rounded-card shadow-elev-1 p-6 transition-all duration-base ease-quiet hover:shadow-elev-2 hover:border-hairline-strong"
        >
          <h3 className="text-h2 text-ink-900 mb-1">My Listings</h3>
          <p className="text-ink-500 text-sm">View photos, toggle visibility, and reorder your listing gallery.</p>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent-700 transition-colors duration-fast group-hover:text-accent-600">
            View listings <span aria-hidden>&rarr;</span>
          </span>
        </Link>
      </div>

      <LatestInYachting items={latestNews} />

      <Card>
        <div className="flex items-center justify-between px-6 py-4 border-b border-hairline">
          <p className="label-caps">Recent Listings</p>
          <Link href="/dashboard/listings" className="text-accent-700 hover:text-accent-600 text-sm font-medium transition-colors duration-fast">
            View all &rarr;
          </Link>
        </div>
        {listings && listings.length > 0 ? (
          <ul className="divide-y divide-hairline">
            {listings.map((listing) => (
              <li key={listing.id}>
                <Link href={`/dashboard/listings/${listing.id}`} className="px-6 py-4 flex items-center justify-between gap-3 hover:bg-ink-50 transition-colors duration-fast block">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink-900 truncate">{listing.vessel_name ?? "Untitled vessel"}</p>
                    <p className="text-xs text-ink-400 mt-0.5">{listing.location ?? "Location TBD"}</p>
                  </div>
                  <Badge tone={statusTone(listing.status)}>{listing.status}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-center py-12 text-ink-400">
            <p className="text-sm">No listings yet.</p>
            <p className="text-sm mt-1">Upload your own photos or they&apos;ll appear here after a YachtPics shoot.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
