"use client";

import { useState } from "react";

/**
 * "No invoice needed" — admin listing page only. Marks a boat billed or
 * settled outside the Portal so it stays off the daily open items email.
 * Server side: POST /api/admin/listings/[id]/no-invoice-needed.
 */
export default function NoInvoiceNeeded({ listingId, initial }: { listingId: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (next: boolean) => {
    setBusy(true);
    setError(null);
    setOn(next);
    try {
      const res = await fetch(`/api/admin/listings/${listingId}/no-invoice-needed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noInvoiceNeeded: next }),
      });
      const d = (await res.json().catch(() => ({}))) as { noInvoiceNeeded?: boolean; error?: string };
      if (!res.ok) throw new Error(d.error ?? "Couldn't save that.");
      setOn(d.noInvoiceNeeded === true);
    } catch (e) {
      setOn(!next);
      setError(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3">
      <label className="inline-flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={on}
          disabled={busy}
          onChange={(e) => save(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-accent-500"
        />
        <span>
          <span className="block text-sm text-ink-700">No invoice needed</span>
          <span className="block text-xs text-ink-500">Billed or settled outside the Portal. Keeps this boat off the open items email.</span>
        </span>
      </label>
      {error && <p className="text-xs text-danger-700 mt-1">{error}</p>}
    </div>
  );
}
