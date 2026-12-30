"use client";

import type { LoadedListing } from "./useBrokerListing";

/** Buyers who wrote from this boat's slideshow, with Mark contacted. */
export default function InquiryList({ m }: { m: LoadedListing }) {
  const { leads, markLead } = m;
  return leads.length === 0 ? (
    <div className="px-6 py-8 text-center text-ink-400 text-sm">No inquiries yet. When a buyer hits &ldquo;Request Info&rdquo; on your slideshow, they&apos;ll appear here.</div>
  ) : (
    <ul className="divide-y divide-hairline">
      {leads.map((l) => (
        <li key={l.id} className="px-6 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-900 flex items-center gap-2">
                {l.name ?? "Buyer"}
                {l.status === "new" && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-warn-50 text-warn-700 uppercase tracking-wide">New</span>}
              </p>
              <div className="text-xs text-ink-500 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                {l.email && <a href={`mailto:${l.email}`} className="hover:text-accent-700">{l.email}</a>}
                {l.phone && <a href={`tel:${l.phone}`} className="hover:text-accent-700">{l.phone}</a>}
                <span className="text-ink-400">{new Date(l.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                {l.source === "send" && <span className="text-accent-700 font-medium">From the link sent to them</span>}
                {l.source && !["slideshow", "link", "send"].includes(l.source) && (
                  <span className="text-accent-700 font-medium uppercase">via {l.source}</span>
                )}
              </div>
              {l.message && <p className="text-sm text-ink-600 mt-1.5 leading-relaxed">{l.message}</p>}
            </div>
            <button
              onClick={() => markLead(l.id, l.status === "new" ? "contacted" : "new")}
              className={`shrink-0 text-xs font-medium px-2.5 py-1.5 rounded-lg border transition-colors ${l.status === "new" ? "border-hairline-strong text-ink-600 hover:border-accent-500" : "border-success-200 bg-success-50 text-success-700"}`}
            >
              {l.status === "new" ? "Mark contacted" : "✓ Contacted"}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
