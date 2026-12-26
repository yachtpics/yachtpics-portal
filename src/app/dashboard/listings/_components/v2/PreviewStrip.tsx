import Link from "next/link";
import { LAYOUT_CURRENT, LAYOUT_PARAM } from "@/lib/layoutV2/config";

/** Admins only: which My Listings this is, and the way to the other one. Same strip as the listing page's. */
export default function PreviewStrip({ current = false }: { current?: boolean }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 rounded-ctl border border-hairline bg-ink-100 px-3 sm:py-1.5 text-xs text-ink-600">
      <span className="pt-2 sm:pt-0">{current ? "This is the page brokers see today." : "New layout preview. Brokers still see the current page."}</span>
      <Link
        href={current ? "/dashboard/listings" : `/dashboard/listings?${LAYOUT_PARAM}=${LAYOUT_CURRENT}`}
        scroll={false}
        className="inline-flex min-h-11 sm:min-h-0 items-center font-semibold text-ink-800 underline underline-offset-2 hover:text-ink-950"
      >
        {current ? "Back to the new layout" : "View the current layout"}
      </Link>
    </div>
  );
}
