-- Product edits retain the existing House item and all posted movement records.

create or replace function operations_internal.write_catalog_variant(
  p_house uuid,p_request uuid,p_info jsonb,p_whole boolean,p_units jsonb,p_edit uuid,p_version text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  selected_group operations_internal.catalog_groups%rowtype;
  existing operations_internal.catalog_variants%rowtype;
  info jsonb;
  product uuid;
  display_name text := trim(p_info->>'name');
  stock_unit text := trim(p_info->>'unit');
  v_sku text := nullif(trim(p_info->>'sku'),'');
  group_ref text := coalesce(p_info->>'group_id','');
  department_label text := coalesce(trim(p_info->>'department'),'');
  category_label text := coalesce(trim(p_info->>'category'),'');
  group_label text := coalesce(trim(p_info->>'group'),'');
  card_mode text := p_info->>'card_by';
  brand_label text := coalesce(trim(p_info->>'brand'),'');
  form_label text := coalesce(trim(p_info->>'form'),'');
  pack_label text := coalesce(trim(p_info->>'pack_format'),'');
  size_text text := coalesce(trim(p_info->>'pack_size'),'');
  size_unit text := coalesce(trim(p_info->>'pack_unit'),'');
  size_value numeric;
  pack_caption text;
  current_product record;
  current_unit text;
  picker_order integer := 100;
  legacy_caption text;
begin
  perform operations_internal.require_hq_manager(p_house);
  if (p_request is null) = (p_edit is null) or jsonb_typeof(p_info) is distinct from 'object'
    or display_name is null or char_length(display_name) not between 1 and 120
    or stock_unit is null or char_length(stock_unit) not between 1 and 30
    or char_length(v_sku)>50 or char_length(department_label)>80 or char_length(category_label)>80
    or char_length(group_label)>80 or char_length(brand_label)>80 or char_length(form_label)>80
    or char_length(pack_label)>30 or char_length(size_unit)>15
    or (size_text='' and size_unit<>'') or (size_text<>'' and size_unit='')
    or (lower(pack_label)='loose' and size_text<>'')
    or (group_ref<>'' and group_ref !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    or p_whole is null or jsonb_typeof(p_units) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Check product details and pack size';
  end if;
  if size_text<>'' then
    if size_text !~ '^[0-9]{1,7}(\.[0-9]{1,3})?$' then
      raise invalid_parameter_value using message = 'Enter a positive numeric pack size';
    end if;
    size_value := trim_scale(size_text::numeric);
    if size_value<=0 then raise invalid_parameter_value using message = 'Enter a positive pack size'; end if;
  end if;
  info := jsonb_build_object('name',display_name,'unit',stock_unit,'sku',v_sku,'group',group_ref,
    'department',department_label,'category',category_label,'group_name',group_label,'card_by',card_mode,
    'brand',brand_label,'form',form_label,'format',pack_label,'size',size_value,'size_unit',size_unit,
    'whole',p_whole,'units',p_units);

  -- Coordinate with legacy quick-add and serialize creation by House.
  perform 1 from public.houses where id=p_house for no key update;
  if p_edit is null then
    select v.* into existing from operations_internal.catalog_variants v
      join public.house_items hi on (hi.house_id,hi.id)=(v.house_id,v.product_id)
      where hi.house_id=p_house and hi.item_id=p_request;
    if found then
      if existing.creation_request is distinct from info then
        raise invalid_parameter_value using message = 'This request already saved a different product';
      end if;
      return existing.product_id;
    end if;
    if exists (select 1 from public.items where id=p_request) then
      raise invalid_parameter_value using message = 'Product request already used';
    end if;
  else
    -- Serialize against receiving, dispatch and the existing unit editor.
    select hi.item_id, hi.sku, i.name, i.operations_only, coalesce(nullif(trim(i.uom),''),'Unit') as item_unit,
      g.sort_order, g.caption, variant.group_id
    into current_product
    from public.house_items hi
    join public.items i on i.id=hi.item_id
    left join operations_internal.catalog_variants variant on (variant.house_id,variant.product_id)=(hi.house_id,hi.id)
    left join operations_internal.picker_groups g on (g.house_id,g.house_item_id)=(hi.house_id,hi.id)
    where hi.house_id=p_house and hi.id=p_edit and (not i.operations_only or i.house_id=p_house)
    for update of hi;
    if not found then raise invalid_parameter_value using message = 'Product is unavailable'; end if;
    -- Read settings again after taking the row lock so a concurrent units save is visible.
    if p_version is distinct from (
      select md5(jsonb_build_array(hi.xmin::text,i.xmin::text,variant.xmin::text,g.xmin::text)::text)
      from public.house_items hi join public.items i on i.id=hi.item_id
      left join operations_internal.catalog_variants variant on (variant.house_id,variant.product_id)=(hi.house_id,hi.id)
      left join operations_internal.picker_groups g on (g.house_id,g.house_item_id)=(hi.house_id,hi.id)
      where hi.house_id=p_house and hi.id=p_edit
    ) then
      raise invalid_parameter_value using message = 'This product changed. Reload it before saving.';
    end if;
    select coalesce((
      select r.unit from operations_internal.receipts r where r.house_id=p_house and r.house_item_id=p_edit limit 1
    ),current_product.item_unit) into current_unit;
    if stock_unit is distinct from current_unit then
      raise invalid_parameter_value using message = 'The existing stock unit is fixed. Edit the counting units instead.';
    end if;
    if not current_product.operations_only and display_name is distinct from trim(current_product.name) then
      raise invalid_parameter_value using message = 'The shared catalog name is fixed.';
    end if;
    if v_sku is not null and lower(v_sku) is distinct from lower(trim(current_product.sku)) and exists (
      select 1 from public.house_items hi where hi.house_id=p_house and hi.id<>p_edit and lower(trim(hi.sku))=lower(v_sku)
    ) then
      raise unique_violation using message = 'SKU already used in this House';
    end if;
  end if;

  if group_ref<>'' then
    select * into selected_group from operations_internal.catalog_groups where house_id=p_house and id=group_ref::uuid;
    if not found then raise invalid_parameter_value using message = 'Choose a product group in this workspace'; end if;
  else
    if category_label='' or group_label='' or card_mode is null or card_mode not in ('item','brand','form','pack') then
      raise invalid_parameter_value using message = 'Enter a category, product group, and card setting';
    end if;
    select * into selected_group from operations_internal.catalog_groups
      where house_id=p_house and lower(department)=lower(department_label)
        and lower(category)=lower(category_label) and lower(name)=lower(group_label);
    if found then
      raise invalid_parameter_value using message = 'That group already exists. Choose it from the list.';
    end if;
    department_label := coalesce((
      select department from operations_internal.catalog_groups
      where house_id=p_house and lower(department)=lower(department_label)
      order by id limit 1
    ),department_label);
    category_label := coalesce((
      select category from operations_internal.catalog_groups
      where house_id=p_house and department=department_label and lower(category)=lower(category_label)
      order by id limit 1
    ),category_label);
    insert into operations_internal.catalog_groups(house_id,department,category,name,card_by)
    values(p_house,department_label,category_label,group_label,card_mode) returning * into selected_group;
  end if;

  if p_edit is null then
    product := operations_internal.add_product(p_house,p_request,display_name,stock_unit,v_sku);
  else
    product := p_edit;
    picker_order := coalesce(current_product.sort_order,100);
    legacy_caption := case when current_product.group_id is null then current_product.caption end;
    if current_product.operations_only and display_name is distinct from current_product.name then
      update public.items set name=display_name where id=current_product.item_id and house_id=p_house and operations_only;
    end if;
    update public.house_items hi set sku=v_sku
    where hi.house_id=p_house and hi.id=p_edit and hi.sku is distinct from v_sku;
  end if;
  pack_caption := nullif(concat_ws(' ',size_value::text,nullif(size_unit,''),nullif(pack_label,'')),'');
  perform operations_internal.save_picker_settings(p_house,product,selected_group.category,selected_group.name,
    picker_order,
    coalesce(nullif(left(concat_ws(' · ',nullif(form_label,''),pack_caption),120),''),
      legacy_caption),
    p_whole,p_units);
  insert into operations_internal.catalog_variants
    (house_id,product_id,group_id,brand,form,pack_format,pack_size,pack_unit,variant_key,creation_request)
  values(p_house,product,selected_group.id,brand_label,form_label,pack_label,size_value,size_unit,
    jsonb_build_array(lower(brand_label),lower(form_label),lower(pack_label),size_value,lower(size_unit),
      case when brand_label='' and form_label='' and pack_label='' and size_value is null then lower(display_name) end),
    info)
  on conflict (house_id,product_id) do update
    set group_id=excluded.group_id,brand=excluded.brand,form=excluded.form,pack_format=excluded.pack_format,
      pack_size=excluded.pack_size,pack_unit=excluded.pack_unit,variant_key=excluded.variant_key;
  return product;
end;
$$;

create or replace function operations_internal.create_catalog_variant(
  p_house uuid,p_request uuid,p_info jsonb,p_whole boolean,p_units jsonb
)
returns uuid language sql security definer set search_path = '' as $$
  select operations_internal.write_catalog_variant(p_house,p_request,p_info,p_whole,p_units,null,null);
$$;

create or replace function operations_internal.edit_catalog_variant(
  p_house uuid,p_product uuid,p_version text,p_info jsonb,p_whole boolean,p_units jsonb
)
returns uuid language sql security definer set search_path = '' as $$
  select operations_internal.write_catalog_variant(p_house,null,p_info,p_whole,p_units,p_product,p_version);
$$;

create or replace function public.operations_edit_catalog_variant(
  p_house uuid,p_product uuid,p_version text,p_info jsonb,p_whole boolean,p_units jsonb
)
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.edit_catalog_variant(p_house,p_product,p_version,p_info,p_whole,p_units);
$$;

revoke execute on function operations_internal.write_catalog_variant(uuid,uuid,jsonb,boolean,jsonb,uuid,text),
  operations_internal.edit_catalog_variant(uuid,uuid,text,jsonb,boolean,jsonb),
  public.operations_edit_catalog_variant(uuid,uuid,text,jsonb,boolean,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function operations_internal.edit_catalog_variant(uuid,uuid,text,jsonb,boolean,jsonb),
  public.operations_edit_catalog_variant(uuid,uuid,text,jsonb,boolean,jsonb)
  to authenticated;

create or replace function operations_internal.picker(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_data jsonb := operations_internal.receiving(p_house);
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
    'units', coalesce(units.choices, '[]'::jsonb)
  ) order by product.ordinality), '[]'::jsonb) into v_products
  from jsonb_array_elements(v_data->'products') with ordinality product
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

  return jsonb_set(v_data, '{products}', v_products);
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

notify pgrst,'reload schema';
