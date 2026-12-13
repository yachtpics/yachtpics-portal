import { NextRequest, NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { createClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import {
  REEL_SERVICE_KIND,
  handleReelServiceCheckoutCompleted,
  handleReelServiceDeleted,
  handleReelServicePaymentFailed,
  handleReelServiceSubscriptionChanged,
  isReelServiceSubscription,
} from "@/lib/reelServiceStripe";
import { planItemOf, syncWebsiteFromPlanSubscription, websiteItemOf } from "@/lib/websiteAddon";
import { BILLING_INVOICE_KIND, handleBillingCheckoutEvent } from "@/lib/books/onlinePayments";
import { brokeragePlanForPriceId, isExtraBrokerPriceId } from "@/lib/plans";

export const runtime = "nodejs";
// A paid Reel Service checkout plans the boat's month right here.
export const maxDuration = 60;

/**
 * Stripe's subscription status → the four values subscriptions.status accepts.
 * null = don't write (the plan never started).
 */
function portalPlanStatus(stripeStatus: string): "active" | "trialing" | "past_due" | "cancelled" | null {
  switch (stripeStatus) {
    case "active": return "active";
    case "trialing": return "trialing";
    case "past_due": return "past_due";
    // Stripe stopped retrying the card; the subscription still exists and is owed.
    case "unpaid": return "past_due";
    case "canceled": return "cancelled";
    case "paused": return "cancelled";
    // incomplete / incomplete_expired: first payment never completed.
    default: return null;
  }
}

export async function POST(req: NextRequest) {
  const body = await req.text();
  const sig = req.headers.get("stripe-signature");

  if (!sig) return NextResponse.json({ error: "No signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  // Use service role to bypass RLS
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  // Since Oct 26 a plan subscription can carry a second item (the $50
  // website line), so per-item fields are read from the PLAN item
  // (planItemOf), never items[0] blindly. All items share one period anyway.
  function periodEndIso(subscription: Stripe.Subscription): string | null {
    const raw = (subscription as any).current_period_end
      ?? (planItemOf(subscription) as any)?.current_period_end
      ?? null;
    return raw ? new Date(raw * 1000).toISOString() : null;
  }

  async function upsertSubscription(subscription: Stripe.Subscription) {
    // Never let a Reel Service boat's subscription stand in for a Portal plan.
    if (isReelServiceSubscription(subscription)) return;
    // Office (brokerage) subscription? Route it to the brokerages table instead.
    const brokerageId = subscription.metadata?.brokerage_id;
    if (brokerageId) {
      await supabase.from("brokerages").update({
        stripe_subscription_id: subscription.id,
        subscription_status: subscription.status,
        current_period_end: periodEndIso(subscription),
        trial_used: true,
      }).eq("id", brokerageId);
      return;
    }

    let userId = subscription.metadata?.supabase_user_id;

    // Fallback: look up broker by stripe_customer_id if metadata is missing
    if (!userId && subscription.customer) {
      const { data } = await supabase
        .from("subscriptions")
        .select("broker_id")
        .eq("stripe_customer_id", subscription.customer as string)
        .single();
      userId = data?.broker_id;
    }

    if (!userId) return;

    // The PLAN item's price — not items[0]: with the website line the
    // subscription has two items, and the plan must still read as its plan.
    const priceId = planItemOf(subscription)?.price.id ?? null;
    // subscriptions.status only accepts trialing / active / cancelled / past_due
    // (subscriptions_status_check). Stripe's own words differ ("canceled" with
    // one L, "unpaid", "incomplete"...), and until Dec 10 2026 they were written
    // raw: the database refused the row and nothing noticed, so a canceled
    // plan kept reading as paid.
    const status = portalPlanStatus(subscription.status);
    // A checkout whose first payment hasn't gone through isn't a plan yet:
    // leave the broker's row (and any trial on it) exactly as it is.
    if (!status) return;
    // current_period_end moved to items in newer Stripe API versions — handle both
    const periodEnd = periodEndIso(subscription);

    const { error: subErr } = await supabase.from("subscriptions")
      .update({
        stripe_subscription_id: subscription.id,
        stripe_price_id: priceId,
        status,
        current_period_end: periodEnd,
      })
      .eq("broker_id", userId);
    if (subErr) console.error(`[stripe] saving plan status "${status}" for ${userId} failed: ${subErr.message}`);

    // Website line (Oct 26): record on broker_sites whether this plan
    // subscription carries the $50 website item, and mirror its status.
    try { await syncWebsiteFromPlanSubscription(supabase, subscription, userId); } catch (e) {
      console.warn(`[website] sync after plan event failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Tell Charlie the moment money moves. He found out about his newest
   * subscriber days late, from a dashboard he happened to open — the win
   * should arrive as an email the minute the checkout clears, and a
   * cancellation deserves the same immediacy for the opposite reason.
   * Best-effort: a notification hiccup must never fail the webhook, or
   * Stripe would retry and double-process the event.
   */
  async function notifyCharlie(subscription: Stripe.Subscription, kind: "new" | "canceled") {
    try {
      if (!process.env.RESEND_API_KEY) return;

      // Who is this? A brokerage office plan, or an individual broker.
      let who = "A broker";
      let detail = "";
      const brokerageId = subscription.metadata?.brokerage_id;
      if (brokerageId) {
        const { data: b } = await supabase.from("brokerages").select("name").eq("id", brokerageId).maybeSingle();
        // Name the plan (Team / Office) from the items already in hand — no extra Stripe call.
        const items = subscription.items?.data ?? [];
        let planLabel = "office plan";
        for (let i = 0; i < items.length; i++) {
          const bp = brokeragePlanForPriceId(items[i].price?.id);
          if (bp) { planLabel = `${bp.name} plan`; break; }
        }
        who = b?.name ? `${b.name} (${planLabel})` : `A brokerage (${planLabel})`;
      } else {
        let userId = subscription.metadata?.supabase_user_id;
        if (!userId && subscription.customer) {
          const { data } = await supabase
            .from("subscriptions").select("broker_id")
            .eq("stripe_customer_id", subscription.customer as string).single();
          userId = data?.broker_id;
        }
        if (userId) {
          const { data: p } = await supabase
            .from("profiles").select("first_name, last_name, display_email").eq("id", userId).maybeSingle();
          const name = [p?.first_name, p?.last_name].filter(Boolean).join(" ");
          who = name || p?.display_email || "A broker";
          if (p?.display_email && name) detail = p.display_email;
        }
      }

      // Total across items (plan + website line, or plan + extra brokers on
      // an office plan), named after the plan item. The website note looks for
      // the website item itself: a second item is not always the website.
      const price = planItemOf(subscription)?.price;
      const allItems = subscription.items?.data ?? [];
      const cents = allItems.reduce((sum, i) => sum + (i.price?.unit_amount ?? 0) * (i.quantity ?? 1), 0);
      const withWebsite = !!websiteItemOf(subscription);
      let extraBrokers = 0;
      for (let i = 0; i < allItems.length; i++) {
        if (isExtraBrokerPriceId(allItems[i].price?.id)) extraBrokers += allItems[i].quantity ?? 0;
      }
      const amount = cents
        ? `$${(cents / 100).toFixed(0)}/${price?.recurring?.interval ?? "mo"}${withWebsite ? " incl. website" : ""}${extraBrokers > 0 ? ` incl. ${extraBrokers} extra broker${extraBrokers === 1 ? "" : "s"}` : ""}`
        : "";
      const plan = [price?.nickname, amount].filter(Boolean).join(" — ");

      const isNew = kind === "new";
      const subject = isNew
        ? `🎉 New subscriber: ${who}${amount ? ` (${amount})` : ""}`
        : `Subscription canceled: ${who}`;
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f7f8f9;margin:0;padding:40px 20px;">
        <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
          <div style="background:#050b14;padding:28px 40px;">
            <p style="margin:0;font-size:18px;font-weight:600;color:#ffffff;">YachtPics <span style="color:#c39e4e;">Portal</span> — Billing</p>
          </div>
          <div style="padding:32px 40px;">
            <p style="margin:0 0 4px;font-size:24px;font-weight:700;color:#111827;">${isNew ? "New subscriber 🎉" : "Subscription canceled"}</p>
            <p style="margin:0 0 12px;font-size:15px;color:#374151;line-height:1.6;"><strong>${who}</strong>${detail ? ` &lt;${detail}&gt;` : ""}${plan ? ` — ${plan}` : ""}</p>
            <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6;">${isNew
              ? "Their payment cleared and the portal has already unlocked their account. Might be a nice moment for a personal welcome text."
              : "Their paid features are off; their photos and downloads stay available as always. Worth a check-in to hear why."}</p>
          </div>
        </div>
      </body></html>`;

      await fetch("https://api.resend.com/emails", {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "YachtPics Portal <hello@yachtpics.com>",
          to: "charlie@yachtpics.com",
          subject,
          html,
        }),
      });
    } catch { /* never fail the webhook over a notification */ }
  }

  // Billing invoices (phase 3, Nov 8): a one-off Checkout from the public
  // /inv page, metadata kind = "billing_invoice". Routed FIRST and answered
  // here — never falls through to the plan / Reel Service code below. The
  // handler is safe to replay (unique (source, external_id) on
  // billing_payments); 500 on error so Stripe retries.
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded" ||
    event.type === "checkout.session.async_payment_failed"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.metadata?.kind === BILLING_INVOICE_KIND) {
      try {
        await handleBillingCheckoutEvent(supabase, event);
        return NextResponse.json({ received: true });
      } catch (err) {
        console.error(`[billing-pay] webhook ${event.type} ${event.id} failed:`, err);
        return NextResponse.json({ error: "Billing handler failed" }, { status: 500 });
      }
    }
  }

  // Reel Service (Oct 24): one Stripe subscription per boat, metadata
  // kind = "reel_service". Those events go to src/lib/reelServiceStripe.ts
  // and must NEVER reach upsertSubscription below — it would write the boat's
  // subscription over the broker's Portal plan (it falls back to a lookup by
  // customer, and the boat shares the broker's customer).
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.kind === REEL_SERVICE_KIND) {
          if (session.mode === "subscription" && session.payment_status !== "unpaid") {
            await handleReelServiceCheckoutCompleted(supabase, session);
          }
          return NextResponse.json({ received: true });
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        if (isReelServiceSubscription(subscription)) {
          await handleReelServiceSubscriptionChanged(supabase, subscription.id);
          return NextResponse.json({ received: true });
        }
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        if (isReelServiceSubscription(subscription)) {
          await handleReelServiceDeleted(supabase, subscription);
          return NextResponse.json({ received: true });
        }
        break;
      }
      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const subId = typeof invoice.subscription === "string" ? invoice.subscription : invoice.subscription?.id;
        const meta = (invoice as unknown as { subscription_details?: { metadata?: Record<string, string> } | null }).subscription_details?.metadata;
        if (subId && meta?.kind === REEL_SERVICE_KIND) {
          await handleReelServicePaymentFailed(supabase, subId);
          return NextResponse.json({ received: true });
        }
        break;
      }
    }
  } catch (err) {
    // Answer 500 so Stripe retries; every Reel Service handler is safe to replay.
    console.error(`[reel-service] webhook ${event.type} ${event.id} failed:`, err);
    return NextResponse.json({ error: "Reel Service handler failed" }, { status: 500 });
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "subscription" && session.subscription) {
        const subscription = await stripe.subscriptions.retrieve(session.subscription as string);
        if (isReelServiceSubscription(subscription)) break;
        await upsertSubscription(subscription);
        // Checkout completing IS the "someone just subscribed" moment — the
        // subscription.created/updated events fire repeatedly and would spam.
        await notifyCharlie(subscription, "new");
      }
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.created": {
      await upsertSubscription(event.data.object as Stripe.Subscription);
      break;
    }
    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      // A Reel Service boat ending never cancels the broker's plan.
      if (isReelServiceSubscription(subscription)) break;
      await notifyCharlie(subscription, "canceled");
      const brokerageId = subscription.metadata?.brokerage_id;
      if (brokerageId) {
        await supabase.from("brokerages").update({
          subscription_status: "canceled",
          stripe_subscription_id: null,
        }).eq("id", brokerageId);
        break;
      }
      let userId = subscription.metadata?.supabase_user_id;
      if (!userId && subscription.customer) {
        const { data } = await supabase.from("subscriptions").select("broker_id").eq("stripe_customer_id", subscription.customer as string).single();
        userId = data?.broker_id;
      }
      if (userId) {
        // "cancelled", two Ls: the only spelling subscriptions_status_check accepts.
        const { error: endErr } = await supabase.from("subscriptions").update({
          status: "cancelled",
          stripe_subscription_id: null,
          stripe_price_id: null,
        }).eq("broker_id", userId);
        if (endErr) console.error(`[stripe] recording the canceled plan for ${userId} failed: ${endErr.message}`);
        // The website line ends with its plan subscription (Oct 26).
        try { await syncWebsiteFromPlanSubscription(supabase, subscription, userId, { deleted: true }); } catch (e) {
          console.warn(`[website] sync after plan deletion failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      break;
    }
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      if (invoice.subscription) {
        const subscription = await stripe.subscriptions.retrieve(invoice.subscription as string);
        if (isReelServiceSubscription(subscription)) {
          // Reached when the invoice didn't carry the metadata above.
          try { await handleReelServicePaymentFailed(supabase, subscription.id); } catch (err) {
            console.error(`[reel-service] payment_failed ${event.id}:`, err);
            return NextResponse.json({ error: "Reel Service handler failed" }, { status: 500 });
          }
          break;
        }
        await upsertSubscription(subscription);
      }
      break;
    }
  }

  return NextResponse.json({ received: true });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
