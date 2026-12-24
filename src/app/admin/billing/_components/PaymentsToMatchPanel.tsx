"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button, Card, CardBody, Disclosure } from "@/components/ui";
import { boatSpecLine, fmtDate, fmtMoney } from "@/lib/books/types";
import { fromCents, planConfirm, toCents, type MatchInvoice } from "@/lib/books/bankMatch";
import type { AlertView, BankMatchView, PendingAlert } from "@/lib/books/bankAlerts";
import { booksCall, fieldClass } from "./booksApi";

const API = "/api/admin/books/bank-alerts";
const SUGGESTED_SKIP = "TDP0K";
const CHOICES = 25;

type Msg = { ok: boolean; text: string } | null;

/**
 * Billing → Payments to match. Each Zelle alert from the bank waits here with
 * the invoice it seems to pay; nothing is recorded until Confirm is pressed.
 */
export default function PaymentsToMatchPanel({ view }: { view: BankMatchView }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const done = (text: string, ok = true) => { setMsg({ ok, text }); router.refresh(); };

  const restore = async (id: string) => {
    const r = await booksCall(`${API}/${id}`, "PATCH", { action: "restore" });
    if (r.error) setMsg({ ok: false, text: r.error });
    else done("Moved back to waiting.");
  };
  const clearUnread = async (id: string) => {
    const r = await booksCall(`${API}/${id}`, "PATCH", { action: "dismiss" });
    if (r.error) setMsg({ ok: false, text: r.error });
    else done("Moved to Dismissed.");
  };

  return (
    <div className="space-y-6">
      {msg && (
        <p role="status" className={`rounded-card border px-5 py-3 text-sm ${msg.ok ? "border-success-200 bg-success-50 text-success-700" : "border-danger-200 bg-danger-50 text-danger-700"}`}>{msg.text}</p>
      )}

      {view.pending.length === 0 ? (
        <Card>
          <CardBody>
            <h2 className="text-h2 text-ink-900">Nothing waiting</h2>
            <p className="text-sm text-ink-500 mt-1">When a Zelle payment arrives it shows here with the invoice it looks like it pays. You confirm each one.</p>
          </CardBody>
        </Card>
      ) : (
        view.pending.map((a) => (
          // A new suggestion (another payment was just confirmed) starts the card fresh.
          <PendingCard key={a.id + "|" + a.match.proposed + "|" + a.match.candidates.map((c) => c.key).join(",")} alert={a} open={view.open} onDone={done} />
        ))
      )}

      <Card className="divide-y divide-hairline overflow-hidden">
        {view.unread.length > 0 && (
          <Disclosure id="pm-unread" title="Couldn't read these alerts" note={view.unread.length}>
            <div className="space-y-4 px-5 pb-5">
              <p className="text-small text-ink-500">The bank may have changed its wording. Check the amount in your bank email and record the payment on the invoice yourself.</p>
              {view.unread.map((a) => (
                <div key={a.id} className="space-y-2">
                  <p className="text-small text-ink-500">Arrived {fmtDate(a.receivedAt)}</p>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-ctl border border-hairline bg-ink-50 p-3 text-small text-ink-700">{a.text}</pre>
                  <Button size="sm" variant="secondary" onClick={() => clearUnread(a.id)}>Done with this one</Button>
                </div>
              ))}
            </div>
          </Disclosure>
        )}
        <Disclosure id="pm-confirmed" title="Confirmed" note={view.confirmed.length ? `last ${view.confirmed.length}` : "none"}>
          <AlertList items={view.confirmed} empty="Payments you confirm are listed here." action={(a) => (
            <span className="flex flex-wrap justify-end gap-x-3">
              {(view.confirmed.filter((c) => c.id === a.id)[0]?.invoices ?? []).map((i) => (
                <Link key={i.id} href={`/admin/billing/invoices/${i.id}`} className="py-2 text-sm font-medium text-accent-700 hover:underline">{i.number ?? "Invoice"}</Link>
              ))}
            </span>
          )} />
          <p className="px-5 pb-4 text-small text-ink-500">Confirmed one by mistake? Open the invoice and remove the payment. It comes back here to match again.</p>
        </Disclosure>
        <Disclosure id="pm-skipped" title="Skipped (own transfers)" note={view.skipped.length || "none"}>
          <AlertList items={view.skipped} empty="Transfers between your own accounts go here." action={(a) => <Button size="sm" variant="secondary" onClick={() => restore(a.id)}>Restore</Button>} />
        </Disclosure>
        <Disclosure id="pm-dismissed" title="Dismissed" note={view.dismissed.length || "none"}>
          <AlertList items={view.dismissed} empty="Payments you mark as not an invoice go here." action={(a) => <Button size="sm" variant="secondary" onClick={() => restore(a.id)}>Restore</Button>} />
        </Disclosure>
        <Disclosure id="pm-setup" title="Setup and adding by hand">
          <div className="space-y-8 px-5 pb-6 pt-1">
            <AddByHand onDone={done} />
            <Address address={view.address} />
            <SkipList key={view.skipPrefixes.join(",")} saved={view.skipPrefixes} onDone={done} />
          </div>
        </Disclosure>
      </Card>
    </div>
  );
}

function AlertList({ items, empty, action }: { items: AlertView[]; empty: string; action: (a: AlertView) => React.ReactNode }) {
  if (!items.length) return <p className="px-5 pb-4 text-sm text-ink-500">{empty}</p>;
  return (
    <ul className="divide-y divide-hairline px-5 pb-3">
      {items.map((a) => (
        <li key={a.id} className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0 text-sm">
            <p className="text-ink-900 break-words">{a.sender ?? "Alert that couldn't be read"}{a.amount != null && <span className="tabular-nums"> · {fmtMoney(a.amount)}</span>}</p>
            <p className="text-small text-ink-500 break-words">{[fmtDate(a.date ?? a.receivedAt), a.memo, a.note].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="shrink-0">{action(a)}</div>
        </li>
      ))}
    </ul>
  );
}

/** Number, client and boat, with what this payment does to it. */
function InvoiceLines({ inv, feeOff }: { inv: MatchInvoice; feeOff: boolean }) {
  return (
    <span className="block min-w-0 text-sm">
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-ink-900 break-words">{inv.number ?? "Invoice"}{inv.client_name ? ` · ${inv.client_name}` : ""}</span>
        <span className="shrink-0 tabular-nums text-ink-900">{fmtMoney(inv.balance_due)}</span>
      </span>
      <span className="flex items-baseline justify-between gap-3 text-small text-ink-500">
        <span className="break-words">{[inv.boat_name, boatSpecLine(inv)].filter(Boolean).join(" · ") || "No boat on this invoice"}</span>
        <span className="shrink-0">{feeOff ? "card fee waived" : inv.amount_paid > 0 ? "left to pay" : ""}</span>
      </span>
    </span>
  );
}

function PendingCard({ alert, open, onDone }: { alert: PendingAlert; open: MatchInvoice[]; onDone: (text: string, ok?: boolean) => void }) {
  const { match } = alert;
  const cents = toCents(alert.amount);
  const [picked, setPicked] = useState<string[]>(match.candidates.filter((c) => c.key === match.proposed)[0]?.invoiceIds ?? []);
  const [choosing, setChoosing] = useState(false);
  const [q, setQ] = useState("");
  const [part, setPart] = useState(false);
  const [receipt, setReceipt] = useState(true);
  const [dismissing, setDismissing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const byId = (id: string) => open.filter((i) => i.id === id)[0];
  const invs = picked.map(byId).filter(Boolean);
  const plan = planConfirm(cents, invs, part);
  const pickedKey = picked.join("+");
  const pick = (ids: string[]) => { setPicked(ids); setPart(false); setErr(null); };
  const isCandidate = match.candidates.some((c) => c.key === pickedKey);

  const found = useMemo(() => {
    if (!choosing) return [];
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return open.filter((i) => {
      const hay = [i.number, i.client_name, i.boat_name, i.boat_make, i.boat_model, i.stock_number, i.balance_due.toFixed(2)].join(" ").toLowerCase();
      return terms.every((t) => hay.indexOf(t.replace(/[$,]/g, "")) !== -1);
    });
  }, [choosing, q, open]);

  const confirm = async () => {
    setBusy(true); setErr(null);
    const r = await booksCall(`${API}/${alert.id}/confirm`, "POST", { invoice_ids: picked, part_payment: part, email_receipt: receipt });
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    const d = (r.data ?? {}) as { message?: string; receipt_failed?: boolean };
    onDone(d.message ?? "Payment recorded.", !d.receipt_failed);
  };
  const dismiss = async () => {
    setBusy(true); setErr(null);
    const r = await booksCall(`${API}/${alert.id}`, "PATCH", { action: "dismiss", note });
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    onDone("Moved to Dismissed.");
  };

  return (
    <Card>
      <div className="border-b border-hairline px-5 py-4 sm:px-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="min-w-0 break-words text-h2 text-ink-900">{alert.sender}</h2>
          <p className="shrink-0 text-xl font-light tabular-nums text-ink-900">{fmtMoney(alert.amount)}</p>
        </div>
        <p className="mt-1 text-sm text-ink-700 break-words">{fmtDate(alert.date)} · {alert.memo ? <>Memo: {alert.memo}</> : <span className="text-ink-500">no memo</span>}</p>
        <p className="mt-0.5 text-small text-ink-400 break-all">Confirmation {alert.confirmation}</p>
      </div>
      <CardBody className="space-y-4 !px-5 sm:!px-6">
        {match.outcome === "none" && !picked.length && <p className="text-sm text-ink-600">No open invoice for this amount.</p>}
        {match.outcome === "choose" && <p className="text-sm text-ink-600">{match.candidates.length} matches for this amount. Pick the right one.</p>}

        {match.candidates.length > 0 && (
          <div className="space-y-2" role="radiogroup" aria-label="Invoices for this amount">
            {match.candidates.map((c) => (
              <label key={c.key} className={`flex cursor-pointer items-start gap-3 rounded-ctl border p-3 ${c.key === pickedKey ? "border-accent-500 bg-accent-50" : "border-hairline-strong bg-white"}`}>
                <input type="radio" name={`pick-${alert.id}`} className="mt-1 h-4 w-4 accent-[#c39e4e]" checked={c.key === pickedKey} onChange={() => pick(c.invoiceIds)} />
                <span className="min-w-0 flex-1 space-y-2">
                  {c.invoiceIds.map((id) => {
                    const inv = byId(id);
                    return inv ? <InvoiceLines key={id} inv={inv} feeOff={c.feeOff && inv.card_fee_total > 0 && inv.amount_paid === 0} /> : null;
                  })}
                  {c.reasons.length > 0 && <span className="block text-small text-ink-600">{c.reasons.join(" · ")}</span>}
                </span>
              </label>
            ))}
          </div>
        )}

        {picked.length > 0 && !isCandidate && (
          <div className="space-y-2 rounded-ctl border border-accent-500 bg-accent-50 p-3">
            {invs.map((i) => <InvoiceLines key={i.id} inv={i} feeOff={plan.ok && plan.applied.some((x) => x.invoiceId === i.id && x.feeOff)} />)}
          </div>
        )}

        {picked.length > 0 && !plan.ok && <p className="text-sm text-ink-700">{plan.error}</p>}
        {(part || (!plan.ok && plan.canPart)) && picked.length > 0 && (
          <label className="flex cursor-pointer items-start gap-3 text-sm text-ink-900">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#c39e4e]" checked={part} onChange={(e) => setPart(e.target.checked)} />
            <span>
              Record as part payment
              {plan.ok && plan.part && (
                <span className="block text-small text-ink-500">
                  {plan.leavesCents ? `Leaves ${fmtMoney(fromCents(plan.leavesCents))} on the invoice.` : "This settles the invoice, with the rest of the card fee waived."}
                </span>
              )}
            </span>
          </label>
        )}

        {picked.length > 0 && plan.ok && (
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#c39e4e]" checked={receipt} onChange={(e) => setReceipt(e.target.checked)} />
            <span>
              <span className="block text-sm font-medium text-ink-900">Email receipt</span>
              <span className="block text-small text-ink-500">Once it&apos;s paid in full, sends the paid invoice to the same people the invoice went to.</span>
            </span>
          </label>
        )}

        {err && <p role="alert" className="text-sm text-danger-700">{err}</p>}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {(picked.length > 0 || match.candidates.length > 0) && (
            <Button onClick={confirm} disabled={busy || !plan.ok}>{busy ? "Saving…" : "Confirm"}</Button>
          )}
          <Button variant="secondary" onClick={() => setChoosing(!choosing)} aria-expanded={choosing} disabled={busy}>{match.candidates.length ? "Choose another invoice" : "Choose an invoice"}</Button>
          <Button variant="ghost" onClick={() => setDismissing(!dismissing)} aria-expanded={dismissing} disabled={busy}>Not an invoice</Button>
        </div>

        {dismissing && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input className={fieldClass} value={note} maxLength={500} placeholder="Note (optional)" aria-label="Note (optional)" onChange={(e) => setNote(e.target.value)} />
            <Button variant="secondary" onClick={dismiss} disabled={busy}>Dismiss this payment</Button>
          </div>
        )}

        {choosing && (
          <div className="space-y-2">
            <input className={fieldClass} value={q} placeholder="Search open invoices: number, client, boat or amount" aria-label="Search open invoices" onChange={(e) => setQ(e.target.value)} />
            <p className="text-small text-ink-500">Tick more than one if this payment covers several.</p>
            <div className="max-h-80 divide-y divide-hairline overflow-y-auto rounded-ctl border border-hairline">
              {found.length === 0 && <p className="p-3 text-sm text-ink-500">No open invoices found.</p>}
              {found.slice(0, CHOICES).map((i) => (
                <label key={i.id} className="flex cursor-pointer items-start gap-3 p-3 hover:bg-ink-50">
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-[#c39e4e]" checked={picked.indexOf(i.id) !== -1}
                    onChange={(e) => pick(e.target.checked ? picked.concat([i.id]) : picked.filter((x) => x !== i.id))} />
                  <span className="min-w-0 flex-1"><InvoiceLines inv={i} feeOff={false} /></span>
                </label>
              ))}
              {found.length > CHOICES && <p className="p-3 text-small text-ink-500">{found.length - CHOICES} more. Type to narrow the list.</p>}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function AddByHand({ onDone }: { onDone: (text: string) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setBusy(true); setErr(null);
    const r = await booksCall(API, "POST", { text });
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    setText("");
    onDone(((r.data ?? {}) as { message?: string }).message ?? "Added.");
  };
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold text-ink-900">Add an alert by hand</h4>
      <p className="text-small text-ink-500">Copy the text of the bank&apos;s email and paste it here, one alert at a time.</p>
      <textarea className={fieldClass} rows={4} value={text} aria-label="Alert text" onChange={(e) => setText(e.target.value)} />
      {err && <p role="alert" className="text-sm text-danger-700">{err}</p>}
      <Button size="sm" onClick={add} disabled={busy || !text.trim()}>{busy ? "Adding…" : "Add alert"}</Button>
    </section>
  );
}

function Address({ address }: { address: string | null }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!address) return;
    try { await navigator.clipboard.writeText(address); setCopied(true); } catch { window.prompt("Copy this address", address); }
  };
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold text-ink-900">Your private forwarding address</h4>
      {address ? (
        <>
          <p className="text-small text-ink-500">Forward the bank&apos;s &ldquo;You received money with Zelle&rdquo; emails here. Keep the address to yourself.</p>
          <p className="break-all rounded-ctl border border-hairline bg-ink-50 px-3 py-2 text-sm text-ink-900">{address}</p>
          <Button size="sm" variant="secondary" onClick={copy}>{copied ? "Copied" : "Copy address"}</Button>
        </>
      ) : (
        <p className="text-small text-ink-500">Forwarding isn&apos;t set up yet. Until then, add alerts by hand.</p>
      )}
    </section>
  );
}

function SkipList({ saved, onDone }: { saved: string[]; onDone: (text: string) => void }) {
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (list: string[]) => {
    setBusy(true); setErr(null);
    const r = await booksCall(`${API}/settings`, "PATCH", { skip_prefixes: list });
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    setAdd("");
    onDone("Saved. This applies to alerts that arrive from now on.");
  };
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-semibold text-ink-900">Skip my own transfers</h4>
      <p className="text-small text-ink-500">Alerts whose confirmation code starts with one of these go straight to Skipped.</p>
      <div className="flex flex-wrap gap-2">
        {saved.length === 0 && <span className="text-sm text-ink-500">None yet.</span>}
        {saved.map((p) => (
          <span key={p} className="inline-flex items-center gap-1 rounded-ctl border border-hairline-strong bg-white py-1 pl-3 pr-1 text-sm text-ink-900">
            {p}
            <button type="button" className="h-8 w-8 rounded-ctl text-ink-400 hover:bg-danger-50 hover:text-danger-700" aria-label={`Remove ${p}`} disabled={busy} onClick={() => save(saved.filter((x) => x !== p))}>×</button>
          </span>
        ))}
      </div>
      <div className="flex max-w-xs items-center gap-2">
        <input className={fieldClass} value={add} maxLength={20} placeholder={`e.g. ${SUGGESTED_SKIP}`} aria-label="Start of the confirmation code" onChange={(e) => setAdd(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && add.trim()) { e.preventDefault(); save(saved.concat([add])); } }} />
        <Button size="sm" variant="secondary" onClick={() => save(saved.concat([add]))} disabled={busy || !add.trim()}>Add</Button>
      </div>
      {saved.indexOf(SUGGESTED_SKIP) === -1 && (
        <Button size="sm" variant="ghost" className="-ml-3" onClick={() => save(saved.concat([SUGGESTED_SKIP]))} disabled={busy}>Add {SUGGESTED_SKIP} (transfers from TD)</Button>
      )}
      {err && <p role="alert" className="text-sm text-danger-700">{err}</p>}
    </section>
  );
}
