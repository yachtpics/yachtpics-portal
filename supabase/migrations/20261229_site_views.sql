-- Dec 29, 2026 — Views of boat pages on yachtpics.com (src/lib/exposure/).
-- APPLIED Dec 30, 2026 (Charlie: "Yes apply it"). Additive and safe to run more than once. Until it is applied
-- the Portal counts no website views and says nothing about them.
--
-- One row per page view: the boat, the Eastern calendar day, and one word for
-- where the visitor came from. Nothing about the visitor: no IP address, no
-- user agent, no id, no cookie. So these are views, never unique visitors.
-- Written only by POST /api/site/view with the service role.
--
-- New table with RLS, so AFTER RUNNING THIS, run both of these:
--   select public.demo_apply_readonly_policies();
--   select * from public.demo_readonly_gaps();   -- should return no rows

set local lock_timeout = '5s';

create table if not exists public.site_views (
  id         bigint generated always as identity primary key,
  listing_id uuid not null references public.listings(id) on delete cascade,
  day        date not null,
  ref_class  text not null check (ref_class in ('search', 'social', 'email', 'direct', 'other'))
);

comment on table public.site_views is
  'One row per view of a boat page on yachtpics.com: boat, Eastern day, coarse referrer. No visitor data. Written only by /api/site/view (service role).';

create index if not exists site_views_listing_day_idx on public.site_views (listing_id, day);

alter table public.site_views enable row level security;
revoke all on table public.site_views from anon, authenticated;
grant select on table public.site_views to authenticated;
grant select, insert, delete on table public.site_views to service_role;

drop policy if exists "Brokers read site views of own listings" on public.site_views;
create policy "Brokers read site views of own listings" on public.site_views for select to authenticated
  using (listing_id in (select public.rls_own_listing_ids()));

drop policy if exists "Admins read all site views" on public.site_views;
create policy "Admins read all site views" on public.site_views for select to authenticated
  using ((select public.is_admin()));
