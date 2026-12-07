create schema if not exists workspace_internal;

create table workspace_internal.plan_defaults (
  singleton boolean primary key default true check (singleton),
  branches integer not null check (branches > 0),
  businesses integer not null check (businesses >= 0)
);
insert into workspace_internal.plan_defaults (branches, businesses) values (1, 1);

create table workspace_internal.branch_allowances (
  house_id uuid primary key references public.houses(id) on delete cascade,
  allowance integer not null check (allowance > 0)
);
create table workspace_internal.business_allowances (
  account_id uuid primary key references auth.users(id) on delete cascade,
  allowance integer not null check (allowance >= 0)
);
create table workspace_internal.business_accounts (
  house_id uuid primary key references public.houses(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete restrict
);
create index business_accounts_account_idx on workspace_internal.business_accounts(account_id);

revoke all on workspace_internal.plan_defaults, workspace_internal.branch_allowances,
  workspace_internal.business_allowances, workspace_internal.business_accounts from public, anon, authenticated, service_role;
-- Platform role assignment is a trusted provisioning operation.
revoke insert, update, delete, truncate on public.platform_roles from public, anon, authenticated;

create function workspace_internal.lock_plan_subject(p_kind text, p_id uuid)
returns void language sql set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('plan:' || p_kind || ':' || p_id::text, 0));
$$;

create function workspace_internal.plan_quota(p_kind text, p_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select case when p_kind = 'branch' then jsonb_build_object(
    'used', (select count(*) from public.branches where house_id = p_id),
    'limit', coalesce((select allowance from workspace_internal.branch_allowances where house_id = p_id), d.branches)
  ) else jsonb_build_object(
    'used', (select count(*) from workspace_internal.business_accounts where account_id = p_id),
    'limit', coalesce((select allowance from workspace_internal.business_allowances where account_id = p_id), d.businesses)
  ) end
  from workspace_internal.plan_defaults d where d.singleton;
$$;

create function workspace_internal.check_plan_slot(p_kind text, p_id uuid)
returns void language plpgsql set search_path = ''
as $$
declare v_quota jsonb;
begin
  perform workspace_internal.lock_plan_subject(p_kind, p_id);
  perform 1 from workspace_internal.plan_defaults where singleton for share;
  v_quota := workspace_internal.plan_quota(p_kind, p_id);
  if (v_quota->>'used')::bigint >= (v_quota->>'limit')::integer then
    if p_kind = 'branch' then raise sqlstate 'PPL01' using message = 'Branch allowance reached'; end if;
    raise sqlstate 'PPL02' using message = 'Business allowance reached';
  end if;
end;
$$;

create function workspace_internal.enforce_branch_plan()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.house_id is not distinct from old.house_id then return new; end if;
  if new.house_id is not null then perform workspace_internal.check_plan_slot('branch', new.house_id); end if;
  return new;
end;
$$;
create trigger enforce_branch_plan before insert or update of house_id on public.branches
for each row execute function workspace_internal.enforce_branch_plan();

create function workspace_internal.track_new_business()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_account uuid := auth.uid();
  v_role text := coalesce(auth.role(), nullif(current_setting('role', true), 'none'));
begin
  if v_role = 'service_role' then
    v_account := nullif(current_setting('workspace_internal.quota_account', true), '')::uuid;
    if v_account is null then raise sqlstate '42501' using message = 'A business requires a quota account'; end if;
  end if;
  if v_account is null then
    -- Preserve owner-led SQL maintenance and legacy import behavior. Data API clients require a real account.
    if v_role is not null and v_role <> 'postgres' then
      raise sqlstate '42501' using message = 'A business requires a quota account';
    end if;
    return new;
  end if;
  if v_role = 'authenticated' and not exists (
    select 1 from public.platform_roles r
    where r.entity_id = public.current_entity_id() and 'game_master' = any(r.roles)
  ) and not exists (
    select 1 from public.entity_policies ep
    join public.policies p on p.id = ep.policy_id
    where ep.entity_id = public.current_entity_id() and p.key = 'houses:create'
  ) then
    raise sqlstate '42501' using message = 'Business creation is not allowed';
  end if;
  perform workspace_internal.check_plan_slot('business', v_account);
  insert into workspace_internal.business_accounts(house_id, account_id) values (new.id, v_account);
  return new;
end;
$$;
create trigger track_new_business after insert on public.houses
for each row execute function workspace_internal.track_new_business();

-- Trusted business onboarding still checks houses:create in the server action.
-- A House and its quota attribution are written together with owner roles and the first branch.
create function public.create_business_with_plan(
  p_account uuid, p_owner uuid, p_name text, p_slug text, p_house_type text,
  p_logo_url text default null, p_tagline text default null
) returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_house uuid;
  v_guild uuid;
  v_branch uuid;
  v_attempt integer := 0;
  v_guild_slug text;
  v_role_id uuid;
  v_role_slug text;
  v_employment jsonb;
  v_legacy_membership boolean := false;
begin
  if p_account is null or p_owner is null then raise sqlstate '22023' using message = 'Missing business account'; end if;
  perform set_config('workspace_internal.quota_account', p_account::text, true);

  select h.guild_id into v_guild from public.house_roles r
  join public.houses h on h.id = r.house_id
  where r.entity_id = p_owner and h.guild_id is not null
    and r.role in ('owner', 'house_owner', 'business_owner', 'BUSINESS_OWNER',
                   'house_manager', 'business_admin', 'business_manager', 'BUSINESS_ADMIN', 'BUSINESS_MANAGER')
  order by r.created_at, h.id limit 1;

  while v_guild is null and v_attempt < 25 loop
    v_guild_slug := p_slug || case when v_attempt = 0 then '' else '-' || (v_attempt + 1)::text end;
    insert into public.guilds(slug, name, guild_type) values (v_guild_slug, p_name, 'MERCHANT')
    on conflict (slug) do nothing returning id into v_guild;
    v_attempt := v_attempt + 1;
  end loop;
  if v_guild is null then raise exception 'Unable to prepare the business guild'; end if;

  insert into public.houses(name, slug, house_type, guild_id, logo_url)
  values (p_name, p_slug, p_house_type, v_guild, p_logo_url) returning id into v_house;
  if p_tagline is not null and exists (
    select 1 from information_schema.columns where table_schema = 'public' and table_name = 'houses' and column_name = 'tagline'
  ) then
    execute 'update public.houses set tagline = $1 where id = $2' using p_tagline, v_house;
  end if;
  insert into public.house_roles(house_id, entity_id, role)
  values (v_house, p_owner, 'house_owner'), (v_house, p_owner, 'house_manager')
  on conflict do nothing;
  insert into public.branches(house_id, name) values (v_house, 'Main Branch') returning id into v_branch;
  if to_regprocedure('public.onboard_employee(uuid,uuid,uuid,text)') is not null
     or to_regclass('public.employments') is not null then
    select id, lower(slug) into v_role_id, v_role_slug from public.roles
    where upper(scope::text) = 'HOUSE' and lower(slug) in ('house_owner', 'owner', 'house_manager', 'manager')
    order by array_position(array['house_owner', 'owner', 'house_manager', 'manager'], lower(slug)), id
    limit 1;
    if v_role_id is null and to_regclass('public.employments') is not null then
      raise exception 'No eligible owner or manager role found for employment';
    end if;
    v_role_slug := coalesce(v_role_slug, 'house_owner');
    if pg_get_function_result(to_regprocedure('public.onboard_employee(uuid,uuid,uuid,text)')) = 'void' then
      if to_regclass('public.guild_employments') is not null then
        execute 'select exists (select 1 from public.guild_employments where guild_id = $1 and entity_id = $2 and role = $3)'
        into v_legacy_membership using v_guild, p_owner, v_role_slug;
      end if;
      if not v_legacy_membership then
        execute 'select public.onboard_employee($1, $2, $3, $4)'
        using v_house, p_owner, v_role_id, v_role_slug;
      end if;
    elsif to_regprocedure('public.onboard_employee(uuid,uuid,uuid,text)') is not null then
      execute 'select public.onboard_employee($1, $2, $3, $4)'
      into v_employment using v_house, p_owner, v_role_id, v_role_slug;
    else
      execute 'insert into public.employments(business_id, entity_id, role_id, status)
               values ($1, $2, $3, ''active'') returning jsonb_build_object(''employment'', jsonb_build_object(''id'', id))'
      into v_employment using v_house, p_owner, v_role_id;
    end if;
  end if;
  perform set_config('workspace_internal.quota_account', '', true);
  return jsonb_build_object('id', v_house, 'branchId', v_branch, 'roleId', v_role_id,
    'employmentId', v_employment #>> '{employment,id}');
end;
$$;

create function workspace_internal.get_plan_usage(p_house_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_account uuid := auth.uid();
begin
  if v_account is null then raise sqlstate '42501'; end if;
  if p_house_id is not null and not exists (
    select 1 from public.house_roles r where r.house_id = p_house_id and r.entity_id = public.current_entity_id()
      and r.role in ('owner', 'house_owner', 'business_owner', 'BUSINESS_OWNER',
                     'house_manager', 'business_admin', 'business_manager', 'BUSINESS_ADMIN', 'BUSINESS_MANAGER')
  ) then raise sqlstate '42501'; end if;
  return jsonb_build_object(
    'businesses', workspace_internal.plan_quota('business', v_account),
    'branches', case when p_house_id is not null then workspace_internal.plan_quota('branch', p_house_id) end,
    'legacyBusiness', p_house_id is not null and not exists (
      select 1 from workspace_internal.business_accounts where house_id = p_house_id
    )
  );
end;
$$;

create function public.get_plan_usage(p_house_id uuid default null)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select workspace_internal.get_plan_usage(p_house_id); $$;

create function workspace_internal.manage_plan_limits(
  p_scope text default 'read', p_target text default null, p_limit integer default null,
  p_businesses integer default null, p_account_email text default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_house uuid; v_account uuid; v_result jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from public.platform_roles r
    where r.entity_id = public.current_entity_id() and 'game_master' = any(r.roles)
  ) then
    raise sqlstate '42501' using message = 'Platform admin access required';
  end if;

  if p_scope = 'defaults' then
    if p_limit is null or p_limit < 1 or p_businesses is null or p_businesses < 0 then raise sqlstate '22023'; end if;
    update workspace_internal.plan_defaults set branches = p_limit, businesses = p_businesses where singleton;
  elsif p_scope in ('branch', 'attribute') then
    select id into v_house from public.houses where slug = trim(p_target);
    if v_house is null then raise sqlstate 'PPL03' using message = 'Workspace not found'; end if;
    if p_scope = 'branch' then
      perform workspace_internal.lock_plan_subject('branch', v_house);
      if p_limit is null then
        delete from workspace_internal.branch_allowances where house_id = v_house;
      elsif p_limit > 0 then
        insert into workspace_internal.branch_allowances values (v_house, p_limit)
        on conflict (house_id) do update set allowance = excluded.allowance;
      else raise sqlstate '22023';
      end if;
      v_result := workspace_internal.plan_quota('branch', v_house);
    end if;
  end if;

  if p_scope in ('business', 'attribute') then
    select id into v_account from auth.users
    where email = lower(trim(case when p_scope = 'attribute' then p_account_email else p_target end))
      and email_confirmed_at is not null;
    if v_account is null then raise sqlstate 'PPL03' using message = 'Verified account not found'; end if;
    perform workspace_internal.lock_plan_subject('business', v_account);
    if p_scope = 'attribute' then
      insert into workspace_internal.business_accounts values (v_house, v_account) on conflict do nothing;
      if not exists (select 1 from workspace_internal.business_accounts where house_id = v_house and account_id = v_account) then
        raise sqlstate 'PPL04' using message = 'Workspace already has a quota account';
      end if;
    elsif p_limit is null then
      delete from workspace_internal.business_allowances where account_id = v_account;
    elsif p_limit >= 0 then
      insert into workspace_internal.business_allowances values (v_account, p_limit)
      on conflict (account_id) do update set allowance = excluded.allowance;
    else raise sqlstate '22023';
    end if;
    v_result := workspace_internal.plan_quota('business', v_account);
  elsif p_scope not in ('read', 'defaults', 'branch') or p_scope is null then
    raise sqlstate '22023';
  end if;

  return (select jsonb_build_object('branches', branches, 'businesses', businesses, 'usage', v_result)
          from workspace_internal.plan_defaults where singleton);
end;
$$;

create function public.manage_plan_limits(
  p_scope text default 'read', p_target text default null, p_limit integer default null,
  p_businesses integer default null, p_account_email text default null
) returns jsonb language sql security invoker set search_path = ''
as $$ select workspace_internal.manage_plan_limits(p_scope, p_target, p_limit, p_businesses, p_account_email); $$;

revoke all on function workspace_internal.lock_plan_subject(text, uuid), workspace_internal.plan_quota(text, uuid),
  workspace_internal.check_plan_slot(text, uuid), workspace_internal.enforce_branch_plan(), workspace_internal.track_new_business()
  from public, anon, authenticated, service_role;
revoke all on function workspace_internal.get_plan_usage(uuid), workspace_internal.manage_plan_limits(text, text, integer, integer, text),
  public.get_plan_usage(uuid), public.manage_plan_limits(text, text, integer, integer, text),
  public.create_business_with_plan(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function workspace_internal.get_plan_usage(uuid), workspace_internal.manage_plan_limits(text, text, integer, integer, text),
  public.get_plan_usage(uuid), public.manage_plan_limits(text, text, integer, integer, text) to authenticated;
grant execute on function public.create_business_with_plan(uuid, uuid, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
