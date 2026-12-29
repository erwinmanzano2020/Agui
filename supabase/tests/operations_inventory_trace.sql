-- Exercise legacy stock routes and the new batch lifecycle together. All fixtures roll back.
begin;
create temp table work_test as
select h.id as house_id,b.id as branch_id,h.guild_id,h.house_type,
  gen_random_uuid() as owner_id,gen_random_uuid() as staff_id,
  gen_random_uuid() as other_house,gen_random_uuid() as other_owner
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='HQ';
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
  if has_function_privilege('anon','public.operations_inventory_trace(uuid,uuid)','EXECUTE')
    or has_function_privilege('anon','public.operations_correct_output(uuid,uuid,uuid,uuid,uuid,numeric,numeric,numeric,text)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.output_corrections','INSERT')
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
  correction uuid:=gen_random_uuid();
  historical uuid:=gen_random_uuid();
  manual_count uuid:=gen_random_uuid();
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
  first_output:=jsonb_build_array(jsonb_build_object('product',finished,'entries','{"base":"120"}'::jsonb));
  last_output:=jsonb_build_array(jsonb_build_object('product',finished,'entries','{"base":"346"}'::jsonb));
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
  -- A different batch of the very same recipe must still be possible.
  perform public.operations_change_processing_work(t.house_id,custom_job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',0,
    'progress',jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"2"}'::jsonb)),'[]',processors,'Prep','');
  data:=public.operations_inventory_trace(t.house_id,t.branch_id);
  if not data->'jobs' @> jsonb_build_array(jsonb_build_object('id',job,'status','open'),jsonb_build_object('id',custom_job,'status','open'))
    then raise exception 'Parallel jobs missing'; end if;
  perform public.operations_change_processing_work(t.house_id,custom_job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',1,
    'cancel','[]','[]',processors,'','');
  perform public.operations_change_processing_work(t.house_id,job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',1,
    'ready','[]',first_output,processors,'Pack','First run');
  perform public.operations_change_processing_work(t.house_id,job,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',2,
    'complete','[]',last_output,processors,'Pack','Final run');
  begin
    perform public.operations_inventory_trace(t.house_id,gen_random_uuid());
    raise exception 'Foreign branch visible';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',t.other_owner::text,true);
  begin
    perform public.operations_inventory_trace(t.house_id,t.branch_id);
    raise exception 'Foreign house visible';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',t.staff_id::text,true);
  begin
    perform public.operations_correct_output(t.house_id,t.branch_id,job,finished,correction,466,466,346,'Reconciled tally');
    raise exception 'Staff approved a correction';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  begin
    perform public.operations_correct_output(t.house_id,t.branch_id,job,finished,correction,466,465,346,'Reconciled tally');
    raise exception 'Wrong stock accepted';
  exception when sqlstate 'OPC01' then null; end;
  perform public.operations_correct_output(t.house_id,t.branch_id,job,finished,correction,466,466,346,'Reconciled tally');
  perform public.operations_correct_output(t.house_id,t.branch_id,job,finished,correction,466,466,346,'Reconciled tally');
  begin
    perform public.operations_correct_output(t.house_id,t.branch_id,job,finished,gen_random_uuid(),466,346,346,'Repeated');
    raise exception 'Stale tally accepted';
  exception when sqlstate 'OPC01' then null; end;
  data:=public.operations_inventory_trace(t.house_id,t.branch_id);
  if not data->'lines' @> jsonb_build_array(jsonb_build_object('work',job,'kind','correction','qty',-120))
    or (select sum(x.qty) from jsonb_to_recordset(data->'lines') x(product uuid,qty numeric) where x.product=finished)<>346
    or not public.operations_inventory_deliveries(t.house_id)->'balances' @> jsonb_build_array(
        jsonb_build_object('house_item_id',finished,'quantity',346),jsonb_build_object('house_item_id',raw,'quantity',6))
    then raise exception 'Trace or balance disagrees'; end if;

  -- Closing with nothing extra leaves the already released output intact.
  perform public.operations_change_processing_work(t.house_id,historical,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',0,
    'progress',jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"2"}'::jsonb)),'[]',processors,'Prep','');
  perform public.operations_change_processing_work(t.house_id,historical,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',1,
    'ready','[]',first_output,processors,'Pack','Already made');
  perform public.operations_change_processing_work(t.house_id,historical,gen_random_uuid(),t.branch_id,template,'Work QA CaraBeef',2,
    'complete','[]','[]',processors,'Pack','');
  -- A prior approved count linked by printed reference is already part of the net.
  perform public.operations_submit_physical_count(t.house_id,t.branch_id,manual_count,jsonb_build_array(
    jsonb_build_object('product',finished,'unit','pack','expected',466,'counted',346)));
  perform public.operations_review_physical_count(t.house_id,manual_count,true,
    'Processing batch '||upper(left(historical::text,8))||' (earlier). Correct duplicate output.');
  data:=public.operations_inventory_trace(t.house_id,t.branch_id);
  if not data->'lines' @> jsonb_build_array(jsonb_build_object('work',historical,'kind','linked','qty',-120))
    then raise exception 'Previous adjustment missing from batch'; end if;
  begin
    perform public.operations_correct_output(t.house_id,t.branch_id,historical,finished,gen_random_uuid(),120,346,0,'Already adjusted');
    raise exception 'Reapplied an earlier correction';
  exception when sqlstate 'OPC01' then null; end;
  begin
    perform public.operations_correct_output(t.house_id,t.branch_id,job,finished,gen_random_uuid(),346,346,320,'   ');
    raise exception 'Missing reason accepted';
  exception when invalid_parameter_value then null; end;
  perform public.operations_release_hq_stock(t.house_id,t.branch_id,destination,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',finished,'entries','{"base":"10"}'::jsonb)));
  begin
    perform public.operations_correct_output(t.house_id,t.branch_id,job,finished,gen_random_uuid(),346,336,0,'Too late');
    raise exception 'Negative stock accepted';
  exception when check_violation then null; end;
end;
$$;
rollback;
