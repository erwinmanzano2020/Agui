-- Local legacy catalog and stock fixture. Every change rolls back.
begin;
create temp table edit_test as
select h.id house_id,b.id branch_id,h.guild_id,h.house_type,
  gen_random_uuid() manager,gen_random_uuid() staff,gen_random_uuid() other_house,gen_random_uuid() other_manager
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='Main Branch';
insert into public.entities(id,display_name)
select manager,'Edit QA Manager' from edit_test
union all select staff,'Edit QA Staff' from edit_test
union all select other_manager,'Edit QA Other Manager' from edit_test;
insert into public.houses(id,guild_id,slug,name,house_type)
select other_house,guild_id,'edit-qa-'||other_house,'Edit QA House',house_type from edit_test;
insert into public.house_roles(house_id,entity_id,role)
select house_id,manager,'house_owner' from edit_test
union all select house_id,staff,'house_staff' from edit_test
union all select other_house,other_manager,'house_owner' from edit_test;
grant select on edit_test to authenticated;

create temp table edit_shared as select gen_random_uuid() item_id, gen_random_uuid() local_id, gen_random_uuid() foreign_id;
insert into public.items(id,name,brand,uom)
select item_id,'QA Shared Product','Original Brand','piece' from edit_shared;
insert into public.house_items(id,house_id,item_id,sku)
select s.local_id,t.house_id,s.item_id,'QA-EDIT-SHARED' from edit_shared s cross join edit_test t
union all
select s.foreign_id,t.other_house,s.item_id,'QA-EDIT-FOREIGN' from edit_shared s cross join edit_test t;
grant select on edit_shared to authenticated;

do $$
begin
  if has_function_privilege('anon','public.operations_edit_catalog_variant(uuid,uuid,text,jsonb,boolean,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','operations_internal.write_catalog_variant(uuid,uuid,jsonb,boolean,jsonb,uuid,text)','EXECUTE') then
    raise exception 'Edit grants are too broad';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t edit_test%rowtype;
  product uuid;
  version text;
  info jsonb := '{"name":"QA Egg Medium","unit":"piece","category":"QA Dairy","group":"QA Egg Edit","card_by":"form","form":"Medium","sku":"QA-EDIT-M"}';
  units jsonb := '[{"label":"Tray","factor":"30","whole":true},{"label":"Case","factor":"360","whole":true}]';
  group_id uuid;
  other_group uuid;
  receipt jsonb;
  entries jsonb;
  inventory jsonb;
  shared edit_shared%rowtype;
  shared_version text;
begin
  select * into strict t from edit_test;
  select * into strict shared from edit_shared;
  perform set_config('request.jwt.claim.sub',t.other_manager::text,true);
  perform public.operations_create_catalog_variant(t.other_house,gen_random_uuid(),info,true,units);
  select (g->>'id')::uuid into strict other_group from jsonb_array_elements(public.operations_get_catalog_groups(t.other_house)) g;

  perform set_config('request.jwt.claim.sub',t.manager::text,true);
  product := public.operations_add_product(t.house_id,gen_random_uuid(),'QA Old Egg','piece','QA-EDIT-OLD');
  perform public.operations_save_picker_settings(t.house_id,product,'Old Dairy','Old Eggs',10,'',true,
    '[{"label":"Case","factor":"300","whole":true}]');
  select jsonb_build_object(u->>'code','1') into strict entries
  from jsonb_array_elements(public.operations_get_picker(t.house_id)->'products') p
  cross join jsonb_array_elements(p->'units') u where p->>'id'=product::text and u->>'label'='Case';
  perform public.operations_receive_units(t.house_id,t.branch_id,product,entries,gen_random_uuid());

  select p->>'edit_version' into strict version
  from jsonb_array_elements(public.operations_get_picker_settings(t.house_id)) p where p->>'id'=product::text;
  begin
    perform public.operations_edit_catalog_variant(t.house_id,product,version,info || jsonb_build_object('group_id',other_group),true,units);
    raise exception 'Other House group was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_edit_catalog_variant(t.house_id,product,version,info || '{"unit":"tray"}',true,units);
    raise exception 'The existing stock unit changed';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_edit_catalog_variant(t.house_id,product,version,info,true,
      '[{"label":"Case","factor":"0","whole":true}]');
    raise exception 'Invalid conversion was accepted';
  exception when invalid_parameter_value then null;
  end;
  if public.operations_get_catalog_groups(t.house_id) @> '[{"name":"QA Egg Edit"}]' then
    raise exception 'Invalid edit left a partial group';
  end if;

  if public.operations_edit_catalog_variant(t.house_id,product,version,info,true,units) <> product then
    raise exception 'Edit replaced the original product';
  end if;
  begin
    perform public.operations_edit_catalog_variant(t.house_id,product,version,info,true,units);
    raise exception 'Stale edit accepted';
  exception when invalid_parameter_value then
    if sqlerrm not like 'This product changed.%' then raise; end if;
  end;

  select (g->>'id')::uuid into strict group_id
  from jsonb_array_elements(public.operations_get_catalog_groups(t.house_id)) g where g->>'name'='QA Egg Edit';
  if not public.operations_get_hq_dispatch(t.house_id)->'products' @> jsonb_build_array(
      jsonb_build_object('id',product,'group_id',group_id,'form','Medium','name','QA Egg Medium')) then
    raise exception 'Send did not use the edited variant';
  end if;
  begin
    perform public.operations_receive_units(t.house_id,t.branch_id,product,entries,gen_random_uuid());
    raise exception 'Old case code was accepted after its conversion changed';
  exception when invalid_parameter_value then null;
  end;
  select jsonb_build_object(u->>'code','1') into strict entries
  from jsonb_array_elements(public.operations_get_picker(t.house_id)->'products') p
  cross join jsonb_array_elements(p->'units') u where p->>'id'=product::text and u->>'label'='Case';
  receipt := public.operations_receive_units(t.house_id,t.branch_id,product,entries,gen_random_uuid());
  inventory := public.operations_inventory_deliveries(t.house_id);
  if (receipt->>'quantity')::numeric <> 360
    or not inventory->'balances' @> jsonb_build_array(jsonb_build_object('house_item_id',product,'quantity',660))
    or not inventory->'deliveries' @> '[{"lines":[{"product_name":"QA Old Egg","quantity":300,"unit":"piece"}]}]' then
    raise exception 'Edit changed a historical receipt or failed to use the new conversion';
  end if;

  select p->>'edit_version' into strict shared_version
  from jsonb_array_elements(public.operations_get_picker_settings(t.house_id)) p where p->>'id'=shared.local_id::text;
  begin
    perform public.operations_edit_catalog_variant(t.house_id,shared.local_id,shared_version,info,true,units);
    raise exception 'Shared product was renamed';
  exception when invalid_parameter_value then
    if sqlerrm <> 'The shared catalog name is fixed.' then raise; end if;
  end;
  perform public.operations_edit_catalog_variant(t.house_id,shared.local_id,shared_version,info || jsonb_build_object(
    'name','QA Shared Product','group_id',group_id,'form','Large','sku','QA-EDIT-LOCAL','brand','Local Brand'
  ),true,units);

  perform set_config('request.jwt.claim.sub',t.staff::text,true);
  begin
    perform public.operations_edit_catalog_variant(t.house_id,product,version,info,true,units);
    raise exception 'Receiving staff can edit products';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.other_manager::text,true);
  if not public.operations_get_picker_settings(t.other_house) @> jsonb_build_array(jsonb_build_object(
    'id',shared.foreign_id,'name','QA Shared Product','sku','QA-EDIT-FOREIGN','brand','Original Brand','group_id',null
  )) then
    raise exception 'Local edit modified another House shared product settings';
  end if;
  begin
    perform public.operations_edit_catalog_variant(t.other_house,product,version,info,true,units);
    raise exception 'Manager edited another House product';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
reset role;
rollback;
