-- Dec 28, 2026 — "No invoice needed" switch on a boat (admin listing page).
-- Additive and re-runnable.
--
-- What it is for: the daily "Portal open items" email (src/lib/openItems.ts)
-- lists the owner's boats that went to the broker but have no invoice. A boat
-- billed or settled outside the Portal would sit on that list forever, so an
-- admin can mark it: no_invoice_needed_at / _by. Null = not marked.
--
-- Brokers can UPDATE (and INSERT) their own listing rows from the browser
-- through RLS, so a trigger keeps both columns to the service role and
-- Portal admins. Same pattern as protect_listing_yp_share (20261101b), in the
-- insert + update form used by protect_listing_site_text (20261116b).
--
-- `select public.demo_apply_readonly_policies();` is NOT needed: no new
-- table, and RLS is unchanged.
--
-- Check after running:
--   select tgname from pg_trigger
--    where tgrelid = 'public.listings'::regclass and tgname = 'trg_protect_listing_no_invoice_needed';

alter table public.listings
  add column if not exists no_invoice_needed_at timestamptz,
  add column if not exists no_invoice_needed_by uuid;

create or replace function public.protect_listing_no_invoice_needed()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Trusted server: the service-role key (no signed-in user, so no
  -- auth.uid()) or a direct database session (SQL editor, migrations).
  -- NOTE: don't test current_user here — inside a SECURITY DEFINER function
  -- it is the function's owner (postgres), so it would let everyone through.
  if auth.uid() is null
     or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' then
    return new;
  end if;
  if public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.no_invoice_needed_at is not null
       or new.no_invoice_needed_by is not null then
      raise exception 'Only YachtPics can mark a boat as needing no invoice.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.no_invoice_needed_at is distinct from old.no_invoice_needed_at
     or new.no_invoice_needed_by is distinct from old.no_invoice_needed_by then
    raise exception 'Only YachtPics can mark a boat as needing no invoice.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_listing_no_invoice_needed() from public, anon, authenticated;

drop trigger if exists trg_protect_listing_no_invoice_needed on public.listings;
create trigger trg_protect_listing_no_invoice_needed
  before insert or update on public.listings
  for each row execute function public.protect_listing_no_invoice_needed();
