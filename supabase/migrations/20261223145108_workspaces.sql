-- Workspaces: a company account, its plan limits, the people in it and their
-- profiles, plus the one helper the policies lean on and the onboarding
-- function.
--
-- Access in one line: a member sees their workspace row in any status (the UI
-- must be able to say "pending activation" or "suspended"), their own
-- membership rows in any status, and everything else only while the workspace
-- is active — so suspension cuts access everywhere through one function.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.workspaces (
  id                        uuid primary key default gen_random_uuid(),
  name                      text not null,
  state                     text,
  business_activities       text[] not null default '{}',
  business_activities_other text,
  status                    text not null default 'pending_activation'
                            check (status in
                              ('pending_activation', 'active', 'suspended', 'closed')),
  status_reason             text,
  activated_at              timestamptz,
  suspended_at              timestamptz,
  created_by                uuid references auth.users (id) on delete set null,
  created_at                timestamptz not null default now()
);

create index workspaces_status_idx on public.workspaces (status);

-- Plan and limits: readable only by the workspace's administrators, written
-- only with the secret key (activation copies the code's plan onto it).
create table public.workspace_limits (
  workspace_id       uuid primary key references public.workspaces (id) on delete cascade,
  plan               text not null default 'pilot'
                     check (plan in ('pilot', 'professional', 'business', 'enterprise')),
  seat_limit         int,
  sms_monthly_limit  int,
  activation_code_id uuid references public.activation_codes (id),
  updated_at         timestamptz not null default now()
);

-- One row per person, shared by all their workspaces.
create table public.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null,
  phone      text,
  notify_by  text not null default 'email' check (notify_by in ('email', 'sms', 'both')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Person + workspace + role. One person can have rows in several workspaces.
-- The owner is an administrator with a flag, and each workspace has exactly
-- one. Removing someone deletes the row; the audit log keeps the history.
create table public.memberships (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null
               check (role in ('administrator', 'manager', 'contributor', 'viewer')),
  is_owner     boolean not null default false,
  invited_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (workspace_id, user_id),
  constraint memberships_owner_is_administrator
    check (not is_owner or role = 'administrator')
);

create index memberships_user_id_idx on public.memberships (user_id);

create unique index memberships_one_owner_idx
  on public.memberships (workspace_id)
  where is_owner;

-- ---------------------------------------------------------------------------
-- private.workspace_role: the caller's role in a workspace, or null.
-- Security definer, like the residential is_member was: the memberships
-- policy calls it, so it must read memberships without recursing into that
-- same policy. With active_only (the default), a workspace that isn't active
-- returns null — suspension cuts access everywhere in this one place.
-- init_core already granted authenticated usage on schema private.
-- ---------------------------------------------------------------------------

create function private.workspace_role(ws uuid, active_only boolean default true)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.memberships m
  join public.workspaces w on w.id = m.workspace_id
  where m.workspace_id = ws
    and m.user_id = (select auth.uid())
    and (not active_only or w.status = 'active');
$$;

revoke execute on function private.workspace_role(uuid, boolean) from public, anon;
grant execute on function private.workspace_role(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security and grants. anon gets nothing; authenticated gets
-- exactly what the policies below cover; service_role is granted explicitly
-- because this project auto-grants nothing.
-- ---------------------------------------------------------------------------

alter table public.workspaces       enable row level security;
alter table public.workspace_limits enable row level security;
alter table public.profiles         enable row level security;
alter table public.memberships      enable row level security;

revoke all on public.workspaces, public.workspace_limits,
  public.profiles, public.memberships
  from anon;

grant select on public.workspaces to authenticated;
-- Administrators may fix the company details; status is deliberately not in
-- the list — it changes only through the platform and activation functions.
grant update (name, state, business_activities, business_activities_other)
  on public.workspaces to authenticated;

grant select on public.workspace_limits to authenticated;

grant select on public.profiles to authenticated;
grant insert (user_id, full_name, phone, notify_by) on public.profiles to authenticated;
grant update (full_name, phone, notify_by)          on public.profiles to authenticated;

-- Membership writes happen only in definer functions and the API.
grant select on public.memberships to authenticated;

grant select, insert, update, delete
  on public.workspaces, public.workspace_limits, public.profiles, public.memberships
  to service_role;

-- workspaces: any member sees it, whatever the status.
create policy "Members can read their workspaces"
  on public.workspaces for select to authenticated
  using (private.workspace_role(id, false) is not null);

create policy "Administrators can update their workspace"
  on public.workspaces for update to authenticated
  using (private.workspace_role(id) = 'administrator')
  with check (private.workspace_role(id) = 'administrator');

-- workspace_limits: administrators only, active workspaces only.
create policy "Administrators can read their workspace limits"
  on public.workspace_limits for select to authenticated
  using (private.workspace_role(workspace_id) = 'administrator');

-- profiles: yourself always; anyone else only through a shared workspace. The
-- subquery runs under memberships' own RLS, so "I can see one of their
-- membership rows" means exactly "we share an active workspace".
create policy "People can read their own and workspace-mates' profiles"
  on public.profiles for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.memberships m
      where m.user_id = profiles.user_id
    )
  );

create policy "People can create their own profile"
  on public.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "People can update their own profile"
  on public.profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- memberships: your own rows in any status (onboarding on a pending workspace
-- and a "this workspace is suspended" notice both need them); the rest of a
-- roster only while the workspace is active.
create policy "Members can read their memberships and active rosters"
  on public.memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.workspace_role(workspace_id) is not null
  );

-- ---------------------------------------------------------------------------
-- create_workspace: onboarding steps F09–F12 in one transaction. Security
-- definer, because workspaces, workspace_limits and memberships allow no
-- direct inserts. A person may create several workspaces — deliberately no
-- one-company block this time.
-- ---------------------------------------------------------------------------

create function public.create_workspace(
  p_name       text,
  p_state      text,
  p_activities text[],
  p_other      text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_ws   uuid;
  v_bad  text;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'You must be signed in to create a workspace.';
  end if;

  if p_name is null or btrim(p_name) = '' then
    raise exception 'Workspace name is required.';
  end if;

  if p_state is null or upper(btrim(p_state)) <> all (array[
    'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA',
    'HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
    'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
    'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
    'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC'
  ]) then
    raise exception 'Pick a US state.';
  end if;

  if p_activities is null or cardinality(p_activities) = 0 then
    raise exception 'Pick at least one business activity.';
  end if;

  select a into v_bad
  from unnest(p_activities) as a
  where a <> all (array[
    'manufacture', 'sell_supply', 'distribute', 'represent',
    'design_specify', 'install', 'service', 'operate', 'other'
  ])
  limit 1;
  if v_bad is not null then
    raise exception 'Unknown business activity: %', v_bad;
  end if;

  insert into public.workspaces
    (name, state, business_activities, business_activities_other, created_by)
  values
    (btrim(p_name), upper(btrim(p_state)), p_activities,
     nullif(btrim(coalesce(p_other, '')), ''), v_user)
  returning id into v_ws;

  insert into public.workspace_limits (workspace_id) values (v_ws);

  insert into public.memberships (workspace_id, user_id, role, is_owner)
  values (v_ws, v_user, 'administrator', true);

  insert into public.audit_log
    (actor_kind, actor_user_id, workspace_id, action, target_type, target_id, details)
  values
    ('user', v_user, v_ws, 'workspace.create', 'workspace', v_ws,
     jsonb_build_object('name', btrim(p_name), 'state', upper(btrim(p_state))));

  return v_ws;
end;
$$;

revoke execute on function public.create_workspace(text, text, text[], text)
  from public, anon;
grant execute on function public.create_workspace(text, text, text[], text)
  to authenticated;
