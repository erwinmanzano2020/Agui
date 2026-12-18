-- House-scoped, presentation-only layout shared by Receive and Send.
create table operations_internal.picker_layouts (
  house_id uuid not null references public.houses(id),
  group_key text not null check (length(group_key) between 1 and 400),
  revision integer not null check (revision>0),
  cards jsonb not null check (jsonb_typeof(cards)='array'),
  primary key (house_id,group_key)
);
alter table operations_internal.picker_layouts enable row level security;
revoke all on operations_internal.picker_layouts from public,anon,authenticated,service_role;

create function operations_internal.picker_layout_payload(p_house uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'can_edit', coalesce(auth.uid() is not null and operations_internal.access(p_house,public.current_entity_id())='manage',false),
    'groups', coalesce(jsonb_object_agg(l.group_key,jsonb_build_object('revision',l.revision,'cards',l.cards)),'{}'::jsonb))
  from operations_internal.picker_layouts l where l.house_id=p_house
$$;

create function public.operations_get_picker_layout(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or operations_internal.access(p_house,public.current_entity_id()) is null then
    raise insufficient_privilege;
  end if;
  return operations_internal.picker_layout_payload(p_house);
end;
$$;

create function public.operations_get_paired_picker_layout(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices := operations_internal.paired_station(p_slug,p_session,false);
begin
  if station.id is null then return null; end if;
  return operations_internal.picker_layout_payload(station.house_id);
end;
$$;

create function public.operations_save_picker_layout(p_house uuid,p_group text,p_revision integer,p_cards jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  current_revision integer;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_group is null or length(p_group) not between 1 and 400 or p_revision is null or p_revision<0
    or jsonb_typeof(p_cards) is distinct from 'array' then
    raise invalid_parameter_value using message='Check the product group and layout.';
  end if;
  if jsonb_array_length(p_cards) not between 1 and 600 or exists (
    select 1 from jsonb_array_elements(p_cards) c
    where jsonb_typeof(c) is distinct from 'object'
       or jsonb_typeof(c->'key') is distinct from 'string'
       or length(c->>'key') not between 1 and 400
       or (c ? 'appearance' and (jsonb_typeof(c->'appearance') is distinct from 'object'
         or jsonb_typeof(c->'appearance'->'label') is distinct from 'string'
         or length(c->'appearance'->>'label')>8
         or c->'appearance'->>'label' ~ '[[:cntrl:]]'
         or jsonb_typeof(c->'appearance'->'color') is distinct from 'string'
         or c->'appearance'->>'color' not in ('','green','blue','amber','violet','rose')))
  ) or (select count(distinct c->>'key') from jsonb_array_elements(p_cards) c)<>jsonb_array_length(p_cards) then
    raise invalid_parameter_value using message='Check the card order, labels, and colors.';
  end if;

  perform 1 from public.houses where id=p_house for no key update;
  if left(p_group,7)='legacy:' then
    if not exists (
      select 1 from operations_internal.hq_picker_catalog(p_house,operations_internal.hq_catalog(p_house)) p,
        lateral jsonb_array_elements(p) v
      where v->>'group_id' is null and jsonb_build_array(v->>'category',v->>'section')=substring(p_group,8)::jsonb
    ) then
      raise invalid_parameter_value using message='This group is no longer available. Reload the picker.';
    end if;
  elsif not exists(select 1 from operations_internal.catalog_groups g where g.house_id=p_house and g.id::text=p_group) then
    raise invalid_parameter_value using message='This group is no longer available. Reload the picker.';
  end if;
  select revision into current_revision from operations_internal.picker_layouts
  where (house_id,group_key)=(p_house,p_group);
  if coalesce(current_revision,0)<>p_revision then
    raise invalid_parameter_value using message='This layout changed on another device. Reload the picker and try again.';
  end if;
  insert into operations_internal.picker_layouts(house_id,group_key,revision,cards)
  values(p_house,p_group,p_revision+1,p_cards)
  on conflict(house_id,group_key) do update set revision=excluded.revision,cards=excluded.cards;
  return p_revision+1;
end;
$$;

revoke all on function operations_internal.picker_layout_payload(uuid),
  public.operations_get_picker_layout(uuid),public.operations_get_paired_picker_layout(text,text),
  public.operations_save_picker_layout(uuid,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.operations_get_picker_layout(uuid),
  public.operations_save_picker_layout(uuid,text,integer,jsonb) to authenticated;
grant execute on function public.operations_get_paired_picker_layout(text,text) to anon,authenticated;
notify pgrst,'reload schema';
