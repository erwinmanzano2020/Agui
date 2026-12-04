-- The complete delivery, invalid retry, and individual-receipt history are tested in one transaction.
begin;
create temp table delivery_test as
select h.id house_id,b.id branch_id,gen_random_uuid() owner_id,gen_random_uuid() staff_id,
  gen_random_uuid() egg_item,gen_random_uuid() hansel_item,gen_random_uuid() rice_item,
  gen_random_uuid() egg_product,gen_random_uuid() hansel_product,gen_random_uuid() rice_product,
  gen_random_uuid() bad_id,gen_random_uuid() delivery_id,gen_random_uuid() legacy_id
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='Main Branch';

insert into public.entities(id,display_name)
select owner_id,'Delivery QA Owner' from delivery_test union all select staff_id,'Delivery QA Staff' from delivery_test;
insert into public.house_roles(house_id,entity_id,role)
select house_id,owner_id,'house_owner' from delivery_test union all
select house_id,staff_id,'house_staff' from delivery_test;
insert into public.employees(house_id,entity_id,branch_id,full_name,code,rate_per_day,status)
select house_id,staff_id,branch_id,'Delivery QA Staff','DEL-'||left(staff_id::text,8),1,'active' from delivery_test;

insert into public.items(id,house_id,name,uom,operations_only)
select egg_item,house_id,'Delivery QA Egg','piece',true from delivery_test union all
select hansel_item,house_id,'Delivery QA Hansel','retail pack',true from delivery_test union all
select rice_item,house_id,'Delivery QA Rice','sack',true from delivery_test;
insert into public.house_items(id,house_id,item_id,sku)
select egg_product,house_id,egg_item,null from delivery_test union all
select hansel_product,house_id,hansel_item,null from delivery_test union all
select rice_product,house_id,rice_item,'QA-DEL-RICE' from delivery_test;
insert into operations_internal.picker_groups(house_id,house_item_id,category,section,caption)
select house_id,rice_product,'Rice','25 kg','25 kg sealed sack' from delivery_test;

insert into operations_internal.receiving_units(house_id,house_item_id,base_unit,code,label,factor,sort_order)
select t.house_id, case when u.base_unit='piece' then t.egg_product else t.hansel_product end,
  u.base_unit,u.code,u.label,u.factor,u.ordering
from delivery_test t cross join (values
  ('piece','case','case',360,10), ('piece','tray','tray',30,20),
  ('retail pack','bag','bag',10,10), ('retail pack','pack','retail pack',1,20)
) u(base_unit,code,label,factor,ordering);

grant select on delivery_test to authenticated;
do $$
begin
  if has_function_privilege('anon','public.operations_receive_delivery(uuid,uuid,uuid,jsonb)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.deliveries','INSERT') then
    raise exception 'Delivery access grants are wider than intended';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t delivery_test%rowtype;
  submitted jsonb;
  invalid jsonb;
  result jsonb;
  stock jsonb;
  delivery jsonb;
  invalid_product uuid;
  invalid_detail text;
begin
  select * into strict t from delivery_test;
  submitted := jsonb_build_array(
    jsonb_build_object('product',t.rice_product,'entries','{"base":"3"}'::jsonb),
    jsonb_build_object('product',t.egg_product,'entries','{"case":"2","tray":"1"}'::jsonb),
    jsonb_build_object('product',t.hansel_product,'entries','{"bag":"4","pack":"2"}'::jsonb)
  );
  -- The highest UUID is processed last, so a successful valid line precedes the error.
  invalid_product := greatest(t.rice_product,t.egg_product,t.hansel_product);
  select jsonb_agg(case when (line->>'product')::uuid=invalid_product
      then jsonb_set(line,'{entries}','{"unsupported":"1"}') else line end order by ordinal)
    into invalid from jsonb_array_elements(submitted) with ordinality items(line,ordinal);

  perform set_config('request.jwt.claim.sub',t.staff_id::text,true);
  begin
    perform public.operations_receive_delivery(t.house_id,t.branch_id,t.bad_id,invalid);
    raise exception 'An invalid line committed the delivery';
  exception when invalid_parameter_value then
    get stacked diagnostics invalid_detail = pg_exception_detail;
    if invalid_detail is distinct from invalid_product::text then raise exception 'Error did not identify the invalid line'; end if;
  end;

  begin
    perform public.operations_receive_delivery(t.house_id,gen_random_uuid(),gen_random_uuid(),submitted);
    raise exception 'Staff could receive at an unauthorized branch';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_receive_delivery(t.house_id,t.branch_id,gen_random_uuid(),
      submitted || jsonb_build_array(submitted->0));
    raise exception 'The delivery stored a duplicate product';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_inventory_deliveries(t.house_id);
    raise exception 'Staff could inspect owner history';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  stock := public.operations_inventory_deliveries(t.house_id);
  if (stock->'deliveries') @> jsonb_build_array(jsonb_build_object('id',t.bad_id))
    or exists (select 1 from jsonb_array_elements(stock->'balances') b
      where (b->>'house_item_id')::uuid in (t.rice_product,t.egg_product,t.hansel_product)) then
    raise exception 'Failed delivery left a header or stock movement';
  end if;

  perform set_config('request.jwt.claim.sub',t.staff_id::text,true);
  result := public.operations_receive_delivery(t.house_id,t.branch_id,t.delivery_id,submitted);
  if result is distinct from public.operations_receive_delivery(t.house_id,t.branch_id,t.delivery_id,submitted)
    or result <> jsonb_build_object('id',t.delivery_id,'product_count',3) then
    raise exception 'Identical retries did not return the same delivery';
  end if;
  begin
    perform public.operations_receive_delivery(t.house_id,t.branch_id,t.delivery_id,
      jsonb_set(submitted,'{0,entries,base}','"4"'));
    raise exception 'The delivery accepted a changed replay';
  exception when unique_violation then null;
  end;
  perform public.operations_receive_units(t.house_id,t.branch_id,t.rice_product,'{"base":"1"}',t.legacy_id);

  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  stock := public.operations_inventory_deliveries(t.house_id);
  select d into strict delivery from jsonb_array_elements(stock->'deliveries') d where d->>'id'=t.delivery_id::text;
  if delivery->>'branch_name' <> 'Main Branch' or jsonb_array_length(delivery->'lines') <> 3
    or delivery->'lines'->0->>'product_name' <> 'Delivery QA Rice'
    or delivery->'lines'->0->>'caption' <> '25 kg sealed sack · QA-DEL-RICE'
    or delivery->'lines'->1->>'entered_display' <> '2 case + 1 tray'
    or delivery->'lines'->2->>'entered_display' <> '4 bag + 2 retail pack' then
    raise exception 'Delivery history lost branch, order, variation, or mixed units';
  end if;
  if not stock->'balances' @> jsonb_build_array(
      jsonb_build_object('house_item_id',t.rice_product,'quantity',4),
      jsonb_build_object('house_item_id',t.egg_product,'quantity',750),
      jsonb_build_object('house_item_id',t.hansel_product,'quantity',42))
    or not stock->'deliveries' @> jsonb_build_array(jsonb_build_object('id',t.legacy_id,'legacy',true)) then
    raise exception 'Wrong converted totals or missing historical individual receipt';
  end if;
end;
$$;
reset role;
rollback;
