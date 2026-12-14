-- Inventory Planning, template variant links, and the scheduled-to-active handoff. Rollback fixtures.
begin;
do $test$
declare
  h uuid;
  actor uuid;
  hq uuid;
  p3 uuid;
  raw uuid;
  initial_output uuid;
  linked_output uuid;
  template uuid;
  scheduled uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid();
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  stock jsonb;
  data jsonb;
  paired_session text;
  brand_template uuid;
  rule_template uuid;
  rule_schedule uuid:=gen_random_uuid();
  confirmation uuid:=gen_random_uuid();
  brand_batch uuid:=gen_random_uuid();
  display_group uuid:=gen_random_uuid();
begin
  select a.id,r.entity_id into strict h,actor from public.houses a join public.house_roles r on r.house_id=a.id and r.role='house_owner'
    where a.slug='vvs-local' limit 1;
  select id into strict hq from public.branches where house_id=h and name='HQ';
  select id into strict p3 from public.branches where house_id=h and name='P3-VVS';
  perform set_config('request.jwt.claim.sub',actor::text,true);

  raw:=public.operations_add_product(h,gen_random_uuid(),'QA Template Raw','box',null);
  initial_output:=public.operations_add_product(h,gen_random_uuid(),'QA Template Output','box',null);
  linked_output:=public.operations_add_product(h,gen_random_uuid(),'QA Linked Output','box',null);
  template:=public.operations_create_processing_template_rules(h,'QA Template Planning',initial_output,array[raw],array['Prep'],null,false,false,5,2);
  perform operations_internal.save_product_template_links(h,linked_output,jsonb_build_object(template::text,'output'));
  data:=public.operations_get_processing_work(h);
  if not (data->'templates') @> jsonb_build_array(jsonb_build_object('id',template,'minOutput',5,'durationDays',2,
    'materials',to_jsonb(array[raw]),'outputs',to_jsonb(array[initial_output,linked_output]))) then
    raise exception 'Processing payload lost template links or defaults';
  end if;

  perform public.operations_receive_delivery(h,hq,gen_random_uuid(),jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"10"}'::jsonb)));
  perform public.operations_receive_delivery(h,hq,gen_random_uuid(),jsonb_build_array(jsonb_build_object('product',linked_output,'entries','{"base":"4"}'::jsonb)));
  perform public.operations_set_planning_source(h,hq,'recorded');
  insert into operations_internal.planning_daily_usage(house_id,branch_id,product_id,business_date,unit,quantity,recorded_by)
    select h,hq,linked_output,today-d,'box',4,actor from generate_series(1,10) d;
  perform public.operations_schedule_processing(h,scheduled,hq,template,linked_output,today,today+2,6);
  perform public.operations_schedule_processing(h,other,p3,template,linked_output,today,today+3,9);
  stock:=public.operations_stock_planning(h,hq);
  if not (stock->'products') @> jsonb_build_array(jsonb_build_object('id',linked_output,'supply',
    jsonb_build_array(jsonb_build_object('id',scheduled,'quantity',6,'scheduled',true))))
    or stock->'products' @> jsonb_build_array(jsonb_build_object('id',linked_output,'supply',jsonb_build_array(jsonb_build_object('id',other)))) then
    raise exception 'Scheduled supply is missing or crossed branches';
  end if;

  insert into operations_internal.catalog_groups(house_id,id,category,name,card_by)
    values(h,display_group,'QA Testing','QA Stock Totals','brand');
  insert into operations_internal.catalog_variants(house_id,product_id,group_id,brand,form,pack_format,pack_unit,variant_key,creation_request)
    select h,item,display_group,'QA','Standard','Box','',jsonb_build_array(item),'{}'::jsonb
    from unnest(array[raw,initial_output,linked_output]) item;
  paired_session:=public.operations_pair_hq_device('vvs-local', public.operations_create_hq_device(h,hq,'QA Planning Forecast'));
  data:=public.operations_paired_stock_forecast('vvs-local',paired_session);
  if data->'products'->linked_output::text->'next'->>'day' is distinct from (today+2)::text
    or data->'products'->linked_output::text->>'shortOn' is distinct from (today+1)::text
    or public.operations_paired_stock_forecast('foreign-house',paired_session) is not null
    or public.operations_paired_stock_forecast('vvs-local','invalid') is not null then
    raise exception 'Paired forecast lost HQ supply or crossed its device scope';
  end if;

  if data->'products'->raw::text->>'coverageReason' is distinct from 'history'
    or data->'products'->raw::text->>'days' is not null
    or data->'groups'->display_group::text->>'substitutes' is distinct from 'false' then
    raise exception 'Sparse usage must not produce a days estimate or pool separate variants';
  end if;
  if data->'groups'->display_group::text->>'totalState' is distinct from 'unknown' then
    raise exception 'An uncounted variant must not look like a zero or a complete total';
  end if;
  update operations_internal.catalog_variants set pack_size=10,pack_unit='kg' where house_id=h and product_id=initial_output;
  data:=public.operations_paired_stock_forecast('vvs-local',paired_session);
  if data->'groups'->display_group::text->>'totalState' is distinct from 'variants' then
    raise exception 'Incompatible packs must ask staff to check variant quantities';
  end if;
  update operations_internal.catalog_variants set pack_size=null,pack_unit='' where house_id=h and product_id=initial_output;
  perform public.operations_receive_delivery(h,hq,gen_random_uuid(),jsonb_build_array(jsonb_build_object('product',initial_output,'entries','{"base":"1"}'::jsonb)));
  data:=public.operations_paired_stock_forecast('vvs-local',paired_session);
  if data->'groups'->display_group::text->>'totalState' is distinct from 'known'
    or (data->'groups'->display_group::text->>'available')::numeric is distinct from 15::numeric then
    raise exception 'A complete compatible group should show a box total';
  end if;

  perform public.operations_confirm_planning_supply(h,hq,linked_output,gen_random_uuid(),'delivery',today,24,'QA early supply',null);
  data:=public.operations_paired_stock_forecast('vvs-local',paired_session);
  if data->'products'->linked_output::text->>'shortOn' is not null then
    raise exception 'Confirmed supply before depletion should cover the stock gap';
  end if;

  perform public.operations_change_processing_work(h,scheduled,gen_random_uuid(),hq,template,'',0,'progress',
    jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"1"}'::jsonb)),'[]',
    '[{"name":"Local test processor"}]'::jsonb,'Prep','');
  begin
    perform public.operations_edit_template_variant(h,template,linked_output,null);
    raise exception 'Removed an output needed by a scheduled batch';
  exception when invalid_parameter_value then null;
  end;
  perform public.operations_cancel_scheduled_processing(h,p3,other);
  perform public.operations_edit_template_variant(h,template,linked_output,null);
  perform public.operations_change_processing_work(h,scheduled,gen_random_uuid(),hq,template,'',1,'ready','[]',
    jsonb_build_array(jsonb_build_object('product',linked_output,'entries','{"base":"2"}'::jsonb)),
    '[{"name":"Local test processor"}]'::jsonb,'Prep','');
  stock:=public.operations_stock_planning(h,hq);
  if not (stock->'products') @> jsonb_build_array(jsonb_build_object('id',linked_output,'supply',
    jsonb_build_array(jsonb_build_object('id',scheduled,'quantity',4,'scheduled',true,'batch',scheduled))))
    or operations_internal.stock_on_hand(h,hq,linked_output)<>6 then
    raise exception 'Started schedule lost its original eligible output or double-counted ready stock';
  end if;

  update operations_internal.catalog_variants set brand='Other brand' where (house_id,product_id)=(h,initial_output);
  brand_template:=public.operations_create_processing_template_rules(h,'QA Same Brand',linked_output,array[raw,initial_output],array['Prep'],null,false,true,null,null);
  perform public.operations_change_processing_work(h,brand_batch,gen_random_uuid(),hq,brand_template,'',0,'progress',
    jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"1"}'::jsonb)),'[]',
    '[{"name":"Local test processor"}]'::jsonb,'Prep','');
  perform public.operations_change_processing_work(h,brand_batch,gen_random_uuid(),hq,brand_template,'',1,'return',
    jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"1"}'::jsonb)),'[]',
    '[{"name":"Local test processor"}]'::jsonb,'Prep','Returned matching material');
  perform public.operations_change_processing_work(h,brand_batch,gen_random_uuid(),hq,brand_template,'',2,'progress',
    jsonb_build_array(jsonb_build_object('product',initial_output,'entries','{"base":"1"}'::jsonb)),'[]',
    '[{"name":"Local test processor"}]'::jsonb,'Prep','');
  begin
    perform public.operations_change_processing_work(h,brand_batch,gen_random_uuid(),hq,brand_template,'',3,'ready','[]',
      jsonb_build_array(jsonb_build_object('product',linked_output,'entries','{"base":"1"}'::jsonb)),
      '[{"name":"Local test processor"}]'::jsonb,'Prep','');
    raise exception 'Returned matching materials must not authorize an output';
  exception when invalid_parameter_value then
    if sqlerrm not like 'Choose an output with the same brand%' then raise; end if;
  end;
  perform public.operations_change_processing_work(h,brand_batch,gen_random_uuid(),hq,brand_template,'',3,'progress',
    jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"1"}'::jsonb)),'[]',
    '[{"name":"Local test processor"}]'::jsonb,'Prep','');
  perform public.operations_change_processing_work(h,brand_batch,gen_random_uuid(),hq,brand_template,'',4,'ready','[]',
    jsonb_build_array(jsonb_build_object('product',linked_output,'entries','{"base":"1"}'::jsonb)),
    '[{"name":"Local test processor"}]'::jsonb,'Prep','');

  perform public.operations_confirm_planning_supply(h,hq,linked_output,confirmation,'batch',today,2,'',scheduled);
  if not exists(select 1 from operations_internal.planning_confirmed_supply s
    where (s.house_id,s.id,s.product_id)=(h,confirmation,linked_output)) then
    raise exception 'Planning could not confirm an output captured by the batch';
  end if;
  begin
    perform public.operations_confirm_planning_supply(h,hq,raw,gen_random_uuid(),'batch',today,2,'',scheduled);
    raise exception 'Planning accepted an ineligible batch output';
  exception when check_violation then
    if sqlerrm <> 'Choose an eligible output for this batch.' then raise; end if;
  end;

  update operations_internal.catalog_variants set form='Finished' where house_id=h and product_id in (initial_output,linked_output);
  rule_template:=public.operations_create_processing_template_rules(
    h,'QA Rule Output',initial_output,array[raw],array['Prep'],null,true,false,null,null
  );
  perform public.operations_schedule_processing(h,rule_schedule,hq,rule_template,linked_output,today,today+3,5);
  begin
    update operations_internal.catalog_variants set form='Other' where (house_id,product_id)=(h,linked_output);
    set constraints operations_internal.check_scheduled_output_after_catalog_edit immediate;
    raise exception 'Catalog removed a rule-derived output needed by a scheduled batch';
  exception when invalid_parameter_value then
    if sqlerrm <> 'This output is needed by a scheduled batch.' then raise; end if;
  end;
  update operations_internal.catalog_variants set form='Other' where (house_id,product_id)=(h,linked_output);
  perform operations_internal.save_product_template_links(h,linked_output,jsonb_build_object(rule_template::text,'output'));
  set constraints operations_internal.check_scheduled_output_after_catalog_edit immediate;
  perform public.operations_change_processing_work(h,rule_schedule,gen_random_uuid(),hq,rule_template,'',0,'progress',
    jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"1"}'::jsonb)),'[]',
    '[{"name":"Local test processor"}]'::jsonb,'Prep','');

  insert into operations_internal.planning_daily_usage(house_id,branch_id,product_id,business_date,unit,quantity,recorded_by)
  select h,p3,initial_output,d::date,'box',1 + 3 * extract(isodow from d),actor
  from generate_series((today-80)::timestamp,(today-1)::timestamp,interval '1 day') d;
  stock:=public.operations_stock_planning(h,p3);
  if not stock->'products' @> jsonb_build_array(jsonb_build_object('id',initial_output,'dailyUse',13))
    or not stock->'products' @> jsonb_build_array(jsonb_build_object('id',initial_output,'historyModel','weekly')) then
    raise exception 'Recurring weekday demand did not select the more accurate history pattern';
  end if;
end
$test$;
select 'PASS: Processing links, branch schedule, posted ready quantity, and validated historical demand';
rollback;
