-- Rollback-only catalog verification. Use an existing local owner and isolated products.
begin;
do $test$
declare
  house uuid;
  manager uuid;
  product_group uuid := gen_random_uuid();
  pork_request uuid := gen_random_uuid();
  pork uuid;
  beef uuid;
  special uuid;
  display_version text;
  info jsonb;
  pork_info jsonb;
  units jsonb := '[{"label":"Case","factor":"12","whole":true}]';
  snapshot jsonb;
begin
  select h.id,r.entity_id into strict house,manager
    from public.houses h join public.house_roles r on (r.house_id,r.role)=(h.id,'house_owner')
    where h.slug='vvs-local' limit 1;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  insert into operations_internal.catalog_groups(house_id,id,department,category,name,card_by)
    values(house,product_group,'Frozen Goods','Processed Foods','QA Siomai','form');
  info := jsonb_build_object('group_id',product_group,'brand','Gemma','product_line','Siomai',
    'pack_format','Pack','pack_size','1','pack_unit','kg','unit','Pack','auto_display_name',true);
  pork_info := info || '{"name":"Gemma Pork Siomai · 1 kg","form":"Pork","unit_codes":[
    {"unit":"Pack","sku":"QA-GEM-PORK-PK","barcode":"000018550001"},
    {"unit":"Case","sku":"QA-GEM-PORK-CS","barcode":"000018550012"}]}';
  pork := public.operations_save_catalog_with_templates(house,pork_request,null,pork_info,true,units,'{}');
  if pork is distinct from public.operations_save_catalog_with_templates(house,pork_request,null,pork_info,true,units,'{}') then
    raise exception 'A repeated create did not reuse the saved product';
  end if;
  beef := public.operations_save_catalog_with_templates(house,gen_random_uuid(),null,
    info || '{"name":"Gemma Beef Siomai · 1 kg","form":"Beef","unit_codes":[]}',true,units,'{}');
  special := public.operations_save_catalog_with_templates(house,gen_random_uuid(),null,
    info || '{"product_line":"Special Siomai","name":"Gemma Pork Special Siomai · 1 kg","form":"Pork"}',true,units,'{}');
  snapshot := operations_internal.hq_picker_catalog(house,operations_internal.hq_catalog(house));
  if not snapshot @> jsonb_build_array(
    jsonb_build_object('id',pork,'product_line','Siomai','form','Pork'),
    jsonb_build_object('id',special,'product_line','Special Siomai','form','Pork'))
    or exists(select 1 from jsonb_array_elements(snapshot) p where p ? 'unit_codes')
    or operations_internal.hq_picker_catalog(gen_random_uuid(),snapshot) is distinct from '[]'::jsonb then
    raise exception 'Shared picker did not provide distinct product lines with House and code isolation';
  end if;
  snapshot := public.operations_get_picker_settings(house);
  if not snapshot @> jsonb_build_array(jsonb_build_object('id',pork,'product_line','Siomai','form','Pork',
      'auto_display_name',true,'units',units,'unit_codes',
      '[{"unit":"pack","sku":"QA-GEM-PORK-PK","barcode":"000018550001"},
        {"unit":"case","sku":"QA-GEM-PORK-CS","barcode":"000018550012"}]'::jsonb))
    or not snapshot @> jsonb_build_array(jsonb_build_object('id',beef,'form','Beef','units',units,'unit_codes','[]'::jsonb))
    or exists(select 1 from operations_internal.stock_deltas where house_id=house and product in (pork,beef)) then
    raise exception 'Catalog details or stock isolation failed';
  end if;

  begin
    perform public.operations_save_catalog_with_templates(house,gen_random_uuid(),null,
      info || '{"name":"Gemma Chicken Siomai · 1 kg","form":"Chicken","unit_codes":[{"unit":"Pack","barcode":"000018550001"}]}',
      true,units,'{}');
    raise exception 'Duplicate barcode was accepted';
  exception when unique_violation then null;
  end;
  if exists(select 1 from operations_internal.catalog_variants where house_id=house and group_id=product_group and form='Chicken') then
    raise exception 'Duplicate barcode failed to roll back product creation';
  end if;

  select p->>'edit_version' into strict display_version from jsonb_array_elements(snapshot) p where p->>'id'=pork::text;
  perform public.operations_edit_catalog_variant(house,pork,display_version,
    pork_info-'product_line'-'auto_display_name'-'unit_codes',true,units);
  snapshot := public.operations_get_picker_settings(house);
  if not snapshot @> jsonb_build_array(jsonb_build_object('id',pork,'product_line','Siomai','auto_display_name',true,
    'unit_codes','[{"unit":"case","barcode":"000018550012"}]'::jsonb)) then
    raise exception 'A legacy product edit lost product line or unit codes';
  end if;
  select p->>'edit_version' into strict display_version from jsonb_array_elements(snapshot) p where p->>'id'=pork::text;
  perform public.operations_edit_catalog_variant(house,pork,display_version,
    pork_info-'product_line'-'auto_display_name'-'unit_codes',true,'[]');
  if exists(select 1 from operations_internal.catalog_unit_codes where (house_id,product_id,unit_key)=(house,pork,'case')) then
    raise exception 'Removing Case retained its barcode';
  end if;

  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_get_picker_settings(house);
    raise exception 'An unrelated account could read catalog codes';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select 'PASS Gemma Siomai variants, Case conversion, unit codes, replay, legacy edits, and House access';
rollback;
