-- The client link and the homeowner's replies.
--
-- client_links is the private link per job: whoever has the token can read
-- the job's page through the API, so the token is the whole credential. The
-- database generates it — the insert grant leaves the column out, so a
-- session can never pick its own. Owner and office read the token to copy
-- and share it; "Reset link" revokes the old row and inserts a fresh one.
-- At most one active link per job.
--
-- client_messages holds what the homeowner writes back. The browser never
-- inserts here — the API does, after checking the token — and the only
-- column a session may change is read_at (column-level grant), which the
-- job page uses to clear its unread dot.
--
-- Crew see neither table: every policy is owner/office.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.client_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id      uuid not null references public.projects (id) on delete cascade,
  token           text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);

create index client_links_organization_id_idx on public.client_links (organization_id);
create index client_links_project_id_idx      on public.client_links (project_id);
create index client_links_created_by_idx      on public.client_links (created_by);

-- One live link per job: revoking frees the slot for its replacement.
create unique index client_links_one_active_idx
  on public.client_links (project_id)
  where revoked_at is null;

create table public.client_messages (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id      uuid not null references public.projects (id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 1000),
  created_at      timestamptz not null default now(),
  read_at         timestamptz
);

create index client_messages_organization_id_idx on public.client_messages (organization_id);
create index client_messages_project_id_idx      on public.client_messages (project_id);

-- ---------------------------------------------------------------------------
-- Row Level Security and grants
-- ---------------------------------------------------------------------------

alter table public.client_links enable row level security;
alter table public.client_messages enable row level security;

revoke all on public.client_links from anon;
revoke all on public.client_messages from anon;

-- Sessions create links without naming the token, and the only column they
-- may ever update is revoked_at.
grant select on public.client_links to authenticated;
grant insert (organization_id, project_id, created_by) on public.client_links to authenticated;
grant update (revoked_at) on public.client_links to authenticated;
grant select, insert, update, delete on public.client_links to service_role;

-- No insert grant: homeowner messages arrive only through the API.
grant select on public.client_messages to authenticated;
grant update (read_at) on public.client_messages to authenticated;
grant select, insert, update, delete on public.client_messages to service_role;

create policy "Owner and office can read client links"
  on public.client_links for select to authenticated
  using (private.has_role(organization_id, array['owner', 'office']));

create policy "Owner and office can create client links"
  on public.client_links for insert to authenticated
  with check (
    private.has_role(organization_id, array['owner', 'office'])
    and created_by = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = client_links.project_id
        and p.organization_id = client_links.organization_id
    )
  );

create policy "Owner and office can revoke client links"
  on public.client_links for update to authenticated
  using (private.has_role(organization_id, array['owner', 'office']))
  with check (private.has_role(organization_id, array['owner', 'office']));

create policy "Owner and office can read client messages"
  on public.client_messages for select to authenticated
  using (private.has_role(organization_id, array['owner', 'office']));

create policy "Owner and office can mark client messages read"
  on public.client_messages for update to authenticated
  using (private.has_role(organization_id, array['owner', 'office']))
  with check (private.has_role(organization_id, array['owner', 'office']));
