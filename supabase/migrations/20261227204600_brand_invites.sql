-- Team invites (item 6 settings backend, hourly 2026-12-27).
-- The invite card said there was no invitation or team-role service: brands
-- were owner-only under RLS and no member/invite table existed. This adds
-- email-bound brand invites: the owner creates an invite for an email and a
-- role; whoever signs in with that exact email can accept it from the card
-- and becomes a brand member. No email is sent by Spark (the card says so);
-- the owner shares Spark with them. Members can read the brand, editors can
-- also update the brand row; productions/publishing stay owner-only until
-- member access is wired there, and the card states that limit.

create table if not exists public.brand_members (
  brand_id uuid not null references public.brands(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('viewer','editor')),
  invited_by uuid not null,
  created_at timestamptz not null default now(),
  primary key (brand_id, user_id)
);

create table if not exists public.brand_invites (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  email text not null check (email = lower(email) and position('@' in email) > 1),
  role text not null check (role in ('viewer','editor')),
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  invited_by uuid not null,
  expires_at timestamptz not null default (now() + interval '14 days'),
  accepted_by uuid,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists brand_invites_one_pending
  on public.brand_invites (brand_id, email) where status = 'pending';

-- Membership check that bypasses RLS, so brands/brand_members policies can
-- reference each other without infinite recursion (cf. profiles 42P17).
create or replace function public.is_brand_member(p_brand uuid, p_editor boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.brand_members m
    where m.brand_id = p_brand and m.user_id = auth.uid()
      and (not p_editor or m.role = 'editor')
  );
$$;
revoke all on function public.is_brand_member(uuid, boolean) from public, anon;
grant execute on function public.is_brand_member(uuid, boolean) to authenticated;

alter table public.brand_members enable row level security;
alter table public.brand_invites enable row level security;

-- Members and the brand owner can see the member list; only the owner can
-- remove a member. Inserts happen only through accept_brand_invite.
drop policy if exists brand_members_select on public.brand_members;
create policy brand_members_select on public.brand_members for select to authenticated
  using (user_id = auth.uid()
      or exists (select 1 from public.brands b where b.id = brand_id and b.owner_id = auth.uid())
      or public.is_brand_member(brand_id));
drop policy if exists brand_members_delete on public.brand_members;
create policy brand_members_delete on public.brand_members for delete to authenticated
  using (exists (select 1 from public.brands b where b.id = brand_id and b.owner_id = auth.uid()));

-- The inviter manages their invites; the invited email can see its own
-- pending invites. Writes go through the RPCs below, except owner revoke.
drop policy if exists brand_invites_select on public.brand_invites;
create policy brand_invites_select on public.brand_invites for select to authenticated
  using (invited_by = auth.uid()
      or email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists brand_invites_update on public.brand_invites;
create policy brand_invites_update on public.brand_invites for update to authenticated
  using (invited_by = auth.uid() and status = 'pending')
  with check (invited_by = auth.uid() and status = 'revoked');

grant select, delete on public.brand_members to authenticated;
grant select, update (status) on public.brand_invites to authenticated;

-- Members read the brand; editors may update the brand row. Owner/admin
-- rules are unchanged (policies are permissive, these add to them).
drop policy if exists brands_member_select on public.brands;
create policy brands_member_select on public.brands for select to authenticated
  using (public.is_brand_member(id));
drop policy if exists brands_editor_update on public.brands;
create policy brands_editor_update on public.brands for update to authenticated
  using (public.is_brand_member(id, true))
  with check (public.is_brand_member(id, true));

create or replace function public.create_brand_invite(p_brand uuid, p_email text, p_role text)
returns public.brand_invites language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_row public.brand_invites;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_role not in ('viewer','editor') then raise exception 'bad_role'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email'; end if;
  if v_email = lower(coalesce(auth.jwt() ->> 'email', '')) then raise exception 'own_email'; end if;
  if not exists (select 1 from public.brands b where b.id = p_brand and b.owner_id = auth.uid()) then
    raise exception 'not_brand_owner';
  end if;
  if exists (select 1 from public.brand_members m join public.profiles pr on pr.id = m.user_id
             where m.brand_id = p_brand and lower(pr.email) = v_email) then
    raise exception 'already_member';
  end if;
  insert into public.brand_invites (brand_id, email, role, invited_by)
  values (p_brand, v_email, p_role, auth.uid())
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'already_invited';
end;
$$;
revoke all on function public.create_brand_invite(uuid, text, text) from public, anon;
grant execute on function public.create_brand_invite(uuid, text, text) to authenticated;

create or replace function public.accept_brand_invite(p_invite uuid)
returns public.brand_members language plpgsql security definer set search_path = public as $$
declare
  v_invite public.brand_invites;
  v_member public.brand_members;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into v_invite from public.brand_invites where id = p_invite for update;
  if not found or v_invite.status <> 'pending' then raise exception 'invite_not_pending'; end if;
  if v_invite.expires_at <= now() then raise exception 'invite_expired'; end if;
  if v_invite.email <> lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'wrong_email';
  end if;
  insert into public.brand_members (brand_id, user_id, role, invited_by)
  values (v_invite.brand_id, auth.uid(), v_invite.role, v_invite.invited_by)
  on conflict (brand_id, user_id) do update set role = excluded.role
  returning * into v_member;
  update public.brand_invites
     set status = 'accepted', accepted_by = auth.uid(), accepted_at = now()
   where id = p_invite;
  return v_member;
end;
$$;
revoke all on function public.accept_brand_invite(uuid) from public, anon;
grant execute on function public.accept_brand_invite(uuid) to authenticated;
