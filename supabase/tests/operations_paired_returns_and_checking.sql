-- Rollback-only regression for paired receipt, held decisions, stock and audit.
begin;
do $test$
declare
  h uuid;
  branch uuid;
  other_branch uuid;
  owner uuid;
  receiver uuid:=gen_random_uuid();
  checker uuid:=gen_random_uuid();
  item uuid;
  destination uuid;
  release uuid:=gen_random_uuid();
  other_release uuid:=gen_random_uuid();
  receipt uuid:=gen_random_uuid();
  decision uuid:=gen_random_uuid();
  device uuid;
  token text;
  other_token text;
  lines jsonb;
  state jsonb;
begin
  select b.house_id,b.id,r.entity_id into strict h,branch,owner from public.houses a
    join public.branches b on b.house_id=a.id and b.name='HQ'
    join public.house_roles r on r.house_id=a.id and r.role='house_owner'
    where a.slug='agui-local-hr' limit 1;
  select id into strict other_branch from public.branches where house_id=h and id<>branch limit 1;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  insert into public.employees(id,house_id,branch_id,code,full_name,status)
    values(receiver,h,branch,'QA-'||receiver,'QA Return Receiver','active'),
      (checker,h,branch,'QA-'||checker,'QA Return Checker','active');
  perform public.operations_set_hq_operator_tasks_v2(h,receiver,'482137',false,false,false,true,false);
  perform public.operations_set_hq_operator_tasks_v2(h,checker,'482137',false,false,false,false,true);
  perform public.operations_set_hq_operator_tasks(h,checker,null,false,false,false);
  state:=public.operations_hq_device_setup(h);
  if not state->'people' @> jsonb_build_array(jsonb_build_object('id',checker,'canCheckReturn',true,'canReturn',false))
  then raise exception 'Owner setup or existing permission setter lost the checking grant'; end if;

  token:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,branch,'QA Returns'));
  other_token:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,other_branch,'QA Returns other'));
  select id into strict device from operations_internal.hq_station_devices where house_id=h and session_hash=sha256(convert_to(token,'UTF8'));
  item:=public.operations_add_product(h,gen_random_uuid(),'QA Paired Return Boxes','box',null);
  destination:=public.operations_add_hq_destination(h,'QA Paired Return '||release);
  perform public.operations_receive_stock(h,branch,item,10,gen_random_uuid());
  perform public.operations_receive_stock(h,other_branch,item,2,gen_random_uuid());
  perform public.operations_release_hq_stock(h,branch,destination,release,
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"5"}'::jsonb)));
  perform public.operations_release_hq_stock(h,other_branch,destination,other_release,
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"1"}'::jsonb)));
  lines:=jsonb_build_array(jsonb_build_object('product',item,'restocked',1,'held',3));

  perform set_config('request.jwt.claim.sub','',true);
  if public.operations_paired_returns('foreign-house',token) is not null
    or public.operations_paired_find_releases('agui-local-hr',other_token,'',null) is not null
    or public.operations_paired_find_releases('agui-local-hr',token,'',other_release)->'detail' <> 'null'::jsonb
    or not (public.operations_paired_find_releases('agui-local-hr',token,left(release::text,8),null)->'releases')
      @> jsonb_build_array(jsonb_build_object('id',release)) then
    raise exception 'Release lookup did not enforce matching branch and device';
  end if;
  if public.operations_paired_record_return('agui-local-hr',token,receiver,'000001',release,receipt,'Torn box',lines)->>'status'<>'pin'
    or public.operations_paired_record_return('agui-local-hr',token,checker,'482137',release,receipt,'Torn box',lines)->>'status'<>'forbidden'
  then raise exception 'Accepted wrong PIN or missing return permission'; end if;
  begin
    perform public.operations_paired_record_return('agui-local-hr',token,receiver,'482137',other_release,receipt,'Foreign release',lines);
    raise exception 'Accepted a different branch release';
  exception when insufficient_privilege then null;
  end;
  if operations_internal.stock_on_hand(h,branch,item)<>5 then raise exception 'Invalid return changed stock'; end if;
  state:=public.operations_paired_record_return('agui-local-hr',token,receiver,'482137',release,receipt,'Torn box',lines);
  if state->>'status'<>'saved' then raise exception 'Return was not saved: %',state; end if;
  state:=public.operations_paired_record_return('agui-local-hr',token,receiver,'482137',release,receipt,'Torn box',lines);
  if state->>'id'<>receipt::text or operations_internal.stock_on_hand(h,branch,item)<>6 then raise exception 'Return replay or held stock changed balance'; end if;
  state:=public.operations_paired_returns('agui-local-hr',token);
  if not state->'queue' @> jsonb_build_array(jsonb_build_object('receipt',receipt,'pending',3,'reason','Torn box'))
  then raise exception 'Initial held quantity missing: %',state; end if;

  if public.operations_paired_decide_return('agui-local-hr',token,receiver,'482137',receipt,item,decision,1,1,'One good')->>'status'<>'forbidden'
    or public.operations_paired_decide_return('agui-local-hr',token,checker,'000001',receipt,item,decision,1,1,'One good')->>'status'<>'pin'
    or public.operations_paired_decide_return('agui-local-hr',other_token,checker,'482137',receipt,item,decision,1,1,'One good')->>'status'<>'forbidden'
  then raise exception 'Wrong PIN, permission, or branch could decide held stock'; end if;
  if operations_internal.stock_on_hand(h,branch,item)<>6 then raise exception 'Invalid decision changed stock'; end if;
  state:=public.operations_paired_decide_return('agui-local-hr',token,checker,'482137',receipt,item,decision,1,1,'One good');
  if state->>'status'<>'saved' then raise exception 'Checking decision was not saved: %',state; end if;
  state:=public.operations_paired_decide_return('agui-local-hr',token,checker,'482137',receipt,item,decision,1,1,'One good');
  if state->>'id'<>decision::text or operations_internal.stock_on_hand(h,branch,item)<>7 then
    raise exception 'Write-off, restock, or replay changed the wrong amount'; end if;
  state:=public.operations_paired_returns('agui-local-hr',token);
  if not state->'queue' @> jsonb_build_array(jsonb_build_object('receipt',receipt,'pending',1))
  then raise exception 'Partial checking should leave one box pending'; end if;
  begin
    perform public.operations_paired_decide_return('agui-local-hr',token,checker,'482137',receipt,item,gen_random_uuid(),0,2,'Stale quantity');
    raise exception 'Accepted more than what was left to check';
  exception when check_violation then null;
  end;
  begin
    perform public.operations_paired_decide_return('agui-local-hr',token,checker,'482137',receipt,item,decision,0,1,'Changed replay');
    raise exception 'Accepted a modified retry';
  exception when unique_violation then null;
  end;
  perform public.operations_paired_decide_return('agui-local-hr',token,checker,'482137',receipt,item,gen_random_uuid(),0,1,'Unusable');
  state:=public.operations_paired_returns('agui-local-hr',token);
  if state->'queue' @> jsonb_build_array(jsonb_build_object('receipt',receipt))
    or operations_internal.stock_on_hand(h,branch,item)<>7 or operations_internal.stock_on_hand(h,other_branch,item)<>1 then
    raise exception 'Final write-off did not close the line or changed available stock';
  end if;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  if not public.operations_hq_return_history(h) @> jsonb_build_array(jsonb_build_object('id',receipt,'release',release,'receiver','QA Return Receiver'))
    or not public.operations_hq_return_decision_history(h) @> jsonb_build_array(jsonb_build_object('id',decision,'receipt',receipt,
      'release',release,'checker','QA Return Checker','restocked',1,'writtenOff',1,'reason','One good')) then
    raise exception 'Return or checking history lost attribution or release linkage';
  end if;
  if has_table_privilege('authenticated','operations_internal.hq_return_decisions','SELECT')
    or has_function_privilege('anon','public.operations_set_hq_operator_tasks_v2(uuid,uuid,text,boolean,boolean,boolean,boolean,boolean)','EXECUTE')
    or has_function_privilege('anon','public.operations_hq_return_decision_history(uuid)','EXECUTE') then
    raise exception 'Return decision permissions too broad';
  end if;
  perform public.operations_revoke_hq_device(h,device);
  if public.operations_paired_returns('agui-local-hr',token) is not null
    or public.operations_paired_decide_return('agui-local-hr',token,checker,'482137',receipt,item,gen_random_uuid(),0,1,'Revoked')->>'status'<>'device' then
    raise exception 'Revoked device retained checking access';
  end if;
end;
$test$;
select 'PASS: separate permissions, take-back, held queue, restock, write-off, replay, history and scope';
rollback;
