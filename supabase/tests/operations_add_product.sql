-- Local integration regression. All fixtures, grants, and catalog writes roll back.
begin;
create temp table product_test as
select h.id as house_a, gen_random_uuid() as house_b, gen_random_uuid() as owner_a,
  gen_random_uuid() as owner_b, gen_random_uuid() as staff, b.id as branch_a,
  gen_random_uuid() as branch_b, gen_random_uuid() as product,
  gen_random_uuid() as duplicate, gen_random_uuid() as other_product,
  'QA-' || gen_random_uuid() as sku
from public.houses h join public.branches b on h.id = b.house_id
where h.slug = 'agui-local-hr' and b.name = 'Main Branch';

insert into public.entities (id, display_name)
select owner_a, 'Product QA Owner' from product_test
union all select owner_b, 'Product QA Other Owner' from product_test
union all select staff, 'Product QA Staff' from product_test;

insert into public.houses (id, guild_id, slug, name, house_type)
select t.house_b, h.guild_id, 'product-test-' || t.house_b, 'Product QA House', h.house_type
from product_test t join public.houses h on h.id = t.house_a;

insert into public.branches (id, house_id, name)
select branch_b, house_b, 'Product QA Branch' from product_test;

insert into public.house_roles (house_id, entity_id, role)
select house_a, owner_a, 'house_owner' from product_test
union all select house_b, owner_b, 'house_manager' from product_test
union all select house_a, staff, 'house_staff' from product_test;

insert into public.employees (house_id, entity_id, branch_id, full_name, code, rate_per_day, status)
select house_a, staff, branch_a, 'Product QA Staff', 'PRD-' || left(staff::text, 8), 1, 'active'
from product_test;

-- Simulate older catalog installs with open legacy access to exercise the restrictive policies.
grant select on product_test to anon, authenticated;
grant select, insert on public.items, public.house_items to anon, authenticated;
create policy qa_legacy_items on public.items using (true) with check (true);
create policy qa_legacy_house_items on public.house_items using (true) with check (true);

do $$
begin
  if has_function_privilege('anon', 'public.operations_add_product(uuid,uuid,text,text,text)', 'EXECUTE')
    or has_schema_privilege('anon', 'operations_internal', 'USAGE') then
    raise exception 'Anonymous role can access product creation';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t product_test%rowtype;
  linked uuid;
  result jsonb;
begin
  select * into strict t from product_test;
  perform set_config('request.jwt.claim.sub', t.owner_a::text, true);
  linked := public.operations_add_product(t.house_a, t.product, '  Product QA  ', ' pack ', t.sku);
  if linked is null or linked is distinct from
    public.operations_add_product(t.house_a, t.product, 'Product QA', 'pack', t.sku) then
    raise exception 'Product save did not replay the same catalog entry';
  end if;
  begin
    perform public.operations_add_product(t.house_a, t.product, 'Changed QA Product', 'pack', t.sku);
    raise exception 'Replayed request with different details';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_add_product(t.house_a, t.duplicate, 'Duplicate SKU QA', 'pack', lower(t.sku));
    raise exception 'Accepted a duplicate SKU within the House';
  exception when unique_violation then null;
  end;

  perform set_config('request.jwt.claim.sub', t.staff::text, true);
  result := public.operations_get_receiving(t.house_a);
  if not result->'products' @> jsonb_build_array(
    jsonb_build_object('id', linked, 'name', 'Product QA', 'unit', 'pack', 'sku', t.sku)
  ) then
    raise exception 'New product is missing from the staff picker';
  end if;
  begin
    perform public.operations_add_product(t.house_a, gen_random_uuid(), 'Unauthorized', 'pack', null);
    raise exception 'Staff could add a product';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', t.owner_b::text, true);
  if (public.operations_get_receiving(t.house_b)->'products') @>
      jsonb_build_array(jsonb_build_object('id', linked)) then
    raise exception 'Another House can see the new product';
  end if;
  if exists (select 1 from public.items where id = t.product)
    or exists (select 1 from public.house_items where id = linked) then
    raise exception 'Raw catalog access exposed an Operations product';
  end if;
  begin
    insert into public.house_items (house_id, item_id) values (t.house_b, t.product);
    raise exception 'Direct catalog adoption exposed another House product';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_add_product(t.house_a, gen_random_uuid(), 'Wrong House', 'pack', null);
    raise exception 'Another House manager can add products here';
  exception when insufficient_privilege then null;
  end;
  perform public.operations_add_product(t.house_b, t.other_product, 'Other House Product', 'pack', t.sku);
end;
$$;
reset role;

set local role anon;
do $$
begin
  if exists (select 1 from public.items i join product_test t on i.id = t.product)
    or exists (select 1 from public.house_items hi join product_test t on hi.item_id = t.product) then
    raise exception 'Anonymous catalog access exposed an Operations product';
  end if;
end;
$$;
reset role;

do $$
begin
  if exists (select 1 from public.items i join product_test t on i.id = t.duplicate)
    or exists (select 1 from operations_internal.receipts r join public.house_items hi on hi.id = r.house_item_id
      join product_test t on hi.item_id = t.product) then
    raise exception 'Failed add left an orphan product or a successful add created stock';
  end if;
end;
$$;
rollback;
