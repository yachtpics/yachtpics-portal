import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { BROKERAGE_PLANS, OFFICE_PLAN, brokeragePlanForPriceId, isExtraBrokerPriceId, EXTRA_BROKER_PRICE_ID, type BrokeragePlan } from "@/lib/plans";

/**
 * Which brokerage plan (Team or Office) a subscription is on — Nov 25 2026.
 *
 * There is no plan column on `brokerages`; the plan lives on the Stripe
 * subscription item. This costs one Stripe call, so it is used ONLY on the
 * brokerage Billing page and the brokerage change-plan route — never on the
 * dashboard or any hot path. Call it only when a subscription id exists.
 *
 * On any error or an unknown price it answers Office (the only brokerage plan
 * before Nov 25) with itemId null. `extras` is the quantity of the
 * extra-broker item (0 when none, or on error).
 */
export async function currentBrokeragePlan(
  stripeSubscriptionId: string
): Promise<{ plan: BrokeragePlan; itemId: string | null; extras: number; subscription: Stripe.Subscription | null }> {
  try {
    const sub = await stripe.subscriptions.retrieve(stripeSubscriptionId);
    // Extra brokers (Dec 12 2026) come from the same subscription: no second call.
    const extras = extraBrokerItemOf(sub)?.quantity ?? 0;
    const found = brokeragePlanItemOf(sub);
    if (found) return { plan: found.plan, itemId: found.item.id, extras, subscription: sub };
    return { plan: OFFICE_PLAN, itemId: null, extras, subscription: sub };
  } catch (e) {
    console.warn(`[brokerage-plan] lookup failed: ${e instanceof Error ? e.message : String(e)}`);
    return { plan: OFFICE_PLAN, itemId: null, extras: 0, subscription: null };
  }
}

/**
 * The extra-broker item (Dec 12 2026, EXTRA_BROKER_PRICE_ID) on a brokerage
 * subscription, with its quantity (the number of extra brokers paid for).
 * Null when the subscription has none. No Stripe call.
 */
export function extraBrokerItemOf(
  sub: Stripe.Subscription
): { item: Stripe.SubscriptionItem; quantity: number } | null {
  const items = sub.items?.data ?? [];
  for (let i = 0; i < items.length; i++) {
    if (isExtraBrokerPriceId(items[i].price?.id)) {
      const q = Math.max(0, Math.floor(Number(items[i].quantity ?? 0) || 0));
      return { item: items[i], quantity: q };
    }
  }
  return null;
}

/** The subscription item whose price is one of BROKERAGE_PLANS, with its plan. No Stripe call. */
export function brokeragePlanItemOf(
  sub: Stripe.Subscription
): { plan: BrokeragePlan; item: Stripe.SubscriptionItem } | null {
  const items = sub.items?.data ?? [];
  for (let i = 0; i < items.length; i++) {
    const plan = brokeragePlanForPriceId(items[i].price?.id);
    if (plan && BROKERAGE_PLANS.indexOf(plan) >= 0) return { plan, item: items[i] };
  }
  return null;
}

/**
 * The `items` entries for a subscriptions.update that sets the extra-broker
 * line to `count`: update its quantity, delete it at 0, or add it when there
 * is none. Empty when nothing changes. Never touches the plan item. No Stripe call.
 */
export function extraBrokerItemsUpdate(
  sub: Stripe.Subscription,
  count: number
): Stripe.SubscriptionUpdateParams.Item[] {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const current = extraBrokerItemOf(sub);
  if (current) {
    if (n === 0) return [{ id: current.item.id, deleted: true }];
    if (current.quantity === n) return [];
    return [{ id: current.item.id, quantity: n }];
  }
  if (n === 0) return [];
  return [{ price: EXTRA_BROKER_PRICE_ID, quantity: n }];
}
