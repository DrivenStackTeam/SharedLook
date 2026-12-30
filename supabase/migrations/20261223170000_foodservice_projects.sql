-- Projects, equipment, stages, checklists, participants, templates and the
-- timeline: the dealer side of the foodservice build (ARCHITECTURE §7.4–§7.10,
-- §8.1–§8.2, §9.1). No links, evidence, issues, handoff or invitations yet —
-- those tables arrive with their features.
--
-- Access in one line: an Administrator of the owning workspace sees and edits
-- every project in it; a Manager/Contributor/Viewer only projects they are
-- assigned to or created (Managers edit, the others read); nobody outside the
-- workspace sees anything; a workspace that isn't active hides it all.
--
-- Two decisions worth naming:
-- 1. Same-project and same-workspace integrity is in the schema, not only in
--    functions: composite foreign keys ((participant_id, project_id),
--    (equipment_id, project_id), (project_id, workspace_id), …) make a
--    mismatched pair unrepresentable, whatever path writes the row.
-- 2. The timeline tells the whole story. Structural changes go through the
--    RPCs below, which write their own timeline rows; direct writes the
--    policies allow (equipment, participants, staff assignments) get theirs
--    from triggers. Summaries carry names and counts only — never prices,
--    costs or note text.

-- ---------------------------------------------------------------------------
-- Templates first: checklists reference them.
-- ---------------------------------------------------------------------------

create table public.checklist_templates (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade, -- null = global
  name         text not null,
  stage_kind   text not null check (stage_kind in
                 ('site_readiness', 'delivery', 'install', 'startup_test', 'handoff', 'custom')),
  description  text,
  archived_at  timestamptz,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

create index checklist_templates_workspace_idx on public.checklist_templates (workspace_id);

create table public.checklist_template_items (
  id             uuid primary key default gen_random_uuid(),
  template_id    uuid not null references public.checklist_templates (id) on delete cascade,
  position       int not null,
  text           text not null,
  help_text      text,
  requires_photo boolean not null default false
);

create index checklist_template_items_template_idx
  on public.checklist_template_items (template_id, position);

-- ---------------------------------------------------------------------------
-- Projects and who works on them
-- ---------------------------------------------------------------------------

create table public.projects (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  name             text not null,
  customer_name    text,
  site_address     text,
  site_city        text,
  site_state       text,
  site_postal_code text,
  status           text not null default 'active'
                   check (status in ('active', 'handed_off', 'archived')),
  external_ref     text, -- PO or sales-order number
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  handed_off_at    timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Targets for the composite FKs below: a child row that repeats
  -- workspace_id can never disagree with its project's.
  constraint projects_id_workspace_unique unique (id, workspace_id)
);

create index projects_workspace_idx  on public.projects (workspace_id);
create index projects_created_by_idx on public.projects (created_by);

-- The owning workspace's own staff on a project: what "Managers see projects
-- they're assigned to" reads.
create table public.project_assignments (
  project_id   uuid not null,
  user_id      uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null,
  assigned_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (project_id, workspace_id)
    references public.projects (id, workspace_id) on delete cascade
  -- "The assignee must be a member of the project's workspace" stays in the
  -- insert policy: memberships rows are deleted when someone leaves, so a
  -- foreign key here would block removing people from the company.
);

create index project_assignments_user_idx on public.project_assignments (user_id);

-- Named link users. No account. Removal is soft (removed_at): the next task's
-- links and photos point at participants, so their history must survive.
create table public.participants (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null,
  workspace_id      uuid not null,
  type              text not null check (type in
                      ('gc', 'installer', 'service_contractor', 'end_user', 'other')),
  full_name         text not null,
  company_name      text,
  phone             text, -- E.164
  email             text, -- stored lower-cased
  preferred_channel text not null default 'sms'
                    check (preferred_channel in ('sms', 'email', 'both')),
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  removed_at        timestamptz,
  created_at        timestamptz not null default now(),
  constraint participants_id_project_unique unique (id, project_id),
  foreign key (project_id, workspace_id)
    references public.projects (id, workspace_id) on delete cascade,
  -- Reachable on the channel they prefer.
  constraint participants_reachable check (
    (phone is not null or email is not null)
    and (preferred_channel <> 'sms'   or phone is not null)
    and (preferred_channel <> 'email' or email is not null)
    and (preferred_channel <> 'both'  or (phone is not null and email is not null))
  )
);

create index participants_project_idx on public.participants (project_id);

-- ---------------------------------------------------------------------------
-- Equipment
-- ---------------------------------------------------------------------------

create table public.equipment (
  id                   uuid primary key default gen_random_uuid(),
  project_id           uuid not null,
  workspace_id         uuid not null,
  tag                  text, -- the line or plan tag, e.g. WIC-1
  manufacturer         text,
  model                text,
  description          text,
  serial_number        text,
  quantity             int not null default 1 check (quantity > 0),
  po_number            text,
  warranty_summary     text,
  warranty_months      int,
  service_contact_name  text,
  service_contact_phone text,
  source               text not null default 'manual'
                       check (source in ('manual', 'csv', 'erp')),
  import_batch_id      uuid, -- rows from one CSV upload share it
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint equipment_id_project_unique   unique (id, project_id),
  constraint equipment_id_workspace_unique unique (id, workspace_id),
  foreign key (project_id, workspace_id)
    references public.projects (id, workspace_id) on delete cascade
);

create index equipment_project_idx on public.equipment (project_id);

-- Cost, price and internal notes never leave the owning workspace, and within
-- it only administrators and the project's managers (RLS filters rows, not
-- columns, so money sits in its own table).
create table public.equipment_internal (
  equipment_id    uuid primary key,
  workspace_id    uuid not null,
  unit_cost_cents int,
  sell_price_cents int,
  internal_note   text,
  updated_at      timestamptz not null default now(),
  foreign key (equipment_id, workspace_id)
    references public.equipment (id, workspace_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Stages, checklists, items
-- ---------------------------------------------------------------------------

create table public.stages (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null,
  workspace_id uuid not null,
  position     int not null,
  name         text not null,
  kind         text not null check (kind in
                 ('site_readiness', 'delivery', 'install', 'startup_test', 'handoff', 'custom')),
  status       text not null default 'locked'
               check (status in ('locked', 'open', 'in_review', 'blocked', 'complete')),
  release_mode text not null default 'manual' check (release_mode in ('manual', 'auto')),
  released_at  timestamptz,
  released_by  uuid references auth.users (id) on delete set null,
  completed_at timestamptz,
  completed_by uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint stages_id_project_unique unique (id, project_id),
  foreign key (project_id, workspace_id)
    references public.projects (id, workspace_id) on delete cascade,
  -- Deferrable so reordering can pass through duplicate positions mid-statement.
  constraint stages_position_per_project
    unique (project_id, position) deferrable initially immediate
);

create table public.checklists (
  id               uuid primary key default gen_random_uuid(),
  stage_id         uuid not null,
  project_id       uuid not null,
  workspace_id     uuid not null,
  title            text not null,
  instructions     text,
  participant_id   uuid,
  assignee_user_id uuid references auth.users (id) on delete set null,
  status           text not null default 'not_started'
                   check (status in ('not_started', 'in_progress', 'submitted',
                                     'accepted', 'returned', 'problem')),
  template_id      uuid references public.checklist_templates (id) on delete set null,
  submitted_at     timestamptz,
  accepted_at      timestamptz,
  accepted_by      uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  -- Target for the item and equipment-tick FKs: pins project and workspace at once.
  constraint checklists_id_project_workspace_unique unique (id, project_id, workspace_id),
  foreign key (stage_id, project_id)
    references public.stages (id, project_id) on delete cascade,
  foreign key (project_id, workspace_id)
    references public.projects (id, workspace_id) on delete cascade,
  -- A checklist can only be assigned to a participant of its own project.
  -- Removing a participant (hard delete, service only) unassigns without
  -- touching project_id thanks to the column list.
  foreign key (participant_id, project_id)
    references public.participants (id, project_id)
    on delete set null (participant_id),
  constraint checklists_one_assignee
    check (participant_id is null or assignee_user_id is null)
);

create index checklists_stage_idx       on public.checklists (stage_id);
create index checklists_project_idx     on public.checklists (project_id);
create index checklists_participant_idx on public.checklists (participant_id);

create table public.checklist_items (
  id                         uuid primary key default gen_random_uuid(),
  checklist_id               uuid not null,
  project_id                 uuid not null,
  workspace_id               uuid not null,
  position                   int not null,
  text                       text not null,
  help_text                  text,
  requires_photo             boolean not null default false,
  equipment_id               uuid,
  result                     text not null default 'pending'
                             check (result in ('pending', 'done', 'problem', 'not_applicable')),
  result_note                text,
  answered_at                timestamptz,
  answered_by_participant_id uuid references public.participants (id) on delete set null,
  answered_by_user_id        uuid references auth.users (id) on delete set null,
  foreign key (checklist_id, project_id, workspace_id)
    references public.checklists (id, project_id, workspace_id) on delete cascade,
  -- Only this project's equipment can be referenced; deleting the equipment
  -- clears the reference but keeps the item.
  foreign key (equipment_id, project_id)
    references public.equipment (id, project_id)
    on delete set null (equipment_id)
);

create index checklist_items_checklist_idx
  on public.checklist_items (checklist_id, position);

-- Which equipment a checklist covers.
create table public.checklist_equipment (
  checklist_id uuid not null,
  equipment_id uuid not null,
  project_id   uuid not null,
  workspace_id uuid not null,
  primary key (checklist_id, equipment_id),
  foreign key (checklist_id, project_id, workspace_id)
    references public.checklists (id, project_id, workspace_id) on delete cascade,
  -- Same project only; deleting equipment unticks it everywhere.
  foreign key (equipment_id, project_id)
    references public.equipment (id, project_id) on delete cascade
);

create index checklist_equipment_equipment_idx
  on public.checklist_equipment (equipment_id);

-- ---------------------------------------------------------------------------
-- Timeline
-- ---------------------------------------------------------------------------

create table public.timeline_events (
  id                       uuid primary key default gen_random_uuid(),
  workspace_id             uuid not null,
  project_id               uuid not null,
  stage_id                 uuid references public.stages (id) on delete set null,
  checklist_id             uuid references public.checklists (id) on delete set null,
  type                     text not null,
  summary                  text not null, -- fixed templates, names and counts only
  actor_kind               text not null default 'user'
                           check (actor_kind in ('user', 'participant', 'system')),
  actor_user_id            uuid references auth.users (id) on delete set null,
  actor_participant_id     uuid references public.participants (id) on delete set null,
  actor_name               text, -- snapshot, so viewers never read other workspaces' profiles
  visible_to_collaborators boolean not null default false,
  visible_to_link          boolean not null default false,
  created_at               timestamptz not null default now(),
  foreign key (project_id, workspace_id)
    references public.projects (id, workspace_id) on delete cascade
);

create index timeline_events_project_idx
  on public.timeline_events (project_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helpers (private schema; init_core granted authenticated usage on it)
-- ---------------------------------------------------------------------------

-- "What is the caller on this project?" — §8.1, without the collaborator
-- branch (project_access arrives with invitations). Security definer so the
-- policies that call it never recurse into themselves.
create function private.project_role(p uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.workspace_role(pr.workspace_id) = 'administrator'
      then 'administrator'
    when private.workspace_role(pr.workspace_id) is not null
     and (pr.created_by = (select auth.uid())
          or exists (select 1 from public.project_assignments pa
                      where pa.project_id = pr.id
                        and pa.user_id = (select auth.uid())))
      then private.workspace_role(pr.workspace_id)
  end
  from public.projects pr
  where pr.id = p;
$$;

revoke execute on function private.project_role(uuid) from public, anon;
grant execute on function private.project_role(uuid) to authenticated;

create function private.can_see_project(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.project_role(p) is not null;
$$;

revoke execute on function private.can_see_project(uuid) from public, anon;
grant execute on function private.can_see_project(uuid) to authenticated;

-- The caller's display name for timeline summaries, rebuilt against profiles
-- (the residential one read memberships, which moved away).
create function private.caller_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(p.full_name), '')
       from public.profiles p
      where p.user_id = (select auth.uid())),
    'A teammate'
  );
$$;

revoke execute on function private.caller_name() from public, anon;
grant execute on function private.caller_name() to authenticated;

-- Keeps updated_at honest on direct browser edits.
create function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke execute on function private.touch_updated_at() from public, anon, authenticated;

create trigger projects_touch_updated_at
  before update on public.projects
  for each row execute function private.touch_updated_at();

create trigger equipment_touch_updated_at
  before update on public.equipment
  for each row execute function private.touch_updated_at();

create trigger equipment_internal_touch_updated_at
  before update on public.equipment_internal
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security and grants. anon gets nothing; authenticated gets exactly
-- what the policies cover, with column lists keeping status and result columns
-- out of reach; service_role is granted explicitly (nothing is automatic).
-- ---------------------------------------------------------------------------

alter table public.checklist_templates      enable row level security;
alter table public.checklist_template_items enable row level security;
alter table public.projects                 enable row level security;
alter table public.project_assignments      enable row level security;
alter table public.participants             enable row level security;
alter table public.equipment                enable row level security;
alter table public.equipment_internal       enable row level security;
alter table public.stages                   enable row level security;
alter table public.checklists               enable row level security;
alter table public.checklist_items          enable row level security;
alter table public.checklist_equipment      enable row level security;
alter table public.timeline_events          enable row level security;

revoke all on public.checklist_templates, public.checklist_template_items,
  public.projects, public.project_assignments, public.participants,
  public.equipment, public.equipment_internal, public.stages,
  public.checklists, public.checklist_items, public.checklist_equipment,
  public.timeline_events
  from anon;

grant select, insert, update, delete on public.checklist_templates,
  public.checklist_template_items, public.projects, public.project_assignments,
  public.participants, public.equipment, public.equipment_internal,
  public.stages, public.checklists, public.checklist_items,
  public.checklist_equipment, public.timeline_events
  to service_role;

-- projects: status and handed_off_at change only through future decision
-- functions, so they're not in any grant.
grant select on public.projects to authenticated;
grant insert (id, workspace_id, name, customer_name, site_address, site_city,
              site_state, site_postal_code, external_ref, created_by)
  on public.projects to authenticated;
grant update (name, customer_name, site_address, site_city, site_state,
              site_postal_code, external_ref)
  on public.projects to authenticated;

grant select, delete on public.project_assignments to authenticated;
grant insert (project_id, user_id, workspace_id, assigned_by)
  on public.project_assignments to authenticated;

-- participants: no delete — removal is soft (removed_at).
grant select on public.participants to authenticated;
grant insert (id, project_id, workspace_id, type, full_name, company_name,
              phone, email, preferred_channel, created_by)
  on public.participants to authenticated;
grant update (type, full_name, company_name, phone, email, preferred_channel,
              removed_at)
  on public.participants to authenticated;

grant select, delete on public.equipment to authenticated;
grant insert (id, project_id, workspace_id, tag, manufacturer, model,
              description, serial_number, quantity, po_number,
              warranty_summary, warranty_months, service_contact_name,
              service_contact_phone, source, import_batch_id)
  on public.equipment to authenticated;
grant update (tag, manufacturer, model, description, serial_number, quantity,
              po_number, warranty_summary, warranty_months,
              service_contact_name, service_contact_phone)
  on public.equipment to authenticated;

grant select, delete on public.equipment_internal to authenticated;
grant insert (equipment_id, workspace_id, unit_cost_cents, sell_price_cents,
              internal_note)
  on public.equipment_internal to authenticated;
grant update (unit_cost_cents, sell_price_cents, internal_note)
  on public.equipment_internal to authenticated;

-- stages: structure only; status and the release/complete columns are
-- function territory.
grant select, delete on public.stages to authenticated;
grant insert (id, project_id, workspace_id, position, name, kind)
  on public.stages to authenticated;
grant update (name, position) on public.stages to authenticated;

grant select, delete on public.checklists to authenticated;
grant insert (id, stage_id, project_id, workspace_id, title, instructions,
              participant_id, template_id)
  on public.checklists to authenticated;
grant update (title, instructions, participant_id)
  on public.checklists to authenticated;

-- checklist_items: never result, result_note or the answered_* columns.
grant select, delete on public.checklist_items to authenticated;
grant insert (id, checklist_id, project_id, workspace_id, position, text,
              help_text, requires_photo, equipment_id)
  on public.checklist_items to authenticated;
grant update (position, text, help_text, requires_photo, equipment_id)
  on public.checklist_items to authenticated;

grant select, delete on public.checklist_equipment to authenticated;
grant insert (checklist_id, equipment_id, project_id, workspace_id)
  on public.checklist_equipment to authenticated;

-- timeline_events: insert exists only for the RPCs below — a guard trigger
-- refuses any insert that didn't come through one (or the api).
grant select on public.timeline_events to authenticated;
grant insert (workspace_id, project_id, stage_id, checklist_id, type, summary,
              actor_kind, actor_user_id, actor_participant_id, actor_name,
              visible_to_collaborators, visible_to_link)
  on public.timeline_events to authenticated;

grant select on public.checklist_templates to authenticated;
grant insert (id, workspace_id, name, stage_kind, description, created_by)
  on public.checklist_templates to authenticated;
grant update (name, stage_kind, description, archived_at)
  on public.checklist_templates to authenticated;
grant delete on public.checklist_templates to authenticated;

grant select, insert, update, delete
  on public.checklist_template_items to authenticated;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

-- projects: the first two branches judge a row by its own columns, so the
-- select that follows `insert … returning` works before any assignment row
-- exists (the rule the residential select-policy fix established).
create policy "Administrators, creators and assigned people can read projects"
  on public.projects for select to authenticated
  using (
    private.workspace_role(workspace_id) = 'administrator'
    or (created_by = (select auth.uid())
        and private.workspace_role(workspace_id) is not null)
    or private.can_see_project(id)
  );

create policy "Administrators and managers can create projects"
  on public.projects for insert to authenticated
  with check (
    private.workspace_role(workspace_id) in ('administrator', 'manager')
    and created_by = (select auth.uid())
  );

create policy "Project administrators and managers can update projects"
  on public.projects for update to authenticated
  using (private.project_role(id) in ('administrator', 'manager'))
  with check (private.project_role(id) in ('administrator', 'manager'));

-- project_assignments
create policy "Workspace members who can see the project can read assignments"
  on public.project_assignments for select to authenticated
  using (
    private.workspace_role(workspace_id) is not null
    and private.can_see_project(project_id)
  );

create policy "Project administrators and managers can assign members"
  on public.project_assignments for insert to authenticated
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (
      select 1 from public.memberships m
      where m.workspace_id = project_assignments.workspace_id
        and m.user_id = project_assignments.user_id
    )
  );

create policy "Project administrators and managers can remove assignments"
  on public.project_assignments for delete to authenticated
  using (private.project_role(project_id) in ('administrator', 'manager'));

-- participants
create policy "People on the project can read participants"
  on public.participants for select to authenticated
  using (private.can_see_project(project_id));

create policy "Project administrators and managers can add participants"
  on public.participants for insert to authenticated
  with check (private.project_role(project_id) in ('administrator', 'manager'));

create policy "Project administrators and managers can edit participants"
  on public.participants for update to authenticated
  using (private.project_role(project_id) in ('administrator', 'manager'))
  with check (private.project_role(project_id) in ('administrator', 'manager'));

-- equipment
create policy "People on the project can read equipment"
  on public.equipment for select to authenticated
  using (private.can_see_project(project_id));

create policy "Project administrators and managers can add equipment"
  on public.equipment for insert to authenticated
  with check (private.project_role(project_id) in ('administrator', 'manager'));

create policy "Project administrators and managers can edit equipment"
  on public.equipment for update to authenticated
  using (private.project_role(project_id) in ('administrator', 'manager'))
  with check (private.project_role(project_id) in ('administrator', 'manager'));

create policy "Project administrators and managers can remove equipment"
  on public.equipment for delete to authenticated
  using (private.project_role(project_id) in ('administrator', 'manager'));

-- equipment_internal: administrators and the project's managers only. The
-- subquery runs under equipment's own RLS, which those roles pass.
create policy "Administrators and project managers can read internal figures"
  on public.equipment_internal for select to authenticated
  using (
    private.project_role((select e.project_id from public.equipment e
                           where e.id = equipment_internal.equipment_id))
      in ('administrator', 'manager')
  );

create policy "Administrators and project managers can add internal figures"
  on public.equipment_internal for insert to authenticated
  with check (
    private.project_role((select e.project_id from public.equipment e
                           where e.id = equipment_internal.equipment_id))
      in ('administrator', 'manager')
  );

create policy "Administrators and project managers can edit internal figures"
  on public.equipment_internal for update to authenticated
  using (
    private.project_role((select e.project_id from public.equipment e
                           where e.id = equipment_internal.equipment_id))
      in ('administrator', 'manager')
  )
  with check (
    private.project_role((select e.project_id from public.equipment e
                           where e.id = equipment_internal.equipment_id))
      in ('administrator', 'manager')
  );

create policy "Administrators and project managers can remove internal figures"
  on public.equipment_internal for delete to authenticated
  using (
    private.project_role((select e.project_id from public.equipment e
                           where e.id = equipment_internal.equipment_id))
      in ('administrator', 'manager')
  );

-- stages: structure changes only while the stage is locked.
create policy "People on the project can read stages"
  on public.stages for select to authenticated
  using (private.can_see_project(project_id));

create policy "Project administrators and managers can add locked stages"
  on public.stages for insert to authenticated
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and status = 'locked'
  );

create policy "Project administrators and managers can edit locked stages"
  on public.stages for update to authenticated
  using (
    private.project_role(project_id) in ('administrator', 'manager')
    and status = 'locked'
  )
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and status = 'locked'
  );

create policy "Project administrators and managers can remove locked stages"
  on public.stages for delete to authenticated
  using (
    private.project_role(project_id) in ('administrator', 'manager')
    and status = 'locked'
  );

-- checklists: follow their stage's lock.
create policy "People on the project can read checklists"
  on public.checklists for select to authenticated
  using (private.can_see_project(project_id));

create policy "Project administrators and managers can add checklists to locked stages"
  on public.checklists for insert to authenticated
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.stages s
                 where s.id = checklists.stage_id and s.status = 'locked')
  );

create policy "Project administrators and managers can edit checklists on locked stages"
  on public.checklists for update to authenticated
  using (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.stages s
                 where s.id = checklists.stage_id and s.status = 'locked')
  )
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.stages s
                 where s.id = checklists.stage_id and s.status = 'locked')
  );

create policy "Project administrators and managers can remove checklists on locked stages"
  on public.checklists for delete to authenticated
  using (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.stages s
                 where s.id = checklists.stage_id and s.status = 'locked')
  );

-- checklist_items: same lock rule, one join further out.
create policy "People on the project can read checklist items"
  on public.checklist_items for select to authenticated
  using (private.can_see_project(project_id));

create policy "Project administrators and managers can add items on locked stages"
  on public.checklist_items for insert to authenticated
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.checklists c
                  join public.stages s on s.id = c.stage_id
                 where c.id = checklist_items.checklist_id
                   and s.status = 'locked')
  );

create policy "Project administrators and managers can edit items on locked stages"
  on public.checklist_items for update to authenticated
  using (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.checklists c
                  join public.stages s on s.id = c.stage_id
                 where c.id = checklist_items.checklist_id
                   and s.status = 'locked')
  )
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.checklists c
                  join public.stages s on s.id = c.stage_id
                 where c.id = checklist_items.checklist_id
                   and s.status = 'locked')
  );

create policy "Project administrators and managers can remove items on locked stages"
  on public.checklist_items for delete to authenticated
  using (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.checklists c
                  join public.stages s on s.id = c.stage_id
                 where c.id = checklist_items.checklist_id
                   and s.status = 'locked')
  );

-- checklist_equipment
create policy "People on the project can read checklist equipment"
  on public.checklist_equipment for select to authenticated
  using (private.can_see_project(project_id));

create policy "Project administrators and managers can tick equipment on locked stages"
  on public.checklist_equipment for insert to authenticated
  with check (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.checklists c
                  join public.stages s on s.id = c.stage_id
                 where c.id = checklist_equipment.checklist_id
                   and s.status = 'locked')
  );

create policy "Project administrators and managers can untick equipment on locked stages"
  on public.checklist_equipment for delete to authenticated
  using (
    private.project_role(project_id) in ('administrator', 'manager')
    and exists (select 1 from public.checklists c
                  join public.stages s on s.id = c.stage_id
                 where c.id = checklist_equipment.checklist_id
                   and s.status = 'locked')
  );

-- timeline_events: everyone on the project reads everything (collaborator
-- filtering arrives with project_access). The insert policy says who may
-- cause an event; the guard trigger below says only functions may write one.
create policy "People on the project can read the timeline"
  on public.timeline_events for select to authenticated
  using (private.can_see_project(project_id));

create policy "Project administrators and managers can write timeline events"
  on public.timeline_events for insert to authenticated
  with check (private.project_role(project_id) in ('administrator', 'manager'));

-- checklist_templates: global ones for any active member; workspace ones for
-- that workspace. Writes touch workspace templates only; global templates are
-- written by migrations and the api.
create policy "Active members can read global and their workspace templates"
  on public.checklist_templates for select to authenticated
  using (
    (workspace_id is null and exists (
      select 1 from public.memberships m
        join public.workspaces w on w.id = m.workspace_id
       where m.user_id = (select auth.uid()) and w.status = 'active'))
    or private.workspace_role(workspace_id) is not null
  );

create policy "Workspace administrators and managers can add templates"
  on public.checklist_templates for insert to authenticated
  with check (
    workspace_id is not null
    and private.workspace_role(workspace_id) in ('administrator', 'manager')
  );

create policy "Workspace administrators and managers can edit their templates"
  on public.checklist_templates for update to authenticated
  using (
    workspace_id is not null
    and private.workspace_role(workspace_id) in ('administrator', 'manager')
  )
  with check (
    workspace_id is not null
    and private.workspace_role(workspace_id) in ('administrator', 'manager')
  );

create policy "Workspace administrators and managers can remove their templates"
  on public.checklist_templates for delete to authenticated
  using (
    workspace_id is not null
    and private.workspace_role(workspace_id) in ('administrator', 'manager')
  );

-- checklist_template_items follow their template.
create policy "Template items follow their template"
  on public.checklist_template_items for select to authenticated
  using (exists (select 1 from public.checklist_templates t
                  where t.id = checklist_template_items.template_id));

create policy "Workspace template items can be added by administrators and managers"
  on public.checklist_template_items for insert to authenticated
  with check (exists (
    select 1 from public.checklist_templates t
     where t.id = checklist_template_items.template_id
       and t.workspace_id is not null
       and private.workspace_role(t.workspace_id) in ('administrator', 'manager')
  ));

create policy "Workspace template items can be edited by administrators and managers"
  on public.checklist_template_items for update to authenticated
  using (exists (
    select 1 from public.checklist_templates t
     where t.id = checklist_template_items.template_id
       and t.workspace_id is not null
       and private.workspace_role(t.workspace_id) in ('administrator', 'manager')
  ))
  with check (exists (
    select 1 from public.checklist_templates t
     where t.id = checklist_template_items.template_id
       and t.workspace_id is not null
       and private.workspace_role(t.workspace_id) in ('administrator', 'manager')
  ));

create policy "Workspace template items can be removed by administrators and managers"
  on public.checklist_template_items for delete to authenticated
  using (exists (
    select 1 from public.checklist_templates t
     where t.id = checklist_template_items.template_id
       and t.workspace_id is not null
       and private.workspace_role(t.workspace_id) in ('administrator', 'manager')
  ));

-- ---------------------------------------------------------------------------
-- Guard triggers: status changes and timeline writes go through functions.
-- private.only_decision_functions survived the residential set-aside; it
-- passes when the transaction-local sharedlook.decision flag is set or the
-- caller isn't an authenticated browser session.
-- ---------------------------------------------------------------------------

create trigger stages_guard_status
  before update on public.stages
  for each row
  when (old.status is distinct from new.status)
  execute function private.only_decision_functions();

create trigger checklists_guard_status
  before update on public.checklists
  for each row
  when (old.status is distinct from new.status)
  execute function private.only_decision_functions();

create trigger timeline_events_guard_writes
  before insert on public.timeline_events
  for each row execute function private.only_decision_functions();

-- ---------------------------------------------------------------------------
-- Timeline triggers for the direct writes the policies allow, so the timeline
-- tells the whole story. Security definer: they pass the guard above, read
-- profiles for names, and need no timeline grants for the caller. Names and
-- counts only — never prices, costs or note text.
-- ---------------------------------------------------------------------------

-- One row per *statement* on equipment: a manual add names the item; a
-- multi-row insert logs the count; an all-CSV insert is an import — which is
-- also how import_equipment() gets its single timeline row.
create function private.equipment_timeline_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_name  text := private.caller_name();
  g record;
begin
  for g in
    select n.project_id, n.workspace_id, count(*)::int as n_rows,
           bool_and(n.source = 'csv') as all_csv,
           max(coalesce(nullif(btrim(n.tag), ''), nullif(btrim(n.model), ''),
                        'an equipment item')) as one_label
      from new_rows n
     group by n.project_id, n.workspace_id
  loop
    insert into public.timeline_events
      (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
    values (
      g.workspace_id, g.project_id,
      case when g.n_rows > 1 and g.all_csv then 'equipment_imported'
           else 'equipment_added' end,
      case when g.n_rows = 1 then v_name || ' added ' || g.one_label
           when g.all_csv then v_name || ' imported ' || g.n_rows
                               || ' equipment items from a CSV file'
           else v_name || ' added ' || g.n_rows || ' equipment items' end,
      case when v_actor is null then 'system' else 'user' end,
      v_actor, v_name
    );
  end loop;
  return null;
end;
$$;

create function private.equipment_timeline_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_name  text := private.caller_name();
  g record;
begin
  for g in
    select o.project_id, o.workspace_id, count(*)::int as n_rows,
           max(coalesce(nullif(btrim(o.tag), ''), nullif(btrim(o.model), ''),
                        'an equipment item')) as one_label
      from old_rows o
     group by o.project_id, o.workspace_id
  loop
    -- A project or workspace cascade is deleting everything anyway: no event.
    if not exists (select 1 from public.projects p where p.id = g.project_id) then
      continue;
    end if;
    insert into public.timeline_events
      (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
    values (
      g.workspace_id, g.project_id, 'equipment_removed',
      case when g.n_rows = 1 then v_name || ' removed ' || g.one_label
           else v_name || ' removed ' || g.n_rows || ' equipment items' end,
      case when v_actor is null then 'system' else 'user' end,
      v_actor, v_name
    );
  end loop;
  return null;
end;
$$;

revoke execute on function private.equipment_timeline_added(),
  private.equipment_timeline_removed()
  from public, anon, authenticated;

create trigger equipment_timeline_added
  after insert on public.equipment
  referencing new table as new_rows
  for each statement execute function private.equipment_timeline_added();

create trigger equipment_timeline_removed
  after delete on public.equipment
  referencing old table as old_rows
  for each statement execute function private.equipment_timeline_removed();

-- Participants: one row on add, one when removed_at is set (soft remove).
create function private.participants_timeline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_name  text := private.caller_name();
  v_who   text;
  v_as    text;
begin
  v_who := new.full_name
           || coalesce(' (' || nullif(btrim(new.company_name), '') || ')', '');
  v_as := case new.type
            when 'gc' then ' as the GC'
            when 'installer' then ' as the installer'
            when 'service_contractor' then ' as the service contractor'
            when 'end_user' then ' as the end user'
            else ' as a participant'
          end;

  if tg_op = 'INSERT' then
    insert into public.timeline_events
      (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
    values (new.workspace_id, new.project_id, 'participant_added',
            v_name || ' added ' || v_who || v_as,
            case when v_actor is null then 'system' else 'user' end,
            v_actor, v_name);
  elsif old.removed_at is null and new.removed_at is not null then
    insert into public.timeline_events
      (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
    values (new.workspace_id, new.project_id, 'participant_removed',
            v_name || ' removed ' || v_who,
            case when v_actor is null then 'system' else 'user' end,
            v_actor, v_name);
  end if;
  return null;
end;
$$;

revoke execute on function private.participants_timeline()
  from public, anon, authenticated;

create trigger participants_timeline
  after insert or update on public.participants
  for each row execute function private.participants_timeline();

-- Removing a participant unassigns them from checklists on locked stages
-- (open stages have live links; the sending task handles those).
create function private.participants_unassign_on_remove()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.checklists c
     set participant_id = null
   where c.participant_id = new.id
     and exists (select 1 from public.stages s
                  where s.id = c.stage_id and s.status = 'locked');
  return null;
end;
$$;

revoke execute on function private.participants_unassign_on_remove()
  from public, anon, authenticated;

create trigger participants_unassign_on_remove
  after update on public.participants
  for each row
  when (old.removed_at is null and new.removed_at is not null)
  execute function private.participants_unassign_on_remove();

-- Staff assignments: one row per add or remove, named from profiles.
create function private.assignments_timeline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_name   text := private.caller_name();
  v_member text;
begin
  if tg_op = 'INSERT' then
    -- The creator's self-assignment inside create_project would only echo the
    -- project_created row. now() is the transaction timestamp, so it equals
    -- the project's created_at exactly when both happen in the same call.
    if exists (select 1 from public.projects p
                where p.id = new.project_id
                  and p.created_by = new.user_id
                  and p.created_at = now()) then
      return null;
    end if;
    select coalesce(nullif(btrim(pr.full_name), ''), 'a teammate') into v_member
      from public.profiles pr where pr.user_id = new.user_id;
    insert into public.timeline_events
      (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
    values (new.workspace_id, new.project_id, 'staff_assigned',
            v_name || ' added ' || coalesce(v_member, 'a teammate') || ' to the project',
            case when v_actor is null then 'system' else 'user' end,
            v_actor, v_name);
  else
    -- A project or workspace cascade is deleting everything anyway: no event.
    if not exists (select 1 from public.projects p where p.id = old.project_id) then
      return null;
    end if;
    select coalesce(nullif(btrim(pr.full_name), ''), 'a teammate') into v_member
      from public.profiles pr where pr.user_id = old.user_id;
    insert into public.timeline_events
      (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
    values (old.workspace_id, old.project_id, 'staff_unassigned',
            v_name || ' removed ' || coalesce(v_member, 'a teammate') || ' from the project',
            case when v_actor is null then 'system' else 'user' end,
            v_actor, v_name);
  end if;
  return null;
end;
$$;

revoke execute on function private.assignments_timeline()
  from public, anon, authenticated;

create trigger assignments_timeline
  after insert or delete on public.project_assignments
  for each row execute function private.assignments_timeline();

-- ---------------------------------------------------------------------------
-- RPCs. All security invoker, so RLS and the column grants above decide who
-- may do what. Each sets the transaction-local decision flag only to write
-- its timeline row past the guard trigger.
-- ---------------------------------------------------------------------------

-- §9.1 step 1: project + creator assignment + first timeline row.
create function public.create_project(
  p_workspace        uuid,
  p_name             text,
  p_customer         text default null,
  p_site_address     text default null,
  p_site_city        text default null,
  p_site_state       text default null,
  p_site_postal_code text default null,
  p_external_ref     text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid;
  v_proj uuid;
begin
  v_user := auth.uid();
  if v_user is null then
    raise exception 'You must be signed in to create a project.';
  end if;

  if p_name is null or btrim(p_name) = '' then
    raise exception 'Project name is required.';
  end if;

  if p_site_state is not null and upper(btrim(p_site_state)) <> all (array[
    'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA',
    'HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
    'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
    'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
    'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC'
  ]) then
    raise exception 'Pick a US state.';
  end if;

  insert into public.projects
    (workspace_id, name, customer_name, site_address, site_city, site_state,
     site_postal_code, external_ref, created_by)
  values
    (p_workspace, btrim(p_name), nullif(btrim(coalesce(p_customer, '')), ''),
     nullif(btrim(coalesce(p_site_address, '')), ''),
     nullif(btrim(coalesce(p_site_city, '')), ''),
     upper(nullif(btrim(coalesce(p_site_state, '')), '')),
     nullif(btrim(coalesce(p_site_postal_code, '')), ''),
     nullif(btrim(coalesce(p_external_ref, '')), ''), v_user)
  returning id into v_proj;

  insert into public.project_assignments (project_id, user_id, workspace_id, assigned_by)
  values (v_proj, v_user, p_workspace, v_user);

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (p_workspace, v_proj, 'project_created',
          private.caller_name() || ' created the project',
          'user', v_user, private.caller_name());

  return v_proj;
end;
$$;

revoke execute on function public.create_project(uuid, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_project(uuid, text, text, text, text, text, text, text)
  to authenticated;

-- Copies a template into a locked stage with its checklist and items. Later
-- template edits never change existing stages — the copy is the record.
create function public.add_stage(
  p_project  uuid,
  p_template uuid,
  p_position int default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tpl       record;
  v_proj      record;
  v_pos       int;
  v_max       int;
  v_stage     uuid;
  v_checklist uuid;
begin
  select pr.id, pr.workspace_id into v_proj
    from public.projects pr where pr.id = p_project;
  if not found then
    raise exception 'Project not found.';
  end if;

  select t.id, t.name, t.stage_kind, t.description into v_tpl
    from public.checklist_templates t
   where t.id = p_template and t.archived_at is null;
  if not found then
    raise exception 'Template not found.';
  end if;

  select coalesce(max(s.position), 0) into v_max
    from public.stages s where s.project_id = p_project;

  if p_position is null or p_position > v_max then
    v_pos := v_max + 1;
  else
    v_pos := greatest(1, p_position);
    -- Inserting between stages shifts the later ones; that only makes sense
    -- while the chain hasn't started.
    if exists (select 1 from public.stages s
                where s.project_id = p_project and s.status <> 'locked') then
      raise exception 'Stages can''t be reordered once a stage has been released.';
    end if;
    set constraints public.stages_position_per_project deferred;
    update public.stages s
       set position = s.position + 1
     where s.project_id = p_project and s.position >= v_pos;
  end if;

  insert into public.stages (project_id, workspace_id, position, name, kind)
  values (p_project, v_proj.workspace_id, v_pos, v_tpl.name, v_tpl.stage_kind)
  returning id into v_stage;

  insert into public.checklists
    (stage_id, project_id, workspace_id, title, template_id)
  values (v_stage, p_project, v_proj.workspace_id, v_tpl.name, v_tpl.id)
  returning id into v_checklist;

  insert into public.checklist_items
    (checklist_id, project_id, workspace_id, position, text, help_text, requires_photo)
  select v_checklist, p_project, v_proj.workspace_id,
         ti.position, ti.text, ti.help_text, ti.requires_photo
    from public.checklist_template_items ti
   where ti.template_id = v_tpl.id
   order by ti.position;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, stage_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_proj.workspace_id, p_project, v_stage, 'stage_added',
          private.caller_name() || ' added the stage "' || v_tpl.name || '"',
          'user', auth.uid(), private.caller_name());

  return v_stage;
end;
$$;

revoke execute on function public.add_stage(uuid, uuid, int) from public, anon;
grant execute on function public.add_stage(uuid, uuid, int) to authenticated;

create function public.rename_stage(p_stage uuid, p_name text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old record;
begin
  if p_name is null or btrim(p_name) = '' then
    raise exception 'Stage name is required.';
  end if;

  select s.name, s.project_id, s.workspace_id into v_old
    from public.stages s where s.id = p_stage and s.status = 'locked';
  if not found then
    raise exception 'Only a locked stage can be renamed.';
  end if;

  update public.stages set name = btrim(p_name) where id = p_stage;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, stage_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_old.workspace_id, v_old.project_id, p_stage, 'stage_renamed',
          private.caller_name() || ' renamed "' || v_old.name || '" to "' || btrim(p_name) || '"',
          'user', auth.uid(), private.caller_name());
end;
$$;

revoke execute on function public.rename_stage(uuid, text) from public, anon;
grant execute on function public.rename_stage(uuid, text) to authenticated;

create function public.move_stage(p_stage uuid, p_position int)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_stage record;
  v_count int;
  v_to    int;
begin
  select s.id, s.name, s.project_id, s.workspace_id, s.position into v_stage
    from public.stages s where s.id = p_stage and s.status = 'locked';
  if not found then
    raise exception 'Only a locked stage can be moved.';
  end if;

  -- Reordering shifts other stages, so the whole chain must still be locked.
  if exists (select 1 from public.stages s
              where s.project_id = v_stage.project_id and s.status <> 'locked') then
    raise exception 'Stages can''t be reordered once a stage has been released.';
  end if;

  select count(*) into v_count
    from public.stages s where s.project_id = v_stage.project_id;
  v_to := greatest(1, least(coalesce(p_position, v_count), v_count));
  if v_to = v_stage.position then
    return;
  end if;

  set constraints public.stages_position_per_project deferred;
  if v_to < v_stage.position then
    update public.stages s
       set position = s.position + 1
     where s.project_id = v_stage.project_id
       and s.position >= v_to and s.position < v_stage.position;
  else
    update public.stages s
       set position = s.position - 1
     where s.project_id = v_stage.project_id
       and s.position > v_stage.position and s.position <= v_to;
  end if;
  update public.stages set position = v_to where id = p_stage;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, stage_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_stage.workspace_id, v_stage.project_id, p_stage, 'stage_moved',
          private.caller_name() || ' moved "' || v_stage.name || '" to position ' || v_to,
          'user', auth.uid(), private.caller_name());
end;
$$;

revoke execute on function public.move_stage(uuid, int) from public, anon;
grant execute on function public.move_stage(uuid, int) to authenticated;

-- Deletes the stage's checklist, items and equipment ticks explicitly — every
-- delete passes the caller's own grants and locked-stage policies — then
-- closes the position gap.
create function public.remove_stage(p_stage uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_stage record;
begin
  select s.id, s.name, s.project_id, s.workspace_id, s.position into v_stage
    from public.stages s where s.id = p_stage and s.status = 'locked';
  if not found then
    raise exception 'Only a locked stage can be removed.';
  end if;

  -- Removing a stage renumbers the ones after it.
  if exists (select 1 from public.stages s
              where s.project_id = v_stage.project_id and s.status <> 'locked') then
    raise exception 'Stages can''t be removed once a stage has been released.';
  end if;

  delete from public.checklist_equipment ce
   where ce.checklist_id in
         (select c.id from public.checklists c where c.stage_id = p_stage);
  delete from public.checklist_items ci
   where ci.checklist_id in
         (select c.id from public.checklists c where c.stage_id = p_stage);
  delete from public.checklists c where c.stage_id = p_stage;
  delete from public.stages s where s.id = p_stage;

  set constraints public.stages_position_per_project deferred;
  update public.stages s
     set position = s.position - 1
   where s.project_id = v_stage.project_id and s.position > v_stage.position;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_stage.workspace_id, v_stage.project_id, 'stage_removed',
          private.caller_name() || ' removed the stage "' || v_stage.name || '"',
          'user', auth.uid(), private.caller_name());
end;
$$;

revoke execute on function public.remove_stage(uuid) from public, anon;
grant execute on function public.remove_stage(uuid) to authenticated;

create function public.add_checklist_item(
  p_checklist      uuid,
  p_text           text,
  p_help_text      text default null,
  p_requires_photo boolean default false
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_list record;
  v_pos  int;
  v_item uuid;
begin
  if p_text is null or btrim(p_text) = '' then
    raise exception 'Item text is required.';
  end if;

  select c.id, c.title, c.project_id, c.workspace_id into v_list
    from public.checklists c
    join public.stages s on s.id = c.stage_id
   where c.id = p_checklist and s.status = 'locked';
  if not found then
    raise exception 'Only a checklist on a locked stage can be edited.';
  end if;

  select coalesce(max(ci.position), 0) + 1 into v_pos
    from public.checklist_items ci where ci.checklist_id = p_checklist;

  insert into public.checklist_items
    (checklist_id, project_id, workspace_id, position, text, help_text, requires_photo)
  values (p_checklist, v_list.project_id, v_list.workspace_id, v_pos,
          btrim(p_text), nullif(btrim(coalesce(p_help_text, '')), ''),
          coalesce(p_requires_photo, false))
  returning id into v_item;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, checklist_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_list.workspace_id, v_list.project_id, p_checklist, 'checklist_item_added',
          private.caller_name() || ' added an item to "' || v_list.title || '"',
          'user', auth.uid(), private.caller_name());

  return v_item;
end;
$$;

revoke execute on function public.add_checklist_item(uuid, text, text, boolean)
  from public, anon;
grant execute on function public.add_checklist_item(uuid, text, text, boolean)
  to authenticated;

create function public.update_checklist_item(
  p_item           uuid,
  p_text           text,
  p_help_text      text default null,
  p_requires_photo boolean default false
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_list record;
begin
  if p_text is null or btrim(p_text) = '' then
    raise exception 'Item text is required.';
  end if;

  select c.id, c.title, c.project_id, c.workspace_id into v_list
    from public.checklist_items ci
    join public.checklists c on c.id = ci.checklist_id
    join public.stages s on s.id = c.stage_id
   where ci.id = p_item and s.status = 'locked';
  if not found then
    raise exception 'Only a checklist on a locked stage can be edited.';
  end if;

  update public.checklist_items
     set text = btrim(p_text),
         help_text = nullif(btrim(coalesce(p_help_text, '')), ''),
         requires_photo = coalesce(p_requires_photo, false)
   where id = p_item;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, checklist_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_list.workspace_id, v_list.project_id, v_list.id, 'checklist_item_edited',
          private.caller_name() || ' edited an item on "' || v_list.title || '"',
          'user', auth.uid(), private.caller_name());
end;
$$;

revoke execute on function public.update_checklist_item(uuid, text, text, boolean)
  from public, anon;
grant execute on function public.update_checklist_item(uuid, text, text, boolean)
  to authenticated;

create function public.remove_checklist_item(p_item uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_list record;
begin
  select c.id, c.title, c.project_id, c.workspace_id into v_list
    from public.checklist_items ci
    join public.checklists c on c.id = ci.checklist_id
    join public.stages s on s.id = c.stage_id
   where ci.id = p_item and s.status = 'locked';
  if not found then
    raise exception 'Only a checklist on a locked stage can be edited.';
  end if;

  delete from public.checklist_items where id = p_item;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, checklist_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_list.workspace_id, v_list.project_id, v_list.id, 'checklist_item_removed',
          private.caller_name() || ' removed an item from "' || v_list.title || '"',
          'user', auth.uid(), private.caller_name());
end;
$$;

revoke execute on function public.remove_checklist_item(uuid) from public, anon;
grant execute on function public.remove_checklist_item(uuid) to authenticated;

-- Assign the checklist's link user. Null clears the assignment.
create function public.set_checklist_participant(p_checklist uuid, p_participant uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_list record;
  v_who  text;
begin
  select c.id, c.title, c.project_id, c.workspace_id into v_list
    from public.checklists c
    join public.stages s on s.id = c.stage_id
   where c.id = p_checklist and s.status = 'locked';
  if not found then
    raise exception 'Only a checklist on a locked stage can be edited.';
  end if;

  if p_participant is not null then
    select pa.full_name into v_who
      from public.participants pa
     where pa.id = p_participant
       and pa.project_id = v_list.project_id
       and pa.removed_at is null;
    if not found then
      raise exception 'That participant isn''t on this project.';
    end if;
  end if;

  update public.checklists set participant_id = p_participant where id = p_checklist;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, checklist_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_list.workspace_id, v_list.project_id, p_checklist, 'checklist_assigned',
          case when p_participant is null
            then private.caller_name() || ' cleared the assignment on "' || v_list.title || '"'
            else private.caller_name() || ' assigned "' || v_list.title || '" to ' || v_who
          end,
          'user', auth.uid(), private.caller_name());
end;
$$;

revoke execute on function public.set_checklist_participant(uuid, uuid) from public, anon;
grant execute on function public.set_checklist_participant(uuid, uuid) to authenticated;

-- Replace the set of equipment a checklist covers. The composite foreign key
-- refuses equipment from any other project, whatever this function is passed.
create function public.set_checklist_equipment(p_checklist uuid, p_equipment uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_list record;
  v_ids  uuid[];
  v_n    int;
begin
  select c.id, c.title, c.project_id, c.workspace_id into v_list
    from public.checklists c
    join public.stages s on s.id = c.stage_id
   where c.id = p_checklist and s.status = 'locked';
  if not found then
    raise exception 'Only a checklist on a locked stage can be edited.';
  end if;

  select coalesce(array_agg(distinct e), '{}') into v_ids
    from unnest(coalesce(p_equipment, '{}'::uuid[])) e;
  v_n := coalesce(array_length(v_ids, 1), 0);

  delete from public.checklist_equipment ce
   where ce.checklist_id = p_checklist
     and ce.equipment_id <> all (v_ids);

  insert into public.checklist_equipment (checklist_id, equipment_id, project_id, workspace_id)
  select p_checklist, e, v_list.project_id, v_list.workspace_id
    from unnest(v_ids) e
  on conflict (checklist_id, equipment_id) do nothing;

  perform set_config('sharedlook.decision', 'on', true);
  insert into public.timeline_events
    (workspace_id, project_id, checklist_id, type, summary, actor_kind, actor_user_id, actor_name)
  values (v_list.workspace_id, v_list.project_id, p_checklist, 'checklist_equipment_set',
          private.caller_name() || ' set "' || v_list.title || '" to cover '
            || v_n || case when v_n = 1 then ' equipment item' else ' equipment items' end,
          'user', auth.uid(), private.caller_name());
end;
$$;

revoke execute on function public.set_checklist_equipment(uuid, uuid[]) from public, anon;
grant execute on function public.set_checklist_equipment(uuid, uuid[]) to authenticated;

-- CSV import: up to 500 rows, one batch id. Prices land in equipment_internal,
-- so a caller who may not write internal figures can't import any. The one
-- timeline row comes from the equipment statement trigger, which sees a
-- single all-CSV insert. Returns {"batch_id": …, "count": …}.
create function public.import_equipment(p_project uuid, p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_proj  record;
  v_count int;
  v_batch uuid := gen_random_uuid();
  v_ids   uuid[];
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Rows must be a JSON array.';
  end if;

  v_count := jsonb_array_length(p_rows);
  if v_count = 0 then
    raise exception 'The file has no rows to import.';
  end if;
  if v_count > 500 then
    raise exception 'A CSV import is limited to 500 rows.';
  end if;

  select pr.id, pr.workspace_id into v_proj
    from public.projects pr where pr.id = p_project;
  if not found then
    raise exception 'Project not found.';
  end if;

  if exists (
    select 1
      from jsonb_to_recordset(p_rows) as r(tag text, model text)
     where nullif(btrim(coalesce(r.tag, '')), '') is null
       and nullif(btrim(coalesce(r.model, '')), '') is null
  ) then
    raise exception 'Every row needs a tag or a model.';
  end if;

  -- Ids generated up front so the equipment insert stays one statement (one
  -- timeline row) and the internal prices can follow row by row number.
  v_ids := array(select gen_random_uuid() from generate_series(1, v_count));

  insert into public.equipment
    (id, project_id, workspace_id, tag, manufacturer, model, description,
     serial_number, quantity, po_number, warranty_summary,
     service_contact_name, service_contact_phone, source, import_batch_id)
  select v_ids[r.rn], p_project, v_proj.workspace_id,
         nullif(btrim(coalesce(r.tag, '')), ''),
         nullif(btrim(coalesce(r.manufacturer, '')), ''),
         nullif(btrim(coalesce(r.model, '')), ''),
         nullif(btrim(coalesce(r.description, '')), ''),
         nullif(btrim(coalesce(r.serial_number, '')), ''),
         coalesce(r.quantity, 1),
         nullif(btrim(coalesce(r.po_number, '')), ''),
         nullif(btrim(coalesce(r.warranty_summary, '')), ''),
         nullif(btrim(coalesce(r.service_contact_name, '')), ''),
         nullif(btrim(coalesce(r.service_contact_phone, '')), ''),
         'csv', v_batch
    from (
      select row_number() over () as rn, x.*
        from jsonb_to_recordset(p_rows) as x(
          tag text, manufacturer text, model text, description text,
          serial_number text, quantity int, po_number text,
          warranty_summary text, service_contact_name text,
          service_contact_phone text)
    ) r;

  insert into public.equipment_internal
    (equipment_id, workspace_id, unit_cost_cents, sell_price_cents)
  select v_ids[r.rn], v_proj.workspace_id, r.unit_cost_cents, r.sell_price_cents
    from (
      select row_number() over () as rn, x.*
        from jsonb_to_recordset(p_rows) as x(
          unit_cost_cents int, sell_price_cents int)
    ) r
   where r.unit_cost_cents is not null or r.sell_price_cents is not null;

  return jsonb_build_object('batch_id', v_batch, 'count', v_count);
end;
$$;

revoke execute on function public.import_equipment(uuid, jsonb) from public, anon;
grant execute on function public.import_equipment(uuid, jsonb) to authenticated;
