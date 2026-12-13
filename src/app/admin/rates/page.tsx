import { requireAdminPage } from "@/lib/requireAdminPage";
import {
  PLANS,
  WEBSITE_PRICE,
  planIncludesWebsite,
  planPriceWithWebsite,
  BROKERAGE_PLANS,
  EXTRA_BROKER_PRICE,
  extraBrokersNeeded,
  brokeragePlanMonthly,
  brokeragePlanFitting,
  BROKERAGE_TRIAL_DAYS,
  REEL_SERVICE_PRICE,
  REEL_SERVICE_REELS_PER_BOAT,
} from "@/lib/plans";
import { TRIAL_CUTOVER, TRIAL_DAYS_LEGACY, trialDaysFor } from "@/lib/subscriptionAccess";
import { REELS_PER_LISTING } from "@/lib/reelAllowance";
import PrintRatesButton from "./PrintRatesButton";

export const dynamic = "force-dynamic";

/**
 * Rates — every Portal price on one page, for Charlie to read while talking
 * to a broker. Read-only. Every number here comes from the constants the
 * Portal bills from (src/lib/plans.ts, subscriptionAccess.ts,
 * reelAllowance.ts); nothing is typed in, so the page can't drift from what
 * brokers are charged. Stripe price ids are deliberately not shown.
 */

/** Office sizes shown in "What an office pays". */
const OFFICE_SIZES_UP_TO = 16;

function money(n: number): string {
  return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function days(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

function reelsLine(n: number): string {
  return `${n} ${n === 1 ? "reel" : "reels"}`;
}

function boatsRange(min: number, max: number | null): string {
  return max === null ? `${min} or more` : `${min} to ${max}`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8 print:mb-5 break-inside-avoid">
      <h2 className="text-h2 text-ink-900 mb-3 print:mb-2">{title}</h2>
      {children}
    </section>
  );
}

const card = "bg-white border border-hairline rounded-card shadow-elev-1 print:shadow-none overflow-hidden";
const th = "px-4 py-2.5 print:py-1.5 label-caps font-normal";
const td = "px-4 py-2.5 print:py-1 text-ink-900";
const note = "text-xs text-ink-500 mt-2";

export default async function AdminRatesPage() {
  // Role check lives in the page, not only the layout — see requireAdminPage.
  await requireAdminPage();

  // What a NEW broker account gets today (trial length is set by signup date).
  const nowIso = new Date().toISOString();
  const newTrialDays = trialDaysFor({ created_at: nowIso });
  const cutover = new Date(TRIAL_CUTOVER).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });

  // The lowest plan whose price includes the website ("Elite").
  const firstWebsitePlan = PLANS.find((p) => planIncludesWebsite(p.name)) ?? null;
  const websiteNote = firstWebsitePlan
    ? `The website is +${money(WEBSITE_PRICE)} a month on any plan below ${firstWebsitePlan.name}.`
    : `The website is +${money(WEBSITE_PRICE)} a month on any plan.`;

  const officeRows: { brokers: number; label: string; total: number; perBroker: number }[] = [];
  for (let n = 1; n <= OFFICE_SIZES_UP_TO; n++) {
    const plan = brokeragePlanFitting(n);
    const extras = extraBrokersNeeded(plan, n);
    const total = brokeragePlanMonthly(plan, extras);
    officeRows.push({
      brokers: n,
      label: extras > 0 ? `${plan.name} + ${extras} extra` : plan.name,
      total,
      perBroker: Math.round(total / n),
    });
  }

  return (
    <div className="px-6 py-8 max-w-4xl mx-auto print:p-0 print:max-w-none text-ink-900">
      <div className="mb-8 print:mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 text-ink-900">Rates</h1>
          <p className="text-ink-500 mt-1 text-sm">
            What the Portal charges, read from the live settings. Monthly, in US dollars.
          </p>
        </div>
        <PrintRatesButton />
      </div>

      <Section title="Always free">
        <ul className="text-sm text-ink-700 space-y-1.5 print:space-y-0.5">
          <li>Photo and video downloads, for every boat YachtPics shoots.</li>
          <li>
            {reelsLine(REELS_PER_LISTING)} per listing for a broker without a plan.
          </li>
        </ul>
      </Section>

      <Section title="Broker plans">
        <div className={card}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left border-b border-hairline bg-ink-50 print:bg-white">
                <th className={th}>Plan</th>
                <th className={th}>Active boats</th>
                <th className={`${th} text-right`}>Portal</th>
                <th className={`${th} text-right`}>Portal + website</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {PLANS.map((p) => (
                <tr key={p.id}>
                  <td className={`${td} font-medium`}>{p.name}</td>
                  <td className={`${td} text-ink-700`}>{boatsRange(p.minListings, p.maxListings)}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(p.price)}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    {planIncludesWebsite(p.name) ? (
                      <span className="text-ink-700">Website included</span>
                    ) : (
                      money(planPriceWithWebsite(p))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={note}>{websiteNote}</p>
      </Section>

      <Section title="Brokerage plans">
        <div className={card}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left border-b border-hairline bg-ink-50 print:bg-white">
                <th className={th}>Plan</th>
                <th className={`${th} text-right`}>Brokers included</th>
                <th className={`${th} text-right`}>Price</th>
                <th className={`${th} text-right`}>Extra brokers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {BROKERAGE_PLANS.map((p) => (
                <tr key={p.id}>
                  <td className={`${td} font-medium`}>{p.name}</td>
                  <td className={`${td} text-right tabular-nums`}>{p.brokerCap}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(p.price)}</td>
                  <td className={`${td} text-right tabular-nums text-ink-700`}>
                    {money(EXTRA_BROKER_PRICE)} each beyond {p.brokerCap}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={note}>Per location. Every boat and all assistants covered.</p>
      </Section>

      <Section title="What an office pays">
        <div className={card}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left border-b border-hairline bg-ink-50 print:bg-white">
                <th className={th}>Brokers</th>
                <th className={th}>Plan</th>
                <th className={`${th} text-right`}>Monthly</th>
                <th className={`${th} text-right`}>Per broker</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {officeRows.map((r) => (
                <tr key={r.brokers}>
                  <td className={`${td} tabular-nums`}>{r.brokers}</td>
                  <td className={`${td} text-ink-700`}>{r.label}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.total)}</td>
                  <td className={`${td} text-right tabular-nums text-ink-700`}>{money(r.perBroker)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Reel Service">
        <p className="text-sm text-ink-700">
          {money(REEL_SERVICE_PRICE)} per listing a month, up to {REEL_SERVICE_REELS_PER_BOAT} reels a month.
        </p>
      </Section>

      <Section title="Trials">
        <ul className="text-sm text-ink-700 space-y-1.5 print:space-y-0.5">
          <li>New broker: {days(newTrialDays)}.</li>
          <li>
            {BROKERAGE_TRIAL_DAYS > 0
              ? <>Team and Office plans: {days(BROKERAGE_TRIAL_DAYS)}, on a brokerage&rsquo;s first plan.</>
              : <>Team and Office plans: no free trial. Billing starts the day the plan starts.</>}
          </li>
        </ul>
        <p className={note}>
          Broker trial length is set by signup date. Accounts opened before {cutover} had {days(TRIAL_DAYS_LEGACY)}.
        </p>
      </Section>

      <p className="text-xs text-ink-400 border-t border-hairline pt-4 print:pt-2">
        Full access at no charge is set per broker, on the broker&rsquo;s page.
      </p>
    </div>
  );
}
