-- Local integration checks. Requires the Agui Local HR seed.
begin;

create temp table plan_test as
select h.id as house, h.guild_id as guild, u.id as account, gen_random_uuid() as operator,
       gen_random_uuid() as unrelated, 'plan-qa-' || gen_random_uuid()::text as slug
from public.houses h cross join auth.users u
where h.slug = 'agui-local-hr' and u.email = 'agui-dev@example.com';

insert into auth.users (id, email, email_confirmed_at)
select operator, slug || '@example.com', now() from plan_test
union all select unrelated, slug || '-other@example.com', now() from plan_test;
insert into public.entities(id, display_name)
select operator, 'Quota test operator' from plan_test where not exists (select 1 from public.entities where id = operator)
union all select unrelated, 'Quota test account' from plan_test where not exists (select 1 from public.entities where id = unrelated);
insert into public.platform_roles(entity_id, roles)
select operator, array['game_master'] from plan_test
on conflict (entity_id) do update set roles = excluded.roles;
insert into public.entities(id, display_name)
select account, 'Quota test owner' from plan_test where not exists (select 1 from public.entities where id = account);
insert into public.policies(key, description)
select 'houses:create', 'Quota test permission'
where not exists (select 1 from public.policies where key = 'houses:create');
insert into public.entity_policies(entity_id, policy_id)
select f.account, p.id from plan_test f cross join public.policies p where p.key = 'houses:create'
on conflict do nothing;
insert into public.guild_employments(guild_id, entity_id, role)
select guild, account, 'house_owner' from plan_test;

grant select on plan_test to authenticated, service_role;

do $$
begin
  if has_function_privilege('authenticated', 'public.create_business_with_plan(uuid,uuid,text,text,text,text,text)', 'EXECUTE')
     or has_table_privilege('authenticated', 'public.platform_roles', 'INSERT')
     or has_function_privilege('anon', 'public.manage_plan_limits(text,text,integer,integer,text)', 'EXECUTE') then
    raise exception 'Unexpected quota or role-assignment privilege';
  end if;
end;
$$;

set local role authenticated;
do $$
declare f plan_test%rowtype; usage jsonb;
begin
  select * into strict f from plan_test;
  perform set_config('request.jwt.claim.sub', f.account::text, true);
  begin
    perform public.manage_plan_limits('defaults', null, 3, 3);
    raise exception 'Workspace owner changed platform defaults';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', f.unrelated::text, true);
  begin
    perform public.get_plan_usage(f.house);
    raise exception 'Unrelated account read another business usage';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', f.operator::text, true);
  perform public.manage_plan_limits('defaults', null, 1, 1);
  perform public.manage_plan_limits('attribute', 'agui-local-hr', null, null, 'agui-dev@example.com');
  perform public.manage_plan_limits('business', 'agui-dev@example.com', 2);
  perform public.manage_plan_limits('branch', 'agui-local-hr', 2);
  perform set_config('request.jwt.claim.sub', f.account::text, true);
  perform public.create_workspace_branch(f.house, 'Quota test branch');
  usage := public.get_plan_usage(f.house);
  if usage->'branches' <> '{"used":2,"limit":2}'::jsonb or usage->'businesses' <> '{"used":1,"limit":2}'::jsonb then
    raise exception 'Incorrect scoped usage: %', usage;
  end if;
  begin
    perform public.create_workspace_branch(f.house, 'Quota test over limit');
    raise exception 'Branch beyond the limit accepted';
  exception when sqlstate 'PPL01' then null;
  end;
end;
$$;

set local role service_role;
do $$
declare f plan_test%rowtype; created jsonb;
begin
  select * into strict f from plan_test;
  created := public.create_business_with_plan(f.account, f.account, 'Quota test business', f.slug, 'RETAIL');
  if not exists (select 1 from public.branches where house_id = (created->>'id')::uuid and id = (created->>'branchId')::uuid) then
    raise exception 'First branch was not written with the business';
  end if;
  if (select count(*) from public.guild_employments where guild_id = f.guild and entity_id = f.account and role = 'house_owner') <> 1 then
    raise exception 'Repeated business creation duplicated a legacy guild membership';
  end if;
  begin
    perform public.create_business_with_plan(f.account, f.account, 'Quota test beyond limit', f.slug || '-blocked', 'RETAIL');
    raise exception 'Business beyond the limit accepted';
  exception when sqlstate 'PPL02' then null;
  end;
  if exists (select 1 from public.houses where slug = f.slug || '-blocked') then
    raise exception 'Blocked creation left a partial business';
  end if;
end;
$$;

set local role authenticated;
do $$
declare f plan_test%rowtype; usage jsonb;
begin
  select * into strict f from plan_test;
  perform set_config('request.jwt.claim.sub', f.operator::text, true);
  perform public.manage_plan_limits('branch', 'agui-local-hr', null);
  perform public.manage_plan_limits('business', 'agui-dev@example.com', 0);
  perform set_config('request.jwt.claim.sub', f.account::text, true);
  usage := public.get_plan_usage(f.house);
  if usage->'branches' <> '{"used":2,"limit":1}'::jsonb or usage->'businesses' <> '{"used":2,"limit":0}'::jsonb then
    raise exception 'A lowered limit unexpectedly changed usage: %', usage;
  end if;
  begin
    insert into public.houses(guild_id, slug, name, house_type)
    values (f.guild, f.slug || '-direct', 'Quota test direct insert', 'RETAIL');
    raise exception 'Raw authenticated creation exceeded the business limit';
  exception when sqlstate 'PPL02' then null;
  end;
  perform set_config('request.jwt.claim.sub', f.unrelated::text, true);
  if public.get_plan_usage()->'businesses' <> '{"used":0,"limit":1}'::jsonb then
    raise exception 'Business usage leaked from another account';
  end if;
end;
$$;

select 'PASS: defaults, independent quotas, allowed and blocked creates, admin access, tenant isolation, and lower limits';
rollback;
