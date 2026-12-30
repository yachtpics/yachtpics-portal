/**
 * Offline checks for the one-tap "Ask a question" form (src/lib/knownClient.ts,
 * Dec 30 2026): the rules, then the real route against a small in-memory
 * stand-in for Supabase and Resend. No network, no database, sends nothing.
 *
 *   npx tsx scripts/known_client_ask_check.ts
 */
import { NextRequest } from "next/server";
import { askLabel, inquiryForm, inquiryFrom, maskEmail, sendingAs, type KnownSend } from "../src/lib/knownClient";

let failures = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got:  ${JSON.stringify(got)}\n     want: ${JSON.stringify(want)}`}`);
}

// ── which form, and the button ──
check("sent link: short form", inquiryForm(true, false), "ask");
check("sent link, 'Not you?': full form", inquiryForm(true, true), "full");
check("everyone else: full form", [inquiryForm(false, false), inquiryForm(false, true)], ["full", "full"]);
check("button", [askLabel("Charlie"), askLabel("  "), askLabel(null)], ["Ask Charlie a question", "Ask a question", "Ask a question"]);

// ── what a reader is shown ──
check("masked", [maskEmail("jane@gmail.com"), maskEmail("j@x.example"), maskEmail("ab@x.example"), maskEmail("nonsense")],
  ["j•••@gmail.com", "•••@x.example", "a•••@x.example", "•••"]);
const JANE: KnownSend = { client_name: "Jane Doe", client_email: "jane.doe@example.com" };
const as = (client_name: string | null) => sendingAs({ ...JANE, client_name });
check("first name only", as(" Jane  Doe "), "Jane");
check("no usable first name: masked address", [null, " ", "Mr. Smith", "Doe, Jane", "jane.doe@example.com"].map(as), Array(5).fill("j•••@example.com"));

// ── what is saved ──
const forged = { ask: true, message: " Is she available? ", name: "Mallory", email: "mallory@example.com", phone: "1", source: "qr" };
check("short form: identity from the send record only", inquiryFrom(forged, JANE),
  { ok: true, inquiry: { name: "Jane Doe", email: "jane.doe@example.com", phone: "", message: "Is she available?", source: "send" } });
check("short form, no name on the send: the address", (inquiryFrom(forged, { ...JANE, client_name: null }) as { inquiry: { name: string } }).inquiry.name, "jane.doe@example.com");
check("short form, unknown link: asks for details, never uses the body's", inquiryFrom(forged, null), { ok: false, error: "Please add your name and email.", needDetails: true });
check("short form needs a message", inquiryFrom({ ask: true, message: " " }, JANE).ok, false);
const typed = { name: "Tom", email: "tom@example.com", phone: "", message: "Hello", source: "send" };
check("full form from a sent link: what was typed, not the send record", inquiryFrom(typed, JANE),
  { ok: true, inquiry: { name: "Tom", email: "tom@example.com", phone: "", message: "Hello", source: "link" } });
check("other sources untouched", ["qr", "flibs26", "yp_card", undefined].map((source) => (inquiryFrom({ ...typed, source }, null) as { inquiry: { source: string } }).inquiry.source),
  ["qr", "flibs26", "yp_card", "slideshow"]);
check("full form still needs a name and email", [inquiryFrom({ ...typed, name: "" }, JANE).ok, inquiryFrom({ ...typed, email: "tom" }, JANE).ok], [false, false]);

// ── the real route ──
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {
  listings: [
    { id: "l1", broker_id: "b1", vessel_name: "Sea Glass", slideshow_slug: "sea-glass", slideshow_published: true },
    { id: "l2", broker_id: "b1", vessel_name: "Other", slideshow_slug: "other", slideshow_published: true },
    { id: "l9", broker_id: "demo", vessel_name: "Sample", slideshow_slug: "sample", slideshow_published: true },
  ],
  client_sends: [
    { token: "aaa1", listing_id: "l1", ...JANE, bounced_at: null },
    { token: "bbb2", listing_id: "l1", ...JANE, bounced_at: "2026-12-01T00:00:00Z" },
    { token: "ddd4", listing_id: "l9", ...JANE, bounced_at: null },
  ],
  demo_accounts: [{ user_id: "demo", email: "demo@yachtpics.com", listing_id: "l9", source_listing_id: null, writable: false }],
  profiles: [{ id: "b1", first_name: "Eleanor", display_email: "eleanor@example.com" }],
  listing_leads: [],
};
let mails: Row[] = [];
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
process.env.RESEND_API_KEY = "test";
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  if (url.hostname === "api.resend.com") { mails.push(JSON.parse(String(init?.body))); return json({ id: "m" }); }
  if (url.hostname !== "db.example") throw new Error(`unexpected request to ${url.hostname}`);
  const table = url.pathname.split("/").pop() ?? "";
  if ((init?.method ?? "GET") === "POST") { (db[table] = db[table] ?? []).push(JSON.parse(String(init?.body))); return json(null, 201); }
  let rows = db[table] ?? [];
  url.searchParams.forEach((v, k) => {
    if (v.indexOf("eq.") === 0) rows = rows.filter((r) => String(r[k]) === v.slice(3));
    if (v.indexOf("in.(") === 0) { const any = v.slice(4, -1).split(","); rows = rows.filter((r) => any.indexOf(String(r[k])) >= 0); }
  });
  const one = (new Headers(init?.headers).get("accept") ?? "").indexOf("pgrst.object") >= 0;
  if (!one) return json(rows);
  return rows.length === 1 ? json(rows[0]) : json({ code: "PGRST116", message: "no rows", details: "The result contains 0 rows" }, 406);
}) as typeof fetch;

async function main() {
  const { GET, POST } = await import("../src/app/api/s/[slug]/inquire/route");
  const who = async (slug: string, t: string) => (await GET(new NextRequest(`https://portal.example/api/s/${slug}/inquire?t=${t}`), { params: { slug } })).json();
  const post = async (slug: string, body: unknown) => {
    db.listing_leads = []; mails = [];
    const r = await POST(new NextRequest(`https://portal.example/api/s/${slug}/inquire`, { method: "POST", body: JSON.stringify(body) }), { params: { slug } });
    return { status: r.status, body: await r.json() };
  };

  check("GET: a first name and nothing else", await who("sea-glass", "aaa1"), { as: "Jane" });
  check("GET: bounced, wrong boat, unknown, none, demo: full form",
    [await who("sea-glass", "bbb2"), await who("other", "aaa1"), await who("sea-glass", "zzz"), await who("sea-glass", ""), await who("sample", "ddd4")], Array(5).fill({ as: null }));

  const ok = await post("sea-glass", { ...forged, sendToken: "aaa1" });
  const lead = db.listing_leads[0] ?? {};
  check("ask: saved as the client it was sent to", [ok.status, ok.body, lead.name, lead.email, lead.phone, lead.message, lead.source],
    [200, { success: true }, "Jane Doe", "jane.doe@example.com", null, "Is she available?", "send"]);
  check("ask: the broker's email", [mails.length, mails[0]?.to, mails[0]?.reply_to, String(mails[0]?.html).indexOf("Someone just reached out from the slideshow link sent to them.") > 0],
    [1, "eleanor@example.com", "jane.doe@example.com", true]);
  check("ask: the page is not told the client's details", JSON.stringify(ok.body).indexOf("jane") < 0, true);

  for (const [slug, sendToken] of [["other", "aaa1"], ["sea-glass", "bbb2"], ["sea-glass", "zzz"], ["sea-glass", undefined]] as const) {
    const r = await post(slug, { ...forged, sendToken });
    check(`ask with ${sendToken} on ${slug}: refused, asks for details`, [r.status, r.body.needDetails, db.listing_leads.length, mails.length], [400, true, 0, 0]);
  }

  const fwd = await post("sea-glass", { ...typed, sendToken: "aaa1" });
  check("forwarded reader, full form: saved as typed", [fwd.status, db.listing_leads[0]?.name, db.listing_leads[0]?.email, db.listing_leads[0]?.source, mails[0]?.reply_to],
    [200, "Tom", "tom@example.com", "link", "tom@example.com"]);
  const qr = await post("sea-glass", { ...typed, source: "qr" });
  check("dock card scan as before", [qr.status, db.listing_leads[0]?.source, String(mails[0]?.html).indexOf("Someone just reached out from your slideshow.") > 0], [200, "qr", true]);
  for (const body of [{ ...forged, sendToken: "ddd4" }, typed]) {
    const r = await post("sample", body);
    check("demo boat: thanks, nothing stored or sent", [r.status, r.body, db.listing_leads.length, mails.length], [200, { success: true }, 0, 0]);
  }

  console.log(failures ? `\n${failures} failed` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
}
main();
