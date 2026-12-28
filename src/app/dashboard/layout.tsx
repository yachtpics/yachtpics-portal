import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import DashboardNav from "./_components/DashboardNav";
import AdminNav from "@/app/admin/_components/AdminNav";
import TrialBanner from "./_components/TrialBanner";
import DemoBanner from "./_components/DemoBanner";
import { isDemoUser, isMetaReviewUser, isWritableDemoUser } from "@/lib/demo";
import { getAccessStatus, hasAccess, trialDaysFor } from "@/lib/subscriptionAccess";
import { getCurrentUser } from "@/lib/getCurrentUser";
import { layoutFor } from "@/lib/layoutV2/server";
import { saveSignupDetails } from "@/lib/signupNoticeServer";
import { officeAdminCoverFor, paidReelServiceBrokerIds, reelServiceGivesAccess } from "@/lib/brokerAccess";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const user = await getCurrentUser();

  if (!user) redirect("/auth/login");

  // Fetch profile + subscription together. The subscription only matters for
  // brokers, but asking for it alongside the profile (and ignoring it for
  // anyone else) saves a whole round trip on every broker page load, versus
  // waiting for the profile to say "broker" before asking.
  const [{ data: profile }, { data: brokerSubscription }] = await Promise.all([
    supabase
      .from("profiles")
      .select("first_name, last_name, role, welcomed_at, is_brokerage_admin, brokerage_id")
      .eq("id", user.id)
      .single(),
    supabase.from("subscriptions").select("status, trial_ends_at, stripe_subscription_id, created_at").eq("broker_id", user.id).single(),
  ]);

  // Gallery clients don't belong in the broker dashboard
  if (profile?.role === "client") redirect("/client");

  // Send welcome email on first login (welcomed_at is null)
  if (profile && !profile.welcomed_at) {
    const serviceClient = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    // A broker who signed up on their own: save the name and brokerage they
    // typed. Awaited here because the welcome call below is fire-and-forget.
    if (profile.role === "broker") {
      const saved = await saveSignupDetails(serviceClient, user.id, user);
      profile.first_name = saved.firstName ?? profile.first_name;
      profile.last_name = saved.lastName ?? profile.last_name;
    }
    // Stamp immediately to prevent double-sending. Only the request that
    // actually sets the stamp sends, so two first page loads at once can't.
    const { data: stamped } = await serviceClient
      .from("profiles")
      .update({ welcomed_at: new Date().toISOString() })
      .eq("id", user.id)
      .is("welcomed_at", null)
      .select("id");
    // Fire welcome email (non-blocking failure — if it fails, we don't crash the app)
    if (stamped && stamped.length > 0) fetch(`${process.env.NEXT_PUBLIC_APP_URL ?? "https://portal.yachtpics.com"}/api/email/welcome`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": process.env.CRON_SECRET ?? "",
      },
      body: JSON.stringify({ userId: user.id }),
    }).catch(() => {});
  }

  const role = profile?.role ?? "broker";

  const subscription = role === "broker" ? brokerSubscription : null;

  // Start the trial on first login: if this broker's trial hasn't been seeded
  // yet (trial_ends_at is null) and they aren't already paying, start it now.
  // Length by cohort (trialDaysFor): 14 days for accounts opened from Oct 24
  // 2026, 30 for accounts opened before.
  let trialEndsAt = subscription?.trial_ends_at ?? null;
  if (
    role === "broker" &&
    subscription &&
    !trialEndsAt &&
    subscription.status !== "active" &&
    !subscription.stripe_subscription_id
  ) {
    const newEnd = new Date(Date.now() + trialDaysFor(subscription) * 24 * 60 * 60 * 1000).toISOString();
    const serviceClient = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    // Only set when still null, so a race can't shorten an already-started trial.
    await serviceClient
      .from("subscriptions")
      .update({ trial_ends_at: newEnd })
      .eq("broker_id", user.id)
      .is("trial_ends_at", null);
    trialEndsAt = newEnd;
  }

  const effectiveSubscription = subscription
    ? { ...subscription, trial_ends_at: trialEndsAt }
    : null;
  let accessStatus = role === "broker" ? getAccessStatus(effectiveSubscription) : "active";

  // A broker whose office (brokerage) carries an active Office plan is unlocked,
  // regardless of their own trial status.
  if (role === "broker" && accessStatus !== "active" && profile?.brokerage_id) {
    const svc = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    const { data: office } = await svc
      .from("brokerages")
      .select("subscription_status")
      .eq("id", profile.brokerage_id)
      .single();
    if (office && (office.subscription_status === "active" || office.subscription_status === "trialing")) {
      accessStatus = "active";
    }
  }

  // Reel Service (Oct 24): a paid boat includes Starter-level Portal access.
  if (role === "broker" && accessStatus !== "active") {
    const svc = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    if (await reelServiceGivesAccess(svc, user.id)) accessStatus = "active";
  }

  // A paying office admin's own plan (Nov 25 2026, OFFICE_ADMIN_PLAN_COVERS_OFFICE;
  // refined to slots — src/lib/officeCoverSlots.ts): no trial badge or banner
  // when one of this broker's boats holds a slot of her plan, or a slot is
  // free for them. A broker on their own running trial keeps its banner.
  // Same order and rule as getEffectiveAccessStatus.
  if (role === "broker" && !hasAccess(accessStatus) && profile?.brokerage_id) {
    const svc = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    if (await officeAdminCoverFor(svc, user.id, profile.brokerage_id)) accessStatus = "active";
  }

  // Reel Service (Oct 4): show "Your Reels" to a broker who is enrolled or has
  // delivered reels, and to an assistant of such a broker. Any error (e.g. the
  // tables not created yet) just hides the item.
  let showReels = false;
  if (role === "broker" || role === "assistant") {
    try {
      const svc = createServiceClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
      );
      let brokerIds: string[] = [user.id];
      if (role === "assistant") {
        const { data: links } = await svc.from("broker_assistants").select("broker_id").eq("assistant_id", user.id);
        brokerIds = ((links ?? []) as { broker_id: string }[]).map((l) => l.broker_id);
      }
      if (brokerIds.length > 0) {
        const [{ count: subs }, { count: delivered }] = await Promise.all([
          svc.from("reel_service_subscriptions").select("broker_id", { count: "exact", head: true }).in("broker_id", brokerIds).eq("enabled", true),
          svc.from("reel_service_jobs").select("id", { count: "exact", head: true }).in("broker_id", brokerIds).eq("status", "delivered"),
        ]);
        showReels = (subs ?? 0) > 0 || (delivered ?? 0) > 0
          || (await paidReelServiceBrokerIds(svc, brokerIds)).length > 0;
      }
    } catch { /* hidden */ }
  }

  // The new My Listings takes the dashboard home's place, so its viewers get
  // the grouped menu. No read at all while it is admin-only.
  const grouped = role !== "admin" && (await layoutFor("myListings", role)).v2;

  const userName =
    profile?.first_name
      ? `${profile.first_name} ${profile.last_name ?? ""}`.trim()
      : user.email ?? "User";

  return (
    <div className="flex min-h-screen bg-ink-50">
      {/* The navigation follows WHO you are, not which folder the page lives in.
          Broker tools like the Reel sit under /dashboard, so an admin opening one
          used to have their admin navigation swapped for the broker's — and since
          signing in is the only thing that routes an admin to /admin, the only way
          back was to sign out and in again. An admin now keeps the admin nav
          everywhere in the portal. */}
      {role === "admin" ? (
        <AdminNav />
      ) : (
        <DashboardNav
          brokerName={userName}
          role={role}
          plan={subscription?.status ?? "trialing"}
          trialEndsAt={trialEndsAt}
          accessStatus={accessStatus}
          isBrokerageAdmin={profile?.is_brokerage_admin ?? false}
          showReels={showReels}
          hideShowcase={isDemoUser(user)}
          grouped={grouped}
        />
      )}
      <main className="flex-1 overflow-auto pb-20 md:pb-0 pt-12 md:pt-0">
        {/* Read-only demo account (app_metadata.demo — src/lib/demo.ts). */}
        {isDemoUser(user) && <DemoBanner filming={isWritableDemoUser(user)} metaReview={isMetaReviewUser(user)} />}
        {role === "broker" && (
          <TrialBanner accessStatus={accessStatus} trialEndsAt={trialEndsAt} />
        )}
        {children}
      </main>
    </div>
  );
}
