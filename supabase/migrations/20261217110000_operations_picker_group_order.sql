-- Top-level group order is presentation-only and shared by the workspace.
create table operations_internal.picker_group_orders (
  house_id uuid primary key references public.houses(id),
  revision integer not null check (revision>0),
  group_keys jsonb not null check (jsonb_typeof(group_keys)='array')
);
alter table operations_internal.picker_group_orders enable row level security;
revoke all on operations_internal.picker_group_orders from public,anon,authenticated,service_role;

create or replace function operations_internal.picker_layout_payload(p_house uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'can_edit', coalesce(auth.uid() is not null and operations_internal.access(p_house,public.current_entity_id())='manage',false),
    'groups', coalesce(jsonb_object_agg(l.group_key,jsonb_build_object('revision',l.revision,'cards',l.cards)),'{}'::jsonb),
    'group_order', (select jsonb_build_object('revision',o.revision,'keys',o.group_keys)
      from operations_internal.picker_group_orders o where o.house_id=p_house))
  from operations_internal.picker_layouts l where l.house_id=p_house
$$;

create function public.operations_save_picker_group_order(p_house uuid,p_revision integer,p_keys jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  current_revision integer;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_revision is null or p_revision<0 or jsonb_typeof(p_keys) is distinct from 'array' then
    raise invalid_parameter_value using message='Check the product group order.';
  end if;
  if jsonb_array_length(p_keys) not between 1 and 600 or exists (
    select 1 from jsonb_array_elements(p_keys) k where jsonb_typeof(k) is distinct from 'string'
      or length(k #>> '{}') not between 1 and 400
  ) or (select count(distinct k) from jsonb_array_elements_text(p_keys) k)<>jsonb_array_length(p_keys) then
    raise invalid_parameter_value using message='Check the product group order.';
  end if;

  perform 1 from public.houses where id=p_house for no key update;
  if exists(
    select 1 from jsonb_array_elements_text(p_keys) k
    where not exists(select 1 from operations_internal.catalog_groups g where g.house_id=p_house and g.id::text=k)
      and (left(k,7)<>'legacy:' or not exists (
        select 1 from jsonb_array_elements(operations_internal.hq_picker_catalog(p_house,operations_internal.hq_catalog(p_house))) v
        where v->>'group_id' is null and jsonb_build_array(v->>'category',v->>'section')=
          case when left(k,7)='legacy:' then substring(k,8)::jsonb end
      ))
  ) then
    raise invalid_parameter_value using message='A group is no longer available. Reload the picker and try again.';
  end if;
  select revision into current_revision from operations_internal.picker_group_orders where house_id=p_house;
  if coalesce(current_revision,0)<>p_revision then
    raise invalid_parameter_value using message='The group order changed on another device. Reload the picker and try again.';
  end if;
  insert into operations_internal.picker_group_orders(house_id,revision,group_keys)
  values(p_house,p_revision+1,p_keys)
  on conflict(house_id) do update set revision=excluded.revision,group_keys=excluded.group_keys;
  return p_revision+1;
end;
$$;
revoke all on function public.operations_save_picker_group_order(uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.operations_save_picker_group_order(uuid,integer,jsonb) to authenticated;
notify pgrst,'reload schema';
