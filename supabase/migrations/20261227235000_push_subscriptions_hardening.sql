-- Follow-up hardening for web-push subscriptions (DOT 2026-12-27 23:50).
-- ADDITIVE + IDEMPOTENT. Historical migration 20261227214600 already ran
-- live: public.push_subscriptions exists with RLS + UNIQUE(endpoint), 0 rows
-- at observation, but WITHOUT endpoint/key checks, and anon/authenticated
-- hold default TRUNCATE/REFERENCES/TRIGGER grants. push_send_log and
-- claim_push_send do not exist live. This migration does not edit history,
-- does not delete or rewrite any existing row, and exposes no PII.
-- NOT APPLIED by this private staging. No production sends.
-- Revised per DOT 2026-12-28 00:18 review (native PG18, 10 concurrent
-- clients passed): NULL p_action returns false; registrations bounded
-- per user atomically in DB; push_send_log retention pruned in claim.
-- Clean installs run historical 20261227214600 first, then this file;
-- see README for staged-vs-applied history divergence. This file does
-- not silently replace history: it converges live and clean schemas.

-- 1. Inspect existing rows by COUNT ONLY (no endpoint/key values leave SQL).
--    Invalid pre-existing rows are preserved: checks below are added
--    NOT VALID, so they bind every new INSERT/UPDATE immediately while old
--    rows stay untouched for operator quarantine/review, then VALIDATE.
do $$
declare
  v_invalid bigint;
begin
  select count(*) into v_invalid
    from public.push_subscriptions s
   where not (
     length(s.endpoint) <= 2048
     and s.endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)(:443)?/'
     and s.endpoint !~ '[@#[:space:]\\]'
     and s.endpoint !~* 'xn--'
     and s.p256dh ~ '^B[A-Za-z0-9_-]{86}$'
     and s.auth_key ~ '^[A-Za-z0-9_-]{22}$'
     and (s.user_agent is null or length(s.user_agent) <= 300)
   );
  if v_invalid > 0 then
    raise notice 'push_subscriptions: % pre-existing row(s) fail new endpoint/key checks; preserved unchanged, checks added NOT VALID pending operator quarantine and VALIDATE CONSTRAINT', v_invalid;
  end if;
end $$;

-- 2. Endpoint/key checks on the EXISTING table (idempotent, NOT VALID).
do $$
begin
  -- Clean installs get a WEAKER endpoint check from staged historical
  -- 20261227214600 (no whitespace/backslash ban, case-sensitive xn--).
  -- Replace only that weaker definition so clean and live converge;
  -- live (no check) and already-strict definitions are untouched.
  if exists (select 1 from pg_catalog.pg_constraint
              where conname = 'push_subscriptions_endpoint_allowed'
                and conrelid = 'public.push_subscriptions'::regclass
                and pg_catalog.pg_get_constraintdef(oid) not ilike '%space%') then
    alter table public.push_subscriptions
      drop constraint push_subscriptions_endpoint_allowed;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'push_subscriptions_endpoint_allowed'
                    and conrelid = 'public.push_subscriptions'::regclass) then
    alter table public.push_subscriptions
      add constraint push_subscriptions_endpoint_allowed check (
        length(endpoint) <= 2048
        and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)(:443)?/'
        and endpoint !~ '[@#[:space:]\\]'
        and endpoint !~* 'xn--'
      ) not valid;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'push_subscriptions_p256dh_shape'
                    and conrelid = 'public.push_subscriptions'::regclass) then
    alter table public.push_subscriptions
      add constraint push_subscriptions_p256dh_shape
      check (p256dh ~ '^B[A-Za-z0-9_-]{86}$') not valid;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'push_subscriptions_auth_shape'
                    and conrelid = 'public.push_subscriptions'::regclass) then
    alter table public.push_subscriptions
      add constraint push_subscriptions_auth_shape
      check (auth_key ~ '^[A-Za-z0-9_-]{22}$') not valid;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'push_subscriptions_user_agent_len'
                    and conrelid = 'public.push_subscriptions'::regclass) then
    alter table public.push_subscriptions
      add constraint push_subscriptions_user_agent_len
      check (user_agent is null or length(user_agent) <= 300) not valid;
  end if;
end $$;
-- Operator step after quarantine of any invalid rows (not run here):
--   alter table public.push_subscriptions validate constraint push_subscriptions_endpoint_allowed;
--   alter table public.push_subscriptions validate constraint push_subscriptions_p256dh_shape;
--   alter table public.push_subscriptions validate constraint push_subscriptions_auth_shape;
--   alter table public.push_subscriptions validate constraint push_subscriptions_user_agent_len;

create unique index if not exists push_subscriptions_endpoint_key
  on public.push_subscriptions (endpoint);
create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

-- 3. Own-row policies, authenticated only (idempotent replace).
drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_insert_own on public.push_subscriptions;
create policy push_subscriptions_insert_own on public.push_subscriptions
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_update_own on public.push_subscriptions;
create policy push_subscriptions_update_own on public.push_subscriptions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

-- 4. Least-privilege grants: strip defaults (TRUNCATE/REFERENCES/TRIGGER
--    included), anon gets nothing, authenticated own-row CRUD only.
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;
revoke truncate, references, trigger on table public.push_subscriptions from service_role;
grant select, insert, update, delete on table public.push_subscriptions to service_role;

-- 4b. Atomic per-user registration cap (DOT 00:18): direct PostgREST
-- writes must not be unbounded; the API send-batch limit (10) alone
-- does not bound storage. Cap = 10, aligned with
-- MAX_PUSH_SUBSCRIPTIONS_PER_SEND in api/runtime/_webPush.ts: more
-- stored devices than one send can ever reach are pure abuse surface.
-- BEFORE INSERT / UPDATE OF user_id trigger, per-user advisory xact
-- lock serializes concurrent registrations for that user, then count.
-- Compatible with client upsert-on-endpoint: refreshing an endpoint
-- already owned by the same user is not a new registration and passes
-- even at cap. UPDATE moving a row to another user counts against the
-- target user (excluding the row itself). NO service_role bypass:
-- triggers bind every role (RLS bypass does not bypass triggers), so
-- the bound is an invariant; bulk import above cap requires a reviewed
-- migration. Pre-existing users above cap keep their rows; new
-- registrations stay blocked until they drop below cap.
create or replace function public.enforce_push_subscription_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('push_subs:' || new.user_id::text));
  if exists (select 1 from public.push_subscriptions s
              where s.endpoint = new.endpoint
                and s.user_id = new.user_id
                and s.id <> new.id) then
    return new; -- same device re-registering: no net new row
  end if;
  select pg_catalog.count(*) into v_count
    from public.push_subscriptions s
   where s.user_id = new.user_id
     and s.id <> new.id;
  if v_count >= 10 then
    raise exception 'push subscription limit reached (10 per user)'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_push_subscription_cap()
  from public, anon, authenticated, service_role;
drop trigger if exists push_subscriptions_cap on public.push_subscriptions;
create trigger push_subscriptions_cap
  before insert or update of user_id on public.push_subscriptions
  for each row execute function public.enforce_push_subscription_cap();

-- 5. Durable rate-limit log + claim RPC (create if absent, idempotent).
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
  for select to authenticated using (user_id = (select auth.uid()));
-- No direct writes for anyone via API roles: RPC only, cannot forge/clear.
revoke all on table public.push_send_log from public, anon, authenticated;
grant select on table public.push_send_log to authenticated;
revoke truncate, references, trigger, insert, update, delete
  on table public.push_send_log from service_role;
grant select on table public.push_send_log to service_role;

create or replace function public.claim_push_send(p_action text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_recent integer;
  v_cap integer := case when p_action = 'test' then 5 else 60 end;
begin
  -- Explicit NULL: 'p_action not in (...)' is NULL, not true, for NULL
  -- input and previously fell through to a 23502 on log insert (DOT).
  if v_user is null or p_action is null
     or p_action not in ('test', 'task') then
    return false;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('push_send:' || v_user::text));
  -- Retention: log exists only for the 1-hour cap window, no audit
  -- purpose. Prune this user's rows older than 2 hours (window + 1h
  -- margin) inside the claim, under the same per-user lock, so growth
  -- is bounded (<=130 rows/user) with no extra job or user write path.
  -- A user who never claims again leaves at most that bounded residue.
  delete from public.push_send_log
   where user_id = v_user
     and created_at <= pg_catalog.now() - interval '2 hours';
  select pg_catalog.count(*) into v_recent
    from public.push_send_log
   where user_id = v_user
     and action = p_action
     and created_at > pg_catalog.now() - interval '1 hour';
  if v_recent >= v_cap then
    return false;
  end if;
  insert into public.push_send_log (user_id, action) values (v_user, p_action);
  return true;
end;
$$;
revoke all on function public.claim_push_send(text) from public, anon, service_role;
grant execute on function public.claim_push_send(text) to authenticated;
