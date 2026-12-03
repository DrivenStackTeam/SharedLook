-- Review: the owner's decisions on what the AI proposed.
--
-- client_updates holds what the homeowner will read once the owner publishes
-- a draft. Accepting, rejecting and publishing go through the three functions
-- at the bottom — security invoker, so RLS decides who may do what — called
-- from the browser, never from the API.
--
-- A decision must run the whole function (apply the change, flip the status,
-- write the activity row) or not happen at all. The functions mark their own
-- transaction with a local flag, and guard triggers refuse any update of
-- proposed_changes or insert into client_updates that doesn't carry it, so
-- the browser can't flip a status without applying anything. The API
-- (service_role) is exempt: save_capture_results keeps working.
--
-- Activity summaries written here are fixed templates with only the person's
-- name — never amounts, suppliers or client text. Crew read all team activity.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.client_updates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id      uuid not null references public.projects (id) on delete cascade,
  -- set null, so what the homeowner read survives a capture being deleted
  capture_id      uuid references public.captures (id) on delete set null,
  body            text not null,
  photo_paths     text[] not null default '{}',
  published_at    timestamptz not null default now(),
  published_by    uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index client_updates_organization_id_idx on public.client_updates (organization_id);
create index client_updates_project_id_idx      on public.client_updates (project_id);
create index client_updates_capture_id_idx      on public.client_updates (capture_id);
create index client_updates_published_by_idx    on public.client_updates (published_by);

-- ---------------------------------------------------------------------------
-- Row Level Security and grants
-- ---------------------------------------------------------------------------

alter table public.client_updates enable row level security;

revoke all on public.client_updates from anon;
grant select, insert on public.client_updates to authenticated;
grant select, insert, update, delete on public.client_updates to service_role;

-- What the decision functions need on the existing tables. The update grant
-- is column-level: only the decision fields are ever writable from a session,
-- and RLS plus the guard trigger narrow it further.
grant update (status, decided_by, decided_at, after)
  on public.proposed_changes to authenticated;
grant insert on public.expenses to authenticated;
grant insert on public.activity to authenticated;

-- Crew get nothing from client_updates; the homeowner page reads it through
-- the API in a later phase.
create policy "Owner and office can read client updates"
  on public.client_updates for select to authenticated
  using (private.has_role(organization_id, array['owner', 'office']));

create policy "Owner and office can publish client updates"
  on public.client_updates for insert to authenticated
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and published_by = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = client_updates.project_id
        and p.organization_id = client_updates.organization_id
    )
    and (
      capture_id is null
      or exists (
        select 1 from public.captures c
        where c.id = client_updates.capture_id
          and c.organization_id = client_updates.organization_id
      )
    )
  );

-- This policy also carries the functions below: select ... for update must
-- pass the UPDATE policy, so without it even an owner's decide_change would
-- find no row. The with check means a session can only ever write decided
-- states attributed to itself — never back to pending, never as someone else.
create policy "Owner and office can decide proposed changes"
  on public.proposed_changes for update to authenticated
  using (private.has_role(organization_id, array['owner', 'office']))
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and status in ('accepted', 'rejected')
    and decided_by = (select auth.uid())
  );

create policy "Owner and office can add expenses"
  on public.expenses for insert to authenticated
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and created_by = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = expenses.project_id
        and p.organization_id = expenses.organization_id
    )
    and (
      capture_id is null
      or exists (
        select 1 from public.captures c
        where c.id = expenses.capture_id
          and c.organization_id = expenses.organization_id
      )
    )
  );

create policy "Owner and office can write activity as themselves"
  on public.activity for insert to authenticated
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and actor_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = activity.project_id
        and p.organization_id = activity.organization_id
    )
    and (
      capture_id is null
      or exists (
        select 1 from public.captures c
        where c.id = activity.capture_id
          and c.organization_id = activity.organization_id
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Guard triggers: decisions only through the functions
-- ---------------------------------------------------------------------------

-- The three decision functions set a transaction-local flag before they
-- write. PostgREST runs each request in its own transaction, so a browser
-- call can never set the flag outside an RPC. Everything that isn't an
-- 'authenticated' session (the API as service_role, migrations) passes.
create function private.only_decision_functions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('sharedlook.decision', true), '') = 'on'
     or current_user <> 'authenticated' then
    return new;
  end if;
  raise exception 'Decisions go through the review functions.';
end;
$$;

revoke execute on function private.only_decision_functions()
  from public, anon, authenticated;

create trigger proposed_changes_guard_decisions
  before update on public.proposed_changes
  for each row execute function private.only_decision_functions();

create trigger client_updates_guard_decisions
  before insert on public.client_updates
  for each row execute function private.only_decision_functions();

-- ---------------------------------------------------------------------------
-- Helpers (private schema: not exposed through the Data API)
-- ---------------------------------------------------------------------------

-- The caller's display name for activity summaries, same convention as the
-- processing step: memberships.full_name, or "A teammate".
create function private.caller_name(p_organization_id uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(m.full_name), '')
       from public.memberships m
      where m.organization_id = p_organization_id
        and m.user_id = (select auth.uid())),
    'A teammate'
  );
$$;

revoke execute on function private.caller_name(uuid) from public, anon;
grant execute on function private.caller_name(uuid) to authenticated;

-- Applies one accepted change. Shared by decide_change and accept_all_tier2
-- so the apply rules exist once and accept-all still writes a single
-- activity row. Security invoker: every write in here runs under the
-- caller's own RLS.
--
-- p_after carries the owner's edits (for example a corrected expense amount)
-- and falls back to what the AI proposed. target_id has no foreign key, so
-- task writes are pinned to the change's own project and a vanished task
-- raises instead of silently doing nothing — the raise rolls the whole
-- decision back, leaving the change pending.
create function private.apply_change(
  p_change public.proposed_changes,
  p_after  jsonb
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_after jsonb := coalesce(p_after, p_change.after);
  v_count int;
begin
  if p_change.type = 'task_status' then
    update public.tasks
       set status = v_after ->> 'status'
     where id = p_change.target_id
       and project_id = p_change.project_id;
    get diagnostics v_count = row_count;
    if v_count = 0 then
      raise exception 'This task was deleted.';
    end if;

  elsif p_change.type = 'due_date_change' then
    update public.tasks
       set due_date = (v_after ->> 'due_date')::date
     where id = p_change.target_id
       and project_id = p_change.project_id;
    get diagnostics v_count = row_count;
    if v_count = 0 then
      raise exception 'This task was deleted.';
    end if;

  elsif p_change.type = 'new_task' then
    if btrim(coalesce(v_after ->> 'title', '')) = '' then
      raise exception 'This task has no title.';
    end if;
    insert into public.tasks (organization_id, project_id, title, due_date, position)
    values (
      p_change.organization_id,
      p_change.project_id,
      btrim(v_after ->> 'title'),
      (v_after ->> 'due_date')::date,
      -- at the end of the job's list
      coalesce(
        (select max(t.position) from public.tasks t
          where t.project_id = p_change.project_id),
        0
      ) + 1
    );

  elsif p_change.type = 'target_date_change' then
    -- A deleted job cascade-deletes its changes, so this can't really miss;
    -- the guard keeps a refused write loud instead of silent.
    update public.projects
       set target_date = (v_after ->> 'target_date')::date
     where id = p_change.project_id;
    get diagnostics v_count = row_count;
    if v_count = 0 then
      raise exception 'This job was deleted.';
    end if;

  elsif p_change.type = 'expense' then
    if v_after ->> 'amount_cents' is null then
      raise exception 'This expense has no amount.';
    end if;
    -- created_by has no column default, and an explicit null would skip the
    -- currency default too — both are set by hand.
    insert into public.expenses
      (organization_id, project_id, capture_id, supplier, amount_cents,
       currency, spent_on, created_by)
    values (
      p_change.organization_id,
      p_change.project_id,
      p_change.capture_id,
      v_after ->> 'supplier',
      (v_after ->> 'amount_cents')::int,
      coalesce(v_after ->> 'currency', 'USD'),
      (v_after ->> 'spent_on')::date,
      (select auth.uid())
    );

  else
    -- client_update: publishing is the only way to accept one.
    raise exception 'This change cannot be applied here.';
  end if;
end;
$$;

revoke execute on function private.apply_change(public.proposed_changes, jsonb)
  from public, anon;
grant execute on function private.apply_change(public.proposed_changes, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Deciding one change
-- ---------------------------------------------------------------------------

create function public.decide_change(
  p_change_id uuid,
  p_accept    boolean,
  p_after     jsonb default null
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_change public.proposed_changes%rowtype;
  v_count  int;
begin
  -- In plpgsql "if null" quietly takes the else branch, which would turn a
  -- missing argument into a rejection.
  if p_accept is null then
    raise exception 'Choose accept or reject.';
  end if;

  -- Lets the guard triggers tell this function's writes from direct ones.
  perform set_config('sharedlook.decision', 'on', true);

  -- Lock by id alone and check the status after the lock: an owner racing
  -- another owner then gets "already decided", not a misleading "not found".
  -- Crew and other companies see no row at all under their RLS.
  select * into v_change
    from public.proposed_changes
   where id = p_change_id
     for update;
  if not found then
    raise exception 'Change not found.';
  end if;

  if v_change.status <> 'pending' then
    raise exception 'This change was already decided.';
  end if;

  -- Publishing is the only way to accept a client update — it carries the
  -- money and photo guards. Rejecting one here is the "Don't send" button.
  if v_change.type = 'client_update' and p_accept then
    raise exception 'Client updates are sent with publish_client_update.';
  end if;

  if p_accept then
    perform private.apply_change(v_change, p_after);
  end if;

  update public.proposed_changes
     set status     = case when p_accept then 'accepted' else 'rejected' end,
         decided_by = (select auth.uid()),
         decided_at = now(),
         -- keep the owner's edits on the record, so the change row and the
         -- row it produced agree
         after      = case when p_accept then coalesce(p_after, after) else after end
   where id = p_change_id
     and status = 'pending';
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'This change could not be saved.';
  end if;

  insert into public.activity
    (organization_id, project_id, actor_id, capture_id, type, summary, visibility)
  values (
    v_change.organization_id,
    v_change.project_id,
    (select auth.uid()),
    v_change.capture_id,
    'change_decided',
    private.caller_name(v_change.organization_id) || case
      when not p_accept then ' rejected a change'
      when v_change.type = 'expense' then ' confirmed an expense'
      else ' accepted a change'
    end,
    'team'
  );
end;
$$;

revoke execute on function public.decide_change(uuid, boolean, jsonb)
  from public, anon;
grant execute on function public.decide_change(uuid, boolean, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Accepting every tier-2 change of a capture at once
-- ---------------------------------------------------------------------------

-- Tier 2 only: never expenses (tier 4), never client updates (tier 3). The
-- batch is all-or-nothing on purpose — if one change's task was deleted, the
-- raise rolls the whole batch back, and the owner rejects that change before
-- accepting the rest.
create function public.accept_all_tier2(p_capture_id uuid)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_change  public.proposed_changes%rowtype;
  v_rows    int;
  v_count   int := 0;
  v_org     uuid;
  v_project uuid;
begin
  perform set_config('sharedlook.decision', 'on', true);

  for v_change in
    select * from public.proposed_changes
     where capture_id = p_capture_id
       and status = 'pending'
       and tier = 2
     -- a batch saved together shares one created_at; id breaks the tie
     order by created_at, id
       for update
  loop
    perform private.apply_change(v_change, null);

    update public.proposed_changes
       set status     = 'accepted',
           decided_by = (select auth.uid()),
           decided_at = now()
     where id = v_change.id
       and status = 'pending';
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'This change could not be saved.';
    end if;

    v_count   := v_count + 1;
    v_org     := v_change.organization_id;
    v_project := v_change.project_id;
  end loop;

  -- A crew member or another company sees no rows at all, so their call
  -- lands here instead of silently succeeding.
  if v_count = 0 then
    raise exception 'No pending changes to accept.';
  end if;

  -- One activity row for the whole batch, never one per change.
  insert into public.activity
    (organization_id, project_id, actor_id, capture_id, type, summary, visibility)
  values (
    v_org,
    v_project,
    (select auth.uid()),
    p_capture_id,
    'changes_accepted',
    private.caller_name(v_org) || case
      when v_count = 1 then ' accepted a change'
      else ' accepted ' || v_count || ' changes'
    end,
    'team'
  );
end;
$$;

revoke execute on function public.accept_all_tier2(uuid)
  from public, anon;
grant execute on function public.accept_all_tier2(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Publishing the client update
-- ---------------------------------------------------------------------------

create function public.publish_client_update(
  p_change_id     uuid,
  p_body          text,
  p_photo_paths   text[],
  p_confirm_money boolean default false
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_change public.proposed_changes%rowtype;
  v_paths  text[];
  v_count  int;
begin
  perform set_config('sharedlook.decision', 'on', true);

  select * into v_change
    from public.proposed_changes
   where id = p_change_id
     for update;
  if not found then
    raise exception 'Change not found.';
  end if;

  if v_change.status <> 'pending' then
    raise exception 'This change was already decided.';
  end if;

  if v_change.type <> 'client_update' then
    raise exception 'This change is not a client update.';
  end if;

  if p_body is null or btrim(p_body) = '' then
    raise exception 'The update needs some text.';
  end if;

  -- The same rule as CONTAINS_MONEY in shared/src/money.ts: "$450",
  -- "£1,200.50", "450 dollars". Postgres spelling: ~* for /i, \m and \M for
  -- \b. Known divergences (unicode spaces, locale word characters) are
  -- marginal, and the pipeline's contains_money flag stays on the change row
  -- as a second signal.
  if not p_confirm_money
     and p_body ~* '[$£€]\s?\d|\m\d[\d,]*(?:\.\d{1,2})?\s?(?:dollars?|bucks|usd)\M' then
    raise exception 'This update mentions money. Confirm before sending it to the client.';
  end if;

  -- Dedupe, keeping first-occurrence order — a double-tapped photo picker
  -- shouldn't error. An empty list is a text-only update and is fine.
  select coalesce(array_agg(d.path order by d.first_at), '{}')
    into v_paths
    from (
      select p.path, min(p.ord) as first_at
        from unnest(coalesce(p_photo_paths, '{}')) with ordinality as p (path, ord)
       group by p.path
    ) as d;

  -- Every path must be one of this capture's photos. The receipt, the audio,
  -- another capture's files and invented paths all fail here, so nothing the
  -- owner never saw as a photo can reach the homeowner.
  if exists (
    select 1
      from unnest(v_paths) as p (path)
     where not exists (
       select 1 from public.capture_media m
        where m.capture_id = v_change.capture_id
          and m.kind = 'photo'
          and m.storage_path = p.path
     )
  ) then
    raise exception 'Only photos from this update can be sent to the client.';
  end if;

  insert into public.client_updates
    (organization_id, project_id, capture_id, body, photo_paths, published_by)
  values (
    v_change.organization_id,
    v_change.project_id,
    v_change.capture_id,
    p_body,
    v_paths,
    (select auth.uid())
  );

  update public.proposed_changes
     set status     = 'accepted',
         decided_by = (select auth.uid()),
         decided_at = now()
   where id = p_change_id
     and status = 'pending';
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'This change could not be saved.';
  end if;

  -- Visible on the homeowner's page later; the summary still carries only
  -- the name, never the update's text.
  insert into public.activity
    (organization_id, project_id, actor_id, capture_id, type, summary, visibility)
  values (
    v_change.organization_id,
    v_change.project_id,
    (select auth.uid()),
    v_change.capture_id,
    'client_update_published',
    private.caller_name(v_change.organization_id) || ' published a client update',
    'client'
  );
end;
$$;

revoke execute on function public.publish_client_update(uuid, text, text[], boolean)
  from public, anon;
grant execute on function public.publish_client_update(uuid, text, text[], boolean)
  to authenticated;
