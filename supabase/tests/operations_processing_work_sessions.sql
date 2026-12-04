-- Exercise legacy stock routes and the new batch lifecycle together. All fixtures roll back.
begin;
create temp table work_test as
select h.id as house_id,b.id as branch_id,h.guild_id,h.house_type,
  gen_random_uuid() as owner_id,gen_random_uuid() as staff_id,
  gen_random_uuid() as other_house,gen_random_uuid() as other_owner
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='Main Branch';
insert into public.entities(id,display_name)
select owner_id,'Work QA Owner' from work_test
union all select staff_id,'Work QA Staff' from work_test
union all select other_owner,'Other Work Owner' from work_test;
insert into public.houses(id,guild_id,slug,name,house_type)
select other_house,guild_id,'processing-work-qa-'||other_house,'Other Work House',house_type from work_test;
insert into public.house_roles(house_id,entity_id,role)
select house_id,owner_id,'house_owner' from work_test
union all select house_id,staff_id,'house_staff' from work_test
union all select other_house,other_owner,'house_owner' from work_test;
grant select on work_test to authenticated;

do $$
begin
  if has_function_privilege('anon','public.operations_get_processing_work(uuid)','EXECUTE')
    or has_function_privilege('anon','public.operations_change_processing_work(uuid,uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,text,text)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.processing_work_events','SELECT') then
    raise exception 'Work grants are too broad';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t work_test%rowtype;
  raw uuid;
  finished uuid;
  extra uuid;
  template uuid;
  job uuid:=gen_random_uuid();
  custom_job uuid:=gen_random_uuid();
  cancelled_job uuid:=gen_random_uuid();
  request uuid:=gen_random_uuid();
  destination uuid;
  processors jsonb:='[{"id":"self"},{"name":"Temporary QA"}]';
  prep jsonb;
  first_output jsonb;
  last_output jsonb;
  data jsonb;
begin
  select * into strict t from work_test;
  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  raw:=public.operations_add_product(t.house_id,gen_random_uuid(),'Work QA Pork Heart','box',null);
  finished:=public.operations_add_product(t.house_id,gen_random_uuid(),'Work QA CaraBeef','pack',null);
  extra:=public.operations_add_product(t.house_id,gen_random_uuid(),'Work QA Second Output','pack',null);
  perform public.operations_receive_stock(t.house_id,t.branch_id,raw,35,gen_random_uuid());
  template:=public.operations_create_staged_processing_template(t.house_id,'Work QA CaraBeef',finished,array[raw],array['Prep','Grind','Pack']);
  destination:=public.operations_add_hq_destination(t.house_id,'Work QA destination');
  prep:=jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"29"}'::jsonb));
  first_output:=jsonb_build_array(jsonb_build_object('product',finished,'entries','{"base":"150"}'::jsonb));
  last_output:=jsonb_build_array(jsonb_build_object('product',finished,'entries','{"base":"125"}'::jsonb));
  perform set_config('request.jwt.claim.sub',t.staff_id::text,true);
  begin
    perform public.operations_change_processing_work(t.house_id,job,request,t.branch_id,template,'Work QA CaraBeef',0,
      'progress',prep,'[]',processors,'Prep','');
    raise exception 'Unassigned staff started production';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);

  if public.operations_change_processing_work(t.house_id,job,request,t.branch_id,template,'Work QA CaraBeef',0,
      'progress',prep,'[]',processors,'Prep','Day one')<>1
    or public.operations_change_processing_work(t.house_id,job,request,t.branch_id,template,'Work QA CaraBeef',0,
      'progress',prep,'[]',processors,'Prep','Day one')<>1 then
    raise exception 'Progress or request replay failed';
  end if;
  if not public.operations_get_processing_held_stock(t.house_id) @> jsonb_build_array(jsonb_build_object(
    'batch_id',job,'product_id',raw,'quantity',29,'unit','box'))
    or not public.operations_inventory_deliveries(t.house_id)->'balances' @> jsonb_build_array(
      jsonb_build_object('house_item_id',raw,'quantity',6)) then
    raise exception 'Stock set aside is missing or still available';
  end if;
  begin
    perform public.operations_release_hq_stock(t.house_id,t.branch_id,destination,gen_random_uuid(),
      jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"7"}'::jsonb)));
    raise exception 'Dispatch used stock held by an ongoing batch';
  exception when check_violation then null;
  end;
  begin
    perform public.operations_change_product_lifecycle(t.house_id,raw,'archive');
    raise exception 'Archived live processing material';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_change_processing_work(t.house_id,job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',0,
      'progress',prep,'[]',processors,'Prep','Stale form');
    raise exception 'Stale revision modified the batch';
  exception when serialization_failure then null;
  end;
  perform public.operations_change_processing_work(t.house_id,job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',1,
    'ready','[]',first_output,processors,'Pack','First run');
  data:=public.operations_get_processing_work(t.house_id);
  if not data->'work' @> jsonb_build_array(jsonb_build_object('id',job,'status','open','revision',2,
    'events','[{"stage":"Prep"},{"stage":"Pack","lines":[{"kind":"ready","quantity":150}]}]'::jsonb))
    or not public.operations_get_hq_dispatch(t.house_id)->'balances' @> jsonb_build_array(
      jsonb_build_object('house_item_id',finished,'quantity',150)) then
    raise exception 'Partial output or ongoing attribution is wrong';
  end if;
  begin
    perform public.operations_change_processing_work(t.house_id,job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',2,
      'cancel','[]','[]',processors,'','');
    raise exception 'Reversed stock after producing ready output';
  exception when invalid_parameter_value then null;
  end;
  perform public.operations_change_processing_work(t.house_id,job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',2,
    'complete','[]',last_output,processors,'Pack','Final run');
  if public.operations_get_processing_held_stock(t.house_id) @> jsonb_build_array(jsonb_build_object('batch_id',job))
    or not public.operations_inventory_deliveries(t.house_id)->'balances' @> jsonb_build_array(
      jsonb_build_object('house_item_id',finished,'quantity',275),jsonb_build_object('house_item_id',raw,'quantity',6)) then
    raise exception 'Finished work left held stock or posted incorrect balances';
  end if;

  perform public.operations_change_processing_work(t.house_id,cancelled_job,gen_random_uuid(),t.branch_id,null,'Cancel QA',0,
    'progress',jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"3"}'::jsonb)),'[]',processors,'Prep','');
  perform public.operations_change_processing_work(t.house_id,cancelled_job,gen_random_uuid(),t.branch_id,null,'Cancel QA',1,
    'return',jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"1"}'::jsonb)),'[]',processors,'Prep','');
  perform public.operations_change_processing_work(t.house_id,cancelled_job,gen_random_uuid(),t.branch_id,null,'Cancel QA',2,
    'cancel','[]','[]',processors,'','');
  if not public.operations_inventory_deliveries(t.house_id)->'balances' @> jsonb_build_array(
    jsonb_build_object('house_item_id',raw,'quantity',6)) then
    raise exception 'Return and cancellation did not restore exact held amounts';
  end if;
  begin
    perform public.operations_change_processing_work(t.house_id,custom_job,gen_random_uuid(),t.branch_id,null,'Custom QA',0,
      'complete',prep,first_output,processors,'','');
    raise exception 'Custom batch overspent raw stock';
  exception when check_violation then null;
  end;
  perform public.operations_change_processing_work(t.house_id,custom_job,gen_random_uuid(),t.branch_id,null,'Custom QA',0,
    'complete',jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"2"}'::jsonb)),
    jsonb_build_array(jsonb_build_object('product',finished,'entries','{"base":"4"}'::jsonb),
      jsonb_build_object('product',extra,'entries','{"base":"2"}'::jsonb)),processors,'','');
  if not public.operations_inventory_deliveries(t.house_id)->'balances' @> jsonb_build_array(
    jsonb_build_object('house_item_id',finished,'quantity',279),
    jsonb_build_object('house_item_id',extra,'quantity',2),jsonb_build_object('house_item_id',raw,'quantity',4))
    or public.operations_product_lifecycle(t.house_id) @> jsonb_build_array(
      jsonb_build_object('id',extra,'can_delete',true)) then
    raise exception 'Custom did not post all outputs together or delete is unsafe';
  end if;
  perform set_config('request.jwt.claim.sub',t.other_owner::text,true);
  if public.operations_get_processing_work(t.other_house)->'work' <> '[]'::jsonb then
    raise exception 'Other House saw the work batches';
  end if;
end;
$$;
reset role;
rollback;
