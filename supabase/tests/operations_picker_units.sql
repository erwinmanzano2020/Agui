-- Local integration regression. All test products and movements roll back.
begin;
create temp table unit_test as
select h.id house_id, b.id branch_id, gen_random_uuid() owner_id, gen_random_uuid() staff_id,
  gen_random_uuid() egg_item, gen_random_uuid() hansel_item,
  gen_random_uuid() egg_product, gen_random_uuid() hansel_product,
  gen_random_uuid() egg_request, gen_random_uuid() hansel_request
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='Main Branch';

insert into public.entities(id,display_name)
select owner_id,'Units QA Owner' from unit_test union all select staff_id,'Units QA Staff' from unit_test;
insert into public.house_roles(house_id,entity_id,role)
select house_id,owner_id,'house_owner' from unit_test union all select house_id,staff_id,'house_staff' from unit_test;
insert into public.employees(house_id,entity_id,branch_id,full_name,code,rate_per_day,status)
select house_id,staff_id,branch_id,'Units QA Staff','UNIT-'||left(staff_id::text,8),1,'active' from unit_test;

insert into public.items(id,house_id,name,uom,operations_only)
select egg_item,house_id,'Unit QA Egg','piece',true from unit_test
union all select hansel_item,house_id,'Unit QA Hansel','retail pack',true from unit_test;
insert into public.house_items(id,house_id,item_id)
select egg_product,house_id,egg_item from unit_test union all
select hansel_product,house_id,hansel_item from unit_test;

insert into operations_internal.picker_groups(house_id,house_item_id,category,section,sort_order)
select house_id,egg_product,'Eggs','Eggs',10 from unit_test;
insert into operations_internal.receiving_units(house_id,house_item_id,base_unit,code,label,factor,sort_order)
select t.house_id, case when u.base_unit='piece' then t.egg_product else t.hansel_product end,
  u.base_unit,u.code,u.label,u.factor,u.ordering
from unit_test t cross join (values
  ('piece','case','case',360,10), ('piece','tray','tray',30,20), ('piece','piece','piece',1,30),
  ('retail pack','case','case',500,10), ('retail pack','bag','bag',10,20), ('retail pack','pack','retail pack',1,30)
) u(base_unit,code,label,factor,ordering);

grant select on unit_test to authenticated;
do $$
begin
  if has_function_privilege('anon','public.operations_receive_units(uuid,uuid,uuid,jsonb,uuid)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.receiving_units','INSERT') then
    raise exception 'Unit access grants are wider than intended';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t unit_test%rowtype;
  receipt jsonb;
  inventory jsonb;
  configured_case text;
  egg_entries constant jsonb := '{"case":"2","tray":"1","piece":"4"}';
begin
  select * into strict t from unit_test;
  perform set_config('request.jwt.claim.sub',t.staff_id::text,true);
  if not public.operations_get_picker(t.house_id)->'products' @> jsonb_build_array(
    jsonb_build_object('id',t.egg_product,'category','Eggs','units','[{"code":"case","whole":true}]'::jsonb)
  ) then raise exception 'Missing picker metadata'; end if;

  receipt := public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,egg_entries,t.egg_request);
  if (receipt->>'quantity')::numeric <> 754 or receipt->>'entered_display' <> '2 case + 1 tray + 4 piece'
    or receipt is distinct from public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,egg_entries,t.egg_request) then
    raise exception 'Egg conversion or retry is incorrect';
  end if;

  receipt := public.operations_receive_units(t.house_id,t.branch_id,t.hansel_product,
    '{"case":"1","bag":"2","pack":"1"}',t.hansel_request);
  if (receipt->>'quantity')::numeric <> 521 or receipt->>'unit' <> 'retail pack' then
    raise exception 'Hansel conversion is incorrect';
  end if;

  begin
    perform public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,
      '{"piece":"754"}',t.egg_request);
    raise exception 'Replay accepted different packages for an equal total';
  exception when unique_violation then null;
  end;
  begin
    perform public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,'{"case":"0.5"}',gen_random_uuid());
    raise exception 'Accepted a fractional count of whole packages';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,'{"bag":"1"}',gen_random_uuid());
    raise exception 'Accepted a unit from another product';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,'{"base":"2.5"}',gen_random_uuid());
    raise exception 'Accepted the default unit in place of configured units';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_receive_units(t.house_id,gen_random_uuid(),t.egg_product,egg_entries,gen_random_uuid());
    raise exception 'Accepted a branch outside the staff assignment';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_get_picker(gen_random_uuid());
    raise exception 'Staff could inspect a different House';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_save_picker_settings(t.house_id,t.egg_product,'Frozen','Cases',9,'',true,'[]');
    raise exception 'Staff could configure a product';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  perform public.operations_save_picker_settings(t.house_id,t.egg_product,'Fresh','Egg cases',9,'Custom case',true,
    '[{"label":"Case","factor":"300","whole":true}]');

  if not public.operations_get_picker_settings(t.house_id) @> jsonb_build_array(
    jsonb_build_object('id',t.egg_product,'section','Egg cases','category','Fresh',
      'units','[{"label":"Case","factor":"300","whole":true}]'::jsonb)
  ) then raise exception 'Saved configuration did not round-trip'; end if;
  select u->>'code' into strict configured_case
  from jsonb_array_elements(public.operations_get_picker(t.house_id)->'products') product
  cross join lateral jsonb_array_elements(product->'units') u
  where product->>'id'=t.egg_product::text and u->>'label'='Case';

  begin
    perform public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,'{"case":"1"}',gen_random_uuid());
    raise exception 'A stale unit code was accepted after a conversion changed';
  exception when invalid_parameter_value then null;
  end;
  if (public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,
    jsonb_build_object(configured_case,'1'),gen_random_uuid())->>'quantity')::numeric <> 300 then
    raise exception 'New setup did not control the next receipt';
  end if;
  perform set_config('request.jwt.claim.sub',t.staff_id::text,true);
  if (public.operations_receive_units(t.house_id,t.branch_id,t.egg_product,egg_entries,t.egg_request)->>'quantity')::numeric <> 754 then
    raise exception 'A retry of the saved receipt was reinterpreted after setup changed';
  end if;

  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  inventory := public.operations_inventory_with_units(t.house_id);
  if not inventory->'balances' @> jsonb_build_array(
      jsonb_build_object('house_item_id',t.egg_product,'quantity',1054),
      jsonb_build_object('house_item_id',t.hansel_product,'quantity',521)
    ) or not inventory->'movements' @> jsonb_build_array(
      jsonb_build_object('request_id',t.egg_request,'entered_display','2 case + 1 tray + 4 piece'),
      jsonb_build_object('request_id',t.hansel_request,'entered_display','1 case + 2 bag + 1 retail pack')
    ) then raise exception 'Inventory lost the base totals or package history'; end if;
end;
$$;
reset role;
rollback;
