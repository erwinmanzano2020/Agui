-- Rollback-only integration regression for the HQ weight pilot.
begin;
do $test$
declare
  owner_id uuid;
  guild uuid;
  house uuid;
  hq uuid;
  other_branch uuid;
  employee uuid;
  destination uuid;
  session_token text;
  other_token text;
  item uuid;
  opening uuid:=gen_random_uuid();
  release uuid:=gen_random_uuid();
  returned uuid:=gen_random_uuid();
  correction uuid:=gen_random_uuid();
  stale uuid:=gen_random_uuid();
  unweighed uuid:=gen_random_uuid();
  restored uuid:=gen_random_uuid();
  options jsonb:='{"name":"Hamleg Aurora Buo","brand":"Aurora","form":"Buo","department":"Frozen Goods","category":"Pork","group":"Hamleg","unit":"Box","card_by":"brand"}';
  details jsonb:='{"source":"own_procurement","document":"none"}';
  lines jsonb;
  handoff jsonb;
  receipt_before jsonb;
  settings jsonb;
begin
  select id into strict owner_id from auth.users where email='agui-dev@example.com';
  insert into public.guilds(slug,name,guild_type) values('icc-weight-pilot-sql','HQ pilot test','MERCHANT') returning id into guild;
  insert into public.houses(guild_id,slug,name,house_type) values(guild,'icc-weight-pilot-sql','HQ pilot test','RETAIL') returning id into house;
  insert into workspace_internal.branch_allowances(house_id,allowance) values(house,2);
  insert into public.branches(house_id,name) values(house,'HQ') returning id into hq;
  insert into public.branches(house_id,name) values(house,'Other') returning id into other_branch;
  insert into public.house_roles(house_id,entity_id,role) values(house,owner_id,'house_owner');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);

  item:=public.operations_save_catalog_box_weight(house,gen_random_uuid(),null,options,true,'[]','{}',null,null);
  perform public.operations_receive_documented_delivery(house,hq,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"4"}'::jsonb)),details);
  select value into strict settings from jsonb_array_elements(public.operations_get_picker_settings(house))
    where value->>'id'=item::text;
  options:=options||jsonb_build_object('group_id',(select group_id from operations_internal.catalog_variants
    where (house_id,product_id)=(house,item)));
  perform public.operations_save_catalog_box_weight(house,item,settings->>'edit_version',options,true,'[]','{}','variable',null);
  if operations_internal.box_weight_balance(house,hq,item) is not null then
    raise exception 'Legacy stock should require a measurement';
  end if;

  -- The opening count measures legacy boxes without replacing their receipt.
  lines:=jsonb_build_array(jsonb_build_object('product',item,'unit','Box','expected',4,
    'entries','{"base":{"amount":"4","factor":1,"whole":true}}'::jsonb,'counted_weight_g',58600));
  perform public.operations_submit_physical_count_units(house,hq,opening,lines);
  perform public.operations_submit_physical_count_units(house,hq,opening,lines);
  if operations_internal.box_weight_balance(house,hq,item) is not null then
    raise exception 'Pending opening measurement changed verified stock';
  end if;
  perform public.operations_review_physical_count(house,opening,true,'Opening measurement at HQ');
  perform public.operations_review_physical_count(house,opening,true,'Opening measurement retry');
  if operations_internal.stock_on_hand(house,hq,item)<>4
    or operations_internal.box_weight_balance(house,hq,item) is distinct from 58600::bigint
    or not exists(select 1 from operations_internal.receipts where house_id=house and house_item_id=item and net_weight_g is null)
  then raise exception 'Opening count changed legacy receipt or failed to verify 58.6 kg'; end if;

  destination:=public.operations_add_hq_destination(house,'P3-VVS');
  insert into public.employees(house_id,branch_id,code,full_name,status)
    values(house,hq,'BOX-PILOT-'||left(house::text,8),'Box QA operator','active') returning id into employee;
  perform public.operations_set_hq_operator_tasks_v3(house,employee,'482137',true,true,false,true,true,true);
  session_token:=public.operations_pair_hq_device('icc-weight-pilot-sql',public.operations_create_hq_device(house,hq,'Box QA'));
  other_token:=public.operations_pair_hq_device('icc-weight-pilot-sql',public.operations_create_hq_device(house,other_branch,'Other QA'));
  handoff:=jsonb_build_object('prepared_by',employee,'checked_by',employee,'handoff_mode','pickup','handoff_to','QA');

  perform public.operations_hq_device_receive('icc-weight-pilot-sql',session_token,employee,'482137',gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"2"}'::jsonb,'box_weights_g','[14800,15400]'::jsonb)),details);
  perform public.operations_hq_device_release_receipt('icc-weight-pilot-sql',session_token,employee,'482137',destination,release,
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"2"}'::jsonb,'box_weights_g','[17200,14800]'::jsonb)),handoff);
  if operations_internal.stock_on_hand(house,hq,item)<>4
    or operations_internal.box_weight_balance(house,hq,item) is distinct from 56800::bigint then
    raise exception 'Expected 4 boxes / 56.8 kg after Send'; end if;
  receipt_before:=public.operations_paired_last_release_receipt('icc-weight-pilot-sql',session_token)->'receipt';
  if receipt_before->'lines'->0->>'net_weight_g' is distinct from '32000'
    or public.operations_paired_last_release_receipt('icc-weight-pilot-sql',other_token)->>'status'<>'empty' then
    raise exception 'Reprint failed released weight or branch scope'; end if;

  lines:=jsonb_build_array(jsonb_build_object('product',item,'restocked',1,'held',0,'restocked_weight_g',17200));
  begin
    perform public.operations_paired_record_return('icc-weight-pilot-sql',session_token,employee,'482137',release,returned,
      'Part of the release returned',jsonb_build_array((lines->0)-'restocked_weight_g'));
    raise exception 'Accepted a variable-weight return without a measurement';
  exception when invalid_parameter_value then null;
  end;
  perform public.operations_paired_record_return('icc-weight-pilot-sql',session_token,employee,'482137',release,returned,
    'Part of the release returned',lines);
  perform public.operations_paired_record_return('icc-weight-pilot-sql',session_token,employee,'482137',release,returned,
    'Part of the release returned',lines);
  if operations_internal.stock_on_hand(house,hq,item)<>5
    or operations_internal.box_weight_balance(house,hq,item) is distinct from 74000::bigint then
    raise exception 'Return did not reconcile to 5 boxes / 74 kg'; end if;
  begin
    perform public.operations_paired_record_return('icc-weight-pilot-sql',session_token,employee,'482137',release,returned,
      'Part of the release returned',jsonb_build_array((lines->0)||'{"restocked_weight_g":17100}'));
    raise exception 'Accepted changed weight for an already posted return';
  exception when unique_violation then null;
  end;
  if not exists (select 1 from jsonb_array_elements(public.operations_paired_stock_item('icc-weight-pilot-sql',session_token,item)->'recent') m
     where m->>'label'='Returned' and m->>'weightG'='17200') then raise exception 'Return weight missing from item history'; end if;
  if not exists (select 1 from jsonb_array_elements(public.operations_hq_return_history(house)) h
     where h->>'id'=returned::text and h->'items'->0->>'restockedWeightG'='17200')
  then raise exception 'Return weight missing from manager history'; end if;

  lines:=jsonb_build_array(jsonb_build_object('product',item,'unit','Box','expected',5,
    'entries','{"base":{"amount":"5","factor":1,"whole":true}}'::jsonb,'counted_weight_g',73400));
  perform public.operations_submit_physical_count_units(house,hq,stale,lines);
  if public.operations_paired_submit_count('icc-weight-pilot-sql',session_token,employee,'482137',correction,item,'Box',5,
    '{"base":{"amount":"5","factor":1,"whole":true},"net_weight_g":73000}'::jsonb)->>'status' <> 'saved'
  then raise exception 'Paired weight correction was not submitted'; end if;
  if not exists (select 1 from jsonb_array_elements(
      public.operations_physical_count_unit_workspace(house,hq)->'pending') c
      where c->>'id'=correction::text and c->'lines'->0->>'expectedWeightG'='74000'
        and c->'lines'->0->>'countedWeightG'='73000') then raise exception 'Review does not show both weights'; end if;
  perform public.operations_review_physical_count(house,correction,true,'Corrected net weight after reweighing');
  if operations_internal.stock_on_hand(house,hq,item)<>5
    or operations_internal.box_weight_balance(house,hq,item) is distinct from 73000::bigint then
    raise exception 'Weight-only correction changed the count or failed to verify 73 kg'; end if;
  if not exists (select 1 from jsonb_array_elements(public.operations_physical_count_history(house)) c
     where c->>'id'=correction::text and c->'items'->0->>'countedWeightG'='73000')
  then raise exception 'Corrected measurement missing from manager history'; end if;
  begin
    perform public.operations_review_physical_count(house,stale,true,'Should be stale despite matching quantity');
    raise exception 'Approved a stale weight-only count';
  exception when sqlstate 'OPC01' then null;
  end;

  perform public.operations_submit_physical_count(house,hq,unweighed,
    jsonb_build_array(jsonb_build_object('product',item,'unit','Box','expected',5,'counted',4)));
  perform public.operations_review_physical_count(house,unweighed,true,'One box missing, weight not taken');
  if operations_internal.stock_on_hand(house,hq,item)<>4
    or operations_internal.box_weight_balance(house,hq,item) is not null then
    raise exception 'Unweighed count adjustment left a verified kg balance'; end if;
  perform public.operations_submit_physical_count(house,hq,restored,
    jsonb_build_array(jsonb_build_object('product',item,'unit','Box','expected',4,'counted',4,'counted_weight_g',58200)));
  perform public.operations_review_physical_count(house,restored,true,'Verified remaining stock');
  if operations_internal.box_weight_balance(house,hq,item) is distinct from 58200::bigint
    or public.operations_saved_release_receipt(house,release) is distinct from receipt_before then
    raise exception 'Reweighed stock or original reprint failed reconciliation'; end if;
end;
$test$;
select 'PASS: HQ opening weight, Receive, Send, partial Return, count/correction, retry, stale, scoped saved Reprint';
rollback;
