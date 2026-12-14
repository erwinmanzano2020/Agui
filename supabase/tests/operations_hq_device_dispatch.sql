-- All station credentials, stock and dispatches are rolled back.
begin;
do $$
declare
  house uuid;
  branch uuid;
  other_branch uuid:=gen_random_uuid();
  owner uuid;
  employee uuid:=gen_random_uuid();
  unapproved uuid:=gen_random_uuid();
  product uuid;
  destination uuid;
  code text;
  token text;
  station uuid;
  request uuid:=gen_random_uuid();
  bad_request uuid:=gen_random_uuid();
  signed_request uuid:=gen_random_uuid();
  lines jsonb;
  handoff jsonb;
  result jsonb;
  printed jsonb;
  paired_copy jsonb;
  original_branch_name text;
  other_token text;
begin
  select h.id,b.id,r.entity_id into strict house,branch,owner
  from public.houses h join public.branches b on b.house_id=h.id
  join public.house_roles r on r.house_id=h.id and r.role='house_owner'
  where h.slug='agui-local-hr'
  order by (b.name='Main Branch') desc, b.id
  limit 1;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  insert into workspace_internal.branch_allowances(house_id,allowance)
  select house,count(*)+1 from public.branches b where b.house_id=house
  on conflict (house_id) do update set allowance=greatest(workspace_internal.branch_allowances.allowance,excluded.allowance);
  insert into public.branches(id,house_id,name) values(other_branch,house,'QA Other HQ Branch');
  insert into public.employees(id,house_id,branch_id,code,full_name)
  values(employee,house,branch,'QA-HQ-'||employee,'QA Dispatcher'),
    (unapproved,house,branch,'QA-HQ-'||unapproved,'QA Unapproved');
  product:=public.operations_add_product(house,gen_random_uuid(),'QA Shared Station Stock','box',null);
  destination:=public.operations_add_hq_destination(house,'QA Shared Station Destination '||request);
  perform public.operations_receive_stock(house,branch,product,10,gen_random_uuid());
  perform public.operations_receive_stock(house,other_branch,product,99,gen_random_uuid());
  perform public.operations_set_hq_dispatcher_pin(house,employee,'390681');
  code:=public.operations_create_hq_device(house,branch,'QA Desktop');
  select d.id into strict station from operations_internal.hq_station_devices d
  where d.house_id=house and d.pairing_hash=sha256(convert_to(code,'UTF8'));

  if not has_function_privilege('anon','public.operations_hq_device_release(text,text,uuid,text,uuid,uuid,jsonb,jsonb)','EXECUTE')
     or not has_function_privilege('anon','public.operations_hq_device_release_receipt(text,text,uuid,text,uuid,uuid,jsonb,jsonb)','EXECUTE')
     or has_function_privilege('anon','public.operations_release_hq_stock_receipt(uuid,uuid,uuid,uuid,jsonb,jsonb)','EXECUTE')
     or has_function_privilege('anon','public.operations_hq_device_setup(uuid)','EXECUTE')
     or has_function_privilege('anon','operations_internal.post_hq_release(uuid,uuid,uuid,uuid,jsonb,jsonb,uuid,uuid,uuid,text)','EXECUTE')
     or has_function_privilege('authenticated','operations_internal.hq_catalog(uuid)','EXECUTE')
     or has_table_privilege('authenticated','operations_internal.hq_dispatcher_pins','SELECT') then
    raise exception 'Unexpected station grants';
  end if;
  if public.operations_pair_hq_device('another-house',code) is not null then raise exception 'Cross-House pair'; end if;
  token:=public.operations_pair_hq_device('agui-local-hr',code);
  if token is null or public.operations_pair_hq_device('agui-local-hr',code) is not null then
    raise exception 'Pairing did not enforce one-time use';
  end if;
  if public.operations_get_hq_device('another-house',token) is not null then raise exception 'Cross-House read'; end if;
  perform public.save_workspace_brand_theme(house,'amber','{}');
  if public.get_workspace_brand_theme(house) is distinct from 'amber' then raise exception 'Owner could not read saved theme'; end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if public.get_workspace_brand_theme(house) is not null then raise exception 'Foreign actor could read branding preference'; end if;
  begin
    perform public.save_workspace_brand_theme(house,'ocean','{}');
    raise exception 'Foreign actor could change branding preference';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  if public.operations_get_hq_device('agui-local-hr',token)#>>'{branding,theme}' is distinct from 'amber' then
    raise exception 'Paired device did not receive the current House theme';
  end if;
  if public.operations_get_hq_device('agui-local-hr',token)->'balances'
    @> jsonb_build_array(jsonb_build_object('branch_id',other_branch)) then raise exception 'Cross-branch stock read'; end if;
  if public.operations_get_hq_device('agui-local-hr',token)->'dispatchers'
      @> jsonb_build_array(jsonb_build_object('id',unapproved))
    or not (public.operations_get_hq_device('agui-local-hr',token)->'dispatchers'
      @> jsonb_build_array(jsonb_build_object('id',employee))) then raise exception 'Incorrect dispatcher choices'; end if;
  lines:=jsonb_build_array(jsonb_build_object('product',product,'entries','{"base":"2"}'::jsonb));
  handoff:=jsonb_build_object('prepared_by',employee,'checked_by',employee,'handoff_mode','pickup','handoff_to','QA Pickup');

  -- A well-formed wrong PIN, a valid PIN for an unapproved employee, and cross-House access all leave stock untouched.
  perform set_config('request.jwt.claim.sub','',true);
  if public.operations_hq_device_release_receipt('agui-local-hr',token,employee,'000001',destination,bad_request,lines,handoff)->>'status' <> 'pin'
    or public.operations_hq_device_release_receipt('agui-local-hr',token,unapproved,'390681',destination,bad_request,lines,handoff)->>'status' <> 'forbidden'
    or public.operations_hq_device_release_receipt('another-house',token,employee,'390681',destination,bad_request,lines,handoff)->>'status' <> 'device'
    or operations_internal.stock_on_hand(house,branch,product)<>10
    or exists(select 1 from operations_internal.hq_releases r where r.house_id=house and r.id=bad_request) then
    raise exception 'Rejected release changed inventory or its history';
  end if;

  for attempt in 1..4 loop
    result:=public.operations_hq_device_release('agui-local-hr',token,employee,'000001',destination,bad_request,lines,handoff);
    if result->>'status'<>'pin' then raise exception 'Unexpected PIN attempt result: %',result; end if;
  end loop;
  if public.operations_hq_device_release('agui-local-hr',token,employee,'390681',destination,bad_request,lines,handoff)->>'status'<>'locked'
    or operations_internal.stock_on_hand(house,branch,product)<>10 then raise exception 'PIN throttle did not lock'; end if;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform public.operations_set_hq_dispatcher_pin(house,employee,'390681');
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.operations_hq_device_release('agui-local-hr',token,employee,'390681',destination,bad_request,
      jsonb_build_array(jsonb_build_object('product',product,'entries','{"base":"11"}'::jsonb)),handoff);
    raise exception 'Used stock from another branch';
  exception when check_violation then null;
  end;
  if operations_internal.stock_on_hand(house,branch,product)<>10
    or operations_internal.stock_on_hand(house,other_branch,product)<>99 then raise exception 'Branch deduction changed after rejection'; end if;
  result:=public.operations_hq_device_release('agui-local-hr',token,employee,'390681',destination,request,lines,handoff);
  if result->>'id' is distinct from request::text or operations_internal.stock_on_hand(house,branch,product)<>8 then
    raise exception 'Approved dispatch did not post once: %', result;
  end if;
  result:=public.operations_hq_device_release_receipt('agui-local-hr',token,employee,'390681',destination,request,lines,handoff);
  if result->>'id' is distinct from request::text or operations_internal.stock_on_hand(house,branch,product)<>8 then
    raise exception 'Retry duplicated the release';
  end if;
  if not exists(select 1 from operations_internal.hq_releases r where r.house_id=house and r.id=request
    and r.released_at=(result->>'released_at')::timestamptz and r.destination_name=result->>'destination') then
    raise exception 'Receipt did not use the original release time and destination';
  end if;
  if not exists(select 1 from operations_internal.hq_releases r where r.house_id=house and r.id=request
    and r.receiving_mode='record_only' and r.station_device_id=station
    and r.dispatcher_employee_id=employee and r.dispatcher_name='QA Dispatcher' and r.released_by is null) then
    raise exception 'Station attribution missing';
  end if;

  paired_copy:=public.operations_paired_last_release_receipt('agui-local-hr',token);
  select name into strict original_branch_name from public.branches where (house_id,id)=(house,branch);
  if paired_copy->>'status' is distinct from 'found'
    or paired_copy#>>'{receipt,id}' is distinct from request::text
    or paired_copy#>>'{receipt,released_at}' is distinct from result->>'released_at'
    or paired_copy#>>'{receipt,destination}' is distinct from result->>'destination'
    or paired_copy#>>'{receipt,handoff,to}' is distinct from 'QA Pickup'
    or paired_copy#>>'{receipt,handoff,prepared_by}' is distinct from 'QA Dispatcher'
    or paired_copy#>>'{receipt,handoff,checked_by}' is distinct from 'QA Dispatcher'
    or paired_copy#>>'{receipt,lines,0,display}' is distinct from '2 box'
    or paired_copy#>>'{receipt,lines,0,name}' is distinct from 'QA Shared Station Stock'
    or public.operations_paired_last_release_receipt('another-house',token)->>'status' is distinct from 'device'
  then raise exception 'Reprint did not preserve the original details or device scope'; end if;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  code:=public.operations_create_hq_device(house,branch,'QA Other Desktop');
  other_token:=public.operations_pair_hq_device('agui-local-hr',code);
  update public.branches set name='QA Renamed Branch' where (house_id,id)=(house,branch);
  printed:=public.operations_saved_release_receipt(house,request);
  if printed is distinct from paired_copy->'receipt'
    or printed->>'branch' is distinct from original_branch_name
    or public.operations_paired_last_release_receipt('agui-local-hr',other_token)->>'status' is distinct from 'empty'
    or public.operations_paired_last_release_receipt('agui-local-hr',token) is distinct from paired_copy
    or operations_internal.stock_on_hand(house,branch,product)<>8
    or (select count(*) from operations_internal.hq_release_lines l where (l.house_id,l.release_id)=(house,request))<>1
  then raise exception 'Reprint changed the original receipt, moved stock, or exposed another device receipt'; end if;
  update public.branches set name=original_branch_name where (house_id,id)=(house,branch);

  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_saved_release_receipt(house,request);
    raise exception 'Outside actor could reprint an unrelated business receipt';
  exception when insufficient_privilege then null;
  end;
  if has_function_privilege('anon','public.operations_saved_release_receipt(uuid,uuid)','EXECUTE') then
    raise exception 'Anonymous manager receipt access granted';
  end if;

  perform set_config('request.jwt.claim.sub',owner::text,true);
  if not public.operations_set_hq_dispatcher_pin(house,employee,null) then raise exception 'Permission removal failed'; end if;
  if public.operations_hq_device_release('agui-local-hr',token,employee,'390681',destination,bad_request,lines,handoff)->>'status'<>'forbidden'
    or operations_internal.stock_on_hand(house,branch,product)<>8 then raise exception 'Revoked dispatcher posted'; end if;
  if not public.operations_revoke_hq_device(house,station) then raise exception 'Device removal failed'; end if;
  if public.operations_get_hq_device('agui-local-hr',token) is not null
    or public.operations_paired_last_release_receipt('agui-local-hr',token)->>'status' is distinct from 'device'
    or public.operations_hq_device_release('agui-local-hr',token,employee,'390681',destination,bad_request,lines,handoff)->>'status'<>'device'
    or operations_internal.stock_on_hand(house,branch,product)<>8 then raise exception 'Revoked device retained access'; end if;

  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_release_hq_stock_receipt(house,branch,destination,signed_request,lines,handoff);
    raise exception 'Outside actor could release or obtain a receipt';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  result:=public.operations_release_hq_stock_receipt(house,branch,destination,signed_request,lines,handoff);
  if result is distinct from public.operations_release_hq_stock_receipt(house,branch,destination,signed_request,lines,handoff)
    or operations_internal.stock_on_hand(house,branch,product)<>6
    or not exists(select 1 from operations_internal.hq_releases r where r.house_id=house and r.id=signed_request
      and r.released_at=(result->>'released_at')::timestamptz and r.destination_name=result->>'destination') then
    raise exception 'Signed-in receipt changed across retry or used different release metadata';
  end if;

end;
$$;
rollback;
