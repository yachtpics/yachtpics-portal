-- Dec 24, 2026 — Billing: "Payments to match". NOT APPLIED.
-- Run after 20261208_billing_follow_broker_email.sql.
--
-- The bank emails an alert for every Zelle payment received. Those emails are
-- forwarded to a private Portal address; the Portal reads each one, suggests
-- which open invoice(s) it pays, and WAITS for a person to confirm. Nothing
-- here marks an invoice paid: a payment row is only written by
-- /api/admin/books/bank-alerts/[id]/confirm when someone presses Confirm.
--
-- Rules as the other billing migrations: additive and re-runnable; owner_id =
-- billing_staff.profile_id (plain uuid, no FK to profiles); RLS grants each
-- login reads of its OWN rows only; no write policies (service role only).
--
--  1. billing_bank_alert_settings — one row per login: on/off, the secret part
--     of its forwarding address, and the codes that mean "my own transfer".
--     A table of its own, not columns on billing_staff: the owner can read
--     every billing_staff row (RLS, the Settings screen, the CSV backup), and
--     one login must never see another's address.
--  2. billing_bank_alerts — one row per alert. The unique key on
--     (owner_id, kind, confirmation) is what makes a repeated email a no-op.
--  3. billing_bank_alert_payments — which payment rows a confirmed alert made.
--  4. billing_sender_aliases — "this sender name has paid for this client
--     before". One name may point at several clients.
--  5. billing_payments.source also allows 'bank_alert'.
--
-- AFTER RUNNING THIS FILE:
--   select public.demo_apply_readonly_policies();
--   select * from public.demo_readonly_gaps();   -- should return no rows
set local lock_timeout = '5s';

-- ─── 1. Per-login settings ────────────────────────────────────────────────
create table if not exists public.billing_bank_alert_settings (
  profile_id uuid primary key references public.billing_staff(profile_id) on delete cascade,
  enabled boolean not null default false,
  bank_alert_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  bank_alert_skip_prefixes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Every existing login gets its own token; only the owner's is switched on.
insert into public.billing_bank_alert_settings (profile_id, enabled)
select s.profile_id, s.is_owner from public.billing_staff s
on conflict (profile_id) do nothing;

-- ─── 2. Alerts ────────────────────────────────────────────────────────────
create table if not exists public.billing_bank_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,                       -- = billing_invoices.owner_id
  kind text not null default 'zelle' check (kind in ('zelle')),
  confirmation text,
  sender_name text,
  amount numeric(12,2) check (amount is null or amount > 0),
  alert_date date,
  memo text,
  dest_last4 text,
  raw_text text,
  inbound_email_id text,                        -- null when added by hand
  received_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'dismissed', 'skipped', 'unparsed')),
  skip_reason text,
  dismissed_note text,
  confirmed_at timestamptz,
  confirmed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_bank_alerts_readable_check check (
    status in ('unparsed', 'dismissed')
    or (confirmation is not null and sender_name is not null and amount is not null and alert_date is not null)
  )
);
create unique index if not exists billing_bank_alerts_confirmation_idx
  on public.billing_bank_alerts (owner_id, kind, confirmation) where confirmation is not null;
-- The email service may deliver one email twice; this covers alerts with no confirmation code.
create unique index if not exists billing_bank_alerts_email_idx
  on public.billing_bank_alerts (owner_id, inbound_email_id) where inbound_email_id is not null;
create index if not exists billing_bank_alerts_owner_status_idx
  on public.billing_bank_alerts (owner_id, status, received_at desc);

-- ─── 3. Alert → payment rows ──────────────────────────────────────────────
create table if not exists public.billing_bank_alert_payments (
  alert_id uuid not null references public.billing_bank_alerts(id) on delete cascade,
  payment_id uuid not null references public.billing_payments(id) on delete cascade,
  invoice_id uuid not null references public.billing_invoices(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (alert_id, payment_id)
);
create index if not exists billing_bank_alert_payments_payment_idx on public.billing_bank_alert_payments (payment_id);
create index if not exists billing_bank_alert_payments_invoice_idx on public.billing_bank_alert_payments (invoice_id);

-- ─── 4. Sender names seen before ──────────────────────────────────────────
create table if not exists public.billing_sender_aliases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  kind text not null default 'zelle' check (kind in ('zelle')),
  sender_key text not null,                     -- uppercased, punctuation and LLC / INC dropped
  sender_name text,                             -- as the bank last wrote it
  client_id uuid not null references public.billing_clients(id) on delete cascade,
  times_confirmed integer not null default 1,
  last_confirmed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (owner_id, kind, sender_key, client_id)
);
create index if not exists billing_sender_aliases_client_idx on public.billing_sender_aliases (client_id);

-- ─── 5. Payments made from an alert ───────────────────────────────────────
alter table public.billing_payments drop constraint if exists billing_payments_source_check;
alter table public.billing_payments add constraint billing_payments_source_check
  check (source in ('manual', 'stripe', 'paypal', 'bank_alert'));

-- ─── RLS: own rows, read only ─────────────────────────────────────────────
alter table public.billing_bank_alert_settings enable row level security;
alter table public.billing_bank_alerts enable row level security;
alter table public.billing_bank_alert_payments enable row level security;
alter table public.billing_sender_aliases enable row level security;

drop policy if exists billing_bank_alert_settings_read on public.billing_bank_alert_settings;
create policy billing_bank_alert_settings_read on public.billing_bank_alert_settings for select to authenticated
  using (profile_id = (select auth.uid()) and (select public.billing_is_staff()));

drop policy if exists billing_bank_alerts_read on public.billing_bank_alerts;
create policy billing_bank_alerts_read on public.billing_bank_alerts for select to authenticated
  using (owner_id = (select auth.uid()) and (select public.billing_is_staff()));

drop policy if exists billing_bank_alert_payments_read on public.billing_bank_alert_payments;
create policy billing_bank_alert_payments_read on public.billing_bank_alert_payments for select to authenticated
  using (alert_id in (select id from public.billing_bank_alerts where owner_id = (select auth.uid())) and (select public.billing_is_staff()));

drop policy if exists billing_sender_aliases_read on public.billing_sender_aliases;
create policy billing_sender_aliases_read on public.billing_sender_aliases for select to authenticated
  using (owner_id = (select auth.uid()) and (select public.billing_is_staff()));
