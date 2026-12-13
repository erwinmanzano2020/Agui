-- Planning input and receipt matching regressions. All fixtures roll back.
begin;
do $test$
declare
  h uuid;
  owner uuid;
  hq uuid;
  p3 uuid;
  item uuid;
  second_item uuid;
  first_plan uuid:=gen_random_uuid();
  second_plan uuid:=gen_random_uuid();
  delivery uuid:=gen_random_uuid();
  foreign_delivery uuid:=gen_random_uuid();
  receipt uuid;
  other_receipt uuid;
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  snapshot jsonb;
  product jsonb;
  used jsonb;
begin
  select a.id,r.entity_id into strict h,owner from public.houses a
    join public.house_roles r on r.house_id=a.id and r.role='house_owner' where a.slug='vvs-local' limit 1;
  select id into strict hq from public.branches where house_id=h and name='HQ';
  select id into strict p3 from public.branches where house_id=h and name='P3-VVS';
  perform set_config('request.jwt.claim.sub',owner::text,true);
  update public.branches set name='Distribution Warehouse' where (house_id,id)=(h,hq);
  if public.operations_stock_planning(h,hq)->>'source'<>'dispatch' then raise exception 'Forecast source changed with the name'; end if;
  perform public.operations_set_planning_source(h,hq,'recorded');
  if public.operations_stock_planning(h,hq)->>'source'<>'recorded' then raise exception 'Saved source did not take effect'; end if;
  perform public.operations_set_planning_source(h,hq,'dispatch');

  item:=public.operations_add_product(h,gen_random_uuid(),'QA Planning Match Packs','pack',null);
  second_item:=public.operations_add_product(h,gen_random_uuid(),'QA Planning Match Boxes','box',null);
  perform public.operations_record_planning_usage_batch(h,p3,today-1,jsonb_build_array(
    jsonb_build_object('product',item,'quantity',4),jsonb_build_object('product',second_item,'quantity',0)));
  begin
    perform public.operations_record_planning_usage_batch(h,p3,today-1,jsonb_build_array(
      jsonb_build_object('product',item,'quantity',5),jsonb_build_object('product',gen_random_uuid(),'quantity',3)));
    raise exception 'Invalid product was accepted';
  exception when invalid_parameter_value then null;
  end;
  used:=public.operations_planning_usage_day(h,p3,today-1);
  if not used @> jsonb_build_array(jsonb_build_object('product',item,'quantity',4),jsonb_build_object('product',second_item,'quantity',0))
    or jsonb_array_length(used)<>2 or operations_internal.stock_on_hand(h,p3,item)<>0 then
    raise exception 'Bulk usage lost an explicit zero, wrote partially, or affected stock';
  end if;

  perform public.operations_confirm_planning_supply(h,p3,item,first_plan,'delivery',today+2,10,'QA Matching First',null);
  perform public.operations_confirm_planning_supply(h,p3,item,second_plan,'delivery',today+3,10,'QA Matching Second',null);
  perform public.operations_receive_delivery(h,p3,delivery,jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"4"}'::jsonb)));
  perform public.operations_receive_delivery(h,hq,foreign_delivery,jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"9"}'::jsonb)));
  select request_id into strict receipt from operations_internal.receipts where house_id=h and delivery_id=delivery;
  select request_id into strict other_receipt from operations_internal.receipts where house_id=h and delivery_id=foreign_delivery;
  if not public.operations_planning_receipt_products(h,p3,delivery) @> array[item]
    or cardinality(public.operations_planning_receipt_products(h,p3,foreign_delivery))<>0
    or not public.operations_planning_receipts(h,p3,first_plan,delivery) @> jsonb_build_array(jsonb_build_object('id',receipt,'free',4))
    or jsonb_array_length(public.operations_planning_receipts(h,p3,first_plan,foreign_delivery))<>0 then
    raise exception 'Receipt picker did not isolate branch and delivery';
  end if;
  begin
    perform public.operations_match_planning_receipt(h,p3,first_plan,other_receipt,3);
    raise exception 'Accepted other branch receipt';
  exception when check_violation then null;
  end;
  perform public.operations_match_planning_receipt(h,p3,first_plan,receipt,3);
  perform public.operations_match_planning_receipt(h,p3,first_plan,receipt,3);
  begin
    perform public.operations_match_planning_receipt(h,p3,second_plan,receipt,2);
    raise exception 'Allocated a receipt twice beyond its quantity';
  exception when check_violation then null;
  end;
  perform public.operations_match_planning_receipt(h,p3,second_plan,receipt,1);
  perform public.operations_reschedule_planning_supply(h,p3,first_plan,today+5);
  perform public.operations_reschedule_planning_supply(h,p3,first_plan,today+5);
  perform public.operations_close_planning_supply(h,p3,second_plan);
  snapshot:=public.operations_stock_planning(h,p3);
  select p into strict product from jsonb_array_elements(snapshot->'products') p where p->>'id'=item::text;
  if not product @> jsonb_build_object('available',4,'usageDays',1,'activeDays',1,'usageRecent',true,'supply',jsonb_build_array(
      jsonb_build_object('id',first_plan,'quantity',7,'day',today+5)))
    or jsonb_array_length(product->'supply')<>1 or not exists(
      select 1 from operations_internal.planning_supply_reschedules where house_id=h and supply_id=first_plan and previous_day=today+2 and next_day=today+5
    ) or operations_internal.stock_on_hand(h,hq,item)<>9 then
    raise exception 'Match, reschedule, or cancellation did not leave the expected stock and incoming quantities: %',product;
  end if;

  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_match_planning_receipt(h,p3,first_plan,receipt,3);
    raise exception 'Unrelated actor was allowed to match a receipt';
  exception when insufficient_privilege then null;
  end;
  if has_table_privilege('authenticated','operations_internal.planning_receipt_matches','SELECT')
    or has_function_privilege('anon','public.operations_match_planning_receipt(uuid,uuid,uuid,uuid,numeric)','EXECUTE') then
    raise exception 'Matching permissions too broad';
  end if;
end;
$test$;
select 'PASS: saved source across rename, atomic bulk usage, partial receipt allocation, replay, reschedule, cancellation and scope';
rollback;
