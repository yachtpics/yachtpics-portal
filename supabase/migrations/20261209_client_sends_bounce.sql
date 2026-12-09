-- APPLIED Dec 9, 2026 (verified: three columns + index present, demo_readonly_gaps() empty).
--
-- Send to Client: record when a client's email bounces, so Sent History can
-- say "Didn't deliver" and the broker can be told. Additive only; no backfill.
-- resend_email_id is the id the email service returns for each send; its bounce
-- notice names the email by that id, which is how a bounce finds its row.
alter table public.client_sends
  add column if not exists resend_email_id text,
  add column if not exists bounced_at timestamptz,
  add column if not exists bounce_reason text;

create index if not exists client_sends_resend_email_id_idx
  on public.client_sends (resend_email_id)
  where resend_email_id is not null;
