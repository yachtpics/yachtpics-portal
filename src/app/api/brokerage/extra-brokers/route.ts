import { NextRequest, NextResponse } from "next/server";
import { requireBrokerageAdmin } from "@/lib/requireBrokerageAdmin";
import { stripe } from "@/lib/stripe";
import { EXTRA_BROKER_MAX } from "@/lib/plans";
import { extraBrokerItemOf, extraBrokerItemsUpdate } from "@/lib/brokeragePlanServer";
import { demoGuardFromSession } from "@/lib/demoServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/brokerage/extra-brokers { count } → { ok, extras } | { ok, unchanged }
 *
 * Sets how many extra brokers (Dec 12 2026, $30 a month each, beyond the 4 on
 * Team or the 12 on Office) the caller's brokerage pays for. The extra-broker
 * line is a second item on the brokerage's EXISTING plan subscription:
 * its quantity is updated, the item is deleted at 0, or added when there is
 * none — in ONE subscriptions.update with proration_behavior
 * "create_prorations", so the rest of the period lands on the next invoice.
 * The plan item is never touched. This is the only way the quantity changes:
 * it never moves by itself when a broker joins or leaves, and nobody is
 * locked out for being over (coverage logic is unchanged).
 */
export async function POST(req: NextRequest) {
  const auth = await requireBrokerageAdmin();
  if (auth.error) return auth.error;
  // Read-only demo (layer 3 — src/lib/demo.ts). requireBrokerageAdmin doesn't
  // hand back the user, so this reads it from the session.
  { const demo = await demoGuardFromSession(); if (demo) return demo; }
  const { admin, brokerageId } = auth;

  const body = (await req.json().catch(() => ({}))) as { count?: unknown };
  const count = body?.count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > EXTRA_BROKER_MAX) {
    return NextResponse.json(
      { error: `Choose between 0 and ${EXTRA_BROKER_MAX} extra brokers.` },
      { status: 400 }
    );
  }

  const { data: brokerage } = await admin
    .from("brokerages")
    .select("stripe_subscription_id, subscription_status")
    .eq("id", brokerageId)
    .single();
  const subscriptionId = (brokerage?.stripe_subscription_id as string | null) ?? null;
  const dbStatus = (brokerage?.subscription_status as string | null) ?? null;
  if (!subscriptionId || (dbStatus !== "active" && dbStatus !== "trialing")) {
    return NextResponse.json({ error: "Start a plan first." }, { status: 400 });
  }

  try {
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    if (sub.status !== "active" && sub.status !== "trialing") {
      return NextResponse.json({ error: "Start a plan first." }, { status: 400 });
    }
    if (sub.metadata?.brokerage_id !== brokerageId) {
      return NextResponse.json({ error: "We couldn't find your office plan." }, { status: 400 });
    }

    const from = extraBrokerItemOf(sub)?.quantity ?? 0;
    if (from === count) {
      return NextResponse.json({ ok: true, unchanged: true });
    }

    const items = extraBrokerItemsUpdate(sub, count);
    if (items.length === 0) {
      return NextResponse.json({ ok: true, unchanged: true });
    }

    await stripe.subscriptions.update(subscriptionId, {
      items,
      proration_behavior: "create_prorations",
    });

    console.log(`[brokerage-extra-brokers] ${JSON.stringify({ brokerage: brokerageId, from, to: count })}`);
    return NextResponse.json({ ok: true, extras: count });
  } catch (e) {
    console.error("[brokerage] extra-brokers failed:", e);
    return NextResponse.json(
      { error: "We couldn't change your extra brokers just now. Please try again in a moment." },
      { status: 500 }
    );
  }
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
