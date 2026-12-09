"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Admin broker page → Subscription card: "Full access, no charge" (comped:
 * status 'active', no Stripe subscription). Turning it off asks inline first
 * and puts the broker back where their trial stood. Disabled while the broker
 * is on a real paid plan — that is never touched from here.
 */
export default function FullAccessToggle({
  brokerId,
  comped,
  paid,
  firstName,
}: {
  brokerId: string;
  comped: boolean;
  paid: boolean;
  firstName: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/brokers/${brokerId}/full-access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? "Couldn’t change it."); return; }
      setConfirming(false);
      router.refresh();
    } catch {
      setError("Couldn’t change it.");
    } finally {
      setBusy(false);
    }
  };

  const onChange = () => {
    if (comped) { setError(null); setConfirming(true); return; }
    void send(true);
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <label className={`inline-flex items-center gap-2 text-sm ${paid ? "text-ink-400" : "text-ink-800"}`}>
        <input
          type="checkbox"
          checked={comped}
          disabled={busy || paid || confirming}
          onChange={onChange}
          className="h-4 w-4 accent-accent-600"
        />
        Full access, no charge
      </label>
      {paid ? (
        <span className="text-xs text-ink-500">On a paid plan — nothing to give.</span>
      ) : confirming ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-ink-800">Remove full access for {firstName || "this broker"}?</span>
          <button
            type="button"
            onClick={() => void send(false)}
            disabled={busy}
            className="px-2 py-0.5 rounded border border-danger-200 text-danger-600 hover:bg-danger-50 disabled:opacity-50"
          >
            Remove
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={busy}
            className="px-2 py-0.5 rounded border border-hairline text-ink-700 hover:bg-ink-100 disabled:opacity-50"
          >
            Keep
          </button>
        </div>
      ) : (
        <span className="text-xs text-ink-500">
          {comped
            ? "On. Turn it off and they go back to where their trial stood."
            : "Unlocks everything a paid plan includes. They’re never billed or asked to subscribe."}
        </span>
      )}
      {error && <span className="text-xs text-danger-600">{error}</span>}
    </div>
  );
}
