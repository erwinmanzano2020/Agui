-- Run after the migration on a local database seeded with agui-local-hr.
-- The test rolls back all roles, Houses, and branches it creates.
begin;

create temp table branch_test as
select h.id as house_a, gen_random_uuid() as house_b,
       gen_random_uuid() as owner, gen_random_uuid() as admin,
       gen_random_uuid() as staff, 'Branch QA ' || gen_random_uuid()::text as branch_name
from public.houses h
where h.slug = 'agui-local-hr';

insert into public.entities (id, display_name)
select owner, 'Branch QA Owner' from branch_test
union all select admin, 'Branch QA Admin' from branch_test
union all select staff, 'Branch QA Staff' from branch_test;

insert into public.houses (id, guild_id, slug, name, house_type)
select f.house_b, h.guild_id, 'branch-qa-' || f.house_b, 'Branch QA House', h.house_type
from branch_test f
join public.houses h on h.id = f.house_a;

insert into public.house_roles (house_id, entity_id, role)
select house_a, owner, 'house_owner' from branch_test
union all select house_b, admin, 'house_manager' from branch_test
union all select house_a, staff, 'house_staff' from branch_test;

grant select on branch_test to authenticated;

do $$
begin
  if to_regclass('workspace_internal.branch_allowances') is not null then
    insert into workspace_internal.branch_allowances(house_id, allowance)
    select f.house_a, (select count(*) from public.branches where house_id = f.house_a) + 1 from branch_test f
    on conflict (house_id) do update set allowance = excluded.allowance;
  end if;
end;
$$;

do $$
begin
  if has_function_privilege('anon', 'public.rename_workspace_branch(uuid,uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.rename_workspace_branch(uuid,uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.create_workspace_branch(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.create_workspace_branch(uuid,text)', 'EXECUTE')
     or has_schema_privilege('anon', 'workspace_internal', 'USAGE') then
    raise exception 'Branch creation grants are broader than intended';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  f branch_test%rowtype;
  created uuid;
  other_branch uuid;
begin
  select * into strict f from branch_test;

  perform set_config('request.jwt.claim.sub', f.owner::text, true);
  created := public.create_workspace_branch(f.house_a, '  ' || f.branch_name || '  ');
  if not exists (select 1 from public.branches where id = created and house_id = f.house_a and name = f.branch_name) then
    raise exception 'New branch did not become visible to the owner';
  end if;

  begin
    perform public.create_workspace_branch(f.house_a, lower(f.branch_name));
    raise exception 'Duplicate branch accepted';
  exception when sqlstate 'PBR01' then null;
  end;

  select id into strict other_branch from public.branches
  where house_id = f.house_a and id <> created order by id limit 1;
  begin
    perform public.rename_workspace_branch(f.house_a, other_branch, lower(f.branch_name));
    raise exception 'Duplicate rename accepted';
  exception when sqlstate 'PBR01' then null;
  end;
  if public.rename_workspace_branch(f.house_a, created, f.branch_name || ' renamed') is distinct from created then
    raise exception 'Rename did not return the same branch ID';
  end if;
  if not exists (select 1 from public.branches where id = created and name = f.branch_name || ' renamed') then
    raise exception 'Rename did not preserve the branch';
  end if;

  begin
    perform public.create_workspace_branch(f.house_a, repeat('x', 81));
    raise exception 'Oversized branch name accepted';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform public.create_workspace_branch(f.house_b, f.branch_name);
    raise exception 'Cross-House creation accepted';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', f.staff::text, true);
  begin
    perform public.rename_workspace_branch(f.house_a, created, 'Staff rename');
    raise exception 'Staff rename accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_workspace_branch(f.house_a, f.branch_name || ' staff');
    raise exception 'Staff creation accepted';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', f.admin::text, true);
  created := public.create_workspace_branch(f.house_b, f.branch_name);
  if not exists (select 1 from public.branches where id = created and house_id = f.house_b) then
    raise exception 'Admin could not create a branch with the same name in their own House';
  end if;
  begin
    perform public.rename_workspace_branch(f.house_b, other_branch, 'Other House rename');
    raise exception 'Cross-House branch ID accepted';
  exception when sqlstate 'PBR02' then null;
  end;
  perform public.rename_workspace_branch(f.house_b, created, f.branch_name || ' admin');

  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.create_workspace_branch(f.house_a, f.branch_name);
    raise exception 'Creation without an actor accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select 'PASS: owner and admin, duplicate, validation, tenant boundary, staff, missing actor, and grants' as result;
rollback;
