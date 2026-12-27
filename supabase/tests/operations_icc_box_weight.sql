begin;
do $test$
declare
  owner_id uuid;
  guild uuid;
  house uuid;
  branch uuid;
  other_branch uuid;
  employee uuid;
  destination uuid;
  session_token text;
  item uuid;
  fixed_item uuid;
  other_fixed_item uuid;
  options jsonb:='{"department":"Frozen Goods","category":"Pork","group":"Hamleg","unit":"Box","card_by":"brand"}';
  details jsonb:='{"source":"own_procurement","document":"none"}';
  handoff jsonb;
  receipt uuid:=gen_random_uuid();
  release uuid:=gen_random_uuid();
  line jsonb;
begin
  select id into strict owner_id from auth.users where email='agui-dev@example.com';
  insert into public.guilds(slug,name,guild_type) values('icc-weight-sql-test','ICC weight test','MERCHANT') returning id into guild;
  insert into public.houses(guild_id,slug,name,house_type) values(guild,'icc-weight-sql-test','ICC weight test','RETAIL') returning id into house;
  insert into workspace_internal.branch_allowances(house_id,allowance) values(house,2);
  insert into public.branches(house_id,name) values(house,'HQ') returning id into branch;
  insert into public.branches(house_id,name) values(house,'Other') returning id into other_branch;
  insert into public.house_roles(house_id,entity_id,role) values(house,owner_id,'house_owner');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  item:=public.operations_save_catalog_box_weight(house,gen_random_uuid(),null,
    options||'{"name":"Hamleg Aurora Buo","brand":"Aurora","form":"Buo"}',true,'[]','{}','variable',null);
  options:=options||jsonb_build_object('group_id',(select group_id from operations_internal.catalog_variants where (house_id,product_id)=(house,item)));
  fixed_item:=public.operations_save_catalog_box_weight(house,gen_random_uuid(),null,
    options||'{"name":"Hamleg AJC Sliced 3","brand":"AJC","form":"Sliced #3"}',true,'[]','{}','fixed',15000);
  perform public.operations_receive_documented_delivery(house,branch,gen_random_uuid(),jsonb_build_array(
    jsonb_build_object('product',fixed_item,'entries','{"stock-whole":"2"}'::jsonb)),details);
  if operations_internal.box_weight_balance(house,branch,fixed_item) is distinct from 30000::bigint then
    raise exception 'Signed-in receive failed to persist the fixed net weight';
  end if;
  other_fixed_item:=public.operations_save_catalog_box_weight(house,gen_random_uuid(),null,
    options||'{"name":"Hamleg Aurora Sliced 3","brand":"Aurora","form":"Sliced #3"}',true,'[]','{}','fixed',20000);
  perform public.operations_receive_documented_delivery(house,branch,gen_random_uuid(),jsonb_build_array(
    jsonb_build_object('product',other_fixed_item,'entries','{"stock-whole":"2"}'::jsonb,'fixed_box_g',20000)),details);
  if operations_internal.box_weight_balance(house,branch,other_fixed_item) is distinct from 40000::bigint
    then raise exception 'Fixed weight was incorrectly shared between brands'; end if;
  begin
    perform public.operations_receive_documented_delivery(house,branch,gen_random_uuid(),jsonb_build_array(
      jsonb_build_object('product',other_fixed_item,'entries','{"stock-whole":"2"}'::jsonb,'fixed_box_g',15000)),details);
    raise exception 'Accepted a stale fixed box weight';
  exception when invalid_parameter_value then null;
  end;
  destination:=public.operations_add_hq_destination(house,'P3-VVS');
  insert into public.employees(house_id,branch_id,code,full_name,status)
    values(house,branch,'BOX-QA-'||left(house::text,8),'Box QA operator','active') returning id into employee;
  perform public.operations_set_hq_operator_tasks(house,employee,'482137',true,true,false);
  session_token:=public.operations_pair_hq_device('icc-weight-sql-test',public.operations_create_hq_device(house,branch,'Box QA'));
  handoff:=jsonb_build_object('prepared_by',employee,'checked_by',employee,'handoff_mode','pickup','handoff_to','QA');
  perform set_config('request.jwt.claim.sub','',true);

  line:=jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"4"}'::jsonb,'box_weights_g','[13400,14800,17200]'::jsonb));
  begin
    perform public.operations_hq_device_receive('icc-weight-sql-test',session_token,employee,'482137',receipt,line,details);
    raise exception 'Accepted missing box weight';
  exception when invalid_parameter_value then null;
  end;
  if operations_internal.stock_on_hand(house,branch,item)<>0 then raise exception 'Invalid receive posted stock'; end if;

  line:=jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"4"}'::jsonb,'box_weights_g','[13400,14800,17200,13200]'::jsonb));
  perform public.operations_hq_device_receive('icc-weight-sql-test',session_token,employee,'482137',receipt,line,details);
  perform public.operations_hq_device_receive('icc-weight-sql-test',session_token,employee,'482137',receipt,line,details);
  if operations_internal.stock_on_hand(house,branch,item)<>4
    or operations_internal.box_weight_balance(house,branch,item) is distinct from 58600::bigint
    or not exists(select 1 from operations_internal.receipts where house_id=house and delivery_id=receipt
      and box_weights_g=array[13400,14800,17200,13200])
  then raise exception 'Receive weight snapshot or replay incorrect'; end if;

  line:=jsonb_build_array(jsonb_build_object('product',item,'entries','{"stock-whole":"1"}'::jsonb,'box_weights_g','[17200]'::jsonb));
  perform public.operations_hq_device_release_receipt('icc-weight-sql-test',session_token,employee,'482137',destination,release,line,handoff);
  perform public.operations_hq_device_release_receipt('icc-weight-sql-test',session_token,employee,'482137',destination,release,line,handoff);
  if operations_internal.stock_on_hand(house,branch,item)<>3
    or operations_internal.box_weight_balance(house,branch,item) is distinct from 41400::bigint
    or operations_internal.stock_on_hand(house,other_branch,item)<>0
    or (public.operations_paired_box_weights('icc-weight-sql-test',session_token)->item::text->>'available_g')::integer is distinct from 41400
    or public.operations_paired_box_weights('vvs-local',session_token)<>'{}'::jsonb
    or not exists(select 1 from operations_internal.hq_release_lines where house_id=house and release_id=release
      and box_weights_g=array[17200] and entered_display like '%17.2 kg%')
  then raise exception 'Send weight, receipt snapshot, replay, or branch scope incorrect'; end if;
end;
$test$;
select 'PASS: Hamleg fixed and per-box weights, required entry, stock balance, replay and paired scope';
rollback;
