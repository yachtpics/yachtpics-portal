"use client";

import { useState, type FormEvent } from "react";
import type { LayoutChoice } from "@/lib/layoutV2/server";

/** The quiet line at the foot of a page: back to the previous layout, or on to the new one. Draws nothing without an offer. */
export default function LayoutSwitch({ offer }: { offer: LayoutChoice["offer"] }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  if (!offer) return null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const res = await fetch("/api/layout-preference", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usePrevious: offer === "previous" }),
    }).catch(() => null);
    // A full load, not a refresh: the menu around the page changes too.
    if (res?.ok) { window.location.reload(); return; }
    const data = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(data?.error ?? "That didn't save. Please try again in a moment.");
    setSaving(false);
  }

  return (
    <form onSubmit={onSubmit} className="mx-auto mt-6 flex max-w-5xl flex-wrap items-center gap-x-1.5 text-sm text-ink-600">
      {offer === "previous" && <span>Prefer the previous layout?</span>}
      <button
        type="submit"
        disabled={saving}
        className="inline-flex min-h-11 sm:min-h-0 items-center rounded-sm font-medium underline underline-offset-4 hover:text-ink-950 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        {saving ? "Switching…" : offer === "previous" ? "Switch back" : "Try the new layout"}
      </button>
      {error && <span role="alert" className="text-danger-600">{error}</span>}
    </form>
  );
}
