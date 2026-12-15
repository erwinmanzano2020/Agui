-- Rollback-only coverage for paired branch counts and recent item movements.
begin;
do $test$
declare
  h uuid;
  branch uuid;
  other_branch uuid;
  owner uuid;
  employee uuid:=gen_random_uuid();
  disabled uuid:=gen_random_uuid();
  product uuid;
  outside_product uuid;
  request uuid:=gen_random_uuid();
  empty_count uuid:=gen_random_uuid();
  session text;
  other_session text;
  device uuid;
  data jsonb;
  amounts jsonb:='{"case":{"amount":"1","factor":360,"whole":true},"tray":{"amount":"5","factor":30,"whole":true},"base":{"amount":"2","factor":1,"whole":true}}';
begin
  select w.id,b.id,r.entity_id into strict h,branch,owner from public.houses w
  join public.branches b on b.house_id=w.id and b.name='HQ'
  join public.house_roles r on r.house_id=w.id and r.role='house_owner'
  where w.slug='agui-local-hr' limit 1;
  select id into strict other_branch from public.branches where house_id=h and id<>branch limit 1;
  select hi.id into strict outside_product from public.house_items hi join public.houses w on w.id=hi.house_id
    where w.slug='vvs-local' limit 1;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  insert into public.employees(id,house_id,branch_id,code,full_name,status)
    values(employee,h,branch,'QA-'||employee,'QA Paired Counter','active'),
      (disabled,h,branch,'QA-'||disabled,'QA Send Only','active');
  perform public.operations_set_hq_operator_tasks_v3(h,employee,'482139',false,false,false,false,false,true);
  perform public.operations_set_hq_operator_tasks_v3(h,disabled,'482139',true,false,false,false,false,false);
  session:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,branch,'QA Count'));
  other_session:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,other_branch,'QA Other Count'));
  select id into strict device from operations_internal.hq_station_devices where house_id=h and session_hash=sha256(convert_to(session,'UTF8'));
  product:=public.operations_add_product(h,gen_random_uuid(),'QA Paired Count Eggs','Pcs',null);
  insert into operations_internal.receiving_units(house_id,house_item_id,code,label,base_unit,factor,whole,sort_order)
    values(h,product,'case','Case','Pcs',360,true,1),(h,product,'tray','Tray','Pcs',30,true,2),
      (h,product,'pcs','Pcs','Pcs',1,true,3);
  perform public.operations_receive_stock(h,branch,product,10,gen_random_uuid());
  perform public.operations_receive_stock(h,branch,product,20,gen_random_uuid());
  perform public.operations_receive_stock(h,other_branch,product,101,gen_random_uuid());

  perform set_config('request.jwt.claim.sub','',true);
  data:=public.operations_paired_count_item('agui-local-hr',session,product);
  if data->>'status' is distinct from 'ready' or data#>>'{units,0,code}' is distinct from 'case'
    or (data->>'expected')::numeric is distinct from 30
    or jsonb_array_length(data->'people')<>1 then raise exception 'Bad paired count draft: %',data; end if;
  if public.operations_paired_count_item('vvs-local',session,product) is not null
    or public.operations_paired_count_item('agui-local-hr',session,outside_product) is not null
    or public.operations_paired_stock_item('agui-local-hr',session,outside_product) is not null
    or public.operations_paired_count_item('agui-local-hr',other_session,product)->>'status' is distinct from 'forbidden'
    then raise exception 'Unscoped paired read'; end if;
  data:=public.operations_paired_stock_item('agui-local-hr',session,product);
  if jsonb_array_length(data->'recent') is distinct from 2 or data->'latest' is distinct from data->'recent'->0
    or (data->'recent') @> '[{"quantity":101}]' then raise exception 'Recent movements were missing or crossed branch scope'; end if;
  if public.operations_paired_submit_count('agui-local-hr',session,employee,'000011',request,product,'Pcs',30,amounts)->>'status' is distinct from 'pin'
    or public.operations_paired_submit_count('agui-local-hr',other_session,employee,'482139',request,product,'Pcs',30,amounts)->>'status' is distinct from 'forbidden'
    or public.operations_paired_submit_count('agui-local-hr',session,disabled,'482139',request,product,'Pcs',30,amounts)->>'status' is distinct from 'forbidden'
    then raise exception 'Count accepted invalid PIN, permission or branch'; end if;
  begin
    perform public.operations_paired_submit_count('agui-local-hr',session,employee,'482139',request,product,'Pcs',29,amounts);
    raise exception 'Accepted stale stock';
  exception when sqlstate 'OPC01' then null;
  end;
  begin
    perform public.operations_paired_submit_count('agui-local-hr',session,employee,'482139',request,product,'Pcs',30,
      jsonb_set(amounts,'{case,factor}','300'));
    raise exception 'Accepted stale conversion';
  exception when sqlstate 'OPC01' then null;
  end;
  if public.operations_paired_submit_count('agui-local-hr',session,employee,'482139',request,product,'Pcs',30,amounts)->>'status' is distinct from 'saved'
    or public.operations_paired_submit_count('agui-local-hr',session,employee,'482139',request,product,'Pcs',30,amounts)->>'id' is distinct from request::text
    or operations_internal.stock_on_hand(h,branch,product) is distinct from 30 then
    raise exception 'Count did not stay pending or retry changed stock';
  end if;
  begin
    perform public.operations_paired_submit_count('agui-local-hr',session,employee,'482139',request,product,'Pcs',30,
      '{"base":{"amount":"0","factor":1,"whole":true}}');
    raise exception 'Accepted modified retry';
  exception when unique_violation then null;
  end;
  begin
    perform public.operations_review_physical_count(h,request,true,'Anonymous approval');
    raise exception 'Paired station approved a count';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  if not public.operations_physical_count_workspace(h,branch)->'pending' @> jsonb_build_array(jsonb_build_object(
    'id',request,'countedBy','QA Paired Counter','lines',jsonb_build_array(jsonb_build_object('counted',512))))
  then raise exception 'Manager queue lost attribution or mixed unit quantities'; end if;
  perform public.operations_review_physical_count(h,request,true,'Count verified');
  if operations_internal.stock_on_hand(h,branch,product) is distinct from 512
    or operations_internal.stock_on_hand(h,other_branch,product) is distinct from 101
    then raise exception 'Manager approval posted the wrong adjustment'; end if;
  if public.operations_paired_submit_count('agui-local-hr',session,employee,'482139',empty_count,product,'Pcs',512,
    '{"base":{"amount":"0","factor":1,"whole":true}}')->>'status' is distinct from 'saved' then
    raise exception 'Explicit zero was rejected';
  end if;
  perform public.operations_review_physical_count(h,empty_count,false,'Test rejection');
  perform public.operations_revoke_hq_device(h,device);
  if public.operations_paired_stock_item('agui-local-hr',session,product) is not null
    or public.operations_paired_count_item('agui-local-hr',session,product) is not null
    or public.operations_paired_submit_count('agui-local-hr',session,employee,'482139',request,product,'Pcs',30,amounts)->>'status' is distinct from 'device'
    then raise exception 'Revoked ICC retained access'; end if;
  if has_table_privilege('anon','operations_internal.physical_counts','insert')
    or has_function_privilege('anon','public.operations_set_hq_operator_tasks_v3(uuid,uuid,text,boolean,boolean,boolean,boolean,boolean,boolean)','execute')
    then raise exception 'Direct writes or permission setup are exposed'; end if;
end;
$test$;
select 'PASS paired count, unit conversions, review, retries, PIN and branch scope, revocation, recent movements';
rollback;
