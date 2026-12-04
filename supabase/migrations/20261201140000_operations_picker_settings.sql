create function operations_internal.picker_settings(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if auth.uid() is null or operations_internal.access(p_house, public.current_entity_id())
    is distinct from 'manage' then
    raise insufficient_privilege using message = 'Inventory management access required';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', hi.id, 'name', i.name, 'sku', hi.sku, 'base_unit', stock.unit,
    'category', g.category, 'section', g.section, 'sort_order', g.sort_order, 'caption', g.caption,
    'base_whole', coalesce(config.base_whole, false), 'units', coalesce(config.units, '[]'::jsonb)
  ) order by i.name, hi.id), '[]'::jsonb) into result
  from public.house_items hi
  join public.items i on i.id = hi.item_id
  left join operations_internal.picker_groups g on (g.house_id, g.house_item_id) = (hi.house_id, hi.id)
  cross join lateral (
    select coalesce((
      select r.unit from operations_internal.receipts r
      where (r.house_id,r.house_item_id)=(hi.house_id,hi.id) limit 1
    ), nullif(trim(to_jsonb(i)->>'uom'), ''), 'Unit') as unit
  ) stock
  left join lateral (
    select bool_or(u.whole) filter (where lower(u.label) = lower(stock.unit) and u.factor = 1) as base_whole,
      jsonb_agg(jsonb_build_object('label',u.label,'factor',trim_scale(u.factor)::text,'whole',u.whole)
        order by u.sort_order,u.code)
        filter (where lower(u.label) <> lower(stock.unit) or u.factor <> 1) as units
    from operations_internal.receiving_units u
    where (u.house_id,u.house_item_id)=(hi.house_id,hi.id) and u.base_unit=stock.unit
  ) config on true
  where hi.house_id = p_house and (not i.operations_only or i.house_id = p_house);

  return result;
end;
$$;

create function operations_internal.save_picker_settings(
  p_house uuid, p_product uuid, p_category text, p_section text, p_order integer, p_caption text,
  p_base_whole boolean, p_units jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_category text := coalesce(nullif(trim(p_category), ''), 'Other products');
  v_section text := coalesce(nullif(trim(p_section), ''), v_category);
  v_caption text := nullif(trim(p_caption), '');
  v_base_unit text;
  v_labels text[];
  v_label text;
  v_factor numeric;
  v_whole boolean;
  v_unit record;
begin
  if auth.uid() is null or operations_internal.access(p_house, public.current_entity_id())
    is distinct from 'manage' then
    raise insufficient_privilege using message = 'Inventory management access required';
  end if;
  if char_length(v_category) > 80 or char_length(v_section) > 80 or char_length(v_caption) > 120
    or p_order is null or p_order not between 0 and 9999 or p_base_whole is null
    or jsonb_typeof(p_units) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Check the group and unit details';
  end if;
  if jsonb_array_length(p_units) > 8 then
    raise invalid_parameter_value using message = 'Use up to eight additional units';
  end if;

  select coalesce(nullif(trim(to_jsonb(i)->>'uom'), ''), 'Unit') into v_base_unit
  from public.house_items hi join public.items i on i.id=hi.item_id
  where hi.house_id=p_house and hi.id=p_product and (not i.operations_only or i.house_id=p_house)
  for update of hi;
  if not found then
    raise invalid_parameter_value using message = 'Product is unavailable';
  end if;

  select coalesce((
    select r.unit from operations_internal.receipts r where r.house_id=p_house and r.house_item_id=p_product limit 1
  ), v_base_unit) into v_base_unit;
  v_labels := array[lower(v_base_unit)];

  insert into operations_internal.picker_groups(house_id,house_item_id,category,section,sort_order,caption)
  values(p_house,p_product,v_category,v_section,p_order,v_caption)
  on conflict (house_id,house_item_id) do update set category=excluded.category, section=excluded.section,
    sort_order=excluded.sort_order, caption=excluded.caption;

  delete from operations_internal.receiving_units where house_id=p_house and house_item_id=p_product;

  for v_unit in select value, ordinality from jsonb_array_elements(p_units) with ordinality
  loop
    v_label := nullif(trim(v_unit.value->>'label'), '');
    if v_label is null or char_length(v_label) > 30 or lower(v_label)=any(v_labels)
      or coalesce(v_unit.value->>'factor','') !~ '^[0-9]{1,7}(\.[0-9]{1,3})?$'
      or jsonb_typeof(v_unit.value->'whole') is distinct from 'boolean' then
      raise invalid_parameter_value using message = 'Enter a unique unit and its conversion';
    end if;
    v_factor := trim_scale((v_unit.value->>'factor')::numeric);
    v_whole := (v_unit.value->>'whole')::boolean;
    if v_factor <= 0 or v_factor > 1000000
      or (p_base_whole and (not v_whole or v_factor <> trunc(v_factor))) then
      raise invalid_parameter_value using message = 'Check the conversion for the stock unit';
    end if;

    -- A changed factor or counting rule gets a new code. An open draft using the
    -- old code must reload its choices before posting against the updated setup.
    insert into operations_internal.receiving_units
      (house_id,house_item_id,code,label,base_unit,factor,whole,sort_order)
    values (p_house,p_product,'u-'||left(md5(jsonb_build_array(v_label,v_factor,v_whole)::text),20),
      v_label,v_base_unit,v_factor,v_whole,v_unit.ordinality*10);
    v_labels := array_append(v_labels,lower(v_label));
  end loop;

  if p_base_whole or jsonb_array_length(p_units) > 0 then
    insert into operations_internal.receiving_units
      (house_id,house_item_id,code,label,base_unit,factor,whole,sort_order)
    values (p_house,p_product,case when p_base_whole then 'stock-whole' else 'stock' end,
      v_base_unit,v_base_unit,1,p_base_whole,100);
  end if;
end;
$$;

create function public.operations_get_picker_settings(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.picker_settings(p_house);
$$;

create function public.operations_save_picker_settings(
  p_house uuid, p_product uuid, p_category text, p_section text, p_order integer, p_caption text,
  p_base_whole boolean, p_units jsonb
)
returns void language sql security invoker set search_path = '' as $$
  select operations_internal.save_picker_settings(
    p_house,p_product,p_category,p_section,p_order,p_caption,p_base_whole,p_units
  );
$$;

revoke execute on function operations_internal.picker_settings(uuid),
  operations_internal.save_picker_settings(uuid,uuid,text,text,integer,text,boolean,jsonb),
  public.operations_get_picker_settings(uuid),
  public.operations_save_picker_settings(uuid,uuid,text,text,integer,text,boolean,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function operations_internal.picker_settings(uuid),
  operations_internal.save_picker_settings(uuid,uuid,text,text,integer,text,boolean,jsonb),
  public.operations_get_picker_settings(uuid),
  public.operations_save_picker_settings(uuid,uuid,text,text,integer,text,boolean,jsonb)
  to authenticated;

notify pgrst, 'reload schema';
