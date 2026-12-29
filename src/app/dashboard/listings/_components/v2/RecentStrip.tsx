import Link from "next/link";
import { QUIET_LINK } from "../../[id]/_components/v2/styles";
import type { RecentBoat } from "./types";

/**
 * Boats YachtPics has just photographed: brokers watch this to see what is
 * about to come to market. Five across on a computer; the rest scroll sideways.
 */
export default function RecentStrip({ boats, className = "mt-6" }: { boats: RecentBoat[]; className?: string }) {
  if (boats.length === 0) return null;
  return (
    <section aria-labelledby="recent-title" className={className}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent-title" className="label-caps text-ink-600 max-sm:tracking-wider">Recently photographed<span className="max-[430px]:hidden"> &middot;</span><br className="min-[431px]:hidden" /> coming to market</h2>
        <Link href="/dashboard/showcase" className={`${QUIET_LINK} shrink-0 whitespace-nowrap`}>See all &rarr;</Link>
      </div>
      {/* Bleeds to the screen edge on a phone, so a cut-off card says "there's more". */}
      <ul className="-mx-4 sm:mx-0 mt-1 sm:mt-2.5 flex gap-2.5 overflow-x-auto px-4 sm:px-px pb-2 pt-px snap-x scroll-px-4 sm:scroll-px-px">
        {boats.map((b) => (
          <li key={b.id} className="w-40 sm:w-[calc((100%-2.5rem)/5)] shrink-0 snap-start">
            <Link
              href="/dashboard/showcase"
              className="block h-full overflow-hidden rounded-card border border-hairline bg-white shadow-elev-1 transition-shadow duration-base ease-quiet hover:shadow-elev-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500"
            >
              <div className="aspect-[3/2] bg-ink-100">
                {b.coverUrl && (
                  // Signed link: a plain <img> on purpose (never next/image).
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.coverUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="px-2.5 py-2">
                <p className="truncate text-sm font-semibold text-ink-900" title={b.name}>{b.name}</p>
                <p className="truncate text-xs text-ink-600" title={b.subtitle}>{b.subtitle || b.location || "\u00a0"}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
