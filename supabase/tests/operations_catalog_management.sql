-- Rollback-only test for shared options, atomic catalog edits, and a zero-unit correction.
begin;
do $test$
declare
  h uuid;
  b uuid;
  owner_id uuid;
  group_id_value uuid:=gen_random_uuid();
  first_product uuid;
  second_product uuid;
  test_count uuid:=gen_random_uuid();
  test_template uuid:=gen_random_uuid();
  test_schedule uuid:=gen_random_uuid();
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  first_row jsonb;
  second_row jsonb;
  changes jsonb;
  history jsonb;
  session_value text;
  result jsonb;
begin
  select h0.id,b0.id,r.entity_id into strict h,b,owner_id
  from public.houses h0 join public.branches b0 on (b0.house_id,b0.name)=(h0.id,'HQ')
  join public.house_roles r on (r.house_id,r.role)=(h0.id,'house_owner') where h0.slug='agui-local-hr' limit 1;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if not public.operations_add_catalog_choice(h,'department','','QA Cold')
    or not public.operations_add_catalog_choice(h,'category','QA Cold','QA Meat')
    or public.operations_add_catalog_choice(h,'category','qa cold','qa meat')
    or not public.operations_add_catalog_choice(h,'unit','','QA Bin') then
    raise exception 'Catalog option addition or duplicate handling failed';
  end if;
  if not (public.operations_catalog_choices(h) @> '[{"kind":"category","parent":"qa cold","label":"QA Meat"}]')
    or has_table_privilege('anon','operations_internal.catalog_choices','SELECT')
    or has_function_privilege('anon','public.operations_bulk_edit_catalog(uuid,jsonb)','EXECUTE') then
    raise exception 'Catalog scope or roles failed';
  end if;
  insert into operations_internal.catalog_groups(house_id,id,department,category,name,card_by)
    values(h,group_id_value,'QA Cold','QA Meat','QA Catalog Variants','form');
  first_product:=public.operations_create_catalog_variant(h,gen_random_uuid(),jsonb_build_object(
    'group_id',group_id_value,'name','QA Aurora','brand','QA Aurora','form','Sliced #3','pack_format','Box','unit','piece'),
    true,'[]');
  second_product:=public.operations_create_catalog_variant(h,gen_random_uuid(),jsonb_build_object(
    'group_id',group_id_value,'name','QA AJC','brand','QA AJC','form','Sliced #3','pack_format','Box','unit','Box'),
    true,'[{"label":"Case","factor":"10","whole":true}]');
  select value into strict first_row from jsonb_array_elements(operations_internal.picker_settings(h)) where value->>'id'=first_product::text;
  select value into strict second_row from jsonb_array_elements(operations_internal.picker_settings(h)) where value->>'id'=second_product::text;
  changes:=jsonb_build_array(
    jsonb_build_object('id',first_product,'version',first_row->>'edit_version','group_id',group_id_value,
      'name','QA Aurora updated','brand','QA Aurora','form','Sliced #3','pack_format','Box','sku','QA-AURORA'),
    jsonb_build_object('id',second_product,'version',second_row->>'edit_version','group_id',group_id_value,
      'name','QA AJC updated','brand','QA AJC','form','Sliced #3','pack_format','Box','sku','QA-AJC'));
  begin
    perform public.operations_bulk_edit_catalog(h,jsonb_set(changes,
      case when first_product<second_product then '{1,version}' else '{0,version}' end::text[],'"stale"'));
    raise exception 'Accepted a stale bulk row';
  exception when invalid_parameter_value then null;
  end;
  if exists(select 1 from public.house_items hi where hi.house_id=h and hi.id in (first_product,second_product) and hi.sku is not null) then
    raise exception 'A failed bulk save committed another row';
  end if;

  if public.operations_bulk_edit_catalog(h,changes)<>2 then raise exception 'Bulk save did not update both variants'; end if;
  if not exists(select 1 from operations_internal.receiving_units u where (u.house_id,u.house_item_id,u.label,u.factor)=(h,second_product,'Case',10)) then
    raise exception 'Bulk edit changed an existing counting conversion';
  end if;

  perform public.operations_submit_physical_count(h,b,test_count,jsonb_build_array(jsonb_build_object(
    'product',first_product,'unit','piece','expected',0,'counted',0)));
  perform public.operations_review_physical_count(h,test_count,true,'Test zero count');
  select to_jsonb(l) into strict history from operations_internal.physical_count_lines l
  where (l.house_id,l.count_id,l.product)=(h,test_count,first_product);

  insert into operations_internal.processing_templates(house_id,id,name,output,output_group,output_form)
    values(h,test_template,'QA catalog unit guard',second_product,group_id_value,'sliced #3');
  perform public.operations_schedule_processing(h,test_schedule,b,test_template,first_product,today,today,1);
  begin
    perform operations_internal.correct_empty_catalog_stock_unit(h,first_product,'piece','Box','Scheduled output');
    raise exception 'Changed the unit of an output with a scheduled batch';
  exception when invalid_parameter_value then null;
  end;
  perform public.operations_cancel_scheduled_processing(h,b,test_schedule);

  if not operations_internal.correct_empty_catalog_stock_unit(h,first_product,'piece','Box','Verified in whole boxes')
    or operations_internal.correct_empty_catalog_stock_unit(h,first_product,'piece','Box','Replay') then
    raise exception 'Unit correction or replay did not match';
  end if;
  if history is distinct from (select to_jsonb(l) from operations_internal.physical_count_lines l
    where (l.house_id,l.count_id,l.product)=(h,test_count,first_product))
    or not exists(select 1 from operations_internal.catalog_stock_unit_corrections a
      where (a.house_id,a.product_id,a.old_unit,a.new_unit)=(h,first_product,'piece','Box')) then
    raise exception 'The count history was overwritten or the correction was not audited';
  end if;
  session_value:=public.operations_pair_hq_device('agui-local-hr',public.operations_create_hq_device(h,b,'QA Catalog Units'));
  result:=public.operations_paired_stock_forecast('agui-local-hr',session_value)->'products'->first_product::text;
  if (result->>'available')::numeric is distinct from 0 or (result->>'mixed')::boolean is distinct from false then
    raise exception 'The corrected Box unit lost its approved zero count: %',result;
  end if;

  perform public.operations_receive_stock(h,b,second_product,1,gen_random_uuid());
  begin
    perform operations_internal.correct_empty_catalog_stock_unit(h,second_product,'Box','Piece','Unsafe change');
    raise exception 'Changed the unit of a product with stock';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_catalog_choices(h);
    raise exception 'Outsider read catalog options';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select 'PASS catalog choices, atomic bulk save, counting units, approved zero history, and stock unit guard';
rollback;
