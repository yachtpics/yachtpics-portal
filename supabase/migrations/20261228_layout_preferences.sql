-- Dec 28, 2026 — "Switch back to the previous layout" (src/lib/layoutV2/).
-- NOT APPLIED. Additive and safe to run more than once. Until it is applied the
-- Portal behaves as if nobody had made a choice, and offers no switch.
--
-- One row per person who has used the switch. use_previous = they are on the
-- previous layout; changed_at = when they last switched. Read and written with
-- the person's own sign-in; the Metrics page (admin) lists who switched back.
--
-- New table with RLS, so AFTER RUNNING THIS, run both of these:
--   select public.demo_apply_readonly_policies();
--   select * from public.demo_readonly_gaps();   -- should return no rows

create table if not exists public.layout_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  use_previous boolean not null default false,
  changed_at timestamptz not null default now()
);

comment on table public.layout_preferences is
  'Who has switched back to the previous Portal layout (or on to the new one again). One row per person; no row = no choice made.';

alter table public.layout_preferences enable row level security;

drop policy if exists "Users read own layout preference" on public.layout_preferences;
create policy "Users read own layout preference" on public.layout_preferences for select to authenticated
  using ((profile_id = (select auth.uid())) or (select public.is_admin()));

drop policy if exists "Users insert own layout preference" on public.layout_preferences;
create policy "Users insert own layout preference" on public.layout_preferences for insert to authenticated
  with check (profile_id = (select auth.uid()));

drop policy if exists "Users update own layout preference" on public.layout_preferences;
create policy "Users update own layout preference" on public.layout_preferences for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

-- Check after running (expect 3 rows, plus the demo's read-only ones):
--   select policyname, cmd from pg_policies
--    where schemaname = 'public' and tablename = 'layout_preferences' order by 1;
