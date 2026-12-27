-- Rollback-only report checks with an isolated Hamleg fixture.
begin;
do $test$
declare
  house uuid;
  guild uuid;
  hq uuid;
  other_branch uuid;
  outsider uuid;
  manager uuid;
  employee uuid;
  product uuid;
  product_group uuid;
  edit_version text;
  product_options jsonb;
  destination uuid;
  dispatch_request uuid:=gen_random_uuid();
  station_token text;
  sample record;
  records jsonb;
  weights jsonb;
  windows jsonb;
  expected numeric;
begin
  select id into strict manager from auth.users where email='agui-dev@example.com';
  insert into public.guilds(slug,name,guild_type) values('movement-summary-sql','Movement summary test','MERCHANT') returning id into guild;
  insert into public.houses(guild_id,slug,name,house_type)
    values(guild,'movement-summary-sql','Movement summary test','RETAIL') returning id into house;
  insert into workspace_internal.branch_allowances(house_id,allowance) values(house,2);
  insert into public.branches(house_id,name) values(house,'HQ') returning id into hq;
  insert into public.branches(house_id,name) values(house,'Other') returning id into other_branch;
  insert into public.houses(guild_id,slug,name,house_type)
    values(guild,'movement-summary-other-sql','Other House movement test','RETAIL');
  insert into public.branches(house_id,name)
    select id,'HQ' from public.houses where slug='movement-summary-other-sql' returning id into outsider;
  insert into public.house_roles(house_id,entity_id,role) values(house,manager,'house_owner');

  perform set_config('request.jwt.claim.sub',manager::text,true);
  product:=public.operations_save_catalog_planning_product(house,gen_random_uuid(),null,
    '{"name":"Hamleg Aurora Buo","brand":"Aurora","form":"Buo","department":"Frozen Goods","category":"Pork","group":"Hamleg","unit":"Box","card_by":"brand"}',
    true,'[]','{}','variable',null,4);
  select v.group_id into strict product_group from operations_internal.catalog_variants v where (v.house_id,v.product_id)=(house,product);
  perform public.operations_save_inventory_planning_group(house,product_group,'form',false,true,'kg',2,1);
  if public.operations_product_planning_lead(house)->>product::text is distinct from '4'
    or not exists (select 1 from jsonb_array_elements(public.operations_planning_groups(house)) g
      where g->>'id'=product_group::text and g->>'basis'='kg' and g->>'cardSubstitutes'='true')
  then raise exception 'Planning settings did not round-trip'; end if;
  destination:=public.operations_add_hq_destination(house,'P3-VVS');
  insert into public.employees(house_id,branch_id,code,full_name,status)
    values(house,hq,'MOVEMENT-QA','Movement QA operator','active') returning id into employee;
  perform public.operations_set_hq_operator_tasks_v3(house,employee,'482137',true,true,false,true,true,true);
  station_token:=public.operations_pair_hq_device('movement-summary-sql',public.operations_create_hq_device(house,hq,'Movement QA'));
  perform public.operations_hq_device_receive('movement-summary-sql',station_token,employee,'482137',gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',product,'entries','{"stock-whole":"3"}'::jsonb,'box_weights_g','[17200,14800,14400]'::jsonb)),
    '{"source":"own_procurement","document":"none"}');
  perform public.operations_hq_device_release_receipt('movement-summary-sql',station_token,employee,'482137',destination,dispatch_request,
    jsonb_build_array(jsonb_build_object('product',product,'entries','{"stock-whole":"2"}'::jsonb,'box_weights_g','[17200,14800]'::jsonb)),
    jsonb_build_object('prepared_by',employee,'checked_by',employee,'handoff_mode','pickup','handoff_to','QA'));

  select r.id,r.released_at,l.product_id,l.quantity,l.net_weight_g into strict sample
  from operations_internal.hq_releases r
  join operations_internal.hq_release_lines l on (l.house_id,l.release_id,l.branch_id)=(r.house_id,r.id,r.branch_id)
  where (r.house_id,r.branch_id,r.id)=(house,hq,dispatch_request) and l.product_id=product;

  if sample.quantity<>2 or sample.net_weight_g is distinct from 32000::bigint
  then raise exception 'Incorrect Hamleg dispatch fixture'; end if;
  windows:=jsonb_build_array(
    jsonb_build_object('start_at',sample.released_at,'end_at',sample.released_at+interval '1 millisecond'),
    jsonb_build_object('start_at',sample.released_at-interval '1 minute','end_at',sample.released_at+interval '1 millisecond')
  );
  records:=public.operations_movement_report(house,hq,'send',windows);
  if (select count(*) from jsonb_array_elements(records) r where r->>'reference'=sample.id::text and
      r->'item'->>'id'=sample.product_id::text and r->'item'->>'group'='Hamleg' and r->'item'->>'form'='Buo' and
      (r->>'quantity')::numeric=sample.quantity and (r->>'weightG')::numeric=sample.net_weight_g)<>1
  then raise exception 'Hamleg membership, weight or overlapping-period de-duplication failed'; end if;

  select sum(l.quantity) into expected from operations_internal.hq_releases r
  join operations_internal.hq_release_lines l on (l.house_id,l.release_id,l.branch_id)=(r.house_id,r.id,r.branch_id)
  where (r.house_id,r.branch_id)=(house,hq)
    and r.released_at>=sample.released_at-interval '1 minute' and r.released_at<sample.released_at+interval '1 millisecond';
  if (select sum((r->>'quantity')::numeric) from jsonb_array_elements(records) r) is distinct from expected
  then raise exception 'Summary records do not reconcile to posted dispatch lines'; end if;

  perform public.operations_set_planning_source(house,hq,'dispatch');
  weights:=public.operations_planning_weights(house,hq);
  if (weights->product::text->>'availableKg')::numeric is distinct from 14.4
      or weights->product::text->>'dailyKg' is not null
  then raise exception 'Expected 14.4 verified kg with insufficient completed history'; end if;

  update operations_internal.hq_releases set released_at=statement_timestamp()-interval '9 days'
    where (house_id,id)=(house,dispatch_request);
  perform public.operations_hq_device_receive('movement-summary-sql',station_token,employee,'482137',gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',product,'entries','{"stock-whole":"1"}'::jsonb,'box_weights_g','[16000]'::jsonb)),
    '{"source":"own_procurement","document":"none"}');
  dispatch_request:=gen_random_uuid();
  perform public.operations_hq_device_release_receipt('movement-summary-sql',station_token,employee,'482137',destination,
    dispatch_request,
    jsonb_build_array(jsonb_build_object('product',product,'entries','{"stock-whole":"1"}'::jsonb,'box_weights_g','[16000]'::jsonb)),
    jsonb_build_object('prepared_by',employee,'checked_by',employee,'handoff_mode','pickup','handoff_to','QA'));
  update operations_internal.hq_releases set released_at=statement_timestamp()-interval '2 days'
    where (house_id,id)=(house,dispatch_request);
  weights:=public.operations_planning_weights(house,hq);
  if (weights->product::text->>'availableKg')::numeric is distinct from 14.4
      or (weights->product::text->>'dailyKg')::numeric is distinct from 2
  then raise exception 'Expected 16 kg averaged over eight complete verified dispatch days'; end if;

  select value->>'edit_version' into strict edit_version
  from jsonb_array_elements(public.operations_get_picker_settings(house)) where value->>'id'=product::text;
  product_options:=jsonb_build_object('name','Hamleg Aurora Buo','brand','Aurora','form','Buo',
    'group_id',product_group,'unit','Box','pack_size','15','pack_unit','kg');
  begin
    perform public.operations_save_catalog_planning_product(house,product,edit_version,product_options,true,'[]','{}','fixed',15000,5);
    raise exception 'A weight change saved without confirmation';
  exception when invalid_parameter_value then null;
  end;
  perform public.operations_save_catalog_planning_product(house,product,edit_version,
    product_options||'{"confirm_weight_change":true,"picker_card_appearance":{"key":"brand:aurora","revision":0,"label":"BUO","color":"rose"}}',
    false,'[]','{}','fixed',15000,5);
  if public.operations_product_planning_lead(house)->>product::text is distinct from '5'
    or not exists(select 1 from operations_internal.hq_release_lines l
      where (l.house_id,l.release_id,l.product_id)=(house,sample.id,product) and l.net_weight_g=32000)
  then raise exception 'Lead time did not save or prior dispatch weight was rewritten'; end if;
  if not exists(select 1 from operations_internal.picker_layouts l
    where (l.house_id,l.group_key)=(house,product_group::text)
      and l.cards @> '[{"key":"brand:aurora","appearance":{"label":"BUO","color":"rose"}}]')
    or not exists(select 1 from operations_internal.receiving_units u
      where (u.house_id,u.house_item_id,u.code,u.whole)=(house,product,'stock-whole',true))
  then raise exception 'Shared tile or automatic whole-box setting did not save'; end if;
  select value->>'edit_version' into strict edit_version
  from jsonb_array_elements(public.operations_get_picker_settings(house)) where value->>'id'=product::text;
  begin
    perform public.operations_save_catalog_planning_product(house,product,edit_version,
      product_options||'{"picker_card_appearance":{"key":"brand:aurora","revision":0,"label":"BUO","color":"blue"}}',
      true,'[]','{}','fixed',15000,6);
    raise exception 'An out-of-date shared tile save succeeded';
  exception when invalid_parameter_value then null;
  end;
  if public.operations_product_planning_lead(house)->>product::text is distinct from '5'
  then raise exception 'A failed tile save changed the product lead time'; end if;

  if public.operations_movement_report(house,other_branch,'send',windows)<>'[]'::jsonb
  then raise exception 'Report showed another branch dispatch'; end if;
  begin
    perform public.operations_movement_report(house,outsider,'send',windows);
    raise exception 'Accepted a branch from another House';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_planning_weights(house,outsider);
    raise exception 'Weight planning accepted a branch from another House';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_movement_report(house,hq,'send',windows);
    raise exception 'Non-manager could read the report';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_planning_weights(house,hq);
    raise exception 'Non-manager could read weight planning';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_product_planning_lead(house);
    raise exception 'Non-manager could read item planning rules';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('anon','public.operations_movement_report(uuid,uuid,text,jsonb)','EXECUTE')
  then raise exception 'Anonymous report grant unexpectedly present'; end if;
end;
$test$;
select 'PASS: Hamleg ledger totals, saved kg, complete-day weight planning, manager and branch scope';
rollback;
