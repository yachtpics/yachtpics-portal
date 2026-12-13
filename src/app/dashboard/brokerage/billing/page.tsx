import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  BROKERAGE_PLANS,
  EXTRA_BROKER_PRICE,
  OFFICE_PLAN,
  TEAM_PLAN,
  brokeragePlanMonthly,
  extraBrokersNeeded,
  type BrokeragePlan,
} from "@/lib/plans";
import { currentBrokeragePlan } from "@/lib/brokeragePlanServer";
import OfficeBillingActions, { StartPlanButton } from "./_components/OfficeBillingActions";
import ExtraBrokersAction from "./_components/ExtraBrokersAction";

export const dynamic = "force-dynamic";

function extraBrokersLabel(n: number): string {
  return `${n} extra ${n === 1 ? "broker" : "brokers"}`;
}

/** "Team" or "Team + 2 extra brokers": a plan as THIS office would need it. */
function planLabel(p: BrokeragePlan, extras: number): string {
  return extras > 0 ? `${p.name} + ${extraBrokersLabel(extras)}` : p.name;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
}

export default async function BrokerageBillingPage({ searchParams }: { searchParams: { success?: string; cancelled?: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("is_brokerage_admin, brokerage_id")
    .eq("id", user.id)
    .single();
  if (!profile?.is_brokerage_admin || !profile.brokerage_id) redirect("/dashboard");

  const service = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: brokerage } = await service
    .from("brokerages")
    .select("name, subscription_status, current_period_end, stripe_subscription_id")
    .eq("id", profile.brokerage_id)
    .single();
  const { count: brokerCount } = await service
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("brokerage_id", profile.brokerage_id)
    .eq("role", "broker");

  const status = brokerage?.subscription_status ?? null;
  const active = status === "active" || status === "trialing";
  const subscribed = active || status === "past_due";
  const brokers = brokerCount ?? 0;

  // Which plan (Team / Office) and how many extra brokers are paid for: one
  // Stripe lookup, on this page only — there's no plan column. Falls back to
  // Office with no extras (src/lib/brokeragePlanServer.ts).
  let plan: BrokeragePlan = OFFICE_PLAN;
  let extras = 0;
  if (subscribed && brokerage?.stripe_subscription_id) {
    const found = await currentBrokeragePlan(brokerage.stripe_subscription_id as string);
    plan = found.plan;
    extras = found.extras;
  }
  const covered = plan.brokerCap + extras;
  const needed = extraBrokersNeeded(plan, brokers);
  const monthlyNow = brokeragePlanMonthly(plan, extras);

  // Each plan's real monthly total for THIS office (with the extra brokers it
  // would need). The lower total is the one that fits; a tie goes to the
  // current plan, or Office when there's no plan yet.
  const options = BROKERAGE_PLANS.map((p) => {
    const need = extraBrokersNeeded(p, brokers);
    return { plan: p, extras: need, total: brokeragePlanMonthly(p, need), label: planLabel(p, need) };
  });
  const tieTo = subscribed ? plan.id : OFFICE_PLAN.id;
  let fitsId = tieTo;
  let lowest = Infinity;
  for (let i = 0; i < options.length; i++) {
    const o = options[i];
    if (o.total < lowest || (o.total === lowest && o.plan.id === tieTo)) {
      lowest = o.total;
      fitsId = o.plan.id;
    }
  }

  // The other plan, offered quietly while active / trialing (change-plan sets
  // the extra brokers to what that plan needs, in the same update).
  let switchTo: { id: string; name: string; label: string; total: number } | null = null;
  if (active) {
    const other = options.filter((o) => o.plan.id !== plan.id)[0];
    if (other) switchTo = { id: other.plan.id, name: other.plan.name, label: other.label, total: other.total };
  }

  return (
    <div className="px-6 py-8 max-w-3xl mx-auto">
      <div className="mb-6">
        <Link href="/dashboard/brokerage" className="text-gray-400 hover:text-gray-600 text-sm transition-colors">← Brokerage</Link>
        <h1 className="text-2xl font-bold text-gray-900 mt-1">Office Billing</h1>
        <p className="text-gray-500 mt-1 text-sm">One plan covers everyone at {brokerage?.name ?? "your brokerage"}.</p>
      </div>

      {searchParams.success && (
        <div className="mb-6 px-4 py-3 rounded-lg text-sm bg-green-50 border border-green-200 text-green-700">
          You&rsquo;re all set. Your plan is active for your whole team.
        </div>
      )}
      {searchParams.cancelled && (
        <div className="mb-6 px-4 py-3 rounded-lg text-sm bg-gray-50 border border-gray-200 text-gray-600">
          Checkout cancelled — no changes were made.
        </div>
      )}

      {subscribed ? (
        <div className="bg-white border border-gray-200 rounded-xl p-6 mb-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-gray-900">{plan.name} plan</p>
              <p className="text-xs text-gray-500 mt-0.5">{plan.description}</p>
            </div>
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              status === "active" ? "bg-green-50 text-green-700"
              : status === "trialing" ? "bg-yellow-50 text-yellow-700"
              : "bg-red-50 text-red-700"
            }`}>
              {status === "active" ? "Active" : status === "trialing" ? "Trial" : "Past due"}
            </span>
          </div>

          <div className="mt-4 flex items-baseline gap-1">
            <span className="text-3xl font-bold text-gray-900">${monthlyNow}</span>
            <span className="text-gray-400 text-sm">/ month, per location</span>
          </div>
          {extras > 0 && (
            <p className="text-xs text-gray-500 mt-1">
              {plan.name} ${plan.price} + {extraBrokersLabel(extras)} at ${EXTRA_BROKER_PRICE} each
            </p>
          )}

          <p className="text-sm text-gray-500 mt-3">
            {extras > 0 ? (
              <>
                <span className="font-semibold text-gray-900">{brokers}</span> {brokers === 1 ? "broker" : "brokers"}
                {" "}· your plan covers {covered} ({plan.brokerCap} included + {extras} extra).
              </>
            ) : (
              <>
                <span className="font-semibold text-gray-900">{brokers}</span> of {plan.brokerCap} included brokers.
              </>
            )}
            {" "}Every broker&rsquo;s assistants and your shared inventory are included.
          </p>
          {active && (
            <ExtraBrokersAction extras={extras} needed={needed} monthlyNow={monthlyNow} trialing={status === "trialing"} />
          )}

          {active && brokerage?.current_period_end && (
            <p className="text-xs text-gray-400 mt-1">
              {status === "trialing" ? "Trial ends" : "Renews"} {fmtDate(brokerage.current_period_end)}
            </p>
          )}

          {active && (
            <div className="mt-5 border-t border-gray-100 pt-4">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">For your office of {brokers}</p>
              <ul className="mt-2 space-y-1">
                {options.map((o) => (
                  <li key={o.plan.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
                    <span>{o.label} · ${o.total} a month</span>
                    {o.plan.id === plan.id && (
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">Your plan</span>
                    )}
                    {o.plan.id === fitsId && (
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">Fits your office</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5">
            <OfficeBillingActions switchTo={switchTo} trialing={status === "trialing"} />
          </div>
        </div>
      ) : (
        <div className="mb-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {options.map((o) => {
              const p = o.plan;
              return (
                <div key={p.id} className="bg-white border border-gray-200 rounded-xl p-6 flex flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold text-gray-900">{o.label}</p>
                    {fitsId === p.id && (
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">Fits your office</span>
                    )}
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-bold text-gray-900">${o.total}</span>
                    <span className="text-gray-400 text-sm">/ month, per location</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-2 flex-1">
                    {p.description}
                    {o.extras > 0 && <> {p.name} ${p.price} + {extraBrokersLabel(o.extras)} at ${EXTRA_BROKER_PRICE} each.</>}
                  </p>
                  <div className="mt-5">
                    <StartPlanButton planId={p.id} label={`Start the ${p.name} plan — $${o.total}/mo`} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-sm text-gray-500 mt-4">
            Your office has <span className="font-semibold text-gray-900">{brokers}</span> {brokers === 1 ? "broker" : "brokers"}.
            {" "}Every broker&rsquo;s assistants and your shared inventory are included.
          </p>
        </div>
      )}

      <p className="text-xs text-gray-400">
        Individual brokers don&rsquo;t need their own plan while a Team or Office plan is active. They&rsquo;re covered automatically.
      </p>
      <p className="text-xs text-gray-400 mt-1">
        Extra brokers are ${EXTRA_BROKER_PRICE} a month each, beyond the {TEAM_PLAN.brokerCap} on Team or the {OFFICE_PLAN.brokerCap} on Office.
      </p>
    </div>
  );
}
