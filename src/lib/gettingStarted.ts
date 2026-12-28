/**
 * "Get set up in N steps" and the mid-trial card: who sees them. One rule for
 * the dashboard home and the new My Listings; drawn by
 * src/app/dashboard/_components/GettingStarted.tsx.
 */
export type GettingStartedState = {
  /** null = already set up. 2 when a plan already covers them, 3 when they still have one to choose. */
  setUpSteps: 2 | 3 | null;
  /** Only during an active trial (6+ days left); TrialBanner has the rest. */
  trial: { daysLeft: number; listing: { id: string; vessel_name: string | null } | null } | null;
};

export function gettingStartedFor({ listings, logoUrl, subscription, planCovered }: {
  /** The broker's OWN boats, most recently updated first. */
  listings: { id: string; vessel_name: string | null }[];
  logoUrl: string | null;
  subscription: { status: string | null; trial_ends_at: string | null } | null;
  /** Any plan that unlocks them, their own or their office's (getEffectiveAccessStatus). */
  planCovered: boolean;
}): GettingStartedState {
  const daysLeft = subscription?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(subscription.trial_ends_at).getTime() - Date.now()) / 86400000))
    : null;
  return {
    setUpSteps: listings.length === 0 && !logoUrl ? (planCovered ? 2 : 3) : null,
    trial: !planCovered && subscription?.status === "trialing" && daysLeft !== null && daysLeft > 5
      ? { daysLeft, listing: listings[0] ?? null }
      : null,
  };
}
