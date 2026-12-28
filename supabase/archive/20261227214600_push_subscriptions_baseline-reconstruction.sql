-- ARCHIVED REFERENCE ONLY — NOT A MIGRATION (DOT 2026-12-28 01:50).
-- This reconstructed 20261227214600 baseline lives in supabase/archive/,
-- OUTSIDE supabase/migrations/, so automatic migration discovery can
-- never apply it. Do not move it back, do not apply it to existing
-- production, and do not record it in migration tracking.
-- Provenance: live push_subscriptions table/policies exist, but
-- Supabase migration tracking has NO 20261227214600 entry; exact
-- historical file provenance is UNVERIFIED. This file is a baseline
-- reconstruction kept for reference. Clean and existing installs
-- converge through the single migration
-- supabase/migrations/20261227235000_push_subscriptions_hardening.sql.
-- Note: the claim_push_send copy below is the older form (NULL-action
-- bug, search_path=public); the migration's version supersedes it.
-- Item 6 settings backend: web-push subscriptions (2026-12-27),
-- SSRF-hardened revision (DOT 2026-12-27). NOT APPLIED by this staging.
-- Endpoint URLs are user-insertable under own-row RLS and the server
-- fetches them, so the database itself rejects anything that is not a
-- known Web Push provider origin (FCM, Mozilla autopush, Apple
-- *.push.apple.com, WNS *.notify.windows.com) over https on port 443,
-- with exact subscription key shapes. The API re-validates before
-- fetching and refuses redirects; this is defence in depth, not the
-- only gate. VAPID private key stays in server env only.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_allowed check (
    length(endpoint) <= 2048
    and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)(:443)?/'
    and endpoint !~ '[@#]'
    and endpoint !~ 'xn--'
  ),
  -- p256dh: 65-byte uncompressed point = 87 base64url chars, first byte 0x04
  -- encodes to a leading 'B'. auth: 16 bytes = 22 base64url chars.
  constraint push_subscriptions_p256dh_shape check (
    p256dh ~ '^B[A-Za-z0-9_-]{86}$'
  ),
  constraint push_subscriptions_auth_shape check (
    auth_key ~ '^[A-Za-z0-9_-]{22}$'
  ),
  constraint push_subscriptions_user_agent_len check (
    user_agent is null or length(user_agent) <= 300
  )
);
create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
-- Endpoint ownership: endpoint is globally unique and every policy is
-- own-row, so a user can neither read, claim, update nor delete another
-- user's endpoint; inserting a duplicate endpoint fails on the unique
-- constraint instead of transferring ownership.
drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own on public.push_subscriptions
  for select using (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_insert_own on public.push_subscriptions;
create policy push_subscriptions_insert_own on public.push_subscriptions
  for insert with check (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_update_own on public.push_subscriptions;
create policy push_subscriptions_update_own on public.push_subscriptions
  for update using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Durable per-user send rate limit: one row per claimed send attempt,
-- counted in SQL so serverless instances cannot each reset the cap.
create table if not exists public.push_send_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('test', 'task')),
  created_at timestamptz not null default now()
);
create index if not exists push_send_log_user_time_idx
  on public.push_send_log (user_id, created_at desc);
alter table public.push_send_log enable row level security;
drop policy if exists push_send_log_select_own on public.push_send_log;
create policy push_send_log_select_own on public.push_send_log
  for select using (user_id = (select auth.uid()));
-- No direct insert/update/delete grants: rows are written only by
-- claim_push_send below, so the log cannot be forged or cleared.
grant select on public.push_send_log to authenticated;

create or replace function public.claim_push_send(p_action text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_recent integer;
  v_cap integer := case when p_action = 'test' then 5 else 60 end;
begin
  if v_user is null or p_action not in ('test', 'task') then
    return false;
  end if;
  -- Serialize claims per user so concurrent requests cannot race the cap.
  perform pg_advisory_xact_lock(hashtext('push_send:' || v_user::text));
  select count(*) into v_recent
    from public.push_send_log
   where user_id = v_user
     and action = p_action
     and created_at > now() - interval '1 hour';
  if v_recent >= v_cap then
    return false;
  end if;
  insert into public.push_send_log (user_id, action) values (v_user, p_action);
  return true;
end;
$$;
revoke all on function public.claim_push_send(text) from public;
grant execute on function public.claim_push_send(text) to authenticated;

drop policy if exists notification_preferences_insert_policy on public.notification_preferences;
create policy notification_preferences_insert_policy on public.notification_preferences
  for insert with check (user_id = (select auth.uid()));
