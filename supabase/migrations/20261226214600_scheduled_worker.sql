-- Scheduled-tasks firing worker (inline checklist item 5, hourly half).
-- pg_cron ticks every minute and pg_net POSTs the existing Vercel
-- execute function (no new function; Hobby 12-cap). The bearer secret
-- is generated inside the database and stored only in Vault: it never
-- appears in this file, the repo, or logs. The endpoint verifies it
-- through scheduled_worker_secret_ok (hash compare in-database).
-- Applied live 2026-12-26; re-running is idempotent except the secret
-- is created only when missing.

create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.scheduled_tasks
  add column if not exists claimed_until timestamptz;

-- One-time secret, generated in-database, Vault only.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'scheduled_worker_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'scheduled_worker_secret',
      'Bearer secret for the scheduled-tasks firing worker'
    );
  end if;
end $$;

create or replace function public.scheduled_worker_secret_ok(p_token text)
returns boolean
language sql
security definer
set search_path = public, vault, extensions
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'scheduled_worker_secret'
      and encode(extensions.digest(decrypted_secret, 'sha256'), 'hex')
        = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  );
$$;

-- Atomic claim: due, active, not under a live lease. The 10-minute
-- lease stops overlapping ticks double-firing; an expired lease makes
-- the row claimable again so a crashed worker never loses a task.
create or replace function public.scheduled_tasks_claim(p_limit int default 5)
returns setof public.scheduled_tasks
language sql
security definer
set search_path = public
as $$
  update public.scheduled_tasks t
  set claimed_until = now() + interval '10 minutes', updated_at = now()
  where t.id in (
    select id from public.scheduled_tasks
    where status = 'active'
      and next_run_at <= now()
      and (claimed_until is null or claimed_until < now())
    order by next_run_at
    limit greatest(1, least(coalesce(p_limit, 5), 20))
    for update skip locked
  )
  returning t.*;
$$;

revoke execute on function public.scheduled_worker_secret_ok(text)
  from public, anon, authenticated;
revoke execute on function public.scheduled_tasks_claim(int)
  from public, anon, authenticated;
grant execute on function public.scheduled_worker_secret_ok(text) to service_role;
grant execute on function public.scheduled_tasks_claim(int) to service_role;

select cron.unschedule('spark-scheduled-tasks-fire')
where exists (select 1 from cron.job where jobname = 'spark-scheduled-tasks-fire');

select cron.schedule(
  'spark-scheduled-tasks-fire',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://spark-media-os-v1-test-20260701.vercel.app/api/runtime/execute',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'scheduled_worker_secret'
      )
    ),
    body := jsonb_build_object('action', 'scheduled_tasks_fire'),
    timeout_milliseconds := 55000
  );
  $$
);
