-- Core tables for companies, team members, jobs and tasks, with
-- Row Level Security keeping each company's rows to its own members.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  trade      text,
  created_at timestamptz not null default now()
);

create table public.memberships (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  role            text not null check (role in ('owner', 'office', 'crew')),
  full_name       text,
  email           text,
  created_at      timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table public.projects (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null,
  address         text,
  client_name     text,
  client_phone    text,
  client_email    text,
  target_date     date,
  status          text not null default 'active'
                  check (status in ('active', 'completed', 'archived')),
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);

create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id      uuid not null references public.projects (id) on delete cascade,
  title           text not null,
  status          text not null default 'todo'
                  check (status in ('todo', 'in_progress', 'blocked', 'done')),
  due_date        date,
  position        int,
  created_at      timestamptz not null default now()
);

-- memberships (organization_id, user_id) already has an index through its
-- unique constraint, which also serves lookups by organization alone.
create index memberships_user_id_idx on public.memberships (user_id);
create index projects_organization_id_idx on public.projects (organization_id);
create index tasks_organization_id_idx on public.tasks (organization_id);
create index tasks_project_id_idx on public.tasks (project_id);

-- ---------------------------------------------------------------------------
-- Membership helpers, in a schema the Data API does not expose.
-- Security definer so they read memberships without triggering the
-- memberships policy that calls them (which would recurse forever).
-- ---------------------------------------------------------------------------

create schema private;
grant usage on schema private to authenticated;

create function private.is_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = org
      and m.user_id = (select auth.uid())
  );
$$;

create function private.has_role(org uuid, roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = org
      and m.user_id = (select auth.uid())
      and m.role = any (roles)
  );
$$;

revoke execute on function private.is_member(uuid) from public, anon;
revoke execute on function private.has_role(uuid, text[]) from public, anon;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.has_role(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.memberships   enable row level security;
alter table public.projects      enable row level security;
alter table public.tasks         enable row level security;

-- RLS decides which rows; these grants decide which actions are possible
-- at all. anon gets nothing.
revoke all on public.organizations, public.memberships, public.projects, public.tasks from anon;
grant select, insert, update, delete
  on public.organizations, public.memberships, public.projects, public.tasks
  to authenticated;

-- organizations: members read; owners update. No direct insert — companies
-- are created through create_organization(). No delete for now.
create policy "Members can read their organization"
  on public.organizations for select to authenticated
  using (private.is_member(id));

create policy "Owners can update their organization"
  on public.organizations for update to authenticated
  using (private.has_role(id, array['owner']))
  with check (private.has_role(id, array['owner']));

-- memberships: members read their company's roster. All writes go through
-- the API with the secret key, never from the browser.
create policy "Members can read their organization's memberships"
  on public.memberships for select to authenticated
  using (private.is_member(organization_id));

-- projects
create policy "Members can read projects"
  on public.projects for select to authenticated
  using (private.is_member(organization_id));

create policy "Owner and office can create projects"
  on public.projects for insert to authenticated
  with check (private.has_role(organization_id, array['owner', 'office']));

create policy "Owner and office can update projects"
  on public.projects for update to authenticated
  using (private.has_role(organization_id, array['owner', 'office']))
  with check (private.has_role(organization_id, array['owner', 'office']));

create policy "Owners can delete projects"
  on public.projects for delete to authenticated
  using (private.has_role(organization_id, array['owner']));

-- tasks: the write checks also pin the task to a project of the same
-- organization, so a task can't be attached to another company's job.
create policy "Members can read tasks"
  on public.tasks for select to authenticated
  using (private.is_member(organization_id));

create policy "Owner and office can create tasks"
  on public.tasks for insert to authenticated
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and exists (
      select 1 from public.projects p
      where p.id = tasks.project_id
        and p.organization_id = tasks.organization_id
    )
  );

create policy "Owner and office can update tasks"
  on public.tasks for update to authenticated
  using (private.has_role(organization_id, array['owner', 'office']))
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and exists (
      select 1 from public.projects p
      where p.id = tasks.project_id
        and p.organization_id = tasks.organization_id
    )
  );

create policy "Owner and office can delete tasks"
  on public.tasks for delete to authenticated
  using (private.has_role(organization_id, array['owner', 'office']));

-- ---------------------------------------------------------------------------
-- create_organization: a signed-in user starts a company and becomes its
-- owner in one transaction. Security definer, because organizations and
-- memberships allow no direct inserts.
-- ---------------------------------------------------------------------------

create function public.create_organization(
  p_name      text,
  p_trade     text,
  p_full_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid;
  v_email text;
  v_org   uuid;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'You must be signed in to create a company.';
  end if;

  if p_name is null or btrim(p_name) = '' then
    raise exception 'Company name is required.';
  end if;

  if exists (select 1 from public.memberships m where m.user_id = v_user) then
    raise exception 'You already belong to a company.';
  end if;

  insert into public.organizations (name, trade)
  values (btrim(p_name), p_trade)
  returning id into v_org;

  select u.email::text into v_email from auth.users u where u.id = v_user;

  insert into public.memberships (organization_id, user_id, role, full_name, email)
  values (v_org, v_user, 'owner', p_full_name, v_email);

  return v_org;
end;
$$;

revoke execute on function public.create_organization(text, text, text) from public, anon;
grant execute on function public.create_organization(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- create_project: a job and its starting tasks in one transaction, keeping
-- the task order. Security invoker, so the RLS policies above still decide
-- who may create projects and tasks.
-- ---------------------------------------------------------------------------

create function public.create_project(
  p_organization_id uuid,
  p_name            text,
  p_address         text,
  p_target_date     date,
  p_client_name     text,
  p_client_phone    text,
  p_client_email    text,
  p_tasks           text[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project uuid;
begin
  insert into public.projects
    (organization_id, name, address, target_date, client_name, client_phone, client_email)
  values
    (p_organization_id, p_name, p_address, p_target_date,
     p_client_name, p_client_phone, p_client_email)
  returning id into v_project;

  insert into public.tasks (organization_id, project_id, title, position)
  select p_organization_id, v_project, btrim(t.title), t.ord::int
  from unnest(p_tasks) with ordinality as t (title, ord)
  where btrim(coalesce(t.title, '')) <> '';

  return v_project;
end;
$$;

revoke execute on function public.create_project(uuid, text, text, date, text, text, text, text[]) from public, anon;
grant execute on function public.create_project(uuid, text, text, date, text, text, text, text[]) to authenticated;
