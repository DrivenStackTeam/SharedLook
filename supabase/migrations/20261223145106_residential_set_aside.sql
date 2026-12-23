-- Residential set-aside: the contractor-era tables move out of the way.
--
-- The foodservice build needs a clean public schema (its own projects and
-- memberships tables are coming), but the residential tables and their data
-- are kept: everything moves into a new `residential` schema that no API role
-- can reach — no usage grant for anon, authenticated or service_role, RLS
-- still enabled, zero policies. The functions the new design replaces are
-- dropped. private.only_decision_functions() stays: the moved tables' guard
-- triggers still reference it, and the new status functions will use the same
-- pattern.
--
-- Policies are dropped by name and without "if exists", as the
-- task-assignment migration did: a wrong name fails the migration instead of
-- silently leaving a rule behind.

-- ---------------------------------------------------------------------------
-- Policies first: several depend on the helper functions dropped below, and
-- Postgres refuses to drop a function a policy still uses.
-- ---------------------------------------------------------------------------

drop policy "Members can read their organization" on public.organizations;
drop policy "Owners can update their organization" on public.organizations;

drop policy "Members can read their organization's memberships" on public.memberships;

drop policy "Owner, office and assigned crew can read projects" on public.projects;
drop policy "Owner and office can create projects" on public.projects;
drop policy "Owner and office can update projects" on public.projects;
drop policy "Owners can delete projects" on public.projects;

drop policy "Owner, office and the assignee can read tasks" on public.tasks;
drop policy "Owner and office can create tasks" on public.tasks;
drop policy "Owner and office can update tasks" on public.tasks;
drop policy "Owner and office can delete tasks" on public.tasks;

drop policy "Owner, office and the author can read captures" on public.captures;
drop policy "Members draft captures on projects they can see" on public.captures;
drop policy "The author can edit their capture while it is a draft" on public.captures;
drop policy "Owner and office can mark ready captures reviewed" on public.captures;

drop policy "Media rows follow their capture" on public.capture_media;
drop policy "The author can attach media while the capture is a draft" on public.capture_media;

drop policy "Members can read activity on projects they can see" on public.activity;
drop policy "Owner and office can write activity as themselves" on public.activity;

drop policy "Owner and office can read AI runs" on public.ai_runs;

drop policy "Owner and office can read proposed changes" on public.proposed_changes;
drop policy "Owner and office can decide proposed changes" on public.proposed_changes;

drop policy "Owner and office can read expenses" on public.expenses;
drop policy "Owner and office can add expenses" on public.expenses;

drop policy "Owner and office can read client updates" on public.client_updates;
drop policy "Owner and office can publish client updates" on public.client_updates;

drop policy "Owner and office can read client links" on public.client_links;
drop policy "Owner and office can create client links" on public.client_links;
drop policy "Owner and office can revoke client links" on public.client_links;

drop policy "Owner and office can read client messages" on public.client_messages;
drop policy "Owner and office can mark client messages read" on public.client_messages;

-- The storage policies' subqueries run as the calling user and will point at
-- residential.captures after the move — a schema authenticated can't use.
-- Postgres may evaluate any storage.objects policy for rows of any bucket, so
-- leaving them would risk breaking every authenticated storage call. The
-- captures bucket and its files stay, reachable with the secret key only.
drop policy "Authors upload to their draft capture's folder" on storage.objects;
drop policy "Capture files follow their capture" on storage.objects;

-- ---------------------------------------------------------------------------
-- Functions the foodservice design replaces.
-- private.caller_name is not strictly replaced, but it reads
-- public.memberships, which moves below; it would fail on its first call, so
-- it goes too and returns rebuilt against profiles with the timeline work.
-- ---------------------------------------------------------------------------

drop function public.create_organization(text, text, text);
drop function public.create_project(uuid, text, text, date, text, text, text, text[]);
drop function public.claim_capture(uuid);
drop function public.save_capture_results(uuid, text, text, text, jsonb, text);
drop function public.decide_change(uuid, boolean, jsonb);
drop function public.accept_all_tier2(uuid);
drop function public.publish_client_update(uuid, text, text[], boolean);
drop function public.mark_capture_seen(uuid);
drop function public.assign_task(uuid, uuid);

drop function private.is_member(uuid);
drop function private.has_role(uuid, text[]);
drop function private.can_see_project(uuid);
drop function private.apply_change(public.proposed_changes, jsonb);
drop function private.caller_name(uuid);

-- ---------------------------------------------------------------------------
-- No client role keeps any right on the residential data.
-- ---------------------------------------------------------------------------

revoke all on public.organizations, public.memberships, public.projects,
  public.tasks, public.captures, public.capture_media, public.activity,
  public.ai_runs, public.proposed_changes, public.expenses,
  public.client_updates, public.client_links, public.client_messages
  from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The residential schema: deliberately no usage grant for anyone, so even a
-- role that somehow kept a table grant cannot reach it. PostgREST exposes
-- only public, so nothing in here appears in the Data API either.
-- ---------------------------------------------------------------------------

create schema residential;

alter table public.organizations    set schema residential;
alter table public.memberships      set schema residential;
alter table public.projects         set schema residential;
alter table public.tasks            set schema residential;
alter table public.captures         set schema residential;
alter table public.capture_media    set schema residential;
alter table public.activity         set schema residential;
alter table public.ai_runs          set schema residential;
alter table public.proposed_changes set schema residential;
alter table public.expenses         set schema residential;
alter table public.client_updates   set schema residential;
alter table public.client_links     set schema residential;
alter table public.client_messages  set schema residential;
