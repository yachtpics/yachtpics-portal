import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";
import { isComped, isStripePaid, type BillingSubRow } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SubRowFull = BillingSubRow & { trial_ends_at: string | null };

/** A real Stripe plan that is live or being chased for payment: never touched here. */
function onPaidPlan(sub: SubRowFull | null): boolean {
  if (!sub?.stripe_subscription_id) return false;
  return isStripePaid(sub) || sub.status === "past_due";
}

function reply(sub: SubRowFull | null) {
  return NextResponse.json({
    ok: true,
    comped: isComped(sub),
    status: sub?.status ?? null,
    trialEndsAt: sub?.trial_ends_at ?? null,
  });
}

/**
 * POST /api/admin/brokers/[id]/full-access { on: boolean } — admin "Full access, no charge".
 *
 * on: true  → subscriptions.status 'active' with no Stripe subscription id
 *             (isComped). Creates the row if the broker has none. A stale id
 *             left by a plan that ended is cleared (stripe_customer_id kept).
 *             trial_ends_at is never changed.
 * on: false → only from comped: status back to 'trialing', trial_ends_at kept,
 *             so the broker is wherever their trial stood (running / ended /
 *             starts at next sign-in when it never started).
 * A real paid plan (Stripe id + active/trialing/past_due) is refused both ways.
 * Never sends email, never touches Stripe.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const svc = auth.admin;

  const brokerId = /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : null;
  if (!brokerId) return NextResponse.json({ error: "Missing broker." }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as { on?: unknown };
  if (typeof body.on !== "boolean") return NextResponse.json({ error: "Say whether to turn it on or off." }, { status: 400 });
  const on = body.on;

  const { data: profile } = await svc.from("profiles").select("id, role").eq("id", brokerId).maybeSingle();
  if (!profile) return NextResponse.json({ error: "Broker not found." }, { status: 404 });
  if (profile.role !== "broker") return NextResponse.json({ error: "Only broker accounts have a plan." }, { status: 400 });

  const cols = "status, trial_ends_at, current_period_end, stripe_subscription_id, stripe_price_id";
  const { data: current, error: readErr } = await svc.from("subscriptions").select(cols).eq("broker_id", brokerId).maybeSingle();
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
  const sub = (current as SubRowFull | null) ?? null;

  if (onPaidPlan(sub)) {
    return NextResponse.json({ error: "This broker is on a paid plan. Nothing to change here." }, { status: 409 });
  }

  // Already where it was asked to be → no write.
  if (on === isComped(sub)) return reply(sub);

  console.log(`[full-access] ${JSON.stringify({ broker: brokerId, on, by: auth.userId })}`);
  const now = new Date().toISOString();

  if (on) {
    if (!sub) {
      // Same shape the signup trigger writes (trial not started), but unlocked.
      // trial_ends_at null explicitly: the column's default would otherwise
      // start a 30-day trial today, which turning this off later would expose.
      const { data: inserted, error } = await svc
        .from("subscriptions")
        .insert({ broker_id: brokerId, status: "active", trial_ends_at: null })
        .select(cols)
        .single();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return reply(inserted as SubRowFull);
    }
    const patch: Record<string, unknown> = { status: "active", updated_at: now };
    // A plan that ended can leave its Stripe id behind; while it is there the
    // account reads as Stripe-billed, not complimentary. The customer id stays
    // so a later checkout reuses the same Stripe customer.
    if (sub.stripe_subscription_id) {
      patch.stripe_subscription_id = null;
      patch.stripe_price_id = null;
    }
    const { data: updated, error } = await svc
      .from("subscriptions")
      .update(patch)
      .eq("broker_id", brokerId)
      .select(cols)
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return reply(updated as SubRowFull);
  }

  // Off: only from comped (checked above). Conditions repeat the comped test so
  // a Stripe event landing in between is never overwritten.
  const { data: updated, error } = await svc
    .from("subscriptions")
    .update({ status: "trialing", updated_at: now })
    .eq("broker_id", brokerId)
    .eq("status", "active")
    .is("stripe_subscription_id", null)
    .select(cols)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!updated) {
    const { data: again } = await svc.from("subscriptions").select(cols).eq("broker_id", brokerId).maybeSingle();
    return reply((again as SubRowFull | null) ?? null);
  }
  return reply(updated as SubRowFull);
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
