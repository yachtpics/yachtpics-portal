"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { EXTRA_BROKER_PRICE } from "@/lib/plans";

function brokers(n: number): string {
  return `${n} ${n === 1 ? "broker" : "brokers"}`;
}

function extraBrokers(n: number): string {
  return `${n} extra ${n === 1 ? "broker" : "brokers"}`;
}

/**
 * Extra brokers (Dec 12 2026) on Brokerage → Billing. Shown only while the
 * office plan is active or trialing, and only when what the office pays for
 * differs from what it needs. One button always moves to exactly the
 * number needed, after an inline Add / Not now step (no browser dialogs).
 * POST /api/brokerage/extra-brokers { count }.
 */
export default function ExtraBrokersAction({
  extras,
  needed,
  monthlyNow,
  trialing,
}: {
  /** Extra brokers paid for now (from the Stripe subscription). */
  extras: number;
  /** Extra brokers this office needs on its current plan. */
  needed: number;
  /** What the office pays a month now (plan + extras). */
  monthlyNow: number;
  trialing: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  if (needed === extras && !done) return null;

  const adding = needed > extras;
  const diff = Math.abs(needed - extras);
  const change = diff * EXTRA_BROKER_PRICE;
  const total = adding ? monthlyNow + change : monthlyNow - change;

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/brokerage/extra-brokers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count: needed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Something went wrong.");
      setDone(
        needed === 0
          ? "Done. You have no extra brokers now."
          : `Done. Your plan now covers ${extraBrokers(needed)}.`
      );
      setConfirming(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  }

  if (done) return <p className="text-sm text-green-700 mt-3">{done}</p>;

  const note = adding
    ? `${brokers(diff)} ${diff === 1 ? "isn’t" : "aren’t"} on the plan yet.`
    : needed === 0
      ? `You’re paying for ${extraBrokers(extras)} and don’t need any now.`
      : `You’re paying for ${extraBrokers(extras)} and need ${needed}.`;
  const buttonLabel = adding ? `Add ${extraBrokers(diff)}` : `Remove ${diff}`;
  const confirmText = adding
    ? trialing
      ? `That’s +$${change} a month, $${total} in all, starting when your trial ends.`
      : `That’s +$${change} a month, $${total} in all. The rest of this month is prorated on your next invoice.`
    : trialing
      ? `That’s $${change} a month less, $${total} in all, when your trial ends.`
      : `That’s $${change} a month less, $${total} in all.`;

  return (
    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-amber-800">{note}</p>
        {!confirming && (
          <Button size="sm" variant={adding ? "primary" : "secondary"} onClick={() => setConfirming(true)}>
            {buttonLabel}
          </Button>
        )}
      </div>
      {confirming && (
        <div className="mt-3">
          <p className="text-sm text-gray-700">{confirmText}</p>
          <div className="mt-3 flex items-center gap-2">
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? "Saving…" : adding ? "Add" : "Remove"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={saving}>
              Not now
            </Button>
          </div>
        </div>
      )}
      {error && <p className="text-xs text-danger-600 mt-2">{error}</p>}
    </div>
  );
}
