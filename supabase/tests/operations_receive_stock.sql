-- Local integration regression. All fixtures and receipts are rolled back.
begin;
create temp table stock_test as
select h.id as house_a, gen_random_uuid() as house_b, gen_random_uuid() as staff,
  gen_random_uuid() as owner, gen_random_uuid() as other_owner,
  gen_random_uuid() as branch_a, gen_random_uuid() as branch_b, gen_random_uuid() as branch_c,
  gen_random_uuid() as product, gen_random_uuid() as other_product, gen_random_uuid() as item,
  gen_random_uuid() as request
from public.houses h where h.slug = 'agui-local-hr';

insert into public.entities (id, display_name)
select staff, 'Receiving QA Staff' from stock_test
union all select owner, 'Receiving QA Owner' from stock_test
union all select other_owner, 'Receiving QA Other Owner' from stock_test;

insert into public.houses (id, guild_id, slug, name, house_type)
select f.house_b, h.guild_id, 'receiving-qa-' || f.house_b, 'Receiving QA', h.house_type
from stock_test f join public.houses h on h.id = f.house_a;

insert into workspace_internal.branch_allowances (house_id, allowance)
select f.house_a, (select count(*) from public.branches where house_id = f.house_a) + 2
from stock_test f
on conflict (house_id) do update set allowance = excluded.allowance;

insert into public.branches (id, house_id, name, slug)
select branch_a, house_a, 'Receiving QA Main', 'receive-a' from stock_test
union all select branch_b, house_a, 'Receiving QA Other', 'receive-b' from stock_test
union all select branch_c, house_b, 'Receiving QA Foreign', 'receive-c' from stock_test;

insert into public.house_roles (house_id, entity_id, role)
select house_a, staff, 'house_staff' from stock_test
union all select house_a, owner, 'house_owner' from stock_test
union all select house_b, other_owner, 'house_owner' from stock_test;

insert into public.employees (house_id, entity_id, branch_id, full_name, code, rate_per_day, status)
select house_a, staff, branch_a, 'Receiving QA Staff', 'rcv-' || left(staff::text, 8), 1, 'active' from stock_test;

insert into public.items (id, name) select item, 'Receiving QA Product' from stock_test;
insert into public.house_items (id, house_id, item_id)
select product, house_a, item from stock_test
union all select other_product, house_b, item from stock_test;

grant select on stock_test to authenticated;
do $$
begin
  if has_function_privilege('anon', 'public.operations_receive_stock(uuid,uuid,uuid,numeric,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.operations_get_inventory(uuid)', 'EXECUTE')
    or has_table_privilege('authenticated', 'operations_internal.receipts', 'SELECT')
    or has_table_privilege('authenticated', 'operations_internal.receipts', 'INSERT') then
    raise exception 'Stock ledger grants are broader than intended';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  f stock_test%rowtype;
  page jsonb;
  receipt jsonb;
begin
  select * into strict f from stock_test;
  perform set_config('request.jwt.claim.sub', f.staff::text, true);
  page := public.operations_get_receiving(f.house_a);
  if jsonb_array_length(page->'branches') <> 1 or page->'branches'->0->>'id' <> f.branch_a::text
    or page->'products' @> jsonb_build_array(jsonb_build_object('id', f.other_product)) then
    raise exception 'Incorrect receiving scope';
  end if;

  receipt := public.operations_receive_stock(f.house_a, f.branch_a, f.product, 2.125, f.request);
  if receipt is distinct from public.operations_receive_stock(f.house_a, f.branch_a, f.product, 2.125, f.request) then
    raise exception 'Retry changed the original receipt';
  end if;

  begin
    perform public.operations_receive_stock(f.house_a, f.branch_a, f.product, 3, f.request);
    raise exception 'Changed payload reused a successful request';
  exception when unique_violation then null;
  end;
  begin
    perform public.operations_get_inventory(f.house_a);
    raise exception 'Staff accessed owner inventory';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_get_receiving(f.house_b);
    raise exception 'Staff looked up another House';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_receive_stock(f.house_a, f.branch_b, f.product, 1, gen_random_uuid());
    raise exception 'Staff received at an unassigned branch';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_receive_stock(f.house_a, f.branch_c, f.product, 1, gen_random_uuid());
    raise exception 'Staff received at another House branch';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_receive_stock(f.house_a, f.branch_a, f.other_product, 1, gen_random_uuid());
    raise exception 'Staff received a different House product';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_receive_stock(f.house_a, f.branch_a, f.product, 0.0001, gen_random_uuid());
    raise exception 'Accepted a quantity below supported precision';
  exception when invalid_parameter_value then null;
  end;

  perform set_config('request.jwt.claim.sub', f.owner::text, true);
  perform public.operations_receive_stock(f.house_a, f.branch_b, f.product, 9, gen_random_uuid());
  page := public.operations_get_inventory(f.house_a);
  if not page->'balances' @> jsonb_build_array(
      jsonb_build_object('branch_id', f.branch_a, 'house_item_id', f.product, 'quantity', 2.125),
      jsonb_build_object('branch_id', f.branch_b, 'house_item_id', f.product, 'quantity', 9)
    ) or not page->'movements' @> jsonb_build_array(jsonb_build_object('request_id', f.request, 'quantity', 2.125))
    or (select count(*) from jsonb_array_elements(page->'movements') m where m->>'request_id' = f.request::text) <> 1 then
    raise exception 'Owner balance or movement is incorrect';
  end if;

  perform set_config('request.jwt.claim.sub', f.other_owner::text, true);
  page := public.operations_get_inventory(f.house_b);
  if page is distinct from '{"balances":[],"movements":[]}'::jsonb then
    raise exception 'Another House received private inventory';
  end if;
  begin
    perform public.operations_get_inventory(f.house_a);
    raise exception 'Another House owner accessed private inventory';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
rollback;
