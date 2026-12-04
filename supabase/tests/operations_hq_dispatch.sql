-- Local HQ dispatch regression. All stock and destination fixtures roll back.
begin;
create temp table hq_test as
select h.id house_a,b.id branch_a,h.guild_id,h.house_type,
  gen_random_uuid() house_b,gen_random_uuid() branch_b,gen_random_uuid() owner_a,
  gen_random_uuid() owner_b,gen_random_uuid() staff_a,
  gen_random_uuid() employee_a,gen_random_uuid() employee_b,gen_random_uuid() handoff_request,
  gen_random_uuid() item,gen_random_uuid() product,gen_random_uuid() other_item,gen_random_uuid() other_product,
  gen_random_uuid() request,gen_random_uuid() rejected
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='Main Branch';

insert into public.entities(id,display_name)
select owner_a,'HQ QA Owner' from hq_test union all select owner_b,'HQ QA Other Owner' from hq_test
union all select staff_a,'HQ QA Staff' from hq_test;
insert into public.houses(id,guild_id,slug,name,house_type)
select house_b,guild_id,'hq-qa-'||house_b,'HQ QA House',house_type from hq_test;
insert into public.branches(id,house_id,name)
select branch_b,house_b,'HQ QA Branch' from hq_test;
insert into public.house_roles(house_id,entity_id,role)
select house_a,owner_a,'house_owner' from hq_test union all select house_b,owner_b,'house_owner' from hq_test
union all select house_a,staff_a,'house_staff' from hq_test;
insert into public.employees(id,house_id,entity_id,branch_id,full_name,code,rate_per_day,status)
select employee_a,house_a,staff_a,branch_a,'HQ QA Checker','QA-'||left(employee_a::text,8),1,'active' from hq_test
union all select employee_b,house_b,owner_b,branch_b,'HQ QA Foreign Checker','QA-'||left(employee_b::text,8),1,'active' from hq_test;
insert into public.items(id,house_id,name,uom,operations_only)
select item,house_a,'HQ QA Eggs','piece',true from hq_test
union all select other_item,house_a,'HQ QA Rice','sack',true from hq_test;
insert into public.house_items(id,house_id,item_id)
select product,house_a,item from hq_test union all select other_product,house_a,other_item from hq_test;
insert into operations_internal.receiving_units(house_id,house_item_id,code,label,base_unit,factor,sort_order)
select house_a,product,'tray','tray','piece',30,10 from hq_test;
grant select on hq_test to authenticated;

do $$
begin
  if has_function_privilege('anon','public.operations_release_hq_stock(uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.operations_release_hq_stock_with_handoff(uuid,uuid,uuid,uuid,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','operations_internal.hq_dispatch_people(uuid,uuid)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.hq_release_lines','INSERT')
    or has_table_privilege('authenticated','operations_internal.hq_destinations','SELECT') then
    raise exception 'HQ grants are wider than intended';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t hq_test%rowtype;
  destination uuid;
  foreign_destination uuid;
  payload jsonb;
  invalid_lines jsonb;
  invalid_product uuid;
  data jsonb;
  handoff jsonb;
begin
  select * into strict t from hq_test;
  perform set_config('request.jwt.claim.sub',t.owner_b::text,true);
  foreign_destination := public.operations_add_hq_destination(t.house_b,'Outside HQ');
  perform set_config('request.jwt.claim.sub',t.owner_a::text,true);
  destination := public.operations_add_hq_destination(t.house_a,'  Record-only QA Destination  ');
  perform public.operations_receive_units(t.house_a,t.branch_a,t.product,'{"tray":"2"}',gen_random_uuid());
  perform public.operations_receive_units(t.house_a,t.branch_a,t.other_product,'{"base":"10"}',gen_random_uuid());
  payload := jsonb_build_array(
    jsonb_build_object('product',t.product,'entries','{"tray":"1"}'::jsonb),
    jsonb_build_object('product',t.other_product,'entries','{"base":"3"}'::jsonb));

  begin
    perform public.operations_release_hq_stock(t.house_a,t.branch_a,foreign_destination,gen_random_uuid(),payload);
    raise exception 'Accepted another House destination';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_release_hq_stock(t.house_a,t.branch_b,destination,gen_random_uuid(),payload);
    raise exception 'Accepted another House branch';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.staff_a::text,true);
  begin
    perform public.operations_release_hq_stock(t.house_a,t.branch_a,destination,gen_random_uuid(),payload);
    raise exception 'Ordinary receiving staff could release stock';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.owner_a::text,true);

  invalid_product := greatest(t.product,t.other_product);
  select jsonb_agg(case when (line->>'product')::uuid=invalid_product then
      jsonb_set(line,'{entries}',case when invalid_product=t.product then '{"tray":"3"}'::jsonb else '{"base":"11"}'::jsonb end)
    else line end order by ord)
    into invalid_lines from jsonb_array_elements(payload) with ordinality rows(line,ord);
  begin
    perform public.operations_release_hq_stock(t.house_a,t.branch_a,destination,t.rejected,invalid_lines);
    raise exception 'Allowed stock to go below zero';
  exception when check_violation then null;
  end;
  data := public.operations_get_hq_dispatch(t.house_a);
  if data->'releases' @> jsonb_build_array(jsonb_build_object('id',t.rejected))
    or not (data->'balances') @> jsonb_build_array(
      jsonb_build_object('house_item_id',t.product,'quantity',60),
      jsonb_build_object('house_item_id',t.other_product,'quantity',10)) then
    raise exception 'Failed multi-product release changed balances or history';
  end if;

  if public.operations_release_hq_stock(t.house_a,t.branch_a,destination,t.request,payload) <> t.request
    or public.operations_release_hq_stock(t.house_a,t.branch_a,destination,t.request,payload) <> t.request then
    raise exception 'Retry returned a different dispatch';
  end if;
  begin
    perform public.operations_release_hq_stock(t.house_a,t.branch_a,destination,t.request,
      jsonb_set(payload,'{1,entries,base}','"4"'));
    raise exception 'Changed retry reused a released reference';
  exception when unique_violation then null;
  end;
  data := public.operations_get_hq_dispatch(t.house_a);
  if not (data->'releases') @> jsonb_build_array(
    jsonb_build_object('id',t.request,'branch','Main Branch','destination','Record-only QA Destination',
      'lines','[{"name":"HQ QA Eggs","display":"1 tray"},{"name":"HQ QA Rice","display":"3 sack"}]'::jsonb))
    or data->'destinations' @> jsonb_build_array(jsonb_build_object('id',foreign_destination))
    or not (public.operations_inventory_deliveries(t.house_a)->'balances') @> jsonb_build_array(
      jsonb_build_object('house_item_id',t.product,'quantity',30),
      jsonb_build_object('house_item_id',t.other_product,'quantity',7)) then
    raise exception 'Wrong HQ release history or net stock';
  end if;
  handoff := jsonb_build_object('prepared_by','self','checked_by',t.employee_a,
    'handoff_mode','pickup','handoff_to','QA Pickup');
  if not data->'people' @> jsonb_build_array(jsonb_build_object('id',t.employee_a,'name','HQ QA Checker'))
    or data->'people' @> jsonb_build_array(jsonb_build_object('id',t.employee_b)) then
    raise exception 'HQ roster did not respect House scope';
  end if;
  begin
    perform public.operations_release_hq_stock_with_handoff(t.house_a,t.branch_a,destination,t.handoff_request,payload,
      jsonb_set(handoff,'{checked_by}',to_jsonb(t.employee_b::text)));
    raise exception 'Accepted a checker from another House';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_release_hq_stock_with_handoff(t.house_a,t.branch_a,destination,t.handoff_request,payload,
      jsonb_set(handoff,'{handoff_to}','""'));
    raise exception 'Accepted a blank handoff';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub',t.staff_a::text,true);
  begin
    perform public.operations_release_hq_stock_with_handoff(t.house_a,t.branch_a,destination,t.handoff_request,payload,handoff);
    raise exception 'Receiving staff could dispatch with handoff';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.owner_a::text,true);
  if public.operations_release_hq_stock_with_handoff(t.house_a,t.branch_a,destination,t.handoff_request,payload,handoff) <> t.handoff_request
    or public.operations_release_hq_stock_with_handoff(t.house_a,t.branch_a,destination,t.handoff_request,payload,handoff) <> t.handoff_request then
    raise exception 'Handoff retry returned a different dispatch';
  end if;
  begin
    perform public.operations_release_hq_stock_with_handoff(t.house_a,t.branch_a,destination,t.handoff_request,payload,
      jsonb_set(handoff,'{handoff_to}','"Different recipient"'));
    raise exception 'Changed handoff reused a released reference';
  exception when unique_violation then null;
  end;
  data := public.operations_get_hq_dispatch(t.house_a);
  if not data->'releases' @> jsonb_build_array(jsonb_build_object('id',t.handoff_request,
      'handoff',jsonb_build_object('prepared_by','HQ QA Owner','checked_by','HQ QA Checker','mode','pickup','to','QA Pickup')))
    or not data->'balances' @> jsonb_build_array(jsonb_build_object('house_item_id',t.other_product,'quantity',4)) then
    raise exception 'Handoff or stock was recorded incorrectly';
  end if;
  perform set_config('request.jwt.claim.sub',t.owner_b::text,true);
  if public.operations_get_hq_dispatch(t.house_b)->'releases' @> jsonb_build_array(jsonb_build_object('id',t.request))
    or public.operations_get_hq_dispatch(t.house_b)->'releases' @> jsonb_build_array(jsonb_build_object('id',t.handoff_request)) then
    raise exception 'Another House could see the release';
  end if;
end;
$$;
reset role;
rollback;
