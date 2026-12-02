-- Captures: field updates sent from a phone, their attached files, and the
-- job activity feed, plus the private storage bucket the files live in.
--
-- A capture starts as the author's draft. Submitting it (draft -> pending)
-- and everything after that is the API's job with the secret key; the
-- browser can only create drafts, edit its own drafts, and read what the
-- policies below allow.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.captures (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  project_id            uuid not null references public.projects (id) on delete cascade,
  author_id             uuid references auth.users (id) on delete set null default auth.uid(),
  audience              text not null default 'internal'
                        check (audience in ('client', 'internal')),
  note_text             text,
  transcript            text,
  summary               text,
  client_timezone       text,
  status                text not null default 'draft'
                        check (status in ('draft', 'pending', 'processing', 'ready', 'failed')),
  attempts              int not null default 0,
  last_error            text,
  submitted_at          timestamptz,
  processing_started_at timestamptz,
  -- The phone generates this, so a double-tapped Send never makes two rows.
  idempotency_key       uuid unique not null,
  created_at            timestamptz not null default now()
);

create table public.capture_media (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  capture_id       uuid not null references public.captures (id) on delete cascade,
  kind             text not null check (kind in ('audio', 'photo', 'receipt')),
  storage_path     text not null unique,
  mime_type        text,
  size_bytes       bigint,
  duration_seconds int,
  position         int,
  created_at       timestamptz not null default now(),
  constraint capture_media_duration_audio_only
    check (duration_seconds is null or kind = 'audio')
);

create table public.activity (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id      uuid not null references public.projects (id) on delete cascade,
  actor_id        uuid references auth.users (id) on delete set null,
  type            text not null,
  summary         text not null,
  visibility      text not null default 'team'
                  check (visibility in ('team', 'client')),
  -- set null, so the timeline survives a capture being deleted
  capture_id      uuid references public.captures (id) on delete set null,
  created_at      timestamptz not null default now()
);

-- idempotency_key and storage_path get indexes through their unique
-- constraints; everything else organization_id- or foreign-key-shaped
-- gets one here.
create index captures_organization_id_idx      on public.captures (organization_id);
create index captures_project_id_idx           on public.captures (project_id);
create index captures_author_id_idx            on public.captures (author_id);
create index capture_media_organization_id_idx on public.capture_media (organization_id);
create index capture_media_capture_id_idx      on public.capture_media (capture_id);
create index activity_organization_id_idx      on public.activity (organization_id);
create index activity_project_id_idx           on public.activity (project_id);
create index activity_actor_id_idx             on public.activity (actor_id);
create index activity_capture_id_idx           on public.activity (capture_id);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.captures      enable row level security;
alter table public.capture_media enable row level security;
alter table public.activity      enable row level security;

-- Grants: authenticated gets exactly the actions the policies below cover.
-- No deletes from the browser anywhere; activity is read-only there too.
revoke all on public.captures, public.capture_media, public.activity from anon;
grant select, insert, update on public.captures      to authenticated;
grant select, insert         on public.capture_media to authenticated;
grant select                 on public.activity      to authenticated;
grant select, insert, update, delete
  on public.captures, public.capture_media, public.activity
  to service_role;

-- captures: crew see only their own; owner and office see the company's.
create policy "Owner, office and the author can read captures"
  on public.captures for select to authenticated
  using (
    author_id = (select auth.uid())
    or private.has_role(organization_id, array['owner', 'office'])
  );

create policy "Members can create their own draft captures"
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
  );

-- Only the author edits, only while it is a draft, and it must still be
-- their draft on one of the company's jobs afterwards — so the browser can
-- never flip the status to 'pending'.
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
  );

-- capture_media: reading follows the parent capture. The subquery runs as
-- the requesting user, so the captures select policy decides who gets in.
create policy "Media rows follow their capture"
  on public.capture_media for select to authenticated
  using (
    exists (
      select 1 from public.captures c
      where c.id = capture_media.capture_id
    )
  );

-- The API later downloads whatever storage_path a row names, using the
-- secret key, so the path must stay inside the capture's own folder.
create policy "The author can attach media while the capture is a draft"
  on public.capture_media for insert to authenticated
  with check (
    exists (
      select 1 from public.captures c
      where c.id = capture_media.capture_id
        and c.author_id = (select auth.uid())
        and c.status = 'draft'
        and c.organization_id = capture_media.organization_id
        and starts_with(
          capture_media.storage_path,
          c.organization_id::text || '/' || c.project_id::text || '/' || c.id::text || '/'
        )
    )
  );

-- activity: members read; only the API and database functions write.
create policy "Members can read activity"
  on public.activity for select to authenticated
  using (private.is_member(organization_id));

-- ---------------------------------------------------------------------------
-- Storage: one private bucket for capture files, laid out as
-- <organization_id>/<project_id>/<capture_id>/<file name>.
-- storage.foldername(name) splits that path: [1] organization, [2] project,
-- [3] capture.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'captures',
  'captures',
  false,
  26214400, -- 25 MB
  array['audio/*', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- Upload: only the capture's author, only while it is a draft, and only
-- into that capture's own folder — the folders must match the capture row,
-- so nothing lands under another job's or another company's path.
create policy "Authors upload to their draft capture's folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'captures'
    and exists (
      select 1 from public.captures c
      where c.id = ((storage.foldername(name))[3])::uuid
        and c.organization_id = ((storage.foldername(name))[1])::uuid
        and c.project_id = ((storage.foldername(name))[2])::uuid
        and c.author_id = (select auth.uid())
        and c.status = 'draft'
    )
  );

-- Read: the subquery runs under captures' RLS, so a file follows the same
-- rule as its capture row: owner/office of the company, or the author.
create policy "Capture files follow their capture"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'captures'
    and exists (
      select 1 from public.captures c
      where c.id = ((storage.foldername(name))[3])::uuid
        and c.organization_id = ((storage.foldername(name))[1])::uuid
    )
  );

-- No update or delete policies: files are immutable from the browser, and
-- anon has no way in (private bucket, no policies for it).
