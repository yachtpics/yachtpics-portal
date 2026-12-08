-- Dec 8, 2026 — Billing follows a linked broker's email when it changes.
-- APPLIED Dec 8, 2026, 12:07 AM ET by Claude (Charlie: "apply"). Checked: 3
-- functions, both triggers on, the helper not runnable by anon / authenticated,
-- demo_readonly_gaps() empty. Not yet exercised by a real email change.
--
-- Why: Spencer Markatos moved from Denison to Onewater. His Portal account had
-- the new email, his billing client (imported from Zoho) kept the old one, and
-- a draft invoice showed the old address. The link rules in
-- 20261111_billing_clients_from_brokers fill blanks only and never overwrite.
--
-- Rule added here: when a linked broker's email CHANGES (profiles.display_email
-- or the login email in auth.users), the billing client and its contacts take
-- the new email, but ONLY where their email still equals the broker's OLD one.
-- A billing email deliberately set to something else (a bookkeeper, an
-- accounts address) is never touched. local_edited_at is set so a Zoho re-pull
-- doesn't put the old address back.
--
-- Does NOT cover: a broker created with one email who is linked BY NAME to an
-- existing client holding a different email (Spencer's actual case: there was
-- no change event). That needs a visible "Portal account uses a different
-- email" hint in Billing; proposed to Charlie, not built.
--
-- Re-runnable. No new table, no RLS change. The trigger functions swallow
-- their own errors (warning only) so a billing hiccup can never block a
-- profile edit or a login-email change.

set local lock_timeout = '5s';

create or replace function public.billing_follow_broker_email(p_profile uuid, p_old text, p_new text)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_old text := nullif(lower(trim(coalesce(p_old, ''))), '');
  v_new text := nullif(lower(trim(coalesce(p_new, ''))), '');
  n integer := 0;
  m integer := 0;
begin
  if p_profile is null or v_old is null or v_new is null or v_old = v_new then
    return 0;
  end if;

  update billing_client_contacts k
     set email = v_new, updated_at = now()
   where lower(trim(coalesce(k.email, ''))) = v_old
     and k.client_id in (select c.id from billing_clients c where c.broker_profile_id = p_profile);
  get diagnostics m = row_count;

  update billing_clients c
     set email = v_new, updated_at = now(), local_edited_at = now()
   where c.broker_profile_id = p_profile
     and lower(trim(coalesce(c.email, ''))) = v_old;
  get diagnostics n = row_count;

  return n + m;
end $function$;

revoke all on function public.billing_follow_broker_email(uuid, text, text) from public, anon, authenticated;

-- profiles.display_email changed.
create or replace function public.billing_profile_email_follow_trigger()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_login text;
begin
  begin
    select u.email into v_login from auth.users u where u.id = new.id;
    perform billing_follow_broker_email(
      new.id,
      coalesce(nullif(trim(coalesce(old.display_email, '')), ''), v_login),
      coalesce(nullif(trim(coalesce(new.display_email, '')), ''), v_login)
    );
  exception when others then
    raise warning 'billing_follow_broker_email failed for profile %: %', new.id, sqlerrm;
  end;
  return new;
end $function$;

drop trigger if exists billing_profile_email_follow on public.profiles;
create trigger billing_profile_email_follow
  after update of display_email on public.profiles
  for each row
  when (new.role = 'broker' and old.display_email is distinct from new.display_email)
  execute function public.billing_profile_email_follow_trigger();

-- auth.users.email changed (the login email). Billing stores the display
-- email when there is one, so the new value is display_email, else the login.
create or replace function public.billing_login_email_follow_trigger()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_role text;
  v_disp text;
begin
  begin
    select p.role, nullif(trim(coalesce(p.display_email, '')), '') into v_role, v_disp
      from profiles p where p.id = new.id;
    if v_role = 'broker' then
      perform billing_follow_broker_email(new.id, old.email, coalesce(v_disp, new.email));
    end if;
  exception when others then
    raise warning 'billing_follow_broker_email (login) failed for user %: %', new.id, sqlerrm;
  end;
  return new;
end $function$;

drop trigger if exists billing_login_email_follow on auth.users;
create trigger billing_login_email_follow
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.billing_login_email_follow_trigger();
