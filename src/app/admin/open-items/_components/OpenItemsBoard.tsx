"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui";
import { formatDateTimeET } from "@/lib/datetime";
import type { OpenItemsSection } from "@/lib/openItems";

type State = { subject: string; title: string; sections: OpenItemsSection[]; footer: string; lastSentAt: string | null };

/** Today's open items email, read live, with "Send it to me now". */
export default function OpenItemsBoard() {
  const [s, setS] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/open-items", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "Couldn't read the open items.");
      setS(d as State);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the open items.");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const sendNow = async () => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/admin/open-items", { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "The email didn't go out.");
      setNote(`Sent to charlie@yachtpics.com: ${d.subject}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The email didn't go out.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5 flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <p className="text-label uppercase text-ink-500">Subject line</p>
          <p className="text-h2 text-ink-900 mt-1.5">{s ? s.subject : error ? "Not available" : "Reading…"}</p>
          {s && (
            <p className="text-xs text-ink-500 mt-1">
              {s.lastSentAt ? `Last sent ${formatDateTimeET(s.lastSentAt)}` : "Not sent yet"}
            </p>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={sendNow} disabled={busy}>
          {busy ? "Sending…" : "Send it to me now"}
        </Button>
      </div>

      {error && <p className="text-sm text-danger-700 bg-danger-50 border border-danger-200 rounded-ctl px-3 py-2">{error}</p>}
      {note && <p className="text-sm text-success-700 bg-success-50 border border-success-200 rounded-ctl px-3 py-2">{note}</p>}

      {s && (
        <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5">
          {s.sections.length === 0 ? (
            <p className="text-sm text-ink-900">Nothing open.</p>
          ) : (
            <>
              <p className="text-sm text-ink-700">{s.title}</p>
              {s.sections.map((sec) => (
                <section key={sec.heading} className="mt-6">
                  <h2 className="text-label uppercase text-ink-500">{sec.heading}</h2>
                  {sec.lines.length === 0 ? (
                    <p className="text-sm text-ink-500 mt-2">None.</p>
                  ) : (
                    <ul className="mt-1">
                      {sec.lines.map((l, i) => (
                        <li key={l.listingId ?? i} className="text-sm text-ink-900 py-2 border-b border-hairline last:border-0">
                          {l.listingId ? (
                            <Link
                              href={`/admin/listings/${l.listingId}`}
                              className="hover:text-accent-700 underline decoration-hairline-strong underline-offset-2 transition-colors duration-fast ease-quiet"
                            >
                              {l.text}
                            </Link>
                          ) : l.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </>
          )}
          <p className="text-xs text-ink-500 mt-6">{s.footer}</p>
        </div>
      )}
    </div>
  );
}
