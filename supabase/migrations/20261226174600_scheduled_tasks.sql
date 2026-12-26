-- Scheduled Spark tasks (inline checklist item 5, backend half).
-- A user asks Spark in chat to run a prompt once / daily / weekly; the
-- row is the durable authority the chat card creates, lists, pauses and
-- cancels, and the worker (next step) claims due rows by next_run_at.
-- Owner-only RLS: a user sees and changes only their own tasks. The
-- worker runs with the service role, which bypasses RLS.

create table if not exists public.scheduled_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  brand_id uuid references public.brands (id) on delete set null,
  prompt text not null check (char_length(btrim(prompt)) between 1 and 2000),
  kind text not null check (kind in ('once', 'daily', 'weekly')),
  -- Wall-clock time in `timezone` the task fires at, e.g. '09:00'.
  time_of_day text not null check (time_of_day ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- 0 = Sunday .. 6 = Saturday; required for weekly, null otherwise.
  weekday smallint check (weekday between 0 and 6),
  timezone text not null default 'UTC',
  status text not null default 'active'
    check (status in ('active', 'paused', 'cancelled', 'done')),
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  last_result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'weekly') = (weekday is not null))
);

create index if not exists scheduled_tasks_due_idx
  on public.scheduled_tasks (next_run_at)
  where status = 'active';

create index if not exists scheduled_tasks_user_idx
  on public.scheduled_tasks (user_id, created_at desc);

alter table public.scheduled_tasks enable row level security;

drop policy if exists scheduled_tasks_select_own on public.scheduled_tasks;
create policy scheduled_tasks_select_own on public.scheduled_tasks
  for select to authenticated using (user_id = auth.uid());

drop policy if exists scheduled_tasks_insert_own on public.scheduled_tasks;
create policy scheduled_tasks_insert_own on public.scheduled_tasks
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists scheduled_tasks_update_own on public.scheduled_tasks;
create policy scheduled_tasks_update_own on public.scheduled_tasks
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists scheduled_tasks_delete_own on public.scheduled_tasks;
create policy scheduled_tasks_delete_own on public.scheduled_tasks
  for delete to authenticated using (user_id = auth.uid());
