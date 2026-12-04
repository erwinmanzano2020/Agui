-- Structured Operations catalog. Existing picker groups and receipt units remain valid.
create table if not exists operations_internal.catalog_groups (
  house_id uuid not null references public.houses(id),
  id uuid not null default gen_random_uuid(),
  department text not null default '',
  category text not null,
  name text not null,
  card_by text not null check (card_by in ('item','brand','form','pack')),
  primary key (house_id,id)
);
create unique index if not exists operations_catalog_group_name
  on operations_internal.catalog_groups (house_id,lower(department),lower(category),lower(name));

create table if not exists operations_internal.catalog_variants (
  house_id uuid not null,
  product_id uuid not null,
  group_id uuid not null,
  brand text not null,
  form text not null,
  pack_format text not null,
  pack_size numeric,
  pack_unit text not null,
  variant_key jsonb not null,
  creation_request jsonb not null,
  primary key (house_id,product_id),
  unique (house_id,group_id,variant_key),
  foreign key (house_id,product_id) references public.house_items(house_id,id) on delete cascade,
  foreign key (house_id,group_id) references operations_internal.catalog_groups(house_id,id)
);

alter table operations_internal.catalog_groups enable row level security;
alter table operations_internal.catalog_variants enable row level security;
revoke all on operations_internal.catalog_groups, operations_internal.catalog_variants
  from public, anon, authenticated, service_role;

create or replace function operations_internal.get_catalog_groups(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'department',department,'category',category,
      'name',name,'card_by',card_by) order by department,category,name), '[]'::jsonb)
    from operations_internal.catalog_groups where house_id=p_house
  );
end;
$$;

create or replace function operations_internal.update_catalog_group(p_house uuid,p_group uuid,p_card_by text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_card_by is null or p_card_by not in ('item','brand','form','pack') then
    raise invalid_parameter_value using message = 'Choose what to show on the cards';
  end if;
  update operations_internal.catalog_groups set card_by=p_card_by where house_id=p_house and id=p_group;
  if not found then raise invalid_parameter_value using message = 'Product group unavailable'; end if;
end;
$$;

create or replace function operations_internal.create_catalog_variant(
  p_house uuid,p_request uuid,p_info jsonb,p_whole boolean,p_units jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  selected_group operations_internal.catalog_groups%rowtype;
  existing operations_internal.catalog_variants%rowtype;
  info jsonb;
  product uuid;
  display_name text := trim(p_info->>'name');
  stock_unit text := trim(p_info->>'unit');
  sku text := nullif(trim(p_info->>'sku'),'');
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
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_request is null or jsonb_typeof(p_info) is distinct from 'object'
    or display_name is null or char_length(display_name) not between 1 and 120
    or stock_unit is null or char_length(stock_unit) not between 1 and 30
    or char_length(sku)>50 or char_length(department_label)>80 or char_length(category_label)>80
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
  info := jsonb_build_object('name',display_name,'unit',stock_unit,'sku',sku,'group',group_ref,
    'department',department_label,'category',category_label,'group_name',group_label,'card_by',card_mode,
    'brand',brand_label,'form',form_label,'format',pack_label,'size',size_value,'size_unit',size_unit,
    'whole',p_whole,'units',p_units);

  -- Coordinate with legacy quick-add and serialize creation by House.
  perform 1 from public.houses where id=p_house for no key update;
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

  product := operations_internal.add_product(p_house,p_request,display_name,stock_unit,sku);
  pack_caption := nullif(concat_ws(' ',size_value::text,nullif(size_unit,''),nullif(pack_label,'')),'');
  perform operations_internal.save_picker_settings(p_house,product,selected_group.category,selected_group.name,100,
    nullif(left(concat_ws(' · ',nullif(form_label,''),pack_caption),120),''),p_whole,p_units);
  insert into operations_internal.catalog_variants
    (house_id,product_id,group_id,brand,form,pack_format,pack_size,pack_unit,variant_key,creation_request)
  values(p_house,product,selected_group.id,brand_label,form_label,pack_label,size_value,size_unit,
    jsonb_build_array(lower(brand_label),lower(form_label),lower(pack_label),size_value,lower(size_unit),
      case when brand_label='' and form_label='' and pack_label='' and size_value is null then lower(display_name) end),
    info);
  return product;
end;
$$;

create or replace function public.operations_get_catalog_groups(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.get_catalog_groups(p_house);
$$;
create or replace function public.operations_update_catalog_group(p_house uuid,p_group uuid,p_card_by text)
returns void language sql security invoker set search_path = '' as $$
  select operations_internal.update_catalog_group(p_house,p_group,p_card_by);
$$;
create or replace function public.operations_create_catalog_variant(p_house uuid,p_request uuid,p_info jsonb,p_whole boolean,p_units jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.create_catalog_variant(p_house,p_request,p_info,p_whole,p_units);
$$;

revoke execute on function operations_internal.get_catalog_groups(uuid),operations_internal.update_catalog_group(uuid,uuid,text),
  operations_internal.create_catalog_variant(uuid,uuid,jsonb,boolean,jsonb),public.operations_get_catalog_groups(uuid),
  public.operations_update_catalog_group(uuid,uuid,text),public.operations_create_catalog_variant(uuid,uuid,jsonb,boolean,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function operations_internal.get_catalog_groups(uuid),operations_internal.update_catalog_group(uuid,uuid,text),
  operations_internal.create_catalog_variant(uuid,uuid,jsonb,boolean,jsonb),public.operations_get_catalog_groups(uuid),
  public.operations_update_catalog_group(uuid,uuid,text),public.operations_create_catalog_variant(uuid,uuid,jsonb,boolean,jsonb)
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
    'brand', coalesce(nullif(variant.brand,''),nullif(trim(i.brand),'')),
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
