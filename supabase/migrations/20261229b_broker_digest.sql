-- Dec 29, 2026 — The weekly "Just photographed" email (src/lib/exposure/).
-- APPLIED Dec 30, 2026 (Charlie: "Set up the weekly email"), with digest_opt_out below. Additive and safe to run more than once. Until it is applied no
-- issue can be built, approved or sent; /admin/digest shows a live preview only.
--
-- One row per week, keyed by the Thursday it is for. status:
--   ready    built on Wednesday, waiting for Approve
--   approved an admin approved it; goes out Thursday 8:00 AM Eastern
--   sending  the send has started (never started twice)
--   sent     went out; boats = the boats that were in it
--   skipped  not sent; note says why
--   failed   every email was refused
-- Read and written only with the service role (admin pages and the cron).
--
-- New table with RLS, so AFTER RUNNING THIS, run both of these:
--   select public.demo_apply_readonly_policies();
--   select * from public.demo_readonly_gaps();   -- should return no rows

set local lock_timeout = '5s';

create table if not exists public.broker_digest_issues (
  send_on      date primary key,
  status       text not null check (status in ('ready', 'approved', 'sending', 'sent', 'skipped', 'failed')),
  boats        jsonb not null default '[]'::jsonb,
  note         text,
  built_at     timestamptz not null default now(),
  approved_at  timestamptz,
  approved_by  uuid references public.profiles(id) on delete set null,
  sent_at      timestamptz,
  sent_count   integer,
  failed_count integer
);

comment on table public.broker_digest_issues is
  'Weekly "Just photographed" email: one row per issue, with its approval and what happened. Service role only.';

alter table public.broker_digest_issues enable row level security;
-- No policies on purpose: service role only.
revoke all on table public.broker_digest_issues from anon, authenticated;
grant select, insert, update on table public.broker_digest_issues to service_role;

-- Dec 30, 2026 — The weekly email has its own unsubscribe (Charlie). Its links
-- carry list=weekly (/unsubscribe and /api/unsubscribe) and set this column;
-- tips and announcements keep profiles.email_opt_out. Someone who opted out of
-- everything gets neither. Written by the service role in /api/unsubscribe.
alter table public.profiles add column if not exists digest_opt_out boolean not null default false;
comment on column public.profiles.digest_opt_out is
  'true = no weekly "Just photographed" email. Separate from email_opt_out (tips, announcements, reminders).';
