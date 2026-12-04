-- Fixtures and all stock movements roll back.
begin;
create temp table processing_test as
select h.id house_id,b.id branch_id,h.guild_id,h.house_type,
  gen_random_uuid() as owner_id, gen_random_uuid() as other_owner, gen_random_uuid() as other_house,
  gen_random_uuid() as staff_id, gen_random_uuid() as unassigned_id
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='Main Branch';
insert into public.entities(id,display_name)
select owner_id,'Processing owner' from processing_test
union all select other_owner,'Other owner' from processing_test
union all select staff_id,'Processing staff' from processing_test
union all select unassigned_id,'Unassigned staff' from processing_test;
insert into public.houses(id,guild_id,slug,name,house_type)
select other_house,guild_id,'processing-qa-'||other_house,'Processing QA House',house_type from processing_test;
insert into public.house_roles(house_id,entity_id,role)
select house_id,owner_id,'house_owner' from processing_test
union all select other_house,other_owner,'house_owner' from processing_test
union all select house_id,staff_id,'house_staff' from processing_test
union all select house_id,unassigned_id,'house_staff' from processing_test;
insert into public.employees(house_id,entity_id,branch_id,full_name,status)
select house_id,staff_id,branch_id,'Processing staff','active' from processing_test;
grant select on processing_test to authenticated;
do $$
begin
  if has_function_privilege('anon','public.operations_post_processing(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.processing_batches','SELECT') then
    raise exception 'Processing grants are too broad';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t processing_test%rowtype;
  pork uuid;
  carabeef uuid;
  extra uuid;
  template_id uuid;
  destination uuid;
  batch uuid := gen_random_uuid();
  material jsonb;
  output jsonb := '{"base":"275"}';
  people jsonb := '[{"id":"self"},{"name":"Temporary helper"}]';
  data jsonb;
begin
  select * into strict t from processing_test;
  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  pork := public.operations_add_product(t.house_id,gen_random_uuid(),'Pork Heart QA','box',null);
  carabeef := public.operations_add_product(t.house_id,gen_random_uuid(),'CaraBeef QA','pack',null);
  extra := public.operations_add_product(t.house_id,gen_random_uuid(),'Wrong Material QA','piece',null);
  perform public.operations_receive_stock(t.house_id,t.branch_id,pork,30,gen_random_uuid());
  perform public.operations_set_processing_only(t.house_id,pork,true);
  template_id := public.operations_create_processing_template(t.house_id,'Make CaraBeef QA',carabeef,array[pork]);
  destination := public.operations_add_hq_destination(t.house_id,'Processing QA destination');
  if public.operations_get_hq_dispatch(t.house_id)->'products' @> jsonb_build_array(jsonb_build_object('id',pork))
    or not public.operations_get_picker(t.house_id)->'products' @> jsonb_build_array(jsonb_build_object('id',pork)) then
    raise exception 'Processing-only material either disappeared from receiving or remained in Send';
  end if;
  begin
    perform public.operations_release_hq_stock(t.house_id,t.branch_id,destination,gen_random_uuid(),
      jsonb_build_array(jsonb_build_object('product',pork,'entries','{"base":"1"}'::jsonb)));
    raise exception 'Old Send draft released a processing-only product';
  exception when invalid_parameter_value then
    if sqlerrm not like '%reserved for processing%' then raise; end if;
  end;
  material := jsonb_build_array(jsonb_build_object('product',pork,'entries','{"base":"29"}'::jsonb));
  perform set_config('request.jwt.claim.sub',t.unassigned_id::text,true);
  begin
    perform public.operations_post_processing(t.house_id,t.branch_id,batch,template_id,material,output,people);
    raise exception 'Unassigned staff posted a batch';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',t.staff_id::text,true);
  begin
    perform public.operations_create_processing_template(t.house_id,'Staff template',carabeef,array[pork]);
    raise exception 'Staff created a template';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_post_processing(t.house_id,t.branch_id,batch,template_id,
      jsonb_build_array(jsonb_build_object('product',extra,'entries','{"base":"1"}'::jsonb)),output,people);
    raise exception 'Accepted a material outside the template';
  exception when invalid_parameter_value then null;
  end;
  if public.operations_post_processing(t.house_id,t.branch_id,batch,template_id,material,output,people) <> batch
    or public.operations_post_processing(t.house_id,t.branch_id,batch,template_id,material,output,people) <> batch then
    raise exception 'Save or retry returned the wrong batch';
  end if;
  begin
    perform public.operations_post_processing(t.house_id,t.branch_id,batch,template_id,material,'{"base":"1"}',people);
    raise exception 'Changed replay posted';
  exception when unique_violation then null;
  end;
  begin
    perform public.operations_post_processing(t.house_id,t.branch_id,gen_random_uuid(),template_id,material,output,people);
    raise exception 'Posted with insufficient raw stock';
  exception when check_violation then null;
  end;
  data := public.operations_get_processing(t.house_id);
  if (select count(*) from jsonb_array_elements(data->'history') b where b->>'id'=batch::text) <> 1
    or not data->'history' @> jsonb_build_array(
    jsonb_build_object('id',batch,'processors',jsonb_build_array('Processing staff','Temporary helper'),
      'lines','[{"quantity":-29,"unit":"box"},{"quantity":275,"unit":"pack"}]'::jsonb)) then
    raise exception 'Processing history did not reconcile';
  end if;

  perform set_config('request.jwt.claim.sub',t.owner_id::text,true);
  data := public.operations_inventory_deliveries(t.house_id);
  if not data->'balances' @> jsonb_build_array(jsonb_build_object('house_item_id',pork,'quantity',1),
      jsonb_build_object('house_item_id',carabeef,'quantity',275))
    or data->'deliveries' @> '[{"lines":[{"product_name":"CaraBeef QA"}]}]' then
    raise exception 'Processing did not update balance or was counted as a delivery';
  end if;
  perform public.operations_release_hq_stock(t.house_id,t.branch_id,destination,gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product',carabeef,'entries','{"base":"5"}'::jsonb)));
  if not public.operations_inventory_deliveries(t.house_id)->'balances' @> jsonb_build_array(
    jsonb_build_object('house_item_id',carabeef,'quantity',270)) then
    raise exception 'Send did not consume finished stock';
  end if;
  if public.operations_product_lifecycle(t.house_id) @> jsonb_build_array(jsonb_build_object('id',carabeef,'can_delete',true)) then
    raise exception 'Finished product can be deleted despite processing history';
  end if;
  perform set_config('request.jwt.claim.sub',t.other_owner::text,true);
  if public.operations_get_processing(t.other_house)->'history' <> '[]'::jsonb then
    raise exception 'Other House saw the processing batch';
  end if;
  begin
    perform public.operations_create_processing_template(t.other_house,'Other House template',carabeef,array[pork]);
    raise exception 'Accepted cross-House products';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
reset role;
rollback;
