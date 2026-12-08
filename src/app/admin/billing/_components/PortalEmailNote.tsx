"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import type { PortalEmailHint } from "@/lib/books/types";
import { booksCall } from "./booksApi";

/**
 * One quiet line when a linked client would be billed at an address that
 * isn't the broker's Portal email: "Spencer's Portal account uses x@y.com."
 * with "Use it". Nothing changes until it's clicked. Used in Billing → Clients
 * (client edit view) and on the invoice editor. Key it by client id.
 */
export default function PortalEmailNote({
  clientId,
  hint,
  onApplied,
}: {
  clientId: string;
  hint: PortalEmailHint | null | undefined;
  onApplied?: (email: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (done) return <p className="text-small text-success-700">Billing email updated to {done}.</p>;
  if (!hint) return null;

  const who = hint.firstName ? `${hint.firstName}’s Portal account` : "The linked Portal account";

  const useIt = async () => {
    setBusy(true);
    setError(null);
    const r = await booksCall(`/api/admin/books/clients/${clientId}/portal-email`, "POST", { email: hint.portalEmail });
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    const email = typeof r.data?.email === "string" ? r.data.email : hint.portalEmail;
    setDone(email);
    if (onApplied) onApplied(email);
  };

  return (
    <div className="rounded-ctl border border-hairline bg-ink-50 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-small text-ink-700 min-w-0 break-words">
          {who} uses <span className="font-medium text-ink-900">{hint.portalEmail}</span>.
        </p>
        <Button size="sm" variant="secondary" onClick={useIt} disabled={busy}>{busy ? "Updating…" : "Use it"}</Button>
      </div>
      {error && <p className="text-small text-danger-700 mt-1">{error}</p>}
    </div>
  );
}
