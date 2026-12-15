-- Task assignment. Every task can carry one assignee, and crew visibility
-- narrows: crew read only the tasks assigned to them, and only the projects
-- where at least one task is theirs. Owner and office assign, reassign and
-- unassign through assign_task; nobody flips assignee_id through the table
-- API. Existing tasks stay unassigned, so crew see nothing until the owner
-- assigns.

-- ---------------------------------------------------------------------------
-- Column and index

alter table public.tasks
  add column assignee_id uuid references auth.users (id) on delete set null;

create index tasks_project_id_assignee_id_idx
  on public.tasks (project_id, assignee_id);

-- ---------------------------------------------------------------------------
-- Who can open a project. Owner and office see every project of their
-- company; crew see a project only while at least one of its tasks is
-- assigned to them. Every assignment rule below leans on this one function,
-- so a future crew-lead role changes this function only.
--
-- Security definer, like private.is_member: the projects policy has to read
-- tasks (and the activity and captures policies have to read projects)
-- without recursing into those tables' own policies.

create function private.can_see_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_project_id
      and (
        private.has_role(p.organization_id, array['owner', 'office'])
        or (
          private.is_member(p.organization_id)
          and exists (
            select 1
            from public.tasks t
            where t.project_id = p.id
              and t.assignee_id = (select auth.uid())
          )
        )
      )
  );
$$;

revoke execute on function private.can_see_project(uuid) from public, anon;
grant execute on function private.can_see_project(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Replace the read rules. Policies are OR-ed, so each old policy goes first,
-- by name and without "if exists": a wrong name fails the migration instead
-- of leaving the looser rule in force.

-- projects: members saw every project; now owner/office see all, crew only
-- projects holding a task assigned to them.
drop policy "Members can read projects" on public.projects;

create policy "Owner, office and assigned crew can read projects"
  on public.projects for select to authenticated
  using (private.can_see_project(id));

-- tasks: members saw every task; now owner/office see all, crew only their
-- own, and only while still a member. Deliberately not can_see_project:
-- crew on a project still see only the tasks assigned to them, not the
-- project's whole list.
drop policy "Members can read tasks" on public.tasks;

create policy "Owner, office and the assignee can read tasks"
  on public.tasks for select to authenticated
  using (
    private.has_role(organization_id, array['owner', 'office'])
    or (
      assignee_id = (select auth.uid())
      and private.is_member(organization_id)
    )
  );

-- captures insert: the old rules (own draft, project in the same company)
-- plus the project must be visible, so crew can send updates only where
-- they have assigned work.
drop policy "Members can create their own draft captures" on public.captures;

create policy "Members draft captures on projects they can see"
  on public.captures for insert to authenticated
  with check (
    private.is_member(organization_id)
    and author_id = (select auth.uid())
    and status = 'draft'
    and exists (
      select 1 from public.projects p
      where p.id = captures.project_id
        and p.organization_id = captures.organization_id
    )
    and private.can_see_project(project_id)
  );

-- captures update: same owner-of-the-draft rule, but the with check also
-- requires a visible project. Without it, crew could draft a capture on an
-- assigned project and then move it to one they are not assigned to,
-- sidestepping the insert rule above.
drop policy "The author can edit their capture while it is a draft" on public.captures;

create policy "The author can edit their capture while it is a draft"
  on public.captures for update to authenticated
  using (
    author_id = (select auth.uid())
    and status = 'draft'
  )
  with check (
    private.is_member(organization_id)
    and author_id = (select auth.uid())
    and status = 'draft'
    and exists (
      select 1 from public.projects p
      where p.id = captures.project_id
        and p.organization_id = captures.organization_id
    )
    and private.can_see_project(project_id)
  );

-- activity: members saw every row; the membership condition stays, and crew
-- are narrowed to projects they can see. Owner and office keep every row
-- they see today, including any future row with no project (project_id is
-- not null today; the null check is there so a later nullable column can't
-- silently hide rows from them).
drop policy "Members can read activity" on public.activity;

create policy "Members can read activity on projects they can see"
  on public.activity for select to authenticated
  using (
    private.is_member(organization_id)
    and (
      private.has_role(organization_id, array['owner', 'office'])
      or (
        project_id is not null
        and private.can_see_project(project_id)
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Nobody sets assignee_id through the table API. Same pattern as the review
-- marks on captures: the update grant names the columns the app really
-- edits (status from the task checkbox, status and due_date from
-- apply_change, assignee_id from assign_task), and the guard trigger makes
-- assignment changes go through the function, which writes the activity
-- entry. service_role and migrations pass the guard unchanged.

revoke update on public.tasks from authenticated;
grant update (status, due_date, assignee_id) on public.tasks to authenticated;

create trigger tasks_guard_assignment
  before update on public.tasks
  for each row
  when (new.assignee_id is distinct from old.assignee_id)
  execute function private.only_decision_functions();

-- ---------------------------------------------------------------------------
-- assign_task: owner and office assign, reassign (new person) or unassign
-- (null). Security invoker, so RLS does the real gatekeeping: the select
-- ... for update applies the tasks update policy (owner/office only), and
-- crew or another company get the same combined message as a missing id.

-- p_assignee defaults to null so the generated web types mark it optional:
-- unassigning is a call without it, not a cast around a non-null type.
create function public.assign_task(p_task_id uuid, p_assignee uuid default null)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_org     uuid;
  v_project uuid;
  v_count   int;
begin
  perform set_config('sharedlook.decision', 'on', true);

  select organization_id, project_id
    into v_org, v_project
    from public.tasks
   where id = p_task_id
     for update;
  if not found then
    raise exception 'Task not found, or assigning is not yours to do.';
  end if;

  if p_assignee is not null and not exists (
    select 1 from public.memberships m
    where m.organization_id = v_org
      and m.user_id = p_assignee
  ) then
    raise exception 'That person is not on this team.';
  end if;

  update public.tasks
     set assignee_id = p_assignee
   where id = p_task_id;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Task not found, or assigning is not yours to do.';
  end if;

  -- One timeline entry, no task title and no assignee name.
  insert into public.activity
    (organization_id, project_id, actor_id, type, summary, visibility)
  values
    (v_org, v_project, (select auth.uid()), 'task_assigned',
     private.caller_name(v_org)
       || case when p_assignee is null then ' unassigned a task'
               else ' assigned a task' end,
     'team');
end;
$$;

revoke execute on function public.assign_task(uuid, uuid) from public, anon;
grant execute on function public.assign_task(uuid, uuid) to authenticated;
