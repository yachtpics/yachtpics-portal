import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { r2SignedGetUrl, r2VideoConfigured } from "@/lib/r2";
import { ANGLE_LABEL, loadReelServiceEnrolment, plannedListingIds, type ReelServiceAngle } from "@/lib/reelService";
import { paidReelServiceBrokerIds } from "@/lib/brokerAccess";
import ReelList, { type DeliveredReel } from "./ReelList";
import { REEL_SERVICE_PRICE } from "@/lib/plans";
import { reviewKindOf } from "@/lib/demo";

export const dynamic = "force-dynamic";

/**
 * Your reels — the Reel Service deliveries (Oct 4).
 *
 * A broker sees their own delivered reels; an assistant sees those of every
 * broker they're linked to; an admin sees the latest across everyone. Newest
 * first, each with an inline preview, Download / Share from my phone, and the
 * caption to copy. Playback links are signed here (6 hours); Download and
 * Share ask /api/reel-service/jobs/[id]/url for fresh ones.
 */
export default async function YourReelsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data: me } = await svc.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const role = me?.role ?? "broker";
  // A review account (Meta's or Google's reviewers, src/lib/demo.ts) gets a
  // Publish button on its own sample reel; nobody else does here (brokers wait
  // for PUBLISH_FOR_BROKERS, src/lib/publish/config.ts). Showing it decides nothing: /api/publish* check
  // the verified user again.
  const review = !!reviewKindOf(user) && role === "broker";

  let brokerIds: string[] | null = [user.id];
  if (role === "assistant") {
    const { data: links } = await svc.from("broker_assistants").select("broker_id").eq("assistant_id", user.id);
    brokerIds = ((links ?? []) as { broker_id: string }[]).map((l) => l.broker_id);
  } else if (role === "admin") {
    brokerIds = null;
  }

  let reels: DeliveredReel[] = [];
  if (brokerIds === null || brokerIds.length > 0) {
    let q = svc.from("reel_service_jobs")
      .select("id, broker_id, period, slot, angle, caption, video_path, delivered_at, listings:listing_id(vessel_name, year, make, model), profiles:broker_id(first_name, last_name)")
      .eq("status", "delivered")
      .not("video_path", "is", null)
      .order("delivered_at", { ascending: false })
      .limit(brokerIds === null ? 60 : 200);
    if (brokerIds !== null) q = q.in("broker_id", brokerIds);
    const { data } = await q;
    const rows = (data ?? []) as unknown as {
      id: string; broker_id: string; period: string; slot: number; angle: string; caption: string | null; video_path: string;
      delivered_at: string | null;
      listings: { vessel_name: string | null; year: number | null; make: string | null; model: string | null } | null;
      profiles: { first_name: string | null; last_name: string | null } | null;
    }[];
    const canSign = r2VideoConfigured();
    reels = await Promise.all(rows.map(async (r) => {
      let playUrl: string | null = null;
      if (canSign) { try { playUrl = await r2SignedGetUrl(r.video_path, { expiresIn: 60 * 60 * 6 }); } catch { playUrl = null; } }
      const l = r.listings;
      return {
        id: r.id,
        boat: l?.vessel_name || [l?.year, l?.make, l?.model].filter(Boolean).join(" ") || "Listing",
        angle: ANGLE_LABEL[r.angle as ReelServiceAngle] ?? r.angle,
        caption: r.caption ?? "",
        deliveredAt: r.delivered_at,
        playUrl,
        brokerName: role === "broker" ? null : [r.profiles?.first_name, r.profiles?.last_name].filter(Boolean).join(" ") || null,
      };
    }));
  }

  // The boats in the Reel Service (Oct 23 — enrolment is per boat). A broker
  // with no boats chosen yet still has every active listing planned, so those
  // are listed. Boats are added and cancelled on their listing pages (Oct 24, Stripe).
  let enrolledBoats: string[] = [];
  if (brokerIds !== null && brokerIds.length > 0) {
    try {
      // "Enabled" governs comped boats only (Oct 24): paid boats count for every broker.
      const { data: subs } = await svc.from("reel_service_subscriptions").select("broker_id, enabled").in("broker_id", brokerIds);
      const subList = (subs ?? []) as { broker_id: string; enabled: boolean }[];
      const paidOwners = await paidReelServiceBrokerIds(svc, brokerIds);
      const active = subList.filter((x) => x.enabled).map((x) => x.broker_id)
        .concat(paidOwners).filter((b, i, a) => a.indexOf(b) === i);
      if (active.length) {
        const en = await loadReelServiceEnrolment(svc, active);
        const enabledOf = (b: string) => subList.some((x) => x.broker_id === b && x.enabled);
        const scoped = (b: string) => plannedListingIds(en[b] ?? { legacy: true, listingIds: [] }, enabledOf(b));
        const legacy = active.filter((b) => scoped(b).legacy);
        const ids = active.reduce((acc: string[], b) => acc.concat(scoped(b).listingIds), []);
        const reads = [];
        if (ids.length) reads.push(svc.from("listings").select("vessel_name, year, make, model").in("id", ids).eq("status", "active"));
        if (legacy.length) reads.push(svc.from("listings").select("vessel_name, year, make, model").in("broker_id", legacy).eq("status", "active"));
        const res = await Promise.all(reads);
        enrolledBoats = res.reduce((acc: string[], r) => acc.concat(((r.data ?? []) as { vessel_name: string | null; year: number | null; make: string | null; model: string | null }[])
          .map((l) => l.vessel_name || [l.year, l.make, l.model].filter(Boolean).join(" ") || "Listing")), [])
          .filter((x, i, a) => a.indexOf(x) === i)
          .sort((a, b) => a.localeCompare(b));
      }
    } catch {
      enrolledBoats = [];
    }
  }

  return (
    <div className="px-6 py-8 max-w-4xl mx-auto">
      <h1 className="text-display text-ink-900">Your reels</h1>
      <p className="text-ink-500 mt-1 text-sm max-w-2xl">
        Social reels made for you by YachtPics for the boats enrolled in the Reel Service. Each comes with original YachtPics music, free to post anywhere. Prefer a trending sound? Ask us for a silent version.
        On a phone, <strong>Share from my phone</strong> opens your phone&rsquo;s share menu for Instagram, Facebook or Save Video, and copies the caption for you.
      </p>
      {enrolledBoats.length > 0 && (
        <p className="text-ink-600 mt-3 text-sm max-w-2xl">
          <span className="font-medium text-ink-900">Boats in the Reel Service:</span> {enrolledBoats.join(", ")}.
          {" "}Add a boat (${REEL_SERVICE_PRICE}/mo) or cancel one from the boat&rsquo;s page &mdash; or <a href="/dashboard/reel-service" className="text-accent-700 hover:underline">pick a boat here</a>.
        </p>
      )}
      <ReelList reels={reels} publish={review} />
    </div>
  );
}
