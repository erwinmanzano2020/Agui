-- Product-specific presentation and receiving units stay scoped to the House catalog.
create table operations_internal.picker_groups (
  house_id uuid not null,
  house_item_id uuid not null,
  category text not null check (length(trim(category)) between 1 and 80),
  section text not null check (length(trim(section)) between 1 and 80),
  sort_order integer not null default 100,
  caption text,
  primary key (house_id, house_item_id),
  foreign key (house_id, house_item_id) references public.house_items (house_id, id) on delete cascade
);

create table operations_internal.receiving_units (
  house_id uuid not null,
  house_item_id uuid not null,
  code text not null check (code ~ '^[a-z][a-z0-9_-]{0,23}$' and code <> 'base'),
  label text not null check (length(trim(label)) between 1 and 30),
  base_unit text not null check (length(trim(base_unit)) between 1 and 30),
  factor numeric not null check (factor > 0 and factor <= 1000000 and factor = trunc(factor, 3)),
  whole boolean not null default true,
  sort_order integer not null,
  primary key (house_id, house_item_id, code),
  foreign key (house_id, house_item_id) references public.house_items (house_id, id) on delete cascade
);

alter table operations_internal.picker_groups enable row level security;
alter table operations_internal.receiving_units enable row level security;
revoke all on operations_internal.picker_groups, operations_internal.receiving_units
  from public, anon, authenticated, service_role;

alter table operations_internal.receipts add column entered_quantities jsonb, add column entered_display text;

create function operations_internal.picker(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_data jsonb := operations_internal.receiving(p_house);
  v_products jsonb;
begin
  select coalesce(jsonb_agg(product.value || jsonb_build_object(
    'category', coalesce(groups.category, 'Other products'),
    'section', coalesce(groups.section, 'Other products'),
    'section_order', coalesce(groups.sort_order, 10000),
    'caption', groups.caption,
    'units', coalesce(units.choices, '[]'::jsonb)
  ) order by product.ordinality), '[]'::jsonb) into v_products
  from jsonb_array_elements(v_data->'products') with ordinality product
  join public.house_items hi on hi.house_id = p_house and hi.id = (product.value->>'id')::uuid
  join public.items i on i.id = hi.item_id
  left join operations_internal.picker_groups groups
    on (groups.house_id, groups.house_item_id) = (hi.house_id, hi.id)
  left join lateral (
    select jsonb_agg(jsonb_build_object('code', u.code, 'label', u.label, 'whole', u.whole)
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

create function operations_internal.receive_units(
  p_house uuid, p_branch uuid, p_product uuid, p_entries jsonb, p_request uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_entity uuid := public.current_entity_id();
  v_access text := operations_internal.access(p_house, v_entity);
  v_previous operations_internal.receipts%rowtype;
  v_base_unit text;
  v_total numeric := 0;
  v_amount numeric;
  v_count integer;
  v_labels text[];
  v_result jsonb;
  v_entry record;
begin
  if auth.uid() is null or not exists (
    select 1 from operations_internal.receiving_branches(p_house, v_entity, v_access) b where b.id = p_branch
  ) then
    raise insufficient_privilege using message = 'Receiving branch access required';
  end if;
  if p_request is null or jsonb_typeof(p_entries) is distinct from 'object' then
    raise invalid_parameter_value using message = 'Choose the units and enter the amount received';
  end if;
  select count(*) into v_count from jsonb_object_keys(p_entries);
  if v_count not between 1 and 12 then
    raise invalid_parameter_value using message = 'Choose the units and enter the amount received';
  end if;

  -- Use the same product lock as the original receiver, including while replaying a request.
  select coalesce(nullif(trim(to_jsonb(i)->>'uom'), ''), 'Unit') into v_base_unit
  from public.house_items hi join public.items i on i.id = hi.item_id
  where hi.house_id = p_house and hi.id = p_product
    and (not coalesce((to_jsonb(i)->>'operations_only')::boolean, false) or i.house_id = p_house)
  for update of hi;
  if not found then
    raise invalid_parameter_value using message = 'Product is unavailable';
  end if;

  select * into v_previous from operations_internal.receipts
  where house_id = p_house and request_id = p_request;
  if found then
    if (v_previous.received_by, v_previous.branch_id, v_previous.house_item_id, v_previous.entered_quantities)
      is distinct from (v_entity, p_branch, p_product, p_entries) then
      raise unique_violation using message = 'Receipt reference already used';
    end if;
    return jsonb_build_object('product_name', v_previous.product_name,
      'quantity', v_previous.quantity, 'unit', v_previous.unit, 'entered_display', v_previous.entered_display);
  end if;

  select coalesce((
    select r.unit from operations_internal.receipts r
    where r.house_id = p_house and r.house_item_id = p_product limit 1
  ), v_base_unit) into v_base_unit;

  for v_entry in
    select q.key, q.value, coalesce(u.label, v_base_unit) as label, coalesce(u.factor, 1) as factor,
      coalesce(u.whole, false) as whole,
      (u.code is not null or (q.key = 'base' and not exists (
        select 1 from operations_internal.receiving_units configured
        where (configured.house_id, configured.house_item_id) = (p_house, p_product)
          and configured.base_unit = v_base_unit
      ))) as allowed
    from jsonb_each(p_entries) q
    left join operations_internal.receiving_units u
      on (u.house_id, u.house_item_id, u.code) = (p_house, p_product, q.key) and u.base_unit = v_base_unit
    order by u.sort_order, q.key
  loop
    if not v_entry.allowed or jsonb_typeof(v_entry.value) <> 'string'
      or (v_entry.value #>> '{}') !~ '^\d{1,7}(\.\d{1,3})?$' then
      raise invalid_parameter_value using message = 'Check the selected unit and amount';
    end if;
    v_amount := (v_entry.value #>> '{}')::numeric;
    if v_amount <= 0 or (v_entry.whole and v_amount <> trunc(v_amount)) then
      raise invalid_parameter_value using message = 'Enter a valid amount for the selected unit';
    end if;
    v_total := v_total + v_amount * v_entry.factor;
    v_labels := array_append(v_labels, trim_scale(v_amount)::text || ' ' || v_entry.label);
  end loop;

  v_result := operations_internal.receive(p_house, p_branch, p_product, v_total, p_request);
  update operations_internal.receipts
  set entered_quantities = p_entries, entered_display = array_to_string(v_labels, ' + ')
  where house_id = p_house and request_id = p_request and entered_quantities is null
  returning entered_display into v_previous.entered_display;
  if not found then
    raise unique_violation using message = 'Receipt reference already used';
  end if;

  return v_result || jsonb_build_object('entered_display', v_previous.entered_display);
end;
$$;

create function operations_internal.inventory_with_units(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_data jsonb := operations_internal.inventory(p_house);
  v_history jsonb;
begin
  select coalesce(jsonb_agg(m.value || jsonb_build_object('entered_display', r.entered_display)
    order by m.ordinality), '[]'::jsonb) into v_history
  from jsonb_array_elements(v_data->'movements') with ordinality m
  join operations_internal.receipts r on r.house_id = p_house and r.request_id = (m.value->>'request_id')::uuid;
  return jsonb_set(v_data, '{movements}', v_history);
end;
$$;

create function public.operations_get_picker(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.picker(p_house);
$$;
create function public.operations_receive_units(
  p_house uuid, p_branch uuid, p_product uuid, p_entries jsonb, p_request uuid
)
returns jsonb language sql security invoker set search_path = '' as $$
  select operations_internal.receive_units(p_house, p_branch, p_product, p_entries, p_request);
$$;
create function public.operations_inventory_with_units(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.inventory_with_units(p_house);
$$;

revoke execute on function operations_internal.picker(uuid), operations_internal.receive_units(uuid, uuid, uuid, jsonb, uuid),
  operations_internal.inventory_with_units(uuid),
  public.operations_get_picker(uuid), public.operations_receive_units(uuid, uuid, uuid, jsonb, uuid),
  public.operations_inventory_with_units(uuid) from public, anon, authenticated, service_role;
grant execute on function operations_internal.picker(uuid), operations_internal.receive_units(uuid, uuid, uuid, jsonb, uuid),
  operations_internal.inventory_with_units(uuid),
  public.operations_get_picker(uuid), public.operations_receive_units(uuid, uuid, uuid, jsonb, uuid),
  public.operations_inventory_with_units(uuid) to authenticated;

notify pgrst, 'reload schema';
