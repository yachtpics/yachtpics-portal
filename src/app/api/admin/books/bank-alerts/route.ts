import { NextRequest, NextResponse } from "next/server";
import { bad, dbError } from "@/lib/books/api";
import { requireBankAlerts } from "@/lib/books/bankAuth";
import { storeAlert } from "@/lib/books/bankAlerts";
import { countAlerts, parseAlertText } from "@/lib/books/bankMatch";

export const runtime = "nodejs";

const WHERE: Record<string, string> = { pending: "waiting to be matched", confirmed: "under Confirmed", dismissed: "under Dismissed", skipped: "under Skipped" };

// POST { text } — add one alert by hand. Read and checked exactly like a forwarded one.
export async function POST(req: NextRequest) {
  const auth = await requireBankAlerts();
  if (auth.error) return auth.error;
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return bad("Paste the text of the alert first.");
  if (text.length > 100000) return bad("That's too long. Paste just the alert.");
  if (countAlerts(text) > 1) return bad("That looks like more than one alert. Paste them one at a time.");
  const alert = parseAlertText(text);
  if (!alert) return bad("Couldn't read that. Paste the whole alert, from the sender's name down to \"We deposited the money\".");
  const r = await storeAlert(auth.admin, auth.settings, alert, text, null);
  if (r.result === "error") return dbError(r.error);
  const message =
    r.result === "duplicate" ? `You already have this one${r.status && WHERE[r.status] ? `, ${WHERE[r.status]}` : ""}. Nothing was added.`
    : r.result === "skipped" ? "Added under Skipped, because it's one of your own transfers."
    : "Added.";
  return NextResponse.json({ ok: true, result: r.result, message });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
