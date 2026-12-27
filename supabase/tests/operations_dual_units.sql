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
  release uuid:=gen_random_uuid();
  options jsonb:='{"name":"Hamleg Aurora Buo","brand":"Aurora","form":"Buo","department":"Frozen Goods","category":"Pork","group":"Hamleg","unit":"Box","card_by":"brand"}';
  details jsonb:='{"source":"own_procurement","document":"none"}';
  lines jsonb;
  handoff jsonb;
  fixed_item uuid; egg uuid; changes jsonb; progress record;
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
  options:=options||jsonb_build_object('group_id',(select group_id from operations_internal.catalog_variants
    where (house_id,product_id)=(house,item)));
  fixed_item:=public.operations_save_catalog_box_weight(house,gen_random_uuid(),null,
    options||'{"name":"Hamleg AJC Buo","brand":"AJC"}',true,'[]','{}',null,null);
  egg:=public.operations_save_catalog_box_weight(house,gen_random_uuid(),null,
    '{"name":"Egg Medium","department":"Frozen Goods","category":"Pork","group":"Eggs","unit":"Pcs","form":"Medium","card_by":"form"}',
    true,'[{"label":"Case","factor":"360","whole":true},{"label":"Tray","factor":"30","whole":true}]','{}',null,null);
  perform public.operations_receive_documented_delivery(house,hq,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',fixed_item,'entries','{"stock-whole":"20"}'::jsonb)),details);
  select jsonb_agg(x||jsonb_build_object('mode',case when x->>'id'=item::text then 'variable' else 'fixed' end,
    'fixed_g',case when x->>'id'=fixed_item::text then 22500 end) order by x->>'id'=item::text desc)
    into changes from jsonb_array_elements(public.operations_box_setup_options(house)) x;
  if jsonb_array_length(changes)<>2 then raise exception 'Unexpected options %',changes; end if;
  begin
    perform public.operations_apply_box_setup(house,jsonb_set(changes,'{1,id}',to_jsonb(egg)));
    raise exception 'Accepted Eggs for box weight';
  exception when invalid_parameter_value then null; end;
  if public.operations_box_weight_catalog(house)<>'{}' then raise exception 'Partial write'; end if;
  begin
    perform public.operations_apply_box_setup(gen_random_uuid(),changes);
    raise exception 'Allowed a manager to configure a different House';
  exception when insufficient_privilege then null; end;
  begin
    perform public.operations_receive_documented_delivery(house,other_branch,gen_random_uuid(),
      jsonb_build_array(jsonb_build_object('product',fixed_item,'entries','{"stock-whole":"1"}'::jsonb)),details);
    perform public.operations_apply_box_setup(house,changes);
    raise exception 'Accepted a preview after another branch received stock';
  exception when invalid_parameter_value then null; end;
  if public.operations_apply_box_setup(house,changes)<>2 then raise exception 'Setup failed'; end if;
  begin
    perform public.operations_apply_box_setup(house,changes);
    raise exception 'Accepted stale setup';
  exception when invalid_parameter_value then null; end;
  if operations_internal.box_weight_balance(house,hq,fixed_item) is distinct from 450000::bigint or
    exists(select 1 from operations_internal.receipts where house_id=house and net_weight_g is not null)
    or (public.operations_planning_weights(house,hq)->fixed_item::text->>'availableKg')::numeric is distinct from 450
    then raise exception 'Incorrect fixed conversion or changed old receipts'; end if;
  select jsonb_object_agg(code,case factor when 360 then '10' when 30 then '5' else '12' end) into lines
    from operations_internal.receiving_units where (house_id,house_item_id)=(house,egg);
  perform public.operations_receive_documented_delivery(house,hq,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',egg,'entries',lines)),details);
  if operations_internal.stock_on_hand(house,hq,egg)<>3762 then raise exception 'Eggs conversion'; end if;
  destination:=public.operations_add_hq_destination(house,'P3-VVS');
  insert into public.employees(house_id,branch_id,code,full_name,status)
    values(house,hq,'BOX-PILOT-'||left(house::text,8),'Box QA operator','active') returning id into employee;
  perform public.operations_set_hq_operator_tasks_v3(house,employee,'482137',true,true,false,true,true,true);
  session_token:=public.operations_pair_hq_device('icc-weight-pilot-sql',public.operations_create_hq_device(house,hq,'Box QA'));
  other_token:=public.operations_pair_hq_device('icc-weight-pilot-sql',public.operations_create_hq_device(house,other_branch,'Other QA'));
  handoff:=jsonb_build_object('prepared_by',employee,'checked_by',employee,'handoff_mode','pickup','handoff_to','QA');

  perform public.operations_hq_device_receive('icc-weight-pilot-sql',session_token,employee,'482137',gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"2"}'::jsonb,'box_weights_g','[14800,15400]'::jsonb)),details);
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.operations_apply_box_setup(house,changes);
    raise exception 'Unauthorized setup';
  exception when insufficient_privilege then null; end;
  if public.operations_paired_box_weights('icc-weight-pilot-sql',session_token)->item::text->>'pending_boxes' is null or
     (public.operations_paired_box_weights('icc-weight-pilot-sql',other_token)->item::text->>'known_g')::bigint<>0
    then raise exception 'Paired scope'; end if;
  lines:=jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"2"}'::jsonb,
    'unweighed_boxes',2,'box_weights_g','[19200,18200]'::jsonb));
  for i in 1..2 loop
    perform public.operations_hq_device_release_receipt('icc-weight-pilot-sql',session_token,employee,'482137',destination,release,lines,handoff);
  end loop;
  select * into progress from operations_internal.box_progress_at(house,hq,item);
  if progress.qty<>4 or progress.pending<>2 or progress.known_g<>30200 or progress.total_g is not null then
    raise exception 'Lost known incoming weight %',progress; end if;
  begin
    perform public.operations_hq_device_release_receipt('icc-weight-pilot-sql',session_token,employee,'482137',destination,gen_random_uuid(),
      jsonb_set(lines,'{0,unweighed_boxes}','0'),handoff);
    raise exception 'Accepted more than measured balance';
  exception when check_violation then null; end;
  perform public.operations_hq_device_release_receipt('icc-weight-pilot-sql',session_token,employee,'482137',destination,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"3"}'::jsonb,
    'unweighed_boxes',2,'box_weights_g','[17500,17300,14800]'::jsonb)),handoff);
  if operations_internal.box_weight_balance(house,hq,item) is distinct from 15400::bigint then raise exception 'Mixed send failed'; end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  select jsonb_agg(x||'{"mode":"variable","fixed_g":null}'::jsonb) into changes
    from jsonb_array_elements(public.operations_box_setup_options(house)) x where x->>'id'=fixed_item::text;
  perform public.operations_apply_box_setup(house,changes);
  if operations_internal.box_weight_balance(house,hq,fixed_item) is not null then raise exception 'Kept stale fixed weight'; end if;
  perform public.operations_hq_device_receive('icc-weight-pilot-sql',session_token,employee,'482137',gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',fixed_item,'entries','{"stock-whole":"1"}'::jsonb,'box_weights_g','[18700]'::jsonb)),details);
  perform public.operations_hq_device_release_receipt('icc-weight-pilot-sql',session_token,employee,'482137',destination,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',fixed_item,'entries','{"stock-whole":"1"}'::jsonb,'box_weights_g','[16700]'::jsonb)),handoff);
  select * into progress from operations_internal.box_progress_at(house,hq,fixed_item);
  if progress.pending<>20 or progress.known_g<>0 or progress.total_g is not null then raise exception 'Guessed unknown stock source'; end if;
  perform public.operations_hq_device_release_receipt('icc-weight-pilot-sql',session_token,employee,'482137',destination,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',fixed_item,'entries','{"stock-whole":"20"}'::jsonb,'box_weights_g',array_fill(17800,array[20]))),handoff);
  if operations_internal.box_weight_balance(house,hq,fixed_item) is distinct from 0::bigint then raise exception 'No zero reset'; end if;
  perform public.operations_hq_device_receive('icc-weight-pilot-sql',session_token,employee,'482137',gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',fixed_item,'entries','{"stock-whole":"1"}'::jsonb,'box_weights_g','[19100]'::jsonb)),details);
  if operations_internal.box_weight_balance(house,hq,fixed_item) is distinct from 19100::bigint then raise exception 'Incomplete after depletion'; end if;
end;
$test$;
select 'PASS: Hamleg bulk, fixed conversion, partial, source split and Eggs case/tray/pcs';
rollback;
