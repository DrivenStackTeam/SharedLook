-- Platform tables: who runs the platform, activation codes, and the audit log.
--
-- None of these are ever readable or writable from a browser: RLS is on, there
-- are no policies, and no grant names anon or authenticated. The platform
-- works through database functions callable by service_role only (next
-- migrations), and every one of those writes its audit_log row in the same
-- transaction.

-- ---------------------------------------------------------------------------
-- platform_admins: whose user ids may use the platform portal and scripts.
-- ---------------------------------------------------------------------------

create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  note       text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- activation_codes: the code itself is never stored — only its SHA-256. The
-- readable code (SLK-XXXX-XXXX-XXXX, about 60 random bits) is printed once by
-- the tool that creates it.
-- ---------------------------------------------------------------------------

create table public.activation_codes (
  id         uuid primary key default gen_random_uuid(),
  code_hash  bytea not null unique,
  label      text,
  plan       text,
  seat_limit int,
  max_uses   int not null default 1,
  use_count  int not null default 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- audit_log: append-only, even for service_role. It points at other rows by
-- plain ids on purpose (no foreign keys): the log must outlive whatever it
-- describes, and actor_link_id's magic_links table arrives in a later task.
-- details never carries tokens, codes or passwords.
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id            bigint generated always as identity primary key,
  occurred_at   timestamptz not null default now(),
  actor_kind    text check (actor_kind in ('platform_admin', 'user', 'link', 'system')),
  actor_user_id uuid,
  actor_link_id uuid,
  workspace_id  uuid,
  project_id    uuid,
  action        text not null,
  target_type   text,
  target_id     uuid,
  details       jsonb,
  request_ip    inet
);

create index audit_log_workspace_id_occurred_at_idx
  on public.audit_log (workspace_id, occurred_at desc);
create index audit_log_actor_user_id_occurred_at_idx
  on public.audit_log (actor_user_id, occurred_at desc);
create index audit_log_action_idx
  on public.audit_log (action);

-- ---------------------------------------------------------------------------
-- Row Level Security and grants. This project grants nothing automatically,
-- so what is granted here is everything anyone gets.
-- ---------------------------------------------------------------------------

alter table public.platform_admins  enable row level security;
alter table public.activation_codes enable row level security;
alter table public.audit_log        enable row level security;

revoke all on public.platform_admins, public.activation_codes, public.audit_log
  from anon, authenticated;

grant select, insert, update, delete on public.platform_admins  to service_role;
grant select, insert, update, delete on public.activation_codes to service_role;

-- Insert and select only — update and delete are granted to nobody.
grant select, insert on public.audit_log to service_role;

-- ---------------------------------------------------------------------------
-- The trigger makes append-only hold even for paths the grants don't cover
-- (the table owner, a future definer function with a bug).
-- ---------------------------------------------------------------------------

create function private.audit_log_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The audit log cannot be changed.';
end;
$$;

revoke execute on function private.audit_log_immutable()
  from public, anon, authenticated;

create trigger audit_log_immutable
  before update or delete on public.audit_log
  for each statement execute function private.audit_log_immutable();
