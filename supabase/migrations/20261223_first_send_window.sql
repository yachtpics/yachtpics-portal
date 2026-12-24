-- Dec 23, 2026 — "First-send window" (src/lib/firstSendConfig.ts).
--
-- When YachtPics delivers a new boat to a broker who has no plan, that one
-- boat's client slideshow, Send to Client and Seller Report work for 7 days.
--   first_send_until      when that ends. Null = the boat never had a window.
--   first_send_notice_at  when the "two more days" email went out. Null = not yet.
-- Set only by the server: at the "ready" email, and by the daily job.
--
-- Additive and safe to run more than once. No new table and no RLS change, so
-- demo_apply_readonly_policies() is not needed. Nothing is backfilled: boats
-- already delivered get no window.

alter table public.listings
  add column if not exists first_send_until timestamptz,
  add column if not exists first_send_notice_at timestamptz;

comment on column public.listings.first_send_until is
  'End of this boat''s first-send window (slideshow, Send to Client and Seller Report without a plan). Null = never had one. Set once, by the server, at delivery.';
comment on column public.listings.first_send_notice_at is
  'When the "live for two more days" email was sent for this boat. Null = not sent.';

-- Brokers and assistants can UPDATE their own listing rows straight from the
-- browser (RLS), so without this a broker could give themselves a window that
-- never ends. Same pattern as protect_listing_site_text (20261116b): only the
-- server or a Portal admin may set or change the two columns. Writing a row
-- back with them unchanged still passes.
create or replace function public.protect_listing_first_send()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is null
     or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' then
    return new;
  end if;
  if public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.first_send_until is not null or new.first_send_notice_at is not null then
      raise exception 'Only YachtPics can set the first-send window.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.first_send_until is distinct from old.first_send_until
     or new.first_send_notice_at is distinct from old.first_send_notice_at then
    raise exception 'Only YachtPics can change the first-send window.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_listing_first_send() from public, anon, authenticated;

drop trigger if exists trg_protect_listing_first_send on public.listings;
create trigger trg_protect_listing_first_send
  before insert or update on public.listings
  for each row execute function public.protect_listing_first_send();
