// Client-safe plans config — price IDs are not secret
export const PLANS = [
  {
    id: "starter",
    /** Active-listing range this tier is priced for (listingAllowance.ts). null = no upper limit. */
    minListings: 1,
    maxListings: 5 as number | null,
    name: "Starter",
    description: "Up to 5 active boats. The full Portal for a focused book.",
    price: 29,
    priceId: "price_1TQXoyK5G1w3hzIsVwbb9wau",
  },
  {
    id: "growth",
    /** Active-listing range this tier is priced for (listingAllowance.ts). null = no upper limit. */
    minListings: 6,
    maxListings: 10 as number | null,
    name: "Growth",
    description: "6 to 10 active boats. The full Portal, room to grow.",
    price: 49,
    priceId: "price_1TQXqgK5G1w3hzIsuxv4WI6B",
  },
  {
    id: "pro",
    /** Active-listing range this tier is priced for (listingAllowance.ts). null = no upper limit. */
    minListings: 11,
    maxListings: 20 as number | null,
    name: "Pro",
    description: "11 to 20 active boats. For a busy book.",
    price: 79,
    priceId: "price_1TQCZ4K5G1w3hzIs4bxdTVnk",
  },
  {
    id: "elite",
    /** Active-listing range this tier is priced for (listingAllowance.ts). null = no upper limit. */
    minListings: 21,
    maxListings: null as number | null,
    name: "Elite",
    description: "Unlimited listings, with your own website included.",
    price: 149,
    priceId: "price_1Te6f1K5G1w3hzIsGm6Wnola",
  },
];

// Per-location plans for a whole brokerage office. Billed to the brokerage
// (not an individual broker) and unlock every broker at that location. The
// broker count is the only cap: neither plan has a listing limit. Brokers
// beyond the cap are $30 a month each (EXTRA_BROKER_PRICE, Dec 12 2026).
// Team added Nov 25 2026 (Stripe product prod_VhBkmDb4TjTJSi).
export const TEAM_PLAN = {
  id: "team",
  name: "Team",
  description: "Per location — 4 brokers and their assistants included. Every boat covered.",
  price: 129,
  brokerCap: 4,
  priceId: "price_1UfnMfK5G1w3hzIs9Ga7o1dV",
};

// Office changed Dec 12 2026 (owner decision): $299 a month covering 12
// brokers, was $249 covering 8. Team grows by $30 a broker up to nine
// ($279); Office is flat from ten to twelve, so it is the lower total from
// ten brokers up. New Stripe price on the same Office product; the old $249
// price stays in Stripe, retired for new sign-ups (OFFICE_LEGACY_PRICE_IDS).
export const OFFICE_PLAN = {
  id: "office",
  name: "Office",
  description: "Per location — 12 brokers and their assistants included. Every boat covered.",
  price: 299,
  brokerCap: 12,
  priceId: "price_1Um3fOK5G1w3hzIsYfT592iJ",
};

/**
 * Retired Office price ids, still RECOGNIZED as the Office plan so a
 * subscription on one reads as Office (brokeragePlanForPriceId,
 * isPlanPriceId, planForPriceId, brokeragePlanItemOf). Never used for a new
 * checkout or plan switch — those use OFFICE_PLAN.priceId. Nobody was on a
 * Team or Office plan when the price changed (Dec 12 2026).
 *   price_1TkUDuK5G1w3hzIsSBIAigXP — $249 a month, 8 brokers (until Dec 12 2026)
 */
export const OFFICE_LEGACY_PRICE_IDS: string[] = ["price_1TkUDuK5G1w3hzIsSBIAigXP"];

export type BrokeragePlan = typeof OFFICE_PLAN;
export type BrokeragePlanId = "team" | "office";

/** The brokerage-level plans, smallest first. */
export const BROKERAGE_PLANS: BrokeragePlan[] = [TEAM_PLAN, OFFICE_PLAN];

/** A brokerage plan by id ("team" | "office"), else null. */
export function brokeragePlanById(id: string | null | undefined): BrokeragePlan | null {
  return BROKERAGE_PLANS.find((p) => p.id === id) ?? null;
}

/** The brokerage plan a Stripe price id belongs to, else null. */
export function brokeragePlanForPriceId(priceId: string | null | undefined): BrokeragePlan | null {
  if (!priceId) return null;
  if (OFFICE_LEGACY_PRICE_IDS.indexOf(priceId) >= 0) return OFFICE_PLAN;
  return BROKERAGE_PLANS.find((p) => p.priceId === priceId) ?? null;
}

/**
 * The brokerage plan with the lower monthly total for this many brokers,
 * counting the extra brokers each would need: Team up to 9 brokers ($129 to
 * $279), Office from 10 ($299, then $30 a broker past 12). A tie (none at
 * today's prices) goes to the larger plan.
 */
export function brokeragePlanFitting(brokerCount: number): BrokeragePlan {
  let best: BrokeragePlan = OFFICE_PLAN;
  let lowest = Infinity;
  for (let i = 0; i < BROKERAGE_PLANS.length; i++) {
    const p = BROKERAGE_PLANS[i];
    const total = brokeragePlanMonthly(p, extraBrokersNeeded(p, brokerCount));
    if (total <= lowest) {
      lowest = total;
      best = p;
    }
  }
  return best;
}

// Extra brokers (Dec 12 2026): $30 a month for each broker beyond the plan's
// cap (4 on Team, 12 on Office). A SECOND item on the brokerage's own plan
// subscription, quantity = number of extra brokers (Stripe product
// "YachtPics Portal: Extra broker", licensed per unit). The brokerage admin
// buys them explicitly on Brokerage → Billing; the quantity never changes by
// itself when a broker joins or leaves, and nobody is locked out for being
// over. NOT a plan: isPlanPriceId / planForPriceId / brokeragePlanForPriceId
// never match it.
export const EXTRA_BROKER_PRICE = 30;
export const EXTRA_BROKER_PRICE_ID = "price_1Um28LK5G1w3hzIsqxGgeMZt";
/**
 * Free-trial days on a brokerage's Team or Office plan. 0 = none: brokerage
 * plans bill from the day they start (owner decision, Dec 12 2026; it was 30
 * days on a brokerage's first plan before that, and no brokerage had started
 * one). Read by /api/brokerage/checkout and shown on Admin -> Rates. The
 * individual broker trial is separate (trialDaysFor, subscriptionAccess.ts).
 */
export const BROKERAGE_TRIAL_DAYS = 0;

/** Most extra brokers one office can buy through the Portal. */
export const EXTRA_BROKER_MAX = 40;

/** True when this Stripe price id is the extra-broker line. */
export function isExtraBrokerPriceId(priceId: string | null | undefined): boolean {
  return !!priceId && priceId === EXTRA_BROKER_PRICE_ID;
}

/** Extra brokers this office needs on this plan: brokers beyond its cap, never below 0. */
export function extraBrokersNeeded(plan: { brokerCap: number }, brokers: number): number {
  const n = Math.floor(Number(brokers) || 0) - plan.brokerCap;
  return n > 0 ? n : 0;
}

/** Monthly total for a brokerage plan with this many extra brokers: Team + 2 → 189. */
export function brokeragePlanMonthly(plan: { price: number }, extras: number): number {
  const n = Math.max(0, Math.floor(Number(extras) || 0));
  return plan.price + n * EXTRA_BROKER_PRICE;
}

// Reel Service (Oct 23, 2026 evening): $179 per listing per month, up to 4
// reels, paid by card in the Portal at the moment of ordering (Stripe
// Checkout, recurring monthly — see src/lib/reelServiceStripe.ts). Includes
// Starter-level Portal access while active for a broker with no paid plan.
export const REEL_SERVICE_PRICE = 179;
export const REEL_SERVICE_REELS_PER_BOAT = 4;
/** The $29 plan a broker's Portal access rolls to when their Reel Service ends. */
export const REEL_SERVICE_FALLBACK_PLAN_PRICE = 29;
/**
 * The Oct 23 morning Zoho billing path (monthly summary panel, per-broker
 * price override) is retired: brokers pay through Stripe. The code is kept
 * but hidden while this is false.
 */
export const REEL_SERVICE_ZOHO_BILLING = false;

// Broker Website (owner decision, Oct 26 2026): every tier comes in two
// versions — Portal, or Portal + Website. The website is a SECOND LINE ITEM
// ($50/month, Stripe lookup_key website_monthly_50 — src/lib/websiteAddon.ts)
// on the broker's own plan subscription, not a separate subscription. Elite
// includes it. Office-plan coverage alone doesn't. A comp (admin) also works.
export const WEBSITE_PRICE = 50;
/** Plan names (PLANS[].name) whose price includes the website. */
export const WEBSITE_INCLUDED_PLANS: string[] = ["Elite"];

/** True when this plan (by name) already includes the website. */
export function planIncludesWebsite(planName: string | null | undefined): boolean {
  return !!planName && WEBSITE_INCLUDED_PLANS.includes(planName);
}

/**
 * Monthly total for a plan WITH the website, for display: Starter 79,
 * Growth 99, Pro 129; Elite 149 (included — same as the plan alone).
 */
export function planPriceWithWebsite(plan: { name: string; price: number }): number {
  return planIncludesWebsite(plan.name) ? plan.price : plan.price + WEBSITE_PRICE;
}

/** True when this Stripe price id is one of the PLANS or a brokerage plan (Team / Office). */
export function isPlanPriceId(priceId: string | null | undefined): boolean {
  return !!priceId && (PLANS.some((p) => p.priceId === priceId) || !!brokeragePlanForPriceId(priceId));
}

/**
 * Look up the plan a Stripe price ID belongs to, including Team and Office.
 * Returns null for an unknown or missing price — e.g. a comped account, or
 * a price created in Stripe that hasn't been added here yet.
 */
export function planForPriceId(
  priceId: string | null | undefined
): { name: string; price: number } | null {
  if (!priceId) return null;
  const plan = PLANS.find((p) => p.priceId === priceId);
  if (plan) return { name: plan.name, price: plan.price };
  const brokeragePlan = brokeragePlanForPriceId(priceId);
  if (brokeragePlan) return { name: brokeragePlan.name, price: brokeragePlan.price };
  return null;
}
