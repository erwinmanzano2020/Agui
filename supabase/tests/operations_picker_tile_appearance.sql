-- Rollback-only verification of persisted picker appearance and House scope.
begin;
do $test$
declare
  h uuid;
  manager uuid;
  new_group uuid:=gen_random_uuid();
  item uuid:=gen_random_uuid();
  info jsonb;
  version text;
begin
  select a.id,r.entity_id into strict h,manager
    from public.houses a join public.house_roles r on (r.house_id,r.role)=(a.id,'house_owner')
    where a.slug='agui-local-hr' limit 1;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  insert into operations_internal.catalog_groups(house_id,id,department,category,name,card_by)
    values(h,new_group,'QA Grocery','QA Rice','QA Picker appearance','brand');
  info:=jsonb_build_object('group_id',new_group,'name','QA Buko Pandan 25 kg','brand','QA Buko Pandan',
    'pack_format','Sack','pack_size','25','pack_unit','kg','unit','Sack');
  item:=public.operations_save_catalog_with_templates(h,item,null,info||'{"tile_label":"BP","tile_color":"green"}',true,'[]','{}');
  if not (operations_internal.picker(h)->'products') @> jsonb_build_array(jsonb_build_object('id',item,'tile_label','BP','tile_color','green'))
    or not operations_internal.picker_settings(h) @> jsonb_build_array(jsonb_build_object('id',item,'tile_label','BP','tile_color','green')) then
    raise exception 'Saved appearance did not reach settings and picker';
  end if;
  select p->>'edit_version' into strict version from jsonb_array_elements(operations_internal.picker_settings(h)) p where p->>'id'=item::text;
  begin
    perform public.operations_save_catalog_with_templates(h,item,version,info||'{"tile_color":"custom"}',true,'[]','{}');
    raise exception 'Unsupported color was accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.operations_save_catalog_with_templates(h,item,version,info,true,'[]','{}');
  if not operations_internal.picker_settings(h) @> jsonb_build_array(jsonb_build_object('id',item,'tile_label','BP','tile_color','green')) then
    raise exception 'Legacy caller removed picker appearance';
  end if;
  select p->>'edit_version' into strict version from jsonb_array_elements(operations_internal.picker_settings(h)) p where p->>'id'=item::text;
  perform public.operations_save_catalog_with_templates(h,item,version,info||'{"tile_label":"","tile_color":""}',true,'[]','{}');
  if not operations_internal.picker_settings(h) @> jsonb_build_array(jsonb_build_object('id',item,'tile_label',null,'tile_color',null))
    or exists(select 1 from operations_internal.stock_deltas where (house_id,product)=(h,item)) then
    raise exception 'Reset did not restore defaults or appearance wrote a movement';
  end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_save_catalog_with_templates(h,item,version,info||'{"tile_label":"BP"}',true,'[]','{}');
    raise exception 'Unrelated actor edited picker appearance';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select 'PASS picker appearance storage, read paths, validation, reset, old callers and tenant authorization';
rollback;
