-- Local regression. Fixture groups, products and stock all roll back.
begin;
create temp table catalog_test as
select h.id house_id,b.id branch_id,h.guild_id,h.house_type,
  gen_random_uuid() manager,gen_random_uuid() staff,gen_random_uuid() other_house,gen_random_uuid() other_manager
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr'
order by (b.name='Main Branch') desc, b.id
limit 1;

insert into public.entities(id,display_name)
select manager,'Catalog QA Manager' from catalog_test
union all select staff,'Catalog QA Staff' from catalog_test
union all select other_manager,'Catalog QA Other Manager' from catalog_test;
insert into public.houses(id,guild_id,slug,name,house_type)
select other_house,guild_id,'catalog-qa-'||other_house,'Catalog QA House',house_type from catalog_test;
insert into public.house_roles(house_id,entity_id,role)
select house_id,manager,'house_owner' from catalog_test
union all select house_id,staff,'house_staff' from catalog_test
union all select other_house,other_manager,'house_owner' from catalog_test;
grant select on catalog_test to authenticated;

do $$
begin
  if has_function_privilege('anon','public.operations_create_catalog_variant(uuid,uuid,jsonb,boolean,jsonb)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.catalog_groups','SELECT')
    or has_table_privilege('authenticated','operations_internal.catalog_variants','INSERT') then
    raise exception 'Structured catalog grants are too broad';
  end if;
end;
$$;

do $$
declare
  t catalog_test%rowtype;
  request_id uuid := gen_random_uuid();
  product_id uuid;
begin
  select * into strict t from catalog_test;
  perform set_config('request.jwt.claim.sub',t.manager::text,true);
  product_id := public.operations_add_product(t.house_id,request_id,'QA Legacy SKU','box','QA-BULK-LEGACY');
  perform public.operations_receive_stock(t.house_id,t.branch_id,product_id,1,gen_random_uuid());
  update public.items set uom='pack' where id=request_id;
end;
$$;

set local role authenticated;
do $$
declare
  t catalog_test%rowtype;
  request_id uuid := gen_random_uuid();
  variant_id uuid;
  group_id uuid;
  foreign_group uuid;
  info jsonb := '{"name":"QA Egg Medium","unit":"piece","category":"QA Dairy","group":"QA Eggs","card_by":"form","form":"Medium"}';
  units jsonb := '[{"label":"Tray","factor":"30","whole":true},{"label":"Case","factor":"360","whole":true}]';
  data jsonb;
  entries jsonb;
  receipt jsonb;
  bulk jsonb := '[{"product":{"sku":"QA-BULK-A","name":"QA Bulk A","unit":"box","department":"","category":"QA Bulk","group":"QA Bulk Items","card_by":"brand","brand":"First","whole":"yes"}},{"product":{"sku":"QA-BULK-B","name":"QA Bulk B","unit":"box","department":"","category":"QA Bulk","group":"QA Bulk Items","card_by":"brand","brand":"Second","whole":"yes"}}]';
begin
  select * into strict t from catalog_test;
  perform set_config('request.jwt.claim.sub',t.other_manager::text,true);
  perform public.operations_create_catalog_variant(t.other_house,gen_random_uuid(),info,true,units);
  select (g->>'id')::uuid into strict foreign_group
    from jsonb_array_elements(public.operations_get_catalog_groups(t.other_house)) g where g->>'name'='QA Eggs';

  perform set_config('request.jwt.claim.sub',t.manager::text,true);
  if not public.operations_product_lifecycle(t.house_id) @> '[{"sku":"QA-BULK-LEGACY","base_unit":"box"}]'
    or public.operations_bulk_add_products(t.house_id,
      '[{"product":{"sku":"QA-BULK-LEGACY","unit":"box","whole":"yes"}}]') <> 0 then
    raise exception 'Existing SKU did not use its receipt unit for upload';
  end if;
  if public.operations_bulk_add_products(t.house_id, bulk) <> 2 then
    raise exception 'Bulk save did not add both variants';
  end if;
  if public.operations_bulk_add_products(t.house_id, bulk) <> 0 then
    raise exception 'Repeating the upload added duplicates';
  end if;
  begin
    perform public.operations_bulk_add_products(t.house_id, jsonb_build_array(
      jsonb_set(jsonb_set(bulk->0, '{product,sku}', '"QA-BULK-ROLLBACK"'), '{product,brand}', '"Third"'),
      jsonb_set(bulk->1, '{product,unit}', '"kg"')
    ));
    raise exception 'Existing SKU accepted a different unit';
  exception when invalid_parameter_value then null;
  end;
  if public.operations_product_lifecycle(t.house_id) @> '[{"sku":"QA-BULK-ROLLBACK"}]' then
    raise exception 'A failed upload left a product behind';
  end if;
  begin
    perform public.operations_bulk_add_products(t.other_house, bulk);
    raise exception 'Cross-House bulk write accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.staff::text,true);
  begin
    perform public.operations_bulk_add_products(t.house_id, bulk);
    raise exception 'Staff bulk write accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.manager::text,true);
  begin
    perform public.operations_create_catalog_variant(t.house_id,gen_random_uuid(),
      info || jsonb_build_object('group_id',foreign_group),true,units);
    raise exception 'Linked a variant to a group from another House';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_create_catalog_variant(t.house_id,gen_random_uuid(),
      jsonb_set(info,'{group}','"QA Rolled Back"'),true,'[{"label":"Case","factor":"0","whole":true}]');
    raise exception 'Invalid units accepted';
  exception when invalid_parameter_value then null;
  end;
  if public.operations_get_catalog_groups(t.house_id) @> '[{"name":"QA Rolled Back"}]' then
    raise exception 'Invalid units left a partial group';
  end if;

  variant_id := public.operations_create_catalog_variant(t.house_id,request_id,info,true,units);
  perform public.operations_create_catalog_variant(t.house_id,gen_random_uuid(),
    info || '{"name":"QA Egg Large","category":"qa dairy","group":"QA Eggs Large","form":"Large"}',true,units);
  if not public.operations_get_catalog_groups(t.house_id) @> '[{"name":"QA Eggs Large","category":"QA Dairy"}]' then
    raise exception 'Category typing variations created inconsistent picker categories';
  end if;
  select (g->>'id')::uuid into strict group_id
    from jsonb_array_elements(public.operations_get_catalog_groups(t.house_id)) g where g->>'name'='QA Eggs';
  if public.operations_create_catalog_variant(t.house_id,request_id,info,true,units) <> variant_id then
    raise exception 'Variant retry changed the product';
  end if;
  begin
    perform public.operations_create_catalog_variant(t.house_id,request_id,jsonb_set(info,'{form}','"Large"'),true,units);
    raise exception 'Changed content accepted for an existing request';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_create_catalog_variant(t.house_id,gen_random_uuid(),
      info || jsonb_build_object('group_id',group_id,'name','Renamed duplicate'),true,units);
    raise exception 'Duplicate variant accepted';
  exception when unique_violation then null;
  end;

  perform public.operations_update_catalog_group(t.house_id,group_id,'brand');
  data := public.operations_get_picker(t.house_id);
  if not data->'products' @> jsonb_build_array(jsonb_build_object('id',variant_id,
    'group_id',group_id,'section','QA Eggs','form','Medium','card_by','brand')) then
    raise exception 'Picker did not reflect the changed shared setting';
  end if;
  select jsonb_object_agg(u->>'code',case u->>'label' when 'Case' then '1' when 'Tray' then '2' else '3' end)
  into entries from jsonb_array_elements(data->'products') p cross join jsonb_array_elements(p->'units') u
  where p->>'id'=variant_id::text;
  receipt := public.operations_receive_units(t.house_id,t.branch_id,variant_id,entries,gen_random_uuid());
  if (receipt->>'quantity')::numeric <> 423 then raise exception 'Mixed units did not convert to 423 pieces'; end if;
  data := public.operations_get_hq_dispatch(t.house_id);
  if not (data->'products') @> jsonb_build_array(jsonb_build_object('id',variant_id,'group_id',group_id,'card_by','brand'))
    or not (data->'balances') @> jsonb_build_array(jsonb_build_object('house_item_id',variant_id,'quantity',423)) then
    raise exception 'Send did not receive the same group setting and converted stock';
  end if;

  begin
    perform public.operations_get_catalog_groups(t.other_house);
    raise exception 'Read another House catalog groups';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_update_catalog_group(t.other_house,group_id,'pack');
    raise exception 'Updated another House catalog groups';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.staff::text,true);
  begin
    perform public.operations_create_catalog_variant(t.house_id,gen_random_uuid(),info,true,units);
    raise exception 'Receiving staff can create official products';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
rollback;
