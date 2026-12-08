-- APPLIED Dec 7, 2026 by Claude (Charlie asked for the columns). Checked: 4 new columns, 0 of 18 invoices and 0 listings touched, demo_readonly_gaps() empty, no anonymous read policy on listings.
-- Dec 7, 2026 — HIN and stock number on listings and on Portal billing invoices.
--
-- Additive and re-runnable. Does NOT depend on 20261112_billing_boat_details
-- (run in either order, or without it).
--
--  1. listings.hin / listings.stock_number (text, optional): for the broker's
--     and YachtPics' own records. Never shown on a public or shared surface
--     (slideshow, spec sheet, broker website, showcase, galleries, seller
--     report, reels, AI prompts, buyer emails).
--  2. billing_invoices.hin / billing_invoices.stock_number (text, optional): a
--     SNAPSHOT copied from the listing when the boat is picked (like
--     boat_name), then edited on the invoice only. Editing the listing later
--     never changes an invoice; editing the invoice never changes the listing.
--
-- No backfill: existing invoices and listings keep both columns null, so old
-- invoices render exactly as before.
--
-- No new table, no RLS change, no new policy or grant. Neither table has a
-- column-level grant (the existing table policies / grants cover new
-- columns), so nothing to add. demo_apply_readonly_policies() is only needed
-- after a migration that creates a table or enables RLS, so it is not run here.
--
-- The app tolerates the columns being missing until this is applied (writes
-- drop them, reads treat them as null).

set local lock_timeout = '5s';

alter table public.listings
  add column if not exists hin text,
  add column if not exists stock_number text;

comment on column public.listings.hin is 'Hull identification number — private (broker / YachtPics records only, never public).';
comment on column public.listings.stock_number is 'Broker''s stock number — private (broker / YachtPics records only, never public).';

alter table public.billing_invoices
  add column if not exists hin text,
  add column if not exists stock_number text;

comment on column public.billing_invoices.hin is 'HIN snapshot from the listing when the boat was picked; editable on the invoice.';
comment on column public.billing_invoices.stock_number is 'Stock number snapshot from the listing when the boat was picked; editable on the invoice.';
