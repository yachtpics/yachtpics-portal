"use client";

import { useEffect, useState } from "react";
import { formatDayKey } from "@/lib/datetime";
import { seenLine, seenWhere, type BoatExposure } from "@/lib/exposure/words";
import { QUIET_LINK } from "./styles";

/** Top of "Who has looked": every place she was seen, in one line. The detail stays in Engagement. */
export default function SeenSummary({ listingId, onSeeEngagement }: { listingId: string; onSeeEngagement: () => void }) {
  const [data, setData] = useState<BoatExposure | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/listings/${listingId}/exposure`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setData((d as { exposure?: BoatExposure | null } | null)?.exposure ?? null); })
      .catch(() => { /* a summary only: the rest of the card stands without it */ });
    return () => { cancelled = true; };
  }, [listingId]);

  const line = seenLine(data);
  if (!data || !line) return null;
  const where = seenWhere(data);
  const earlier = data.inquiriesAll - data.inquiries30;
  const facts = [
    data.slideshowVisitors > 0 ? `${data.slideshowVisitors.toLocaleString("en-US")} different ${data.slideshowVisitors === 1 ? "visitor" : "visitors"} to her slideshow` : null,
    data.lastViewOn ? `last seen ${formatDayKey(data.lastViewOn, { month: "long", day: "numeric" })}` : null,
    earlier > 0 ? `${earlier} earlier ${earlier === 1 ? "inquiry" : "inquiries"}` : null,
  ].filter(Boolean).join(", ");

  return (
    <div className="mt-3 border-b border-hairline pb-4">
      <p className="text-sm font-semibold text-ink-900">{line}</p>
      {where.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {where.map((w) => (
            <li key={w.label} className="flex justify-between gap-3">
              <span className="text-ink-700">{w.label}</span>
              <span className="tabular-nums text-ink-900">{w.views.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      )}
      {facts && <p className="mt-2 text-sm text-ink-600">{facts.charAt(0).toUpperCase() + facts.slice(1)}.</p>}
      <button type="button" onClick={onSeeEngagement} className={`mt-1 ${QUIET_LINK}`}>See engagement</button>
    </div>
  );
}
