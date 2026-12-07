-- Keep branch creation behind a single, authenticated House-scoped command.
create schema if not exists workspace_internal;
revoke all on schema workspace_internal from public, anon, authenticated, service_role;
grant usage on schema workspace_internal to authenticated;

create or replace function workspace_internal.create_branch(p_house_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public.current_entity_id();
  v_name text := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_branch uuid;
begin
  if auth.uid() is null or v_actor is null then
    raise sqlstate '42501' using message = 'Branch creation is not allowed';
  end if;

  perform 1
  from public.house_roles r
  where r.house_id = p_house_id
    and r.entity_id = v_actor
    and r.role in (
      'house_owner', 'business_owner', 'BUSINESS_OWNER',
      'house_manager', 'business_admin', 'business_manager',
      'BUSINESS_ADMIN', 'BUSINESS_MANAGER'
    )
  for share;
  if not found then
    raise sqlstate '42501' using message = 'Branch creation is not allowed';
  end if;

  if v_name is null or char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
    raise sqlstate '22023' using message = 'Invalid branch name';
  end if;

  -- Serialize name checks for this workspace, including two submissions from different clients.
  perform pg_advisory_xact_lock(hashtextextended('workspace-create-branch:' || p_house_id::text, 0));
  if exists (
    select 1 from public.branches b
    where b.house_id = p_house_id
      and lower(regexp_replace(b.name, '^[[:space:]]+|[[:space:]]+$', '', 'g')) = lower(v_name)
  ) then
    raise sqlstate 'PBR01' using message = 'Branch name is already in use';
  end if;

  insert into public.branches (house_id, name)
  values (p_house_id, v_name)
  returning id into v_branch;
  return v_branch;
end;
$$;

create or replace function public.create_workspace_branch(p_house_id uuid, p_name text)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select workspace_internal.create_branch(p_house_id, p_name);
$$;

revoke all on function workspace_internal.create_branch(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.create_workspace_branch(uuid, text) from public, anon, authenticated, service_role;
grant execute on function workspace_internal.create_branch(uuid, text) to authenticated;
grant execute on function public.create_workspace_branch(uuid, text) to authenticated;

notify pgrst, 'reload schema';
