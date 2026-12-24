import Link from "next/link";
import { requireAdminPage } from "@/lib/requireAdminPage";
import { booksServiceClient, isMissingBillingTable, lookupBillingStaff, type BillingStaff } from "@/lib/books/staff";
import { findDupeGroups } from "@/lib/books/dupes";
import { portalEmailHints } from "@/lib/books/portalEmail";
import {
  BRAND_LABEL,
  type BillingBrand,
  type BillingClient,
  type BillingItem,
  type BillingStaffRow,
  type BrandKey,
  type ReminderSchedule,
  type StaffBrand,
  type StaffView,
} from "@/lib/books/types";
import { Card, CardBody } from "@/components/ui";
import ClientsPanel from "./_components/ClientsPanel";
import CatalogPanel from "./_components/CatalogPanel";
import SettingsPanel from "./_components/SettingsPanel";
import ReminderSettings from "./_components/ReminderSettings";
import OnlinePaymentSettings from "./_components/OnlinePaymentSettings";
import { loadProcessor, processorView } from "@/lib/books/onlinePayments";
import InvoicesPanel from "./_components/InvoicesPanel";
import DashboardPanel from "./_components/DashboardPanel";
import PaymentsToMatchPanel from "./_components/PaymentsToMatchPanel";
import { countPendingAlerts, loadBankMatchView, loadBankSettings } from "@/lib/books/bankAlerts";
import NewInvoiceButton from "./_components/NewInvoiceButton";
import { buildDashboard, listInvoices, type RangePreset } from "@/lib/books/reports";
import { isMissingColumn } from "@/lib/books/invoices";
import { isDate } from "@/lib/books/api";
import { INVOICING_NOT_READY, cleanReminderDays, fmtMoney } from "@/lib/books/types";

export const dynamic = "force-dynamic";

/**
 * Billing (Portal). Admin-only, and only for logins in billing_staff
 * (Charlie: YachtPics + YPDesigns, owner; Samantha: YachtPics). Not the
 * broker subscription page (/dashboard/billing). Each login sees only its
 * own invoices. Before a migration is applied the affected tab says
 * "not switched on yet" and the rest keeps working.
 */

type Tab = "overview" | "invoices" | "payments" | "dashboard" | "clients" | "catalog" | "settings";
// Settings is open to every login since payment reminders (20261108): each
// login sets its own reminder schedule and online payments there. Everything else on that tab
// (brands, logins, backups, Zoho re-pull) is still rendered for the owner only.
const TABS: { key: Tab; label: string; ownerOnly?: boolean }[] = [
  { key: "overview", label: "Overview" },
  { key: "invoices", label: "Invoices" },
  // Shown only to logins with it switched on (billing_bank_alert_settings, 20261224).
  { key: "payments", label: "Payments to match" },
  { key: "dashboard", label: "Dashboard" },
  { key: "clients", label: "Clients" },
  { key: "catalog", label: "Catalog" },
  { key: "settings", label: "Settings" },
];

function Shell({ children, subtitle }: { children: React.ReactNode; subtitle?: string }) {
  return (
    <div className="px-4 sm:px-6 py-8 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-display text-ink-900">Billing</h1>
        <p className="text-ink-500 mt-1 text-sm">{subtitle ?? "Clients, items and brands for your invoices."}</p>
      </div>
      {children}
    </div>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <Shell>
      <Card>
        <CardBody>
          <p className="label-caps mb-2">Billing</p>
          <h2 className="text-h2 text-ink-900">{title}</h2>
          <p className="text-sm text-ink-500 mt-1 max-w-xl">{body}</p>
        </CardBody>
      </Card>
    </Shell>
  );
}

export default async function BillingPage({ searchParams }: { searchParams: { tab?: string; brand?: string; range?: string; from?: string; to?: string } }) {
  // Role check lives in the page, not only the layout — see requireAdminPage.
  const { userId } = await requireAdminPage();
  const admin = booksServiceClient();
  const found = await lookupBillingStaff(admin, userId);

  if (found.state === "not_ready") {
    return (
      <Notice
        title="Not switched on yet"
        body="Billing is built but its tables haven't been added to the database. Once the billing migration and the Zoho seed are run, your clients, items and brands appear here."
      />
    );
  }
  if (found.state === "not_staff") {
    return <Notice title="No book for this login" body="Billing is set up per login. Ask Charlie to add you if you raise invoices." />;
  }
  if (found.state === "error") {
    return <Notice title="Billing couldn't load" body={found.message} />;
  }

  const staff: BillingStaff = found.staff;
  const view: StaffView = { ...staff };
  // Null before migration 20261224, or for a login without it: the tab stays hidden.
  const bank = await loadBankSettings(admin, staff.profileId);
  const bankOn = !!bank && bank.enabled;
  const waiting = bankOn ? await countPendingAlerts(admin, staff.profileId) : 0;
  const tabs = TABS.filter((t) => (!t.ownerOnly || staff.isOwner) && (t.key !== "payments" || bankOn));
  const tab: Tab = tabs.some((t) => t.key === searchParams.tab) ? (searchParams.tab as Tab) : "invoices";
  const brand: BrandKey = staff.brands.indexOf(searchParams.brand as BrandKey) !== -1 ? (searchParams.brand as BrandKey) : staff.brands[0] ?? "yachtpics";
  const qs = (t: Tab) => `/admin/billing?tab=${t}${staff.brands.length > 1 && t !== "invoices" && t !== "payments" && t !== "dashboard" ? `&brand=${brand}` : ""}`;

  let content: React.ReactNode = null;

  if (tab === "overview") {
    const [{ data: brandRows }, clientCount, itemRows] = await Promise.all([
      admin.from("billing_brands").select("*").in("key", staff.brands),
      admin.from("billing_clients").select("id", { count: "exact", head: true }).eq("status", "active"),
      admin.from("billing_items").select("brand, active, brand_confirmed").range(0, 4999),
    ]);
    const b = ((brandRows ?? []) as BillingBrand[]).filter((r) => r.key === brand)[0];
    const items = ((itemRows.data ?? []) as Pick<BillingItem, "brand" | "active" | "brand_confirmed">[]).filter(
      (i) => i.brand === "both" || staff.brands.indexOf(i.brand) !== -1
    );
    const brandItems = items.filter((i) => i.active && (i.brand === brand || i.brand === "both")).length;
    const unconfirmed = staff.isOwner ? items.filter((i) => i.active && !i.brand_confirmed).length : 0;
    const month = await buildDashboard(admin, staff, { preset: "month", brand });
    const last = month.dash ? month.dash.buckets[month.dash.buckets.length - 1] : null;

    content = (
      <div className="space-y-6">
        <Card>
          <CardBody className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="h-12 w-12 rounded-ctl bg-ink-950 flex items-center justify-center shrink-0 overflow-hidden">
                {b?.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.logo_url} alt="" className="max-h-8 max-w-[2.5rem] object-contain" />
                ) : (
                  <span className="text-white text-xs font-light tracking-caps-wide">{(b?.invoice_prefix ?? "").slice(0, 3)}</span>
                )}
              </div>
              <div className="min-w-0">
                <p className="label-caps">{b?.legal_name ?? "YachtPics Enterprises LLC"}</p>
                <h2 className="text-h1 text-ink-900">{b?.display_name ?? BRAND_LABEL[brand]}</h2>
                <p className="text-small text-ink-500">
                  {[b?.website, b?.phone].filter(Boolean).join(" · ")}
                  {b?.invoice_prefix ? ` · invoices ${b.invoice_prefix}-0001…` : ""}
                </p>
              </div>
            </div>
            <div className="rule" />
            {month.dash ? (
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
                <div className="grid grid-cols-3 gap-4 sm:gap-8">
                  <Link href={`/admin/billing?tab=invoices`} className="block">
                    <p className="label-caps">Outstanding</p>
                    <p className="text-2xl font-light tabular-nums text-ink-900">{fmtMoney(month.dash.totals.outstanding)}</p>
                  </Link>
                  <Link href={`/admin/billing?tab=dashboard&brand=${brand}`} className="block">
                    <p className="label-caps">Overdue</p>
                    <p className={`text-2xl font-light tabular-nums ${month.dash.totals.overdue ? "text-danger-700" : "text-ink-900"}`}>{fmtMoney(month.dash.totals.overdue)}</p>
                  </Link>
                  <Link href={`/admin/billing?tab=dashboard&brand=${brand}`} className="block">
                    <p className="label-caps">Paid this month</p>
                    <p className="text-2xl font-light tabular-nums text-ink-900">{fmtMoney(last ? last.paid : 0)}</p>
                  </Link>
                </div>
                <NewInvoiceButton brand={brand} />
              </div>
            ) : (
              <p className="text-sm text-ink-600">{INVOICING_NOT_READY} Clients, items and brands below work already.</p>
            )}
          </CardBody>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-3 border border-hairline rounded-card bg-white shadow-elev-1 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
          <Link href={qs("clients")} className="px-6 py-5 hover:bg-ink-50 transition-colors duration-base ease-quiet">
            <p className="label-caps">Active clients</p>
            <p className="text-3xl font-light tabular-nums text-ink-900 mt-1">{clientCount.count ?? 0}</p>
            <p className="text-small text-ink-500 mt-0.5">Shared by both logins</p>
          </Link>
          <Link href={qs("catalog")} className="px-6 py-5 hover:bg-ink-50 transition-colors duration-base ease-quiet">
            <p className="label-caps">{BRAND_LABEL[brand]} items</p>
            <p className="text-3xl font-light tabular-nums text-ink-900 mt-1">{brandItems}</p>
            <p className="text-small text-ink-500 mt-0.5">Including items for both brands</p>
          </Link>
          <div className="px-6 py-5">
            <p className="label-caps">Card fee on your invoices</p>
            <p className="text-3xl font-light tabular-nums text-ink-900 mt-1">{Math.round(staff.cardFeeRate * 1000) / 10}%</p>
            <p className="text-small text-ink-500 mt-0.5">
              {unconfirmed ? (
                <Link href={qs("catalog")} className="text-accent-700 hover:underline">{unconfirmed} items need their brand confirmed</Link>
              ) : (
                "Shown as its own line, as now"
              )}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (tab === "invoices") {
    // Tests come along; the panel hides them unless "Show tests" is on.
    const { rows, error } = await listInvoices(admin, staff, { tests: true });
    content = error ? (
      <Card><CardBody><p className="text-sm text-ink-600">{isMissingBillingTable(error) ? INVOICING_NOT_READY : error.message}</p></CardBody></Card>
    ) : (
      <InvoicesPanel rows={rows} staff={view} defaultBrand={brand} />
    );
  }

  if (tab === "payments" && bank) {
    try {
      content = <PaymentsToMatchPanel view={await loadBankMatchView(admin, staff, bank)} />;
    } catch (e) {
      content = <Card><CardBody><p className="text-sm text-ink-600">Payments to match couldn&apos;t load: {e instanceof Error ? e.message : "unknown error"}</p></CardBody></Card>;
    }
  }

  if (tab === "dashboard") {
    const preset = (["month", "quarter", "year", "custom"].indexOf(searchParams.range ?? "") !== -1 ? searchParams.range : "month") as RangePreset;
    const dBrand = staff.brands.indexOf(searchParams.brand as BrandKey) !== -1 ? (searchParams.brand as BrandKey) : "";
    const { dash, error } = await buildDashboard(admin, staff, {
      preset,
      from: isDate(searchParams.from) ? searchParams.from : undefined,
      to: isDate(searchParams.to) ? searchParams.to : undefined,
      brand: dBrand,
    });
    content = !dash ? (
      <Card><CardBody><p className="text-sm text-ink-600">{error && !isMissingBillingTable(error) ? error.message : INVOICING_NOT_READY}</p></CardBody></Card>
    ) : (
      <DashboardPanel dash={dash} preset={preset === "custom" && !(isDate(searchParams.from) && isDate(searchParams.to)) ? "month" : preset} brand={dBrand} brands={staff.brands} />
    );
  }

  if (tab === "clients") {
    const CLIENT_COLS = "id, display_name, company_name, first_name, last_name, email, phone, mobile, status, notes, broker_profile_id, zoho_contact_id, zoho_merged_ids, zoho_open_balance, created_at";
    const listClients = (cols: string) => admin.from("billing_clients").select(cols).order("display_name").range(0, 4999);
    const [firstTry, { data: dismissed }] = await Promise.all([
      listClients(CLIENT_COLS + ", online_pay"),
      admin.from("billing_client_dupe_dismissals").select("client_a, client_b").range(0, 9999),
    ]);
    // Before 20261109 there's no online_pay column: read without it (every client counts as on).
    const { data: clientRows, error } = firstTry.error && isMissingColumn(firstTry.error) ? await listClients(CLIENT_COLS) : firstTry;
    if (error && !isMissingBillingTable(error)) content = <p className="text-sm text-danger-700">{error.message}</p>;
    const clients = (clientRows ?? []) as unknown as BillingClient[];
    const brokerIds: string[] = [];
    clients.forEach((c) => { if (c.broker_profile_id && brokerIds.indexOf(c.broker_profile_id) === -1) brokerIds.push(c.broker_profile_id); });
    const brokerNames: Record<string, string> = {};
    for (let i = 0; i < brokerIds.length; i += 150) {
      const { data } = await admin.from("profiles").select("id, first_name, last_name").in("id", brokerIds.slice(i, i + 150));
      (data ?? []).forEach((p: { id: string; first_name: string | null; last_name: string | null }) => {
        brokerNames[p.id] = [p.first_name, p.last_name].filter(Boolean).join(" ") || "Portal login";
      });
    }
    const groups = staff.isOwner ? findDupeGroups(clients, (dismissed ?? []) as { client_a: string; client_b: string }[]) : [];
    // Linked, active clients whose email isn't the broker's Portal email (billing staff only).
    const portalHints = await portalEmailHints(admin, clients.filter((c) => c.status === "active"));
    if (!content) content = <ClientsPanel clients={clients} brokerNames={brokerNames} dupeGroups={groups} staff={view} portalHints={portalHints} />;
  }

  if (tab === "catalog") {
    const [{ data: itemRows, error }, { data: taxRows }] = await Promise.all([
      admin
        .from("billing_items")
        .select("id, brand, name, description, rate, unit, kind, taxable, tax_exempt_reason, brand_confirmed, active, sort_order, zoho_item_id")
        .order("sort_order")
        .order("name")
        .range(0, 4999),
      admin.from("billing_tax_rates").select("name, rate, is_default").eq("active", true),
    ]);
    const items = ((itemRows ?? []) as BillingItem[])
      .filter((i) => i.brand === "both" || staff.brands.indexOf(i.brand) !== -1)
      .map((i) => ({ ...i, rate: Number(i.rate) }));
    const tax = ((taxRows ?? []) as { name: string; rate: number; is_default: boolean }[]).filter((t) => t.is_default)[0] ?? null;
    content = error ? (
      <p className="text-sm text-danger-700">{error.message}</p>
    ) : (
      <CatalogPanel
        key={brand}
        items={items}
        staff={view}
        initialBrand={staff.brands.length > 1 ? brand : "all"}
        taxRate={tax ? { name: tax.name, rate: Number(tax.rate) } : null}
      />
    );
  }

  let reminderCard: React.ReactNode = null;
  if (tab === "settings") {
    // Payment reminders: own schedule (editable) for every login; the owner also sees the others' (view only).
    let rq = admin.from("billing_reminder_schedules").select("profile_id, days, enabled, updated_at");
    if (!staff.isOwner) rq = rq.eq("profile_id", staff.profileId);
    const [{ data: schedRows, error: schedErr }, { data: nameRows }] = await Promise.all([
      rq,
      admin.from("billing_staff").select("profile_id, display_name, active"),
    ]);
    const names: Record<string, string> = {};
    ((nameRows ?? []) as { profile_id: string; display_name: string; active: boolean }[]).forEach((n) => { if (n.active) names[n.profile_id] = n.display_name; });
    const scheds = ((schedRows ?? []) as ReminderSchedule[]).map((r) => ({ ...r, days: cleanReminderDays(r.days) }));
    const mine = scheds.filter((r) => r.profile_id === staff.profileId)[0] ?? { profile_id: staff.profileId, days: [], enabled: true };
    const others = staff.isOwner
      ? scheds.filter((r) => r.profile_id !== staff.profileId && names[r.profile_id]).map((r) => ({ ...r, display_name: names[r.profile_id] }))
      : [];
    // Online payments (20261108b): own processor only.
    const proc = await loadProcessor(admin, staff.profileId);
    const procView = proc.state === "ok" ? processorView(proc.row, staff.isOwner ? "stripe_platform" : "paypal") : null;
    reminderCard = (
      <div className="space-y-6">
        <ReminderSettings ready={!schedErr} mine={mine} others={others} />
        <OnlinePaymentSettings processor={procView} />
      </div>
    );
    if (!staff.isOwner) content = reminderCard;
  }

  if (tab === "settings" && staff.isOwner) {
    const [{ data: brandRows }, { data: staffRows }, { data: staffBrandRows }, counters] = await Promise.all([
      admin.from("billing_brands").select("*").order("key"),
      admin.from("billing_staff").select("*").order("is_owner", { ascending: false }),
      admin.from("billing_staff_brands").select("*").order("brand"),
      admin.from("billing_invoice_counters").select("owner_id, brand, next_number"),
    ]);
    const invoicingReady = !counters.error;
    const nextNo: Record<string, number> = {};
    ((counters.data ?? []) as { owner_id: string; brand: string; next_number: number }[]).forEach((c) => { nextNo[c.owner_id + "|" + c.brand] = c.next_number; });
    const sb = ((staffBrandRows ?? []) as StaffBrand[]).map((x) => ({ ...x, next_number: nextNo[x.profile_id + "|" + x.brand] ?? 1001 }));
    const people: BillingStaffRow[] = ((staffRows ?? []) as Omit<BillingStaffRow, "brands">[]).map((s) => ({
      ...s,
      card_fee_rate: Number(s.card_fee_rate),
      brands: sb.filter((x) => x.profile_id === s.profile_id),
    }));
    content = (
      <div className="space-y-6">
        {reminderCard}
        <SettingsPanel brands={(brandRows ?? []) as BillingBrand[]} people={people} invoicingReady={invoicingReady} />
      </div>
    );
  }

  return (
    <Shell subtitle={`${staff.displayName}'s book · invoices, clients and items.`}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <nav className="flex gap-1 overflow-x-auto -mx-1 px-1" aria-label="Billing sections">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={qs(t.key)}
              className={`px-3.5 py-2 rounded-ctl text-sm whitespace-nowrap transition-colors duration-base ease-quiet ${
                tab === t.key ? "bg-ink-950 text-white font-medium" : "text-ink-500 hover:text-ink-900 hover:bg-ink-950/[0.04]"
              }`}
            >
              {t.label}
              {t.key === "payments" && waiting > 0 && (
                <span className="ml-1.5 inline-flex min-w-[1.25rem] justify-center rounded-full bg-accent-500 px-1.5 text-xs font-semibold tabular-nums text-ink-950" aria-label={`${waiting} waiting`}>{waiting}</span>
              )}
            </Link>
          ))}
        </nav>
        {staff.brands.length > 1 && tab !== "settings" && tab !== "invoices" && tab !== "payments" && tab !== "dashboard" && (
          <div className="inline-flex rounded-ctl border border-hairline-strong bg-white p-0.5 self-start" role="group" aria-label="Brand">
            {staff.brands.map((k) => (
              <Link
                key={k}
                href={`/admin/billing?tab=${tab}&brand=${k}`}
                className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors duration-base ease-quiet ${
                  k === brand ? "bg-accent-500 text-ink-950" : "text-ink-500 hover:text-ink-900"
                }`}
              >
                {BRAND_LABEL[k]}
              </Link>
            ))}
          </div>
        )}
      </div>
      {content}
    </Shell>
  );
}
