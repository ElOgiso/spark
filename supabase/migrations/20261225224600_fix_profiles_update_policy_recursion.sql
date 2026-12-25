-- Fix: profiles_update_policy WITH CHECK subqueried public.profiles itself,
-- so every non-admin profile UPDATE failed with 42P17 "infinite recursion
-- detected in policy for relation profiles". That broke onboarding
-- completion ("Setup completion could not be verified"), active_brand_id
-- persistence, and any other own-profile save.
-- Protected columns (role, is_super_admin, credit_balance, access_status)
-- stay protected, now by a BEFORE UPDATE trigger comparing OLD/NEW, which
-- needs no self-subquery. Admins (is_admin) and service-role writes
-- (auth.uid() is null) are unaffected, as before.

create or replace function public.guard_profile_protected_columns()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null and not public.is_admin(auth.uid()) then
    if new.role is distinct from old.role
       or new.is_super_admin is distinct from old.is_super_admin
       or new.credit_balance is distinct from old.credit_balance
       or new.access_status is distinct from old.access_status then
      raise exception 'Protected profile fields cannot be changed'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists guard_profile_protected_columns on public.profiles;
create trigger guard_profile_protected_columns
  before update on public.profiles
  for each row execute function public.guard_profile_protected_columns();

alter policy profiles_update_policy on public.profiles
  with check (
    public.is_admin((select auth.uid()))
    or (select auth.uid()) = id
  );
