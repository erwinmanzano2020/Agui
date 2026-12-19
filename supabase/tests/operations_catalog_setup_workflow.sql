-- Rollback-only verification of catalog maintenance and the shared ICC color.
begin;
do $test$
declare
  house uuid;
  actor uuid;
  group_id uuid;
  first_product uuid;
  second_product uuid;
  group_version text;
  snapshot jsonb;
  info jsonb;
begin
  select h.id,r.entity_id into strict house,actor
    from public.houses h join public.house_roles r on (r.house_id,r.role)=(h.id,'house_owner')
    where h.slug='vvs-local' limit 1;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform public.operations_add_catalog_choice(house,'department','','QA Frozen Food');
  perform public.operations_add_catalog_choice(house,'category','QA Frozen Food','QA Processed');
  perform public.operations_add_catalog_choice(house,'unit','','QA Tray');
  perform public.operations_add_catalog_choice(house,'product_line','','QA Siomai');
  perform public.operations_add_catalog_choice(house,'brand','','QA Gemmaa');
  perform public.operations_add_catalog_choice(house,'brand','','QA Existing Brand');
  group_id:=public.operations_save_catalog_group(house,null,null,
    '{"department":"QA Frozen Food","category":"QA Processed","name":"QA Siomai","card_by":"brand","tile_color":"green"}');
  info:=jsonb_build_object('group_id',group_id,'product_line','QA Siomai','form','Pork','unit','Pack',
    'pack_format','Pack','pack_size','1','pack_unit','kg','auto_display_name',true);
  first_product:=public.operations_save_catalog_with_templates(house,gen_random_uuid(),null,
    info||'{"name":"QA Gemmaa Pork Siomai · 1 kg","brand":"QA Gemmaa"}',true,'[{"label":"Case","factor":"12","whole":true}]','{}');
  second_product:=public.operations_save_catalog_with_templates(house,gen_random_uuid(),null,
    info||'{"name":"QA Existing Brand Pork Siomai · 1 kg","brand":"QA Existing Brand"}',true,'[{"label":"Case","factor":"12","whole":true}]','{}');

  perform public.operations_change_catalog_choice(house,'brand','','QA Gemmaa','rename','QA Gemma');
  if not public.operations_get_picker_settings(house) @> jsonb_build_array(jsonb_build_object(
    'id',first_product,'brand','QA Gemma','name','QA Gemma Pork QA Siomai · 1 kg')) then
    raise exception 'Brand rename did not update the automatic display name';
  end if;
  begin
    perform public.operations_change_catalog_choice(house,'brand','','QA Existing Brand','merge','QA Gemma');
    raise exception 'Duplicate variant merge was accepted';
  exception when invalid_parameter_value then
    if sqlerrm not like '%matching groups or product variants%' then raise; end if;
  end;
  if not public.operations_get_picker_settings(house) @> jsonb_build_array(jsonb_build_object(
    'id',second_product,'brand','QA Existing Brand')) then raise exception 'Conflicting merge partially applied'; end if;
  perform public.operations_change_catalog_choice(house,'product_line','','QA Siomai','archive','');
  if not public.operations_catalog_choices(house) @> '[{"kind":"product_line","label":"QA Siomai","archived":true}]'::jsonb
    or not public.operations_get_picker_settings(house) @> jsonb_build_array(jsonb_build_object('id',first_product,'product_line','QA Siomai'))
  then raise exception 'Archiving a choice changed an existing product'; end if;
  perform public.operations_change_catalog_choice(house,'product_line','','QA Siomai','restore','');
  if not public.operations_catalog_choices(house) @> '[{"kind":"product_line","label":"QA Siomai","archived":false}]'::jsonb then
    raise exception 'Restore did not reactivate the choice'; end if;

  select g->>'version' into strict group_version from jsonb_array_elements(public.operations_get_catalog_groups(house)) g
    where g->>'id'=group_id::text;
  perform public.operations_save_catalog_group(house,group_id,group_version,
    '{"department":"QA Frozen Food","category":"QA Processed","name":"QA Siomai","card_by":"brand","tile_color":"blue"}');
  perform public.operations_save_picker_layout(house,group_id::text,0,
    '[{"key":"brand:qa gemma","appearance":{"label":"GEMMA","color":"rose"}}]');
  snapshot:=public.operations_get_picker_layout(house);
  if snapshot->'group_colors'->>group_id::text is distinct from 'blue'
    or snapshot->'groups'->group_id::text->'cards'->0->'appearance'->>'color' is distinct from 'rose'
  then raise exception 'Group default and shared override were not persisted together'; end if;
  perform public.operations_change_catalog_choice(house,'brand','','QA Gemma','rename','QA Gemma Foods');
  snapshot:=public.operations_get_picker_layout(house);
  if not snapshot->'groups'->group_id::text->'cards' @> '[{"key":"brand:qa gemma foods","appearance":{"label":"GEMMA","color":"rose"}}]'::jsonb
    then raise exception 'Brand rename lost the saved card appearance'; end if;
  perform public.operations_add_catalog_choice(house,'product_line','','QA Dumplings');
  perform public.operations_change_catalog_choice(house,'product_line','','QA Siomai','merge','QA Dumplings');
  if not public.operations_get_picker_settings(house) @> jsonb_build_array(
    jsonb_build_object('id',first_product,'product_line','QA Dumplings'),
    jsonb_build_object('id',second_product,'product_line','QA Dumplings'))
  then raise exception 'Merge did not move both products to the selected line'; end if;
  select g->>'version' into strict group_version from jsonb_array_elements(public.operations_get_catalog_groups(house)) g
    where g->>'id'=group_id::text;
  perform public.operations_save_catalog_group(house,group_id,group_version,
    '{"department":"QA Frozen Food","category":"QA Processed","name":"QA Siomai","card_by":"brand","tile_color":"blue","archived":true}');
  begin
    perform public.operations_save_catalog_with_templates(house,gen_random_uuid(),null,
      info||'{"name":"QA Chicken Dumplings","brand":"QA Gemma Foods","product_line":"QA Dumplings","form":"Chicken"}',true,'[]','{}');
    raise exception 'Archived product group accepted a new product';
  exception when invalid_parameter_value then
    if sqlerrm is distinct from 'Choose an active product group.' then raise; end if;
  end;
  if exists(select 1 from operations_internal.stock_deltas where house_id=house and product in (first_product,second_product))
  then raise exception 'Catalog maintenance posted inventory'; end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_change_catalog_choice(house,'brand','','QA Gemma','archive','');
    raise exception 'Unauthorized catalog change was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select 'PASS catalog option add, rename, atomic merge conflict, archive, restore, shared appearance, and House scope';
rollback;
