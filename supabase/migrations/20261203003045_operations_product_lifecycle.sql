-- Archive affects new Operations movements. Existing ledger rows retain their product ID.
create table operations_internal.archived_products (
  house_id uuid not null,
  product_id uuid not null,
  archived_at timestamptz not null default now(),
  archived_by uuid not null,
  primary key (house_id, product_id),
  foreign key (house_id, product_id) references public.house_items(house_id, id) on delete cascade
);
alter table operations_internal.archived_products enable row level security;
revoke all on operations_internal.archived_products from public, anon, authenticated, service_role;

create index operations_release_product on operations_internal.hq_release_lines(house_id, product_id);

create function operations_internal.can_delete_product(p_house uuid, p_product uuid, p_item uuid)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select 1 from operations_internal.receipts where house_id = p_house and house_item_id = p_product
  ) and not exists (
    select 1 from operations_internal.hq_release_lines where house_id = p_house and product_id = p_product
  ) and not exists (
    select 1 from public.item_barcodes where item_id = p_item
  ) and not exists (
    select 1 from public.house_items where item_id = p_item and (house_id, id) <> (p_house, p_product)
  );
$$;

create function operations_internal.product_lifecycle(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(row.value || jsonb_build_object(
      'archived', archived.product_id is not null,
      'can_delete', case when i.operations_only and i.house_id = p_house then
        operations_internal.can_delete_product(p_house, hi.id, i.id)
      else false end
    ) order by row.ordinality), '[]'::jsonb)
    from jsonb_array_elements(operations_internal.picker_settings(p_house)) with ordinality row
    join public.house_items hi on hi.house_id = p_house and hi.id = (row.value->>'id')::uuid
    join public.items i on i.id = hi.item_id
    left join operations_internal.archived_products archived on (archived.house_id, archived.product_id) = (hi.house_id, hi.id)
  );
end;
$$;

create function operations_internal.change_product_lifecycle(p_house uuid, p_product uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := operations_internal.require_hq_manager(p_house);
  item uuid;
  owned boolean;
begin
  if p_product is null or p_action is null or p_action not in ('archive', 'restore', 'delete') then
    raise invalid_parameter_value using message = 'Choose an available product action.';
  end if;
  select i.id, i.operations_only and i.house_id is not distinct from p_house into item, owned
  from public.house_items hi join public.items i on i.id = hi.item_id
  where hi.house_id = p_house and hi.id = p_product and (not i.operations_only or i.house_id = p_house)
  for update of hi;
  if not found then raise invalid_parameter_value using message = 'Product unavailable.'; end if;

  if p_action = 'archive' then
    insert into operations_internal.archived_products(house_id, product_id, archived_by)
    values (p_house, p_product, actor) on conflict do nothing;
  elsif p_action = 'restore' then
    delete from operations_internal.archived_products where house_id = p_house and product_id = p_product;
  else
    if not owned then
      raise invalid_parameter_value using message = 'Shared products can be archived.';
    end if;
    -- Block new item-level links before checking dependencies and deleting.
    perform 1 from public.items where id = item and house_id = p_house and operations_only for update;
    if not found or not operations_internal.can_delete_product(p_house, p_product, item) then
      raise invalid_parameter_value using message = 'This product has stock history or linked records. Archive it instead.';
    end if;
    begin
      delete from public.items where id = item and house_id = p_house and operations_only;
    exception when foreign_key_violation then
      raise invalid_parameter_value using message = 'This product has linked records. Archive it instead.';
    end;
  end if;
end;
$$;

create function public.operations_product_lifecycle(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.product_lifecycle(p_house);
$$;

create function public.operations_change_product_lifecycle(p_house uuid, p_product uuid, p_action text)
returns void language sql security invoker set search_path = '' as $$
  select operations_internal.change_product_lifecycle(p_house, p_product, p_action);
$$;

-- Both generations of receiving and dispatch can have already-open drafts.
create function operations_internal.guard_active_movement()
returns trigger language plpgsql set search_path = '' as $$
declare
  product uuid;
begin
  if tg_table_name = 'receipts' then
    product := new.house_item_id;
  else
    product := new.product_id;
  end if;
  perform 1 from public.house_items where house_id = new.house_id and id = product for update;
  if exists (select 1 from operations_internal.archived_products where house_id = new.house_id and product_id = product) then
    if tg_table_name = 'receipts' then
      -- Legacy receive inserts before checking its existing request. Let its replay check run.
      if exists (
        select 1 from operations_internal.receipts r
        where r.house_id = new.house_id and r.request_id = new.request_id and r.house_item_id = product
      ) then
        return new;
      end if;
    end if;
    raise invalid_parameter_value using message = 'This product is archived. Restore it or remove it from the draft.';
  end if;
  return new;
end;
$$;

create trigger operations_active_receipt before insert on operations_internal.receipts
for each row execute function operations_internal.guard_active_movement();
create trigger operations_active_release before insert on operations_internal.hq_release_lines
for each row execute function operations_internal.guard_active_movement();

create or replace function operations_internal.receiving(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_entity uuid := public.current_entity_id();
  v_access text := operations_internal.access(p_house, v_entity);
  v_branches jsonb;
begin
  if auth.uid() is null or v_access is null then
    raise insufficient_privilege using message = 'Staff Station access required';
  end if;
  select coalesce(jsonb_agg(to_jsonb(b) order by b.name, b.id), '[]'::jsonb) into v_branches
  from operations_internal.receiving_branches(p_house, v_entity, v_access) b;

  return jsonb_build_object(
    'can_manage', v_access = 'manage',
    'branches', v_branches,
    'products', case when jsonb_array_length(v_branches) = 0 then '[]'::jsonb else (
      select coalesce(jsonb_agg(jsonb_build_object('id', hi.id, 'name', i.name, 'sku', hi.sku,
        'unit', coalesce(previous.unit, nullif(trim(to_jsonb(i)->>'uom'), ''), 'Unit'))
        order by i.name, hi.id), '[]'::jsonb)
      from public.house_items hi join public.items i on i.id = hi.item_id
      left join lateral (
        select r.unit from operations_internal.receipts r
        where r.house_id = p_house and r.house_item_id = hi.id
        limit 1
      ) previous on true
      where hi.house_id = p_house and (not i.operations_only or i.house_id = p_house)
        and not exists (
          select 1 from operations_internal.archived_products a where (a.house_id, a.product_id) = (hi.house_id, hi.id)
        )
    ) end
  );
end;
$$;

revoke execute on function operations_internal.can_delete_product(uuid, uuid, uuid),
  operations_internal.guard_active_movement(),
  operations_internal.product_lifecycle(uuid), operations_internal.change_product_lifecycle(uuid, uuid, text),
  public.operations_product_lifecycle(uuid), public.operations_change_product_lifecycle(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function operations_internal.product_lifecycle(uuid), operations_internal.change_product_lifecycle(uuid, uuid, text),
  public.operations_product_lifecycle(uuid), public.operations_change_product_lifecycle(uuid, uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
