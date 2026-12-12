begin;
do $$
declare
  house uuid;
  branch uuid;
  actor uuid;
  product uuid;
  destination uuid;
  release uuid:=gen_random_uuid();
  first_return uuid:=gen_random_uuid();
  second_return uuid:=gen_random_uuid();
  lines jsonb;
  result jsonb;
begin
  select h.id,b.id,r.entity_id into strict house,branch,actor from public.houses h
  join public.branches b on b.house_id=h.id and b.name='HQ'
  join public.house_roles r on r.house_id=h.id and r.role='house_owner'
  where h.slug='agui-local-hr' limit 1;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  product:=public.operations_add_product(house,gen_random_uuid(),'QA Returns Stock','box',null);
  destination:=public.operations_add_hq_destination(house,'QA Returns '||release);
  perform public.operations_receive_stock(house,branch,product,10,gen_random_uuid());
  perform public.operations_release_hq_stock(house,branch,destination,release,
    jsonb_build_array(jsonb_build_object('product',product,'entries','{"base":"5"}'::jsonb)));
  lines:=jsonb_build_array(jsonb_build_object('product',product,'restocked',2,'held',1));
  if operations_internal.stock_on_hand(house,branch,product)<>5 then raise exception 'Fixture release did not deduct stock'; end if;
  if public.operations_record_hq_return(house,release,first_return,'Three arrived',lines)<>first_return
    or public.operations_record_hq_return(house,release,first_return,'Three arrived',lines)<>first_return then
    raise exception 'Restocked quantity, held quantity, or retry was incorrect';
  end if;
  if operations_internal.stock_on_hand(house,branch,product)<>7 then raise exception 'Restock balance %', operations_internal.stock_on_hand(house,branch,product); end if;
  result:=public.operations_hq_return_details(house,release);
  if (result#>>'{lines,0,remaining}')::numeric<>2 then raise exception 'Return did not reserve the held quantity'; end if;
  begin
    perform public.operations_record_hq_return(house,release,second_return,'Too many',lines);
    raise exception 'Accepted a return above the remaining amount';
  exception when check_violation then null;
  end;
  begin
    perform public.operations_record_hq_return(house,release,first_return,'Different retry',lines);
    raise exception 'Accepted changed input on retry';
  exception when unique_violation then null;
  end;
  perform public.operations_record_hq_return(house,release,second_return,'Last two arrived',
    jsonb_build_array(jsonb_build_object('product',product,'restocked',2,'held',0)));
  if operations_internal.stock_on_hand(house,branch,product)<>9 or
    (public.operations_hq_return_details(house,release)#>>'{lines,0,remaining}')::numeric<>0 then
    raise exception 'Final return moved the wrong stock or left an incorrect remainder';
  end if;
  if not public.operations_hq_return_history(house) @> jsonb_build_array(jsonb_build_object(
    'id',first_return,'release',release,'reason','Three arrived','items',jsonb_build_array(jsonb_build_object('restocked',2,'held',1)))) then
    raise exception 'Return history did not preserve release linkage and condition';
  end if;
  if has_table_privilege('authenticated','operations_internal.hq_return_lines','SELECT')
    or has_function_privilege('anon','public.operations_record_hq_return(uuid,uuid,uuid,text,jsonb)','EXECUTE') then
    raise exception 'Return permissions are too broad';
  end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_hq_return_details(house,release);
    raise exception 'Foreign actor read a release';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_record_hq_return(house,release,gen_random_uuid(),'Foreign attempt',lines);
    raise exception 'Foreign actor posted a return';
  exception when insufficient_privilege then null;
  end;
end
$$;
select 'PASS: linked partial return, held stock, caps, replay, history, and access';
rollback;
