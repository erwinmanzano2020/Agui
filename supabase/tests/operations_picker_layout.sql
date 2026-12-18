-- Verify shared layout storage, manager access and stale saves. All fixtures roll back.
begin;
do $test$
declare
  h uuid;
  b uuid;
  owner_id uuid;
  g text;
  g2 text;
  group_order jsonb;
  token text;
  saved_cards jsonb := '[{"key":"form:large","appearance":{"label":"BIG","color":"green"}},{"key":"form:medium"}]';
  result jsonb;
begin
  select a.id,br.id,r.entity_id into strict h,b,owner_id
  from public.houses a join public.branches br on br.house_id=a.id and br.name='HQ'
    join public.house_roles r on (r.house_id,r.role)=(a.id,'house_owner')
  where a.slug='vvs-local' limit 1;
  select id::text into strict g from operations_internal.catalog_groups where house_id=h and name='Eggs' limit 1;
  select id::text into strict g2 from operations_internal.catalog_groups
    where house_id=h and id::text<>g order by id limit 1;
  group_order:=jsonb_build_array(g,g2);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if public.operations_save_picker_layout(h,g,0,saved_cards)<>1 then
    raise exception 'Layout revision was not saved';
  end if;
  result:=public.operations_get_picker_layout(h);
  if result->'groups'->g->'cards' is distinct from saved_cards or result->>'can_edit' is distinct from 'true' then
    raise exception 'Manager layout was not returned';
  end if;
  begin
    perform public.operations_save_picker_layout(h,g,0,saved_cards);
    raise exception 'Stale layout save was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_save_picker_layout(h,g,1,'[{"key":"form:large","appearance":{"label":"invalid label","color":"green"}}]');
    raise exception 'Invalid appearance was accepted';
  exception when invalid_parameter_value then null;
  end;
  if public.operations_save_picker_group_order(h,0,group_order)<>1 then
    raise exception 'Group order revision was not saved';
  end if;
  begin
    perform public.operations_save_picker_group_order(h,0,group_order);
    raise exception 'Stale group order save was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.operations_save_picker_group_order(h,1,jsonb_build_array(g,gen_random_uuid()));
    raise exception 'Unrelated group was accepted';
  exception when invalid_parameter_value then null;
  end;
  token:=public.operations_pair_hq_device('vvs-local',public.operations_create_hq_device(h,b,'QA Shared Picker Layout'));
  if public.operations_get_paired_picker_layout('agui-local-hr',token) is not null then
    raise exception 'Paired session read another House layout';
  end if;
  perform set_config('request.jwt.claim.sub','',true);
  result:=public.operations_get_paired_picker_layout('vvs-local',token);
  if result->'groups'->g->'cards' is distinct from saved_cards or result->>'can_edit' is distinct from 'false' then
    raise exception 'Paired staff did not get the read-only layout';
  end if;
  if result->'group_order' is distinct from jsonb_build_object('revision',1,'keys',group_order) then
    raise exception 'Paired staff did not get the saved group order';
  end if;
  if has_function_privilege('anon','public.operations_save_picker_group_order(uuid,integer,jsonb)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.picker_group_orders','UPDATE')
    or has_function_privilege('anon','public.operations_save_picker_layout(uuid,text,integer,jsonb)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.picker_layouts','UPDATE') then
    raise exception 'Unexpected layout grants';
  end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.operations_save_picker_group_order(h,1,group_order);
    raise exception 'Unrelated actor changed group order';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_save_picker_layout(h,g,1,saved_cards);
    raise exception 'Unrelated actor changed a layout';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select 'PASS shared picker layout, paired read-only scope, manager writes, validation and stale revisions';
rollback;
