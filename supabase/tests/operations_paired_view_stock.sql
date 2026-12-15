-- Isolate paired stock detail and reconcile held quantities with available balances.
begin;
do $test$
declare
  h uuid;
  branch uuid;
  other_branch uuid;
  owner uuid;
  item uuid;
  archived uuid;
  foreign_product uuid;
  destination uuid;
  release uuid:=gen_random_uuid();
  job uuid:=gen_random_uuid();
  token text;
  other_token text;
  device uuid;
  snapshot jsonb;
begin
  select a.id,b.id,r.entity_id into strict h,branch,owner from public.houses a
    join public.branches b on b.house_id=a.id and b.name='HQ'
    join public.house_roles r on r.house_id=a.id and r.role='house_owner'
    where a.slug='agui-local-hr' limit 1;
  select id into strict other_branch from public.branches where house_id=h and id<>branch limit 1;
  select i.id into strict foreign_product from public.house_items i join public.houses a on a.id=i.house_id
    where a.slug='vvs-local' limit 1;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  item:=public.operations_add_product(h,gen_random_uuid(),'QA View Stock Boxes','box',null);
  archived:=public.operations_add_product(h,gen_random_uuid(),'QA Hidden Stock Boxes','box',null);
  perform public.operations_change_product_lifecycle(h,archived,'archive');
  perform public.operations_receive_stock(h,branch,item,10,gen_random_uuid());
  destination:=public.operations_add_hq_destination(h,'QA View Stock Destination '||release);
  perform public.operations_release_hq_stock(h,branch,destination,release,
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"4"}'::jsonb)));
  token:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,branch,'QA Stock Viewer'));
  other_token:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,other_branch,'QA Stock Viewer other'));
  snapshot:=public.operations_paired_stock_item('agui-local-hr',token,item);
  if not snapshot @> jsonb_build_object('latest',jsonb_build_object('label','Sent','quantity',4,'unit','box',
    'destination','QA View Stock Destination '||release)) then raise exception 'Dispatch detail missing: %',snapshot; end if;

  perform public.operations_change_processing_work(h,job,gen_random_uuid(),branch,null,'QA View Stock Batch',0,'progress',
    jsonb_build_array(jsonb_build_object('product',item,'entries','{"base":"1"}'::jsonb)),'[]','[{"id":"self"}]','','');
  perform public.operations_record_hq_return(h,release,gen_random_uuid(),'QA Hold',jsonb_build_array(
    jsonb_build_object('product',item,'restocked',0,'held',2)));
  -- A later delivery in a different branch cannot replace HQ's latest movement.
  perform public.operations_receive_stock(h,other_branch,item,50,gen_random_uuid());
  perform set_config('request.jwt.claim.sub','',true);
  snapshot:=public.operations_paired_stock_item('agui-local-hr',token,item);
  if not snapshot @> '{"processing":[{"quantity":1,"unit":"box"}],"checking":[{"quantity":2,"unit":"box"}],
    "latest":{"label":"Returned","quantity":2,"unit":"box"}}'::jsonb
    or operations_internal.stock_on_hand(h,branch,item)<>5 then
    raise exception 'Stock viewer holdings or latest movement disagreed with the ledger: %',snapshot;
  end if;
  snapshot:=public.operations_paired_stock_item('agui-local-hr',other_token,item);
  if not snapshot @> '{"processing":[],"checking":[],"latest":{"label":"Received","quantity":50}}'::jsonb then
    raise exception 'Different branch stock leaked into detail: %',snapshot;
  end if;
  snapshot:=public.operations_paired_stock_forecast('agui-local-hr',token);
  if not coalesce((snapshot->'products'->item::text) ? 'dailyUse',false)
    or (snapshot->'products'->item::text->>'available')::numeric is distinct from 5
    or (public.operations_paired_stock_forecast('agui-local-hr',other_token)->'products'->item::text->>'available')::numeric is distinct from 50
    or (snapshot->'products') ? foreign_product::text
    or public.operations_paired_stock_forecast('vvs-local',token) is not null
    or public.operations_paired_stock_forecast('agui-local-hr',null) is not null then
    raise exception 'Paired forecast omitted the usage field or crossed its scope';
  end if;
  if public.operations_paired_stock_item('agui-local-hr',token,foreign_product) is not null
    or public.operations_paired_stock_item('vvs-local',token,item) is not null
    or public.operations_paired_stock_item('agui-local-hr',null,item) is not null
    or public.operations_paired_stock_item('agui-local-hr',token,archived) is not null then
    raise exception 'Foreign, archived or unpaired access succeeded';
  end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  select id into strict device from operations_internal.hq_station_devices where house_id=h and session_hash=sha256(convert_to(token,'UTF8'));
  perform public.operations_revoke_hq_device(h,device);
  if public.operations_paired_stock_item('agui-local-hr',token,item) is not null then raise exception 'Revoked device can still view details'; end if;
end;
$test$;
select 'PASS: paired View Stock, available units, held quantities, latest dispatch, cross-branch isolation and revocation';
rollback;
