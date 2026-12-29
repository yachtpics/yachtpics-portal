"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Props = { /** The built issue; null = none yet. */ sendOn: string | null; status: string | null; sendLabel: string; canTest: boolean; enabled: boolean; testTo: string };

export default function DigestControls({ sendOn, status, sendLabel, canTest, enabled, testTo }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const approved = status === "approved";
  const open = enabled && !!sendOn && (status === "ready" || approved);

  async function call(action: "test" | "approve" | "hold") {
    setBusy(action);
    setNote(null);
    try {
      const res = await fetch("/api/admin/digest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, sendOn }) });
      const d = (await res.json().catch(() => ({}))) as { error?: string; to?: string };
      if (!res.ok) throw new Error(d.error ?? "Something went wrong.");
      setNote({ ok: true, text: action === "test" ? `Test sent to ${d.to}.` : action === "approve" ? `Approved. It goes out ${sendLabel}.` : "On hold. It will not be sent unless you approve it again." });
      if (action !== "test") router.refresh();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5 space-y-3">
      <div className="flex flex-wrap gap-2">
        <button onClick={() => call("test")} disabled={!!busy || !canTest} className="bg-ink-950 hover:bg-ink-800 text-white text-sm font-semibold px-4 py-2 rounded-ctl transition-colors duration-fast ease-quiet disabled:opacity-50">
          {busy === "test" ? "Sending…" : "Send me a test"}
        </button>
        {approved ? (
          <button onClick={() => call("hold")} disabled={!!busy || !open} className="bg-white border border-hairline-strong text-ink-600 hover:border-ink-400 text-sm font-semibold px-4 py-2 rounded-ctl transition-colors duration-fast ease-quiet disabled:opacity-50">Hold this issue</button>
        ) : (
          <button onClick={() => call("approve")} disabled={!!busy || !open} className="bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-4 py-2 rounded-ctl transition-colors duration-fast ease-quiet disabled:opacity-50">
            {busy === "approve" ? "Saving…" : "Approve this week’s issue"}
          </button>
        )}
      </div>
      <p className="text-sm text-ink-600">The test goes only to {testTo}. {open ? (approved ? `Approved: goes out ${sendLabel}.` : `Without your approval by ${sendLabel}, this issue is skipped.`) : "There is no issue to approve right now."}</p>
      {note && <p role="status" className={`text-sm ${note.ok ? "text-success-700" : "text-danger-700"}`}>{note.text}</p>}
    </div>
  );
}
