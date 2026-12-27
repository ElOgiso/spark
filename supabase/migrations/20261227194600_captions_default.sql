-- Captions default preference (item 6 settings backend, hourly 2026-12-27).
-- The focused captions card said there was no global switch: captions were
-- always built during editorial assembly. This adds the account default the
-- card sets and assembly honours. Existing productions keep their captions;
-- the default applies when a new timeline is assembled.
alter table public.profiles
  add column if not exists captions_default boolean not null default true;

-- profiles uses column grants: authenticated may update only named columns
-- (credit_balance, role, is_super_admin stay unwritable). Grant exactly the
-- new preference column, nothing else. Own-row RLS already scopes updates.
grant select (captions_default) on public.profiles to authenticated;
grant update (captions_default) on public.profiles to authenticated;
