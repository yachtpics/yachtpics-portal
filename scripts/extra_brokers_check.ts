/**
 * Offline checks for extra brokers (Dec 12 2026) and the Office change to
 * $299 / 12 brokers (Dec 12 2026, was $249 / 8): the pure helpers in
 * src/lib/plans.ts and the no-Stripe-call helpers in
 * src/lib/brokeragePlanServer.ts. No network, no Stripe calls.
 *
 *   npx tsx scripts/extra_brokers_check.ts
 */
import type Stripe from "stripe";
import {
  EXTRA_BROKER_PRICE,
  EXTRA_BROKER_PRICE_ID,
  OFFICE_LEGACY_PRICE_IDS,
  OFFICE_PLAN,
  TEAM_PLAN,
  brokeragePlanFitting,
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
check("Office, 12 brokers → 0", extraBrokersNeeded(OFFICE_PLAN, 12) === 0);
check("Office, 13 brokers → 1", extraBrokersNeeded(OFFICE_PLAN, 13) === 1);
check("0 brokers → 0", extraBrokersNeeded(TEAM_PLAN, 0) === 0);
check("NaN brokers → 0", extraBrokersNeeded(TEAM_PLAN, NaN) === 0);

// The plans themselves (Dec 12 2026).
check("Team $129, 4 brokers", TEAM_PLAN.price === 129 && TEAM_PLAN.brokerCap === 4);
check("Office $299, 12 brokers, new price id", OFFICE_PLAN.price === 299 && OFFICE_PLAN.brokerCap === 12 && OFFICE_PLAN.priceId === "price_1Um3fOK5G1w3hzIsYfT592iJ");
check("Office description says 12", OFFICE_PLAN.description === "Per location — 12 brokers and their assistants included. Every boat covered.");

// brokeragePlanMonthly
check("Team + 0 = 129", brokeragePlanMonthly(TEAM_PLAN, 0) === 129);
check("Team + 2 = 189", brokeragePlanMonthly(TEAM_PLAN, 2) === 189);
check("Office + 0 = 299", brokeragePlanMonthly(OFFICE_PLAN, 0) === 299);
check("Office + 1 = 329", brokeragePlanMonthly(OFFICE_PLAN, 1) === 329);
check("negative extras count as 0", brokeragePlanMonthly(OFFICE_PLAN, -3) === 299);
check("price is $30", EXTRA_BROKER_PRICE === 30);

// The bill by office size: the lower total, and which plan it is. No ties.
const bill: [number, "team" | "office", number][] = [
  [1, "team", 129], [2, "team", 129], [3, "team", 129], [4, "team", 129],
  [5, "team", 159], [6, "team", 189], [7, "team", 219], [8, "team", 249], [9, "team", 279],
  [10, "office", 299], [11, "office", 299], [12, "office", 299],
  [13, "office", 329], [14, "office", 359],
];
for (let i = 0; i < bill.length; i++) {
  const [n, id, total] = bill[i];
  const team = brokeragePlanMonthly(TEAM_PLAN, extraBrokersNeeded(TEAM_PLAN, n));
  const office = brokeragePlanMonthly(OFFICE_PLAN, extraBrokersNeeded(OFFICE_PLAN, n));
  const fit = brokeragePlanFitting(n);
  const fitTotal = brokeragePlanMonthly(fit, extraBrokersNeeded(fit, n));
  check(`${n} brokers → ${id} $${total}`, fit.id === id && fitTotal === total && Math.min(team, office) === total && team !== office, { fit: fit.id, fitTotal, team, office });
}

// The retired $249 Office price is still read as Office; new checkouts use the new id.
const legacy = "price_1TkUDuK5G1w3hzIsSBIAigXP";
check("legacy id listed", OFFICE_LEGACY_PRICE_IDS.indexOf(legacy) >= 0 && OFFICE_PLAN.priceId !== legacy);
check("brokeragePlanForPriceId(legacy) → Office", brokeragePlanForPriceId(legacy) === OFFICE_PLAN);
check("isPlanPriceId(legacy) true", isPlanPriceId(legacy));
check("planForPriceId(legacy) → Office", planForPriceId(legacy)?.name === "Office");
check("brokeragePlanItemOf(legacy sub) → Office", brokeragePlanItemOf(sub([{ id: "si_old", price: legacy }]))?.plan.id === "office"
  && brokeragePlanItemOf(sub([{ id: "si_old", price: legacy }]))?.item.id === "si_old");
check("brokeragePlanForPriceId(new) → Office", brokeragePlanForPriceId(OFFICE_PLAN.priceId) === OFFICE_PLAN);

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
