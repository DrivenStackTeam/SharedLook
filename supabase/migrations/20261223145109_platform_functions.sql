-- Platform actions, each as one database function that makes the change and
-- writes its audit_log row in the same transaction — if the audit row can't
-- be written, the action doesn't happen.
--
-- Every function here is callable by service_role only (the platform scripts
-- today, the /platform API routes later). p_actor is the acting platform
-- admin when a route passes one; the scripts pass nothing and the row says
-- 'system'. redeem_activation_code answers 'invalid' for every failure, so a
-- caller can't probe which check a guessed code failed.

-- ---------------------------------------------------------------------------
-- platform_add_admin
-- ---------------------------------------------------------------------------

create function public.platform_add_admin(
  p_user  uuid,
  p_note  text default null,
  p_actor uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'No account with that id.';
  end if;

  begin
    insert into public.platform_admins (user_id, note, created_by)
    values (p_user, p_note, p_actor);
  exception when unique_violation then
    raise exception 'That person is already a platform admin.';
  end;

  insert into public.audit_log
    (actor_kind, actor_user_id, action, target_type, target_id, details)
  values
    (case when p_actor is null then 'system' else 'platform_admin' end,
     p_actor, 'platform.admin_add', 'user', p_user,
     case when p_note is null then null
          else jsonb_build_object('note', p_note) end);
end;
$$;

-- ---------------------------------------------------------------------------
-- platform_create_activation_code: receives only the SHA-256 of the code.
-- The readable code exists once, in the terminal of whoever created it.
-- ---------------------------------------------------------------------------

create function public.platform_create_activation_code(
  p_code_hash  bytea,
  p_label      text,
  p_plan       text default 'pilot',
  p_seat_limit int default null,
  p_max_uses   int default 1,
  p_expires_at timestamptz default null,
  p_actor      uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_code_hash is null or octet_length(p_code_hash) <> 32 then
    raise exception 'The code hash must be a 32-byte SHA-256 digest.';
  end if;

  if p_plan is null or p_plan <> all (array['pilot', 'professional', 'business', 'enterprise']) then
    raise exception 'Unknown plan: %', coalesce(p_plan, '(none)');
  end if;

  if p_max_uses is null or p_max_uses < 1 then
    raise exception 'max_uses must be at least 1.';
  end if;

  if p_seat_limit is not null and p_seat_limit < 1 then
    raise exception 'seat_limit must be at least 1 when set.';
  end if;

  insert into public.activation_codes
    (code_hash, label, plan, seat_limit, max_uses, expires_at, created_by)
  values
    (p_code_hash, p_label, p_plan, p_seat_limit, p_max_uses, p_expires_at, p_actor)
  returning id into v_id;

  -- Never the hash in details.
  insert into public.audit_log
    (actor_kind, actor_user_id, action, target_type, target_id, details)
  values
    (case when p_actor is null then 'system' else 'platform_admin' end,
     p_actor, 'activation_code.create', 'activation_code', v_id,
     jsonb_build_object(
       'label', p_label, 'plan', p_plan, 'seat_limit', p_seat_limit,
       'max_uses', p_max_uses, 'expires_at', p_expires_at));

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- platform_revoke_activation_code
-- ---------------------------------------------------------------------------

create function public.platform_revoke_activation_code(
  p_code  uuid,
  p_actor uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  update public.activation_codes
     set revoked_at = now()
   where id = p_code
     and revoked_at is null;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Code not found, or already revoked.';
  end if;

  insert into public.audit_log
    (actor_kind, actor_user_id, action, target_type, target_id)
  values
    (case when p_actor is null then 'system' else 'platform_admin' end,
     p_actor, 'activation_code.revoke', 'activation_code', p_code);
end;
$$;

-- ---------------------------------------------------------------------------
-- platform_set_workspace_status: suspend (reason required), reactivate, close.
-- activated_at keeps the first activation; suspended_at keeps the latest
-- suspension; status is the only source of truth for the current state.
-- ---------------------------------------------------------------------------

create function public.platform_set_workspace_status(
  p_workspace uuid,
  p_status    text,
  p_reason    text default null,
  p_actor     uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if p_status is null or p_status <> all (array['active', 'suspended', 'closed']) then
    raise exception 'Status must be active, suspended or closed.';
  end if;

  if p_status = 'suspended' and (p_reason is null or btrim(p_reason) = '') then
    raise exception 'A reason is required to suspend a workspace.';
  end if;

  update public.workspaces
     set status        = p_status,
         status_reason = case when p_status = 'active' then null
                              else nullif(btrim(coalesce(p_reason, '')), '') end,
         activated_at  = case when p_status = 'active' and activated_at is null
                              then now() else activated_at end,
         suspended_at  = case when p_status = 'suspended' then now()
                              else suspended_at end
   where id = p_workspace;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Workspace not found.';
  end if;

  insert into public.audit_log
    (actor_kind, actor_user_id, workspace_id, action, target_type, target_id, details)
  values
    (case when p_actor is null then 'system' else 'platform_admin' end,
     p_actor, p_workspace,
     case p_status
       when 'suspended' then 'workspace.suspend'
       when 'closed'    then 'workspace.close'
       else 'workspace.reactivate'
     end,
     'workspace', p_workspace,
     case when p_reason is null then null
          else jsonb_build_object('reason', p_reason) end);
end;
$$;

-- ---------------------------------------------------------------------------
-- redeem_activation_code: the API calls this (with the secret key) when an
-- administrator types a code during onboarding. One transaction: the code row
-- is locked, so two redemptions of a last-use code can't both win. Every
-- failure is the same 'invalid' (F70).
-- ---------------------------------------------------------------------------

create function public.redeem_activation_code(
  p_workspace uuid,
  p_code_hash bytea,
  p_user      uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code public.activation_codes%rowtype;
  v_ws   public.workspaces%rowtype;
begin
  select * into v_code
    from public.activation_codes
   where code_hash = p_code_hash
     for update;
  if not found then return 'invalid'; end if;
  if v_code.revoked_at is not null then return 'invalid'; end if;
  if v_code.expires_at is not null and v_code.expires_at <= now() then return 'invalid'; end if;
  if v_code.use_count >= v_code.max_uses then return 'invalid'; end if;

  select * into v_ws
    from public.workspaces
   where id = p_workspace
     for update;
  if not found then return 'invalid'; end if;
  if v_ws.status <> 'pending_activation' then return 'invalid'; end if;

  if p_user is null or not exists (
    select 1 from public.memberships m
    where m.workspace_id = p_workspace
      and m.user_id = p_user
      and m.role = 'administrator'
  ) then
    return 'invalid';
  end if;

  update public.workspaces
     set status        = 'active',
         status_reason = null,
         activated_at  = now()
   where id = p_workspace;

  update public.workspace_limits
     set plan               = coalesce(v_code.plan, plan),
         seat_limit         = v_code.seat_limit,
         activation_code_id = v_code.id,
         updated_at         = now()
   where workspace_id = p_workspace;

  update public.activation_codes
     set use_count = use_count + 1
   where id = v_code.id;

  insert into public.audit_log
    (actor_kind, actor_user_id, workspace_id, action, target_type, target_id, details)
  values
    ('user', p_user, p_workspace, 'workspace.activate', 'activation_code', v_code.id,
     jsonb_build_object('label', v_code.label, 'plan', v_code.plan,
                        'seat_limit', v_code.seat_limit));

  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- service_role only, all five.
-- ---------------------------------------------------------------------------

revoke execute on function public.platform_add_admin(uuid, text, uuid)
  from public, anon, authenticated;
revoke execute on function public.platform_create_activation_code(bytea, text, text, int, int, timestamptz, uuid)
  from public, anon, authenticated;
revoke execute on function public.platform_revoke_activation_code(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.platform_set_workspace_status(uuid, text, text, uuid)
  from public, anon, authenticated;
revoke execute on function public.redeem_activation_code(uuid, bytea, uuid)
  from public, anon, authenticated;

grant execute on function public.platform_add_admin(uuid, text, uuid) to service_role;
grant execute on function public.platform_create_activation_code(bytea, text, text, int, int, timestamptz, uuid) to service_role;
grant execute on function public.platform_revoke_activation_code(uuid, uuid) to service_role;
grant execute on function public.platform_set_workspace_status(uuid, text, text, uuid) to service_role;
grant execute on function public.redeem_activation_code(uuid, bytea, uuid) to service_role;
