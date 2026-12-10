-- Exercise the three independent paired-device permissions and branch-pinned stock writes.
-- Requires the Agui Local HR seed. All fixtures roll back.
begin;
do $test$
declare
  h uuid;
  branch uuid;
  branch2 uuid;
  owner uuid;
  employee uuid:=gen_random_uuid();
  device uuid;
  token text;
  raw uuid;
  finished uuid;
  destination uuid;
  receipt uuid:=gen_random_uuid();
  job uuid:=gen_random_uuid();
  detail jsonb:='{"source":"own_procurement","document":"none"}';
  incoming jsonb;
  handoff jsonb;
  work jsonb;
  state jsonb;
begin
  select b.house_id,b.id,r.entity_id into strict h,branch,owner from public.houses a
    join public.branches b on b.house_id=a.id join public.house_roles r on r.house_id=a.id
    where a.slug='agui-local-hr' and r.role='house_owner' order by b.name limit 1;
  select id into branch2 from public.branches where house_id=h and id<>branch limit 1;
  if branch2 is null then
    insert into workspace_internal.branch_allowances(house_id,allowance) values(h,2)
      on conflict (house_id) do update set allowance=greatest(workspace_internal.branch_allowances.allowance,2);
    insert into public.branches(house_id,name) values(h,'Station permission QA') returning id into branch2;
  end if;
  -- Isolate permission checks from staff already configured in the local seed.
  update operations_internal.hq_dispatcher_pins set can_receive=false,can_process=false
    where (house_id,branch_id)=(h,branch);
  perform set_config('request.jwt.claim.sub',owner::text,true);
  insert into public.employees(id,house_id,branch_id,code,full_name,status)
    values(employee,h,branch,'QA-'||employee,'QA Operator','active');
  raw:=public.operations_add_product(h,gen_random_uuid(),'Paired QA Material','box',null);
  finished:=public.operations_add_product(h,gen_random_uuid(),'Paired QA Finished','pack',null);
  destination:=public.operations_add_hq_destination(h,'Paired QA Destination '||receipt);
  perform public.operations_set_hq_operator_tasks(h,employee,'482137',false,true,false);
  token:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,branch,'QA Paired'));
  select d.id into strict device from operations_internal.hq_station_devices d
    where d.house_id=h and d.session_hash=sha256(convert_to(token,'UTF8'));
  if has_function_privilege('anon','public.operations_set_hq_operator_tasks(uuid,uuid,text,boolean,boolean,boolean)','EXECUTE')
    or has_function_privilege('authenticated','operations_internal.verify_station_operator(uuid,uuid,uuid,text,text)','EXECUTE')
    or has_function_privilege('authenticated','operations_internal.post_processing_work(uuid,uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,text,text,uuid,uuid,uuid,text)','EXECUTE') then
    raise exception 'Internal authorizers or writers are exposed';
  end if;

  incoming:=jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"5"}'::jsonb));
  handoff:=jsonb_build_object('prepared_by',employee,'checked_by',employee,'handoff_mode','pickup','handoff_to','QA');
  work:=jsonb_build_object('p_work',job,'p_request',gen_random_uuid(),'p_branch',branch,'p_name','Paired batch',
    'p_revision',0,'p_action','progress','p_inputs',jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"2"}'::jsonb)),
    'p_outputs','[]'::jsonb,'p_people',jsonb_build_array(jsonb_build_object('id',employee)));

  perform set_config('request.jwt.claim.sub','',true);
  state:=public.operations_get_paired_tasks('agui-local-hr',token);
  if state->'receiving'->'branches' <> jsonb_build_array(jsonb_build_object('id',branch,'name',(select name from public.branches where id=branch)))
    or state->'processing'<>'null'::jsonb
    or public.operations_get_paired_tasks('foreign-house',token) is not null then
    raise exception 'Paired tasks were not restricted to the configured branch and permission';
  end if;
  if public.operations_hq_device_receive('agui-local-hr',token,employee,'000001',receipt,incoming,detail)->>'status'<>'pin'
    or public.operations_hq_device_release('agui-local-hr',token,employee,'482137',destination,gen_random_uuid(),incoming,handoff)->>'status'<>'forbidden'
    or public.operations_hq_device_process('agui-local-hr',token,employee,'482137',work)->>'status'<>'forbidden'
    or operations_internal.stock_on_hand(h,branch,raw)<>0 then raise exception 'Unapproved task or wrong PIN changed stock'; end if;

  state:=public.operations_hq_device_receive('agui-local-hr',token,employee,'482137',receipt,incoming,detail);
  if state->>'status'<>'received' then raise exception 'Receipt failed: %',state; end if;
  state:=public.operations_hq_device_receive('agui-local-hr',token,employee,'482137',receipt,incoming,detail);
  if state->>'status'<>'received' or operations_internal.stock_on_hand(h,branch,raw)<>5 then raise exception 'Receipt retry did not preserve the stock count'; end if;
  if not exists(select from operations_internal.deliveries d where (d.house_id,d.branch_id,d.id,d.station_device_id,d.operator_employee_id)
    =(h,branch,receipt,device,employee) and d.received_by is null) then raise exception 'Receipt attribution missing'; end if;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform public.operations_set_hq_operator_tasks(h,employee,null,false,false,true);
  perform set_config('request.jwt.claim.sub','',true);
  if public.operations_hq_device_receive('agui-local-hr',token,employee,'482137',gen_random_uuid(),incoming,detail)->>'status'<>'forbidden'
    or public.operations_hq_device_process('agui-local-hr',token,employee,'000001',work)->>'status'<>'pin' then
    raise exception 'Revoked permission or wrong processing PIN accepted';
  end if;
  begin
    perform public.operations_hq_device_process('agui-local-hr',token,employee,'482137',work||jsonb_build_object('p_branch',branch2));
    raise exception 'Paired device could change a different branch';
  exception when insufficient_privilege then null;
  end;
  state:=public.operations_hq_device_process('agui-local-hr',token,employee,'482137',work);
  if state->>'revision'<>'1' then raise exception 'Batch progress failed: %',state; end if;
  state:=public.operations_hq_device_process('agui-local-hr',token,employee,'482137',work);
  if state->>'revision'<>'1' or operations_internal.stock_on_hand(h,branch,raw)<>3 then raise exception 'Batch progress retry did not preserve the stock count'; end if;
  work:=work||jsonb_build_object('p_request',gen_random_uuid(),'p_revision',1,'p_action','ready','p_inputs','[]'::jsonb,
    'p_outputs',jsonb_build_array(jsonb_build_object('product',finished,'entries','{"base":"4"}'::jsonb)));
  state:=public.operations_hq_device_process('agui-local-hr',token,employee,'482137',work);
  if state->>'revision'<>'2' or operations_internal.stock_on_hand(h,branch,finished)<>4 then raise exception 'Ready output did not post'; end if;
  work:=work||jsonb_build_object('p_request',gen_random_uuid(),'p_revision',2,'p_action','complete','p_outputs','[]'::jsonb);
  state:=public.operations_hq_device_process('agui-local-hr',token,employee,'482137',work);
  if state->>'revision'<>'3' or operations_internal.stock_on_hand(h,branch,finished)<>4
    or operations_internal.stock_on_hand(h,branch2,finished)<>0 then raise exception 'Finishing duplicated or misplaced output'; end if;
  state:=public.operations_get_paired_tasks('agui-local-hr',token);
  if not state->'processing'->'work' @> jsonb_build_array(jsonb_build_object('id',job,'status','finished',
    'events',jsonb_build_array(jsonb_build_object('actor','QA Operator')))) then raise exception 'Paired batch history missing the actor'; end if;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform public.operations_set_hq_operator_tasks(h,employee,null,true,false,true);
  perform set_config('request.jwt.claim.sub','',true);
  incoming:=jsonb_build_array(jsonb_build_object('product',raw,'entries','{"base":"1"}'::jsonb));
  begin
    perform public.operations_hq_device_release_checked('agui-local-hr',token,employee,'482137',
      destination,gen_random_uuid(),incoming,handoff||jsonb_build_object('checked_by',gen_random_uuid()));
    raise exception 'Paired dispatch approved with a different checker';
  exception when invalid_parameter_value then null;
  end;
  state:=public.operations_hq_device_release_checked('agui-local-hr',token,employee,'000001',
    destination,gen_random_uuid(),incoming,handoff);
  if state->>'status'<>'pin' or operations_internal.stock_on_hand(h,branch,raw)<>3 then
    raise exception 'Wrong PIN changed paired dispatch stock';
  end if;
  state:=public.operations_hq_device_release_checked('agui-local-hr',token,employee,'482137',
    destination,gen_random_uuid(),incoming,handoff);
  if state->>'status'<>'released' or operations_internal.stock_on_hand(h,branch,raw)<>2 then
    raise exception 'Verified checker could not dispatch: %',state;
  end if;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform public.operations_revoke_hq_device(h,device);
  if public.operations_get_paired_tasks('agui-local-hr',token) is not null
    or public.operations_hq_device_process('agui-local-hr',token,employee,'482137',work)->>'status'<>'device' then
    raise exception 'Revoked device retained processing access';
  end if;
end;
$test$;
select 'PASS: separate task permissions, wrong PIN, branch isolation, receipt replay, staged processing, attribution, and revocation';
rollback;
