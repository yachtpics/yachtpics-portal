/**
 * Offline checks for extra brokers (Dec 12 2026): the pure helpers in
 * src/lib/plans.ts and the no-Stripe-call helpers in
 * src/lib/brokeragePlanServer.ts. No network, no Stripe calls.
 *
 *   npx tsx scripts/extra_brokers_check.ts
 */
import type Stripe from "stripe";
import {
  EXTRA_BROKER_PRICE,
  EXTRA_BROKER_PRICE_ID,
  OFFICE_PLAN,
  TEAM_PLAN,
  brokeragePlanForPriceId,
  brokeragePlanMonthly,
  extraBrokersNeeded,
  isExtraBrokerPriceId,
  isPlanPriceId,
  planForPriceId,
} from "../src/lib/plans";
import { brokeragePlanItemOf, extraBrokerItemOf, extraBrokerItemsUpdate } from "../src/lib/brokeragePlanServer";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`ok    ${name}`);
  else { failed++; console.log(`FAIL  ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`); }
}

function sub(items: { id: string; price: string; quantity?: number }[]): Stripe.Subscription {
  return {
    id: "sub_test",
    items: { data: items.map((i) => ({ id: i.id, price: { id: i.price }, quantity: i.quantity ?? 1 })) },
  } as unknown as Stripe.Subscription;
}

// extraBrokersNeeded
check("Team, 3 brokers → 0", extraBrokersNeeded(TEAM_PLAN, 3) === 0);
check("Team, 4 brokers → 0", extraBrokersNeeded(TEAM_PLAN, 4) === 0);
check("Team, 6 brokers → 2", extraBrokersNeeded(TEAM_PLAN, 6) === 2);
check("Office, 8 brokers → 0", extraBrokersNeeded(OFFICE_PLAN, 8) === 0);
check("Office, 11 brokers → 3", extraBrokersNeeded(OFFICE_PLAN, 11) === 3);
check("0 brokers → 0", extraBrokersNeeded(TEAM_PLAN, 0) === 0);
check("NaN brokers → 0", extraBrokersNeeded(TEAM_PLAN, NaN) === 0);

// brokeragePlanMonthly
check("Team + 0 = 129", brokeragePlanMonthly(TEAM_PLAN, 0) === 129);
check("Team + 2 = 189", brokeragePlanMonthly(TEAM_PLAN, 2) === 189);
check("Team + 4 = 249 = Office", brokeragePlanMonthly(TEAM_PLAN, 4) === OFFICE_PLAN.price);
check("Office + 1 = 279", brokeragePlanMonthly(OFFICE_PLAN, 1) === 279);
check("negative extras count as 0", brokeragePlanMonthly(OFFICE_PLAN, -3) === 249);
check("price is $30", EXTRA_BROKER_PRICE === 30);
check("Team + extras never above Office from 8 brokers up",
  brokeragePlanMonthly(TEAM_PLAN, extraBrokersNeeded(TEAM_PLAN, 12)) === brokeragePlanMonthly(OFFICE_PLAN, extraBrokersNeeded(OFFICE_PLAN, 12)));

// The extra-broker price is never a plan.
check("isPlanPriceId(extra) false", !isPlanPriceId(EXTRA_BROKER_PRICE_ID));
check("planForPriceId(extra) null", planForPriceId(EXTRA_BROKER_PRICE_ID) === null);
check("brokeragePlanForPriceId(extra) null", brokeragePlanForPriceId(EXTRA_BROKER_PRICE_ID) === null);
check("isExtraBrokerPriceId(extra) true", isExtraBrokerPriceId(EXTRA_BROKER_PRICE_ID));
check("isExtraBrokerPriceId(Team) false", !isExtraBrokerPriceId(TEAM_PLAN.priceId));

// Items on a brokerage subscription, in either order.
const withExtras = sub([
  { id: "si_extra", price: EXTRA_BROKER_PRICE_ID, quantity: 2 },
  { id: "si_plan", price: TEAM_PLAN.priceId },
]);
const planOnly = sub([{ id: "si_plan", price: OFFICE_PLAN.priceId }]);
check("plan item found past the extras item", brokeragePlanItemOf(withExtras)?.item.id === "si_plan" && brokeragePlanItemOf(withExtras)?.plan.id === "team");
check("extraBrokerItemOf → quantity 2", extraBrokerItemOf(withExtras)?.quantity === 2 && extraBrokerItemOf(withExtras)?.item.id === "si_extra");
check("extraBrokerItemOf(plan only) → null", extraBrokerItemOf(planOnly) === null);

// extraBrokerItemsUpdate
check("update quantity", JSON.stringify(extraBrokerItemsUpdate(withExtras, 3)) === JSON.stringify([{ id: "si_extra", quantity: 3 }]));
check("delete at 0", JSON.stringify(extraBrokerItemsUpdate(withExtras, 0)) === JSON.stringify([{ id: "si_extra", deleted: true }]));
check("unchanged → []", extraBrokerItemsUpdate(withExtras, 2).length === 0);
check("add when none", JSON.stringify(extraBrokerItemsUpdate(planOnly, 1)) === JSON.stringify([{ price: EXTRA_BROKER_PRICE_ID, quantity: 1 }]));
check("none and 0 → []", extraBrokerItemsUpdate(planOnly, 0).length === 0);
check("never names the plan item", extraBrokerItemsUpdate(withExtras, 5).every((i) => i.id !== "si_plan"));

console.log(failed ? `\n${failed} failed` : "\nall passed");
if (failed) process.exit(1);
