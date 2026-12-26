"use client";

import { useMemo, useState } from "react";
import { Card, buttonClasses, cx } from "@/components/ui";
import BoatRow from "./BoatRow";
import type { Boat } from "./types";

type Filter = "all" | "active" | "sold" | "archived";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "sold", label: "Sold" },
  { key: "archived", label: "Archived" },
];

/** Rows drawn at first, and by each "Show more". Search always looks through every boat. */
const STEP = 30;

function matches(b: Boat, q: string): boolean {
  return [b.vessel_name, b.make, b.model, b.vessel_type, b.location, b.year?.toString(), b.broker_name]
    .filter(Boolean).join(" ").toLowerCase().includes(q);
}

function inFilter(b: Boat, f: Filter): boolean {
  if (f === "all") return true;
  // Anything that isn't active or sold has been put away.
  return f === "archived" ? b.status !== "active" && b.status !== "sold" : b.status === f;
}

/** Filters, search and one row per boat. Active boats first, then the rest, newest first. */
export default function BoatList({ boats }: { boats: Boat[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(STEP);

  const { active, rest } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = boats.filter((b) => inFilter(b, filter) && (!q || matches(b, q)));
    return { active: found.filter((b) => b.status === "active"), rest: found.filter((b) => b.status !== "active") };
  }, [boats, query, filter]);

  const total = active.length + rest.length;
  const groups = [
    { title: `Active (${active.length})`, rows: active.slice(0, limit) },
    { title: `Archived / Sold (${rest.length})`, rows: rest.slice(0, Math.max(0, limit - active.length)) },
  ].filter((g) => g.rows.length > 0);

  return (
    <section aria-label="Your boats" className="mt-8">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
        <div role="group" aria-label="Which boats" className="flex gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => { setFilter(f.key); setLimit(STEP); }}
              className={cx(
                "min-h-11 sm:min-h-10 flex-auto sm:flex-none rounded-full border px-3 sm:px-4 text-sm font-semibold whitespace-nowrap transition-colors duration-fast ease-quiet",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2",
                filter === f.key ? "border-ink-950 bg-ink-950 text-white" : "border-hairline-strong bg-white text-ink-700 hover:border-ink-400 hover:text-ink-950"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setLimit(STEP); }}
          placeholder="Search your boats"
          aria-label="Search your boats"
          className="min-h-11 sm:min-h-10 w-full sm:w-72 rounded-ctl border border-hairline-strong bg-white px-3.5 text-sm text-ink-900 placeholder:text-ink-500 focus:outline-none focus:border-accent-500 focus:ring-1 focus:ring-accent-500/40"
        />
      </div>

      {total === 0 ? (
        <Card className="mt-4 px-6 py-12 text-center text-sm text-ink-600">
          {query.trim() ? <>No boats match &ldquo;{query.trim()}&rdquo;.</> : `No ${filter === "all" ? "" : `${filter} `}boats.`}
        </Card>
      ) : groups.map((g) => (
        <div key={g.title} className={filter === "all" ? "mt-6" : "mt-4"}>
          {filter === "all" && <h2 className="label-caps mb-2.5 text-ink-600">{g.title}</h2>}
          <ul className="space-y-2.5">
            {g.rows.map((b) => <li key={b.id}><BoatRow boat={b} /></li>)}
          </ul>
        </div>
      ))}

      {total > limit && (
        <button type="button" onClick={() => setLimit((n) => n + STEP)} className={buttonClasses("secondary", "md", "mt-4 w-full min-h-11")}>
          Show more boats ({total - limit} more)
        </button>
      )}
    </section>
  );
}
