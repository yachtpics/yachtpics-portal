import Link from "next/link";
import type { GettingStartedState } from "@/lib/gettingStarted";
import { PLAN_FROM_LINE, PLAN_PUTS_TO_WORK } from "@/lib/planValue";

/**
 * The set-up steps for a new broker, and the mid-trial card. Used by the
 * dashboard home and the new My Listings. `quiet`: on My Listings, whose one
 * gold button is the download, and which needs no link to itself.
 */
export default function GettingStarted({ setUpSteps, trial, quiet = false }: GettingStartedState & { quiet?: boolean }) {
  return (
    <>
      {setUpSteps && (
        <div className="bg-ink-950 rounded-card px-6 py-6 mb-6 shadow-elev-2">
          <p className="text-white font-semibold text-sm">Get set up in {setUpSteps} steps</p>
          <p className="text-ink-400 text-xs mt-1">Complete these before your first shoot delivery.</p>
          <div className="rule-inverse my-4" />
          <div className={`grid grid-cols-1 ${setUpSteps === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-3`}>
            <Link href="/dashboard/profile" className="bg-white/[0.03] hover:bg-white/[0.07] border border-hairline-inverse-soft rounded-ctl px-4 py-3 transition-colors duration-base ease-quiet block">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-bold text-accent-300 border border-accent-300/40 w-5 h-5 rounded-full flex items-center justify-center shrink-0">1</span>
                <p className="text-white text-xs font-semibold">Complete your profile</p>
              </div>
              <p className="text-ink-400 text-xs leading-relaxed mb-2">Add your contact info and brokerage details.</p>
              <span className="text-accent-300 text-xs font-medium">Go to Profile</span>
            </Link>
            <Link href="/dashboard/profile" className="bg-white/[0.03] hover:bg-white/[0.07] border border-hairline-inverse-soft rounded-ctl px-4 py-3 transition-colors duration-base ease-quiet block">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-bold text-accent-300 border border-accent-300/40 w-5 h-5 rounded-full flex items-center justify-center shrink-0">2</span>
                <p className="text-white text-xs font-semibold">Upload your logo</p>
              </div>
              <p className="text-ink-400 text-xs leading-relaxed mb-2">It appears in every client slideshow footer.</p>
              <span className="text-accent-300 text-xs font-medium">Upload Logo</span>
            </Link>
            {setUpSteps === 3 && (
            <Link href="/dashboard/billing" className="bg-white/[0.03] hover:bg-white/[0.07] border border-hairline-inverse-soft rounded-ctl px-4 py-3 transition-colors duration-base ease-quiet block">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-bold text-accent-300 border border-accent-300/40 w-5 h-5 rounded-full flex items-center justify-center shrink-0">3</span>
                <p className="text-white text-xs font-semibold">Choose a plan</p>
              </div>
              <p className="text-ink-400 text-xs leading-relaxed mb-2">{PLAN_PUTS_TO_WORK} {PLAN_FROM_LINE}</p>
              <span className="text-accent-300 text-xs font-medium">See plans</span>
            </Link>
            )}
          </div>
        </div>
      )}

      {/* Trial onboarding (Oct 24) leads with the Seller Report on the
          broker's first listing (most recently updated). */}
      {trial && (
        <div className="bg-accent-50 border border-accent-200 rounded-card px-5 py-4 mb-6 flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0 flex-1">
            <p className="text-accent-800 font-medium text-sm">
              Start with your first listing: publish the slideshow, send it to one buyer, and read its Seller Report tomorrow.
            </p>
            <p className="text-ink-500 text-xs mt-1">
              {trial.listing ? (
                <>
                  <Link href={`/dashboard/listings/${trial.listing.id}`} className="font-medium text-accent-700 hover:text-accent-600">
                    Open {trial.listing.vessel_name ?? "your listing"}
                  </Link>
                  {" · "}
                  <Link href={`/report/listing/${trial.listing.id}`} className="font-medium text-accent-700 hover:text-accent-600">
                    Seller Report
                  </Link>
                  {" · "}
                </>
              ) : !quiet && (
                <>
                  <Link href="/dashboard/listings" className="font-medium text-accent-700 hover:text-accent-600">My Listings</Link>
                  {" · "}
                </>
              )}
              Your free trial ends in {trial.daysLeft} days.
            </p>
          </div>
          <Link href="/dashboard/billing" className={`${quiet ? "bg-ink-950 hover:bg-ink-800 text-white" : "bg-accent-500 hover:bg-accent-400 text-ink-950"} text-sm font-semibold px-4 py-2 rounded-ctl transition-colors duration-fast ease-quiet whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2`}>
            See plans
          </Link>
        </div>
      )}
    </>
  );
}
