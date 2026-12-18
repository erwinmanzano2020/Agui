-- Picker appearance belongs to the existing House-scoped catalog variant.
alter table operations_internal.catalog_variants
  add column tile_label text check (length(tile_label) between 1 and 8 and tile_label=trim(tile_label) and tile_label !~ '[[:cntrl:]]'),
  add column tile_color text check (tile_color in ('green','blue','amber','violet','rose'));

create or replace function operations_internal.hq_picker_catalog(p_house uuid,p_products jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare

  v_products jsonb;
begin
  select coalesce(jsonb_agg(product.value || jsonb_build_object(
    'category', coalesce(catalog.category, groups.category, 'Other products'),
    'section', coalesce(catalog.name, groups.section, 'Other products'),
    'section_order', coalesce(groups.sort_order, 10000),
    'caption', groups.caption,
    'brand', case when variant.product_id is null then nullif(trim(i.brand),'') else nullif(variant.brand,'') end,
    'group_id', catalog.id, 'department', catalog.department, 'card_by', catalog.card_by,
    'form', nullif(variant.form,''), 'pack_format', nullif(variant.pack_format,''),
    'pack_size', variant.pack_size, 'pack_unit', nullif(variant.pack_unit,''),
    'tile_label', variant.tile_label, 'tile_color', variant.tile_color,
    'units', coalesce(units.choices, '[]'::jsonb)
  ) order by product.ordinality), '[]'::jsonb) into v_products
  from jsonb_array_elements(p_products) with ordinality product
  join public.house_items hi on hi.house_id = p_house and hi.id = (product.value->>'id')::uuid
  join public.items i on i.id = hi.item_id
  left join operations_internal.picker_groups groups
    on (groups.house_id, groups.house_item_id) = (hi.house_id, hi.id)
  left join operations_internal.catalog_variants variant
    on (variant.house_id,variant.product_id)=(hi.house_id,hi.id)
  left join operations_internal.catalog_groups catalog
    on (catalog.house_id,catalog.id)=(variant.house_id,variant.group_id)
  left join lateral (
    select jsonb_agg(jsonb_build_object('code', u.code, 'label', u.label, 'whole', u.whole, 'factor', u.factor)
      order by u.sort_order, u.code) as choices
    from operations_internal.receiving_units u
    where (u.house_id, u.house_item_id) = (hi.house_id, hi.id)
      and u.base_unit = product.value->>'unit'
  ) units on true
  where not coalesce((to_jsonb(i)->>'operations_only')::boolean, false)
    or i.house_id = p_house;

  return v_products;
end;
$$;

create or replace function operations_internal.picker_settings(p_house uuid)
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
    'group_id', catalog.id, 'card_by', catalog.card_by,
    'edit_version', md5(jsonb_build_array(hi.xmin::text,i.xmin::text,variant.xmin::text,g.xmin::text)::text),
    'tile_label', variant.tile_label, 'tile_color', variant.tile_color,
    'name_editable', i.operations_only, 'brand', case when variant.product_id is null then i.brand else variant.brand end,
    'form', variant.form, 'pack_format', variant.pack_format, 'pack_size', variant.pack_size::text, 'pack_unit', variant.pack_unit,
    'category', coalesce(catalog.category,g.category), 'section', coalesce(catalog.name,g.section), 'sort_order', g.sort_order, 'caption', g.caption,
    'base_whole', coalesce(config.base_whole, false), 'units', coalesce(config.units, '[]'::jsonb)
  ) order by i.name, hi.id), '[]'::jsonb) into result
  from public.house_items hi
  join public.items i on i.id = hi.item_id
  left join operations_internal.picker_groups g on (g.house_id, g.house_item_id) = (hi.house_id, hi.id)
  left join operations_internal.catalog_variants variant
    on (variant.house_id,variant.product_id)=(hi.house_id,hi.id)
  left join operations_internal.catalog_groups catalog
    on (catalog.house_id,catalog.id)=(variant.house_id,variant.group_id)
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

create or replace function public.operations_save_catalog_with_templates(
  p_house uuid,p_product uuid,p_version text,p_info jsonb,p_whole boolean,p_units jsonb,p_links jsonb
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  saved uuid;
  tile_label_value text := nullif(trim(p_info->>'tile_label'),'');
  tile_color_value text := nullif(trim(p_info->>'tile_color'),'');
begin
  perform operations_internal.require_hq_manager(p_house);
  if length(tile_label_value)>8 or tile_label_value ~ '[[:cntrl:]]' then
    raise invalid_parameter_value using message='Use up to 8 characters for the big label.';
  end if;
  if tile_color_value not in ('green','blue','amber','violet','rose') then
    raise invalid_parameter_value using message='Choose one of the picker tile colors.';
  end if;
  if p_version is null then
    saved:=public.operations_create_catalog_variant(p_house,p_product,(p_info-'supply_method'-'tile_label'-'tile_color'),p_whole,p_units);
  else
    perform public.operations_edit_catalog_variant(p_house,p_product,p_version,(p_info-'supply_method'-'tile_label'-'tile_color'),p_whole,p_units);
    saved:=p_product;
  end if;
  if p_info ? 'supply_method' then
    update operations_internal.catalog_variants set supply_method=nullif(p_info->>'supply_method','')
    where (house_id,product_id)=(p_house,saved);
  end if;
  if p_info ? 'tile_label' or p_info ? 'tile_color' then
    update operations_internal.catalog_variants v
    set tile_label=case when p_info ? 'tile_label' then tile_label_value else v.tile_label end,
        tile_color=case when p_info ? 'tile_color' then tile_color_value else v.tile_color end
    where (v.house_id,v.product_id)=(p_house,saved);
  end if;
  perform operations_internal.save_product_template_links(p_house,saved,p_links);
  return saved;
end;
$$;

notify pgrst,'reload schema';
