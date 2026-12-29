"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, Input, Label } from "@/components/ui";
import type { ReviewKind } from "@/lib/demo";

const ENDPOINT = "/api/admin/meta-review/seed";

type State = { exists: boolean; email: string; hasListing: boolean; hasReel: boolean; reelKey: string | null };
type SeedAnswer = { ok?: boolean; error?: string; email?: string; steps?: string[]; reelBytes?: number | null };

/** One review account: what exists now, and the form that creates or resets it. */
export default function ReviewAccount({ kind, giveTo }: { kind: ReviewKind; giveTo: string }) {
  const [state, setState] = useState<State | null>(null);
  const [stateError, setStateError] = useState<string | null>(null);
  const [reelKey, setReelKey] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; steps: string[] } | null>(null);

  const load = useCallback(async () => {
    setStateError(null);
    try {
      const res = await fetch(`${ENDPOINT}?kind=${kind}`, { cache: "no-store" });
      const data = (await res.json()) as State & { error?: string };
      if (!res.ok) throw new Error(data.error || "");
      setState(data);
      // Prefill only: never replace what's already typed.
      setReelKey((typed) => typed || data.reelKey || "");
    } catch (e) {
      setStateError((e instanceof Error && e.message) || "Couldn't check the account. Reload the page to try again.");
    }
  }, [kind]);

  useEffect(() => { void load(); }, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, password, reelKey }),
      });
      const data = (await res.json().catch(() => null)) as SeedAnswer | null;
      if (res.ok && data?.ok) {
        setDone({ email: data.email ?? "", steps: data.steps ?? [] });
        setPassword("");
        setShow(false);
      } else {
        setError(data?.error || "It didn't finish. Press the button again; running it twice is safe.");
      }
    } catch {
      setError("The connection dropped before it finished. Press the button again; running it twice is safe.");
    }
    setBusy(false);
    void load();
  }

  return (
    <div className="space-y-5">
      <div className="rounded-card border border-hairline bg-white p-5">
        <h3 className="text-sm font-semibold text-ink-900 mb-3">Right now</h3>
        {stateError ? (
          <p className="text-sm text-danger-700" role="alert">{stateError}</p>
        ) : !state ? (
          <p className="text-sm text-ink-500">Checking…</p>
        ) : (
          <dl className="space-y-2 text-sm">
            <Row name="Account" value={state.exists ? `Ready: ${state.email}` : "Not created yet"} />
            <Row name="Sample boat" value={state.hasListing ? "Ready" : "Not created yet"} />
            <Row name="Sample reel" value={state.hasReel && state.reelKey ? state.reelKey : "Not set yet"} />
          </dl>
        )}
      </div>

      <form onSubmit={submit} className="rounded-card border border-hairline bg-white p-5 space-y-4">
        <div>
          <Label htmlFor={`${kind}-reel-key`} className="mb-1.5">Sample reel file</Label>
          <Input id={`${kind}-reel-key`} value={reelKey} onChange={(e) => setReelKey(e.target.value)} placeholder="reel-service/…/….mp4"
            autoComplete="off" spellCheck={false} disabled={busy} required />
        </div>
        <div>
          <Label htmlFor={`${kind}-review-password`} className="mb-1.5">Password for the reviewers</Label>
          <div className="flex gap-2">
            <Input id={`${kind}-review-password`} type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password" spellCheck={false} disabled={busy} required aria-describedby={`${kind}-review-password-help`} />
            <Button variant="secondary" onClick={() => setShow((s) => !s)} aria-controls={`${kind}-review-password`}
              aria-label={show ? "Hide password" : "Show password"}>
              {show ? "Hide" : "Show"}
            </Button>
          </div>
          <p id={`${kind}-review-password-help`} className="mt-1.5 text-xs text-ink-500">
            At least 12 characters. {giveTo} It is stored only as a login password.
          </p>
        </div>
        <Button type="submit" disabled={busy}>{busy ? "Working…" : "Create or reset the account"}</Button>
        {busy && <p className="text-sm text-ink-600" role="status">This can take a few minutes. Keep this page open.</p>}
        {error && <p className="text-sm text-danger-700" role="alert">{error}</p>}
        {done && (
          <div className="border-t border-hairline pt-4 space-y-3" role="status">
            <p className="text-sm font-semibold text-success-700">Done.</p>
            <ul className="list-disc pl-5 text-sm text-ink-700 space-y-1">
              {done.steps.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
            <p className="text-sm text-ink-800">
              Sign in at https://portal.yachtpics.com/auth/login as {done.email} with the password you just typed to check it.
            </p>
          </div>
        )}
      </form>
    </div>
  );
}

function Row({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
      <dt className="text-ink-500 sm:w-28 shrink-0">{name}</dt>
      <dd className="text-ink-900 min-w-0 break-all">{value}</dd>
    </div>
  );
}
