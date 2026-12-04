-- Reuse the House catalog. Older catalog installs may lack these existing product fields.
alter table public.items
  add column if not exists house_id uuid references public.houses(id) on delete cascade,
  add column if not exists uom text,
  add column if not exists is_sellable boolean not null default true,
  add column if not exists allow_in_pos boolean not null default true,
  add column operations_only boolean not null default false;

-- Preserve access to legacy rows on installations that have never enabled catalog RLS.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.items'::regclass) then
    create policy operations_preserve_legacy_items on public.items
      using (true) with check (true);
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.house_items'::regclass) then
    create policy operations_preserve_legacy_house_items on public.house_items
      using (true) with check (true);
  end if;
end;
$$;
alter table public.items enable row level security;
alter table public.house_items enable row level security;

-- Guard the linked rows too, including legacy adoption by a known item ID.
create function operations_internal.is_operations_product(p_item uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.items where id = p_item and operations_only);
$$;
revoke execute on function operations_internal.is_operations_product(uuid) from public, anon, authenticated, service_role;
grant execute on function operations_internal.is_operations_product(uuid) to anon, authenticated;

create policy operations_private_items on public.items
  as restrictive to anon, authenticated
  using (not operations_only) with check (not operations_only);
create policy operations_private_house_items on public.house_items
  as restrictive to anon, authenticated
  using (not operations_internal.is_operations_product(item_id))
  with check (not operations_internal.is_operations_product(item_id));

create function operations_internal.add_product(
  p_house uuid, p_product uuid, p_name text, p_unit text, p_sku text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_name text := nullif(trim(p_name), '');
  v_unit text := nullif(trim(p_unit), '');
  v_sku text := nullif(trim(p_sku), '');
  v_house_item uuid;
begin
  if auth.uid() is null or operations_internal.access(p_house, public.current_entity_id())
    is distinct from 'manage' then
    raise insufficient_privilege using message = 'Inventory management access required';
  end if;
  if p_product is null or v_name is null or char_length(v_name) > 120
    or v_unit is null or char_length(v_unit) > 30 or char_length(v_sku) > 50 then
    raise invalid_parameter_value using message = 'Invalid product details';
  end if;

  -- Serialize product adds for this House so checks and writes are atomic for duplicate SKUs.
  perform 1 from public.houses where id = p_house for no key update;

  select hi.id into v_house_item
  from public.items i join public.house_items hi on hi.item_id = i.id and hi.house_id = p_house
  where i.id = p_product and i.house_id = p_house and i.operations_only
    and i.name = v_name and i.uom = v_unit and hi.sku is not distinct from v_sku;
  if found then
    return v_house_item;
  end if;

  insert into public.items (id, house_id, name, uom, is_sellable, allow_in_pos, operations_only)
  values (p_product, p_house, v_name, v_unit, false, false, true)
  on conflict (id) do nothing;
  if not found then
    raise invalid_parameter_value using message = 'Product reference already used';
  end if;

  if v_sku is not null and exists (
    select 1 from public.house_items where house_id = p_house and lower(trim(sku)) = lower(v_sku)
  ) then
    raise unique_violation using message = 'SKU already used in this House';
  end if;
  insert into public.house_items (house_id, item_id, sku)
  values (p_house, p_product, v_sku)
  returning id into v_house_item;

  return v_house_item;
end;
$$;

create function public.operations_add_product(
  p_house uuid, p_product uuid, p_name text, p_unit text, p_sku text
)
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.add_product(p_house, p_product, p_name, p_unit, p_sku);
$$;

revoke execute on function operations_internal.add_product(uuid, uuid, text, text, text),
  public.operations_add_product(uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function operations_internal.add_product(uuid, uuid, text, text, text),
  public.operations_add_product(uuid, uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';
