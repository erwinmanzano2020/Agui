-- Local integration test with the Agui Local HR fixture. All writes roll back.
begin;
do $$
declare
  h uuid;
  b uuid;
  other_branch uuid;
  owner_id uuid;
  staff_id uuid:=gen_random_uuid();
  product_id uuid;
  weighted_product uuid;
  weighted_count uuid:=gen_random_uuid();
  first_count uuid:=gen_random_uuid();
  stale_count uuid:=gen_random_uuid();
  zero_count uuid:=gen_random_uuid();
  lines jsonb;
  state jsonb;
begin
  select w.id,r.entity_id into strict h,owner_id from public.houses w
    join public.house_roles r on r.house_id=w.id
    where w.slug='agui-local-hr' and r.role='house_owner' limit 1;
  select id into strict b from public.branches where house_id=h order by name limit 1;
  select id into other_branch from public.branches where house_id=h and id<>b limit 1;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  product_id:=public.operations_add_product(h,gen_random_uuid(),'Physical Count Test','box',null);
  perform public.operations_receive_stock(h,b,product_id,10,gen_random_uuid());

  insert into public.entities(id,display_name) values(staff_id,'Count Tester');
  insert into public.house_roles(house_id,entity_id,role) values(h,staff_id,'house_staff');
  insert into public.employees(house_id,branch_id,entity_id,code,full_name,status)
    values(h,b,staff_id,'COUNT-'||staff_id,'Count Tester','active');
  perform set_config('request.jwt.claim.sub',staff_id::text,true);
  state:=public.operations_physical_count_workspace(h,b);
  if state->>'canManage'<>'false' or state->'pending'<>'[]'::jsonb
     or not state->'products' @> jsonb_build_array(jsonb_build_object('id',product_id,'expected',10))
  then raise exception 'Staff count is not branch scoped'; end if;
  if other_branch is not null then
    begin
      perform public.operations_physical_count_workspace(h,other_branch);
      raise exception 'Staff could open another branch';
    exception when insufficient_privilege then null;
    end;
  end if;

  lines:=jsonb_build_array(jsonb_build_object('product',product_id,'unit','box','expected',10,'counted',8));
  perform public.operations_submit_physical_count(h,b,first_count,lines);
  perform public.operations_submit_physical_count(h,b,first_count,lines);
  if operations_internal.stock_on_hand(h,b,product_id)<>10 then raise exception 'Pending count changed stock'; end if;
  begin
    perform public.operations_review_physical_count(h,first_count,true,'Test');
    raise exception 'Staff could approve physical count';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if public.operations_review_physical_count(h,first_count,true,'Missing two boxes')<>'posted'
  then raise exception 'Manager could not approve the count'; end if;
  perform public.operations_review_physical_count(h,first_count,true,'Retry');
  if operations_internal.stock_on_hand(h,b,product_id)<>8 then raise exception 'Approval failed or applied twice'; end if;
  if not public.operations_physical_count_history(h) @> jsonb_build_array(jsonb_build_object(
    'id',first_count,'reason','Missing two boxes','items',jsonb_build_array(jsonb_build_object('expected',10,'counted',8))))
  then raise exception 'Movement history is missing the approved count'; end if;

  lines:=jsonb_build_array(jsonb_build_object('product',product_id,'unit','box','expected',8,'counted',7));
  perform public.operations_submit_physical_count(h,b,stale_count,lines);
  perform public.operations_receive_stock(h,b,product_id,1,gen_random_uuid());
  begin
    perform public.operations_review_physical_count(h,stale_count,true,'Stale count');
    raise exception 'Stale count overwrote newer stock';
  exception when sqlstate 'OPC01' then null;
  end;
  perform public.operations_review_physical_count(h,stale_count,false,'Recount after receiving');
  if operations_internal.stock_on_hand(h,b,product_id)<>9 then raise exception 'Rejected count changed stock'; end if;

  lines:=jsonb_build_array(jsonb_build_object('product',product_id,'unit','box','expected',9,'counted',0));
  perform public.operations_submit_physical_count(h,b,zero_count,lines);
  perform public.operations_review_physical_count(h,zero_count,true,'Empty shelf verified');
  if operations_internal.stock_on_hand(h,b,product_id)<>0 then raise exception 'Zero count was not applied'; end if;
  weighted_product:=public.operations_add_product(h,gen_random_uuid(),'Physical Count By Weight','kg',null);
  insert into operations_internal.receiving_units(house_id,house_item_id,code,label,base_unit,factor,whole,sort_order)
    values(h,weighted_product,'bag','Bag','kg',1,true,1);
  lines:=jsonb_build_array(jsonb_build_object('product',weighted_product,'unit','kg','expected',0,'counted',2.5));
  perform public.operations_submit_physical_count(h,b,weighted_count,lines);
  perform public.operations_review_physical_count(h,weighted_count,true,'Weighed remaining stock');
  if operations_internal.stock_on_hand(h,b,weighted_product)<>2.5 then raise exception 'Whole bags prevented a fractional kg count'; end if;
  insert into operations_internal.receiving_units(house_id,house_item_id,code,label,base_unit,factor,whole,sort_order)
    values(h,weighted_product,'kg','KG','kg',1,true,0);
  if not exists(select 1 from operations_internal.physical_count_products(h,b) where id=weighted_product and whole)
  then raise exception 'Whole stock unit was not enforced'; end if;
  if has_function_privilege('anon','public.operations_submit_physical_count(uuid,uuid,uuid,jsonb)','execute')
     or has_table_privilege('authenticated','operations_internal.physical_counts','insert')
  then raise exception 'Count writes are directly exposed'; end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_physical_count_workspace(h,b);
    raise exception 'Outsider opened a count';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PASS: branch scope, pending and rejected counts, approval, retry, audit, stale movements, zero, and fractional stock units';
rollback;
