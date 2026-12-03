-- Processing: what the AI step produces from a submitted capture.
--
-- ai_runs logs every AI call with tokens and cost (Andrew's "what does a
-- capture cost" question). proposed_changes holds what Claude suggests, one
-- row per change, for the owner to accept or reject. expenses holds costs
-- read from receipts once accepted (the next task adds the accept step).
--
-- Only the API writes any of these, with the secret key. Owner and office
-- read them from the browser; crew never see them.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.ai_runs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- set null, so cost history survives a capture being deleted
  capture_id      uuid references public.captures (id) on delete set null,
  kind            text not null check (kind in ('transcribe', 'organize')),
  model           text,
  prompt_version  text,
  input_tokens    int,
  output_tokens   int,
  audio_seconds   numeric(10, 2),
  cost_usd        numeric(10, 5),
  duration_ms     int,
  raw_output      jsonb,
  error           text,
  created_at      timestamptz not null default now()
);

create table public.proposed_changes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  capture_id      uuid not null references public.captures (id) on delete cascade,
  project_id      uuid not null references public.projects (id) on delete cascade,
  -- The tier is set by code from the type, never by the AI (docs/PLAN.md §6).
  tier            int not null check (tier between 1 and 4),
  type            text not null check (type in
                    ('task_status', 'new_task', 'due_date_change',
                     'target_date_change', 'expense', 'client_update')),
  -- The task the change points at, when it points at one.
  target_id       uuid,
  before          jsonb,
  after           jsonb,
  -- Quotes the words (or names the receipt) the change came from.
  reason          text,
  flags           text[] not null default '{}',
  status          text not null default 'pending'
                  check (status in ('auto_applied', 'pending', 'accepted', 'rejected')),
  decided_by      uuid references auth.users (id) on delete set null,
  decided_at      timestamptz,
  created_at      timestamptz not null default now()
);

create table public.expenses (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id      uuid not null references public.projects (id) on delete cascade,
  -- set null, so the books survive a capture being deleted
  capture_id      uuid references public.captures (id) on delete set null,
  supplier        text,
  amount_cents    int not null check (amount_cents >= 0),
  currency        text not null default 'USD',
  spent_on        date,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index ai_runs_organization_id_idx          on public.ai_runs (organization_id);
create index ai_runs_capture_id_idx               on public.ai_runs (capture_id);
create index proposed_changes_organization_id_idx on public.proposed_changes (organization_id);
create index proposed_changes_capture_id_idx      on public.proposed_changes (capture_id);
create index proposed_changes_project_id_idx      on public.proposed_changes (project_id);
create index proposed_changes_decided_by_idx      on public.proposed_changes (decided_by);
create index expenses_organization_id_idx         on public.expenses (organization_id);
create index expenses_project_id_idx              on public.expenses (project_id);
create index expenses_capture_id_idx              on public.expenses (capture_id);
create index expenses_created_by_idx              on public.expenses (created_by);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.ai_runs          enable row level security;
alter table public.proposed_changes enable row level security;
alter table public.expenses         enable row level security;

-- Grants: the browser only reads, and the policies below narrow that to
-- owner and office. All writes go through the API (service_role) for now;
-- the next task adds decision functions for accept/reject.
revoke all on public.ai_runs, public.proposed_changes, public.expenses from anon;
grant select on public.ai_runs, public.proposed_changes, public.expenses to authenticated;
grant select, insert, update, delete
  on public.ai_runs, public.proposed_changes, public.expenses
  to service_role;

-- Crew never see expenses, proposed changes or AI runs.
create policy "Owner and office can read AI runs"
  on public.ai_runs for select to authenticated
  using (private.has_role(organization_id, array['owner', 'office']));

create policy "Owner and office can read proposed changes"
  on public.proposed_changes for select to authenticated
  using (private.has_role(organization_id, array['owner', 'office']));

create policy "Owner and office can read expenses"
  on public.expenses for select to authenticated
  using (private.has_role(organization_id, array['owner', 'office']));

-- ---------------------------------------------------------------------------
-- Claiming a capture for processing
-- ---------------------------------------------------------------------------

-- One atomic update, so two workers (the submit trigger and the retry loop)
-- can never both win the same capture. supabase-js can't express
-- "attempts + 1", which is why this is a function.
--
-- A failed capture is retried up to 3 attempts, and only 2 minutes after the
-- last attempt started. A capture stuck in 'processing' for over 5 minutes
-- (the process died mid-run) is reclaimed up to 5 attempts, so a crash loop
-- can't retry forever.
create or replace function public.claim_capture(p_capture_id uuid)
returns setof public.captures
language sql
volatile
set search_path = ''
as $$
  update public.captures
     set status = 'processing',
         attempts = attempts + 1,
         processing_started_at = now()
   where id = p_capture_id
     and (
       status = 'pending'
       or (status = 'failed' and attempts < 3
           and processing_started_at < now() - interval '2 minutes')
       or (status = 'processing' and attempts < 5
           and processing_started_at < now() - interval '5 minutes')
     )
  returning *;
$$;

revoke execute on function public.claim_capture(uuid)
  from public, anon, authenticated;
grant execute on function public.claim_capture(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Saving a processed capture's results
-- ---------------------------------------------------------------------------

-- Everything a successful run produces, in one transaction, so a crash can't
-- leave half of it behind. Repeatable: a retry replaces what an earlier
-- attempt left (pending changes and the "ready" activity row), so the owner
-- never reviews a stale or doubled set.
--
-- p_changes is a json array of
--   { tier, type, target_id, before, after, reason, flags }.
-- The activity summary is written by the caller and must carry no capture
-- content: crew can read all team activity, but not captures they didn't
-- write, and never proposed changes.
create or replace function public.save_capture_results(
  p_capture_id       uuid,
  p_transcript       text,
  p_summary          text,
  p_activity_summary text,
  p_changes          jsonb
)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_capture public.captures%rowtype;
begin
  select * into v_capture
    from public.captures
   where id = p_capture_id
     for update;
  if not found then
    raise exception 'capture % does not exist', p_capture_id;
  end if;

  delete from public.proposed_changes
   where capture_id = p_capture_id
     and status = 'pending';

  insert into public.proposed_changes
    (organization_id, project_id, capture_id, tier, type, target_id,
     before, after, reason, flags, status)
  select
    v_capture.organization_id,
    v_capture.project_id,
    p_capture_id,
    (c ->> 'tier')::int,
    c ->> 'type',
    (c ->> 'target_id')::uuid,
    nullif(c -> 'before', 'null'::jsonb),
    nullif(c -> 'after', 'null'::jsonb),
    c ->> 'reason',
    coalesce(
      (select array_agg(f) from jsonb_array_elements_text(c -> 'flags') as f),
      '{}'::text[]
    ),
    'pending'
  from jsonb_array_elements(p_changes) as c;

  delete from public.activity
   where capture_id = p_capture_id
     and type = 'capture_ready';

  insert into public.activity
    (organization_id, project_id, actor_id, capture_id, type, summary, visibility)
  values
    (v_capture.organization_id, v_capture.project_id, v_capture.author_id,
     p_capture_id, 'capture_ready', p_activity_summary, 'team');

  update public.captures
     set transcript = coalesce(p_transcript, transcript),
         summary    = p_summary,
         status     = 'ready',
         last_error = null
   where id = p_capture_id;
end;
$$;

revoke execute on function public.save_capture_results(uuid, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_capture_results(uuid, text, text, text, jsonb)
  to service_role;
