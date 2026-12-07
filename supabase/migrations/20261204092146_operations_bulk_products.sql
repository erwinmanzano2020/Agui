create or replace function operations_internal.bulk_add_products(p_house uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb;
  info jsonb;
  row_sku text;
  existing_unit text;
  group_id uuid;
  group_mode text;
  added integer := 0;
begin
  perform operations_internal.require_hq_manager(p_house);
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Choose a CSV with products';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 200 then
    raise invalid_parameter_value using message = 'Choose between 1 and 200 products';
  end if;

  perform 1 from public.houses where id = p_house for no key update;
  for row_data in select value from jsonb_array_elements(p_rows) loop
    info := (row_data->'product') - 'group_id';
    row_sku := nullif(trim(info->>'sku'), '');
    if row_sku is null or nullif(trim(info->>'unit'), '') is null
      or (info->>'whole') is null or info->>'whole' not in ('yes', 'no') then
      raise invalid_parameter_value using message = 'Check the SKU, stock unit, and whole number setting';
    end if;

    -- Match the receipt-first stock unit used by the catalog preview.
    select coalesce((
      select r.unit from operations_internal.receipts r
      where (r.house_id,r.house_item_id)=(hi.house_id,hi.id) limit 1
    ), nullif(trim(i.uom), ''), 'Unit') into existing_unit
    from public.house_items hi
    join public.items i on i.id = hi.item_id
    where hi.house_id = p_house and lower(trim(hi.sku)) = lower(row_sku);
    if found then
      if lower(trim(existing_unit)) is distinct from lower(trim(info->>'unit')) then
        raise invalid_parameter_value using message = 'An existing SKU uses a different stock unit';
      end if;
      continue;
    end if;

    select g.id, g.card_by into group_id, group_mode
    from operations_internal.catalog_groups g
    where g.house_id = p_house and lower(g.department) = lower(info->>'department')
      and lower(g.category) = lower(info->>'category') and lower(g.name) = lower(info->>'group');
    if found then
      if group_mode is distinct from (info->>'card_by') then
        raise invalid_parameter_value using message = 'A product group uses a different picker card setting';
      end if;
      info := info || jsonb_build_object('group_id', group_id);
    end if;
    begin
      perform operations_internal.create_catalog_variant(
        p_house, gen_random_uuid(), info, info->>'whole' = 'yes', '[]'::jsonb
      );
    exception when unique_violation then
      raise unique_violation using message = 'Two products have the same variant details. Check the brand, form, and pack for each row.';
    end;
    added := added + 1;
  end loop;
  return added;
end;
$$;

create or replace function public.operations_bulk_add_products(p_house uuid, p_rows jsonb)
returns integer language sql security invoker set search_path = '' as $$
  select operations_internal.bulk_add_products(p_house, p_rows);
$$;

revoke all on function operations_internal.bulk_add_products(uuid, jsonb),
  public.operations_bulk_add_products(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function operations_internal.bulk_add_products(uuid, jsonb),
  public.operations_bulk_add_products(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
