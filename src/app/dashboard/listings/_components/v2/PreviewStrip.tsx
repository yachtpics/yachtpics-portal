import Link from "next/link";
import { LAYOUT_CURRENT, LAYOUT_PARAM, MY_LISTINGS_V2_FOR_BROKERS } from "@/lib/layoutV2/config";

/** Admins only: which My Listings this is, and the way to the other one. Same strip as the listing page's. */
export default function PreviewStrip({ current = false }: { current?: boolean }) {
  const words = MY_LISTINGS_V2_FOR_BROKERS
    ? { v2: "This is the page brokers see now.", current: "This is the previous layout.", link: "View the previous layout" }
    : { v2: "New layout preview. Brokers still see the current page.", current: "This is the page brokers see today.", link: "View the current layout" };
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 rounded-ctl border border-hairline bg-ink-100 px-3 sm:py-1.5 text-xs text-ink-600">
      <span className="pt-2 sm:pt-0">{current ? words.current : words.v2}</span>
      <Link
        href={current ? "/dashboard/listings" : `/dashboard/listings?${LAYOUT_PARAM}=${LAYOUT_CURRENT}`}
        scroll={false}
        className="inline-flex min-h-11 sm:min-h-0 items-center font-semibold text-ink-800 underline underline-offset-2 hover:text-ink-950"
      >
        {current ? "Back to the new layout" : words.link}
      </Link>
    </div>
  );
}
