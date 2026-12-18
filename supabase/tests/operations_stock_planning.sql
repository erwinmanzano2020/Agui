-- Coverage and commitments for the local VVS HQ and P3-VVS branches. All fixtures roll back.
begin;
do $test$
declare
  h uuid;
  owner uuid;
  hq uuid;
  p3 uuid;
  foreign_branch uuid;
  item uuid;
  material uuid;
  destination uuid;
  release uuid;
  work uuid:=gen_random_uuid();
  delivery_id uuid:=gen_random_uuid();
  batch_plan uuid:=gen_random_uuid();
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  snapshot jsonb;
  helper jsonb;
begin
  select a.id,r.entity_id into strict h,owner from public.houses a
    join public.house_roles r on r.house_id=a.id and r.role='house_owner' where a.slug='vvs-local' limit 1;
  select id into strict hq from public.branches where house_id=h and name='HQ';
  select id into strict p3 from public.branches where house_id=h and name='P3-VVS';
  select b.id into strict foreign_branch from public.branches b join public.houses a on a.id=b.house_id
    where a.slug='agui-local-hr' limit 1;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  item:=public.operations_add_product(h,gen_random_uuid(),'QA Planning Packs','pack',null);
  material:=public.operations_add_product(h,gen_random_uuid(),'QA Planning Material','box',null);
  destination:=public.operations_add_hq_destination(h,'QA Planning Destination '||item);
  perform public.operations_receive_stock(h,hq,item,144,gen_random_uuid());
  perform public.operations_receive_stock(h,p3,item,90,gen_random_uuid());
  perform public.operations_receive_stock(h,hq,material,30,gen_random_uuid());
  for n in 1..7 loop
    release:=gen_random_uuid();
    perform public.operations_release_hq_stock(h,hq,destination,release,
      jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"12"}'::jsonb)));
    update operations_internal.hq_releases set released_at=((today-n)::timestamp+interval '12 hours') at time zone 'Asia/Manila'
      where house_id=h and id=release;
  end loop;
  update operations_internal.planning_branch_sources set dispatch_history_start=today-6
  where (house_id,branch_id)=(h,hq);
  snapshot:=public.operations_stock_planning(h,hq);
  if not snapshot @> jsonb_build_object('products',jsonb_build_array(
    jsonb_build_object('id',item,'available',60,'dailyUse',null,'usageDays',6,'activeDays',6))) then
    raise exception 'Expected no rate after six completed days, with older releases still in stock history';
  end if;
  update operations_internal.planning_branch_sources set dispatch_history_start=today-8
  where (house_id,branch_id)=(h,hq);
  if not public.operations_stock_planning(h,hq) @> jsonb_build_object('products',jsonb_build_array(
    jsonb_build_object('id',item,'available',60,'dailyUse',10.5,'usageDays',8,'activeDays',7))) then
    raise exception 'Expected the completed day without dispatches to count toward the rate';
  end if;
  update operations_internal.planning_branch_sources set dispatch_history_start=today-7
  where (house_id,branch_id)=(h,hq);
  snapshot:=public.operations_stock_planning(h,hq);
  if not snapshot @> jsonb_build_object('source','dispatch','products',jsonb_build_array(
    jsonb_build_object('id',item,'available',60,'dailyUse',12,'usageDays',7))) then
    raise exception 'HQ dispatch rate and ledger stock are wrong';
  end if;
  snapshot:=public.operations_stock_planning(h,p3);
  if not snapshot @> jsonb_build_object('source','recorded','products',jsonb_build_array(
    jsonb_build_object('id',item,'available',90,'dailyUse',null,'usageDays',0))) then
    raise exception 'P3 inbound incorrectly became demand';
  end if;
  for n in 1..7 loop
    perform public.operations_record_planning_usage(h,p3,item,today-n,30);
  end loop;
  perform public.operations_record_planning_usage(h,p3,item,today-1,30);
  perform public.operations_confirm_planning_supply(h,p3,item,delivery_id,'delivery',today+2,60,'Confirmed QA supplier',null);
  perform public.operations_confirm_planning_supply(h,p3,item,delivery_id,'delivery',today+2,60,'Confirmed QA supplier',null);
  snapshot:=public.operations_stock_planning(h,p3);
  select x into strict helper from jsonb_array_elements(snapshot->'products') x where x->>'id'=item::text;
  if not helper @> '{"available":90,"dailyUse":30,"usageDays":7}' or jsonb_array_length(helper->'supply')<>1
    or not helper->'supply' @> jsonb_build_array(jsonb_build_object('id',delivery_id,'kind','delivery','day',today+2,'quantity',60)) then
    raise exception 'Usage retry, confirmed delivery or P3 stock changed unexpectedly';
  end if;

  perform public.operations_change_processing_work(h,work,gen_random_uuid(),hq,null,'QA Confirmed Batch',0,'progress',
    jsonb_build_array(jsonb_build_object('product',material,'entries','{"base":"1"}'::jsonb)),'[]','[{"id":"self"}]','','');
  perform public.operations_confirm_planning_supply(h,hq,item,batch_plan,'batch',today+7,120,'',work);
  begin
    perform public.operations_confirm_planning_supply(h,p3,item,gen_random_uuid(),'batch',today+7,120,'',work);
    raise exception 'Confirmed a batch at the wrong branch';
  exception when check_violation then null;
  end;
  perform public.operations_change_processing_work(h,work,gen_random_uuid(),hq,null,'QA Confirmed Batch',1,'ready',
    '[]',jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"12"}'::jsonb)),'[{"id":"self"}]','','');
  snapshot:=public.operations_stock_planning(h,hq);
  if not snapshot @> jsonb_build_object('products',jsonb_build_array(jsonb_build_object('id',item,'available',72,'dailyUse',12,
    'supply',jsonb_build_array(jsonb_build_object('id',batch_plan,'kind','batch','day',today+7,'quantity',108))))) then
    raise exception 'Part of a batch was double-counted in available and expected stock';
  end if;
  perform public.operations_change_processing_work(h,work,gen_random_uuid(),hq,null,'QA Confirmed Batch',2,'complete',
    '[]','[]','[{"id":"self"}]','','');
  perform public.operations_close_planning_supply(h,p3,delivery_id);
  if not public.operations_stock_planning(h,hq) @> jsonb_build_object('products',jsonb_build_array(
    jsonb_build_object('id',item,'available',72,'supply','[]'::jsonb))) then
    raise exception 'Finished batch still appears as confirmed supply';
  end if;
  if not public.operations_stock_planning(h,p3) @> jsonb_build_object('products',jsonb_build_array(
    jsonb_build_object('id',item,'available',90,'supply','[]'::jsonb))) then
    raise exception 'Closed delivery affected stock or stayed in planning';
  end if;
  if public.operations_stock_planning(h,foreign_branch) is not null then raise exception 'Foreign branch was visible'; end if;
  begin
    perform public.operations_record_planning_usage(h,foreign_branch,item,today-1,30);
    raise exception 'Allowed foreign branch usage';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_stock_planning(h,hq);
    raise exception 'Unrelated actor read the plan';
  exception when insufficient_privilege then null;
  end;
  if has_table_privilege('authenticated','operations_internal.planning_confirmed_supply','SELECT')
    or has_function_privilege('anon','public.operations_stock_planning(uuid,uuid)','EXECUTE') then
    raise exception 'Planning grants too broad';
  end if;
end;
$test$;
select 'PASS: VVS HQ dispatch coverage, P3-VVS recorded usage, confirmed dates, partial and completed batches, retries, and tenant scope';
rollback;
