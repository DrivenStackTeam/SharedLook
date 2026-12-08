-- Review inbox: every processed capture reaches the owner.
--
-- Until now the review list was "captures with pending proposed changes", so
-- an update that produced zero changes (for example an internal note that
-- only reported a problem) never appeared anywhere. Captures now carry their
-- own review state: reviewed_at/reviewed_by say the owner is done with one,
-- and the inbox is simply status = 'ready' and reviewed_at is null.
--
-- attention is the one-sentence heads-up the organize step writes when an
-- update reports a problem no specific change captures (cost overrun, delay,
-- damage...). It is written only by save_capture_results, never from a
-- session, and never copied into activity or anything the client reads.
--
-- The reviewed columns follow the decision-guard pattern from the review
-- migration: functions mark their transaction with the sharedlook.decision
-- flag, and a guard trigger refuses session writes that don't carry it. The
-- guard also closes a wider gap: with the new owner/office UPDATE policy on
-- ready captures, nothing but a flagged function may touch a capture once it
-- leaves draft.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.captures
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users (id) on delete set null,
  add column attention   text;

create index captures_reviewed_by_idx on public.captures (reviewed_by);
-- The inbox query: ready and not yet reviewed, per organization.
create index captures_review_inbox_idx on public.captures (organization_id)
  where status = 'ready' and reviewed_at is null;

-- ---------------------------------------------------------------------------
-- Backfill: don't flood the inbox with history
-- ---------------------------------------------------------------------------

-- Everything already processed and fully decided counts as reviewed (by
-- nobody in particular: reviewed_by stays null). Captures that still have
-- pending changes stay in the inbox — the owner hasn't finished with them.
update public.captures c
   set reviewed_at = now()
 where c.status = 'ready'
   and not exists (
     select 1 from public.proposed_changes pc
      where pc.capture_id = c.id
        and pc.status = 'pending'
   );

-- ---------------------------------------------------------------------------
-- Guard trigger and grants
-- ---------------------------------------------------------------------------

-- Same function and flag as the proposed_changes/client_updates guards. The
-- WHEN clause keeps the author's draft editing out of its way: a session may
-- still edit its own draft directly, but any update of a capture that left
-- draft, and any write to the review marks or attention, must come from a
-- function that set the flag (or from the API as service_role).
create trigger captures_guard_review_marks
  before update on public.captures
  for each row
  when (
    old.status <> 'draft'
    or new.reviewed_at is distinct from old.reviewed_at
    or new.reviewed_by is distinct from old.reviewed_by
    or new.attention   is distinct from old.attention
  )
  execute function private.only_decision_functions();

-- Replace the table-wide session grants with column lists. Updates: the
-- draft editor writes note_text and audience; the review functions (security
-- invoker) need reviewed_at and reviewed_by. Everything else — status,
-- transcript, summary, attention, submitted_at — is the API's alone.
revoke update on public.captures from authenticated;
grant update (note_text, audience, reviewed_at, reviewed_by)
  on public.captures to authenticated;

-- Inserts: exactly what the capture screen sends for a new draft. Without
-- this a session could seed a draft with a ready-made transcript or summary
-- and have it survive processing (the transcript is kept when no audio is
-- transcribed). id, status and the processing bookkeeping come from the
-- column defaults.
revoke insert on public.captures from authenticated;
grant insert (organization_id, project_id, author_id, audience,
              note_text, client_timezone, idempotency_key)
  on public.captures to authenticated;

-- ---------------------------------------------------------------------------
-- Owner and office may mark ready captures reviewed
-- ---------------------------------------------------------------------------

-- The only UPDATE policy so far is the author editing their own draft, so
-- owner/office updates matched no rows at all. This one carries
-- mark_capture_seen and the review-mark writes inside the decision
-- functions. The with check pins the attribution: a session can only record
-- itself (or nobody) as the reviewer, and the row must still be ready.
create policy "Owner and office can mark ready captures reviewed"
  on public.captures for update to authenticated
  using (
    private.has_role(organization_id, array['owner', 'office'])
    and status = 'ready'
  )
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and status = 'ready'
    and (reviewed_by = (select auth.uid()) or reviewed_by is null)
  );

-- ---------------------------------------------------------------------------
-- Marking a capture seen by hand
-- ---------------------------------------------------------------------------

-- For captures with nothing to decide ("Filed automatically"): the Mark as
-- seen button. Captures with pending changes normally leave the inbox
-- through the decision functions below; this function doesn't insist on
-- that, but the review screen only offers the button when nothing is
-- pending. Security invoker: RLS and the policy above decide who may do it.
create function public.mark_capture_seen(p_capture_id uuid)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  -- Lets the captures guard trigger tell this write from a direct one.
  perform set_config('sharedlook.decision', 'on', true);

  update public.captures
     set reviewed_at = now(),
         reviewed_by = (select auth.uid())
   where id = p_capture_id
     and status = 'ready';
  get diagnostics v_count = row_count;
  -- One message for every miss (not found, another company, crew, not
  -- ready): saying which would tell an outsider the capture exists.
  if v_count = 0 then
    raise exception 'This update is not ready to review, or reviewing is not yours to do.';
  end if;
end;
$$;

revoke execute on function public.mark_capture_seen(uuid) from public, anon;
grant execute on function public.mark_capture_seen(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The decision functions mark the capture reviewed when they finish it
-- ---------------------------------------------------------------------------

-- decide_change, accept_all_tier2 and publish_client_update are replaced
-- with their bodies from the review migration plus one block at the end:
-- when the capture has no pending changes left, it leaves the inbox, marked
-- by whoever made the last decision. No row count check there — other
-- changes still pending is the normal case, and an already-reviewed capture
-- just gets the newer timestamp and the actual decider.

create or replace function public.decide_change(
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

  -- Nothing left to decide: the capture leaves the review inbox.
  update public.captures
     set reviewed_at = now(),
         reviewed_by = (select auth.uid())
   where id = v_change.capture_id
     and not exists (
       select 1 from public.proposed_changes pc
        where pc.capture_id = v_change.capture_id
          and pc.status = 'pending'
     );
end;
$$;

create or replace function public.accept_all_tier2(p_capture_id uuid)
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

  -- Nothing left to decide: the capture leaves the review inbox.
  update public.captures
     set reviewed_at = now(),
         reviewed_by = (select auth.uid())
   where id = p_capture_id
     and not exists (
       select 1 from public.proposed_changes pc
        where pc.capture_id = p_capture_id
          and pc.status = 'pending'
     );
end;
$$;

create or replace function public.publish_client_update(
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

  -- Nothing left to decide: the capture leaves the review inbox.
  update public.captures
     set reviewed_at = now(),
         reviewed_by = (select auth.uid())
   where id = v_change.capture_id
     and not exists (
       select 1 from public.proposed_changes pc
        where pc.capture_id = v_change.capture_id
          and pc.status = 'pending'
     );
end;
$$;

-- ---------------------------------------------------------------------------
-- save_capture_results learns attention and resets the review marks
-- ---------------------------------------------------------------------------

-- A new parameter can't go in with create or replace: that would add an
-- overload, and a call naming only the old five arguments would then match
-- both and fail as ambiguous. Drop and recreate instead; p_attention
-- defaults to null, so an API built before this migration keeps working
-- until it is redeployed. The drop discards the grants, so they are restated
-- below.
drop function public.save_capture_results(uuid, text, text, text, jsonb);

-- Body from the processing migration, with three additions to the final
-- update: attention is stored (null clears a previous one), and the review
-- marks reset — fresh results deserve a fresh look.
create function public.save_capture_results(
  p_capture_id       uuid,
  p_transcript       text,
  p_summary          text,
  p_activity_summary text,
  p_changes          jsonb,
  p_attention        text default null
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
     set transcript  = coalesce(p_transcript, transcript),
         summary     = p_summary,
         attention   = p_attention,
         status      = 'ready',
         last_error  = null,
         reviewed_at = null,
         reviewed_by = null
   where id = p_capture_id;
end;
$$;

revoke execute on function public.save_capture_results(uuid, text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.save_capture_results(uuid, text, text, text, jsonb, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Rename: "job" becomes "project" in the one error a user can see from here
-- ---------------------------------------------------------------------------

-- Body from the review migration; only the target_date_change message
-- changes. Replacing keeps the existing grants.
create or replace function private.apply_change(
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
      raise exception 'This project was deleted.';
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
