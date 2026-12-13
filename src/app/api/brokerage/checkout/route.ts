import { NextRequest, NextResponse } from "next/server";
import { requireBrokerageAdmin } from "@/lib/requireBrokerageAdmin";
import { stripe } from "@/lib/stripe";
import { BROKERAGE_TRIAL_DAYS, EXTRA_BROKER_MAX, EXTRA_BROKER_PRICE_ID, OFFICE_PLAN, brokeragePlanById, extraBrokersNeeded } from "@/lib/plans";

export const runtime = "nodejs";

// Start (or resume) the Team or Office plan subscription for the caller's
// brokerage. Body { plan?: "team" | "office" }; Office when absent or
// unreadable, so an older open page keeps working.
//
// Extra brokers (Dec 12 2026): either plan can be started whatever the
// broker count. When the office already has more brokers than the plan
// covers, the extra-broker line ($30 a month each) is added to the Checkout
// with quantity = extraBrokersNeeded, so the first bill is right. No free
// trial on brokerage plans: both lines bill from the first day.
export async function POST(req: NextRequest) {
  const auth = await requireBrokerageAdmin();
  if (auth.error) return auth.error;
  const { admin, userId, brokerageId } = auth;

  const body = (await req.json().catch(() => ({}))) as { plan?: unknown };
  const plan = brokeragePlanById(typeof body?.plan === "string" ? body.plan : null) ?? OFFICE_PLAN;

  // Same count as the Billing page: brokers (not assistants) in this brokerage.
  const { count } = await admin
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("brokerage_id", brokerageId)
    .eq("role", "broker");
  const extras = Math.min(extraBrokersNeeded(plan, count ?? 0), EXTRA_BROKER_MAX);

  const { data: brokerage } = await admin
    .from("brokerages")
    .select("name, stripe_customer_id, trial_used")
    .eq("id", brokerageId)
    .single();

  const { data: me } = await admin.from("profiles").select("display_email").eq("id", userId).single();

  // Find or create the Stripe customer for this brokerage.
  let customerId = brokerage?.stripe_customer_id ?? null;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: me?.display_email ?? undefined,
      name: brokerage?.name ?? "Brokerage",
      metadata: { brokerage_id: brokerageId },
    });
    customerId = customer.id;
    await admin.from("brokerages").update({ stripe_customer_id: customerId }).eq("id", brokerageId);
  }

  const origin = req.headers.get("origin") ?? "https://portal.yachtpics.com";
  // Brokerage plans have no free trial (BROKERAGE_TRIAL_DAYS is 0, Dec 12
  // 2026): billing starts with the plan. Stripe rejects 0, so send nothing.
  const trialDays = !brokerage?.trial_used && BROKERAGE_TRIAL_DAYS > 0 ? BROKERAGE_TRIAL_DAYS : undefined;

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: "subscription",
    payment_method_types: ["card"],
    line_items: extras > 0
      ? [{ price: plan.priceId, quantity: 1 }, { price: EXTRA_BROKER_PRICE_ID, quantity: extras }]
      : [{ price: plan.priceId, quantity: 1 }],
    success_url: `${origin}/dashboard/brokerage/billing?success=1`,
    cancel_url: `${origin}/dashboard/brokerage/billing?cancelled=1`,
    subscription_data: {
      trial_period_days: trialDays,
      metadata: { brokerage_id: brokerageId, plan: plan.id },
    },
    metadata: { brokerage_id: brokerageId },
  });

  return NextResponse.json({ url: session.url });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
