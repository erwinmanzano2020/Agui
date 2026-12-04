create schema operations_internal;
revoke all on schema operations_internal from public, anon, authenticated;
grant usage on schema operations_internal to authenticated;

create unique index if not exists operations_house_item_key on public.house_items (house_id, id);
create unique index if not exists branches_house_id_id_unique_idx on public.branches (house_id, id);

create table operations_internal.receipts (
  house_id uuid not null,
  request_id uuid not null,
  branch_id uuid not null,
  house_item_id uuid not null,
  received_by uuid not null,
  product_name text not null,
  unit text not null,
  quantity numeric not null check (quantity > 0 and quantity <= 1000000 and quantity = trunc(quantity, 3)),
  received_at timestamptz not null default clock_timestamp(),
  primary key (house_id, request_id),
  foreign key (house_id, branch_id) references public.branches (house_id, id),
  foreign key (house_id, house_item_id) references public.house_items (house_id, id)
);
alter table operations_internal.receipts enable row level security;
revoke all on operations_internal.receipts from public, anon, authenticated, service_role;
create index receipts_history on operations_internal.receipts (house_id, received_at desc, request_id);
create index receipts_item on operations_internal.receipts (house_id, house_item_id);

create function operations_internal.access(p_house uuid, p_entity uuid)
returns text language sql stable set search_path = '' as $$
  select case
    when exists (
      select 1 from public.house_roles r
      where r.house_id = p_house and r.entity_id = p_entity
        and lower(r.role) in ('owner', 'house_owner', 'business_owner', 'house_manager',
          'manager', 'business_admin', 'business_manager', 'workspace_admin')
    ) then 'manage'
    when exists (
      select 1 from public.house_roles r
      where r.house_id = p_house and r.entity_id = p_entity
        and lower(r.role) in ('house_staff', 'business_staff')
    ) then 'receive'
  end;
$$;

create function operations_internal.receiving_branches(p_house uuid, p_entity uuid, p_access text)
returns table (id uuid, name text) language sql stable set search_path = '' as $$
  select b.id, b.name from public.branches b
  where b.house_id = p_house and (
    p_access = 'manage' or (p_access = 'receive' and exists (
      select 1 from public.employees e
      where e.house_id = p_house and e.branch_id = b.id
        and e.entity_id = p_entity and lower(e.status) = 'active'
    ))
  );
$$;

create function operations_internal.receiving(p_house uuid)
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
      where hi.house_id = p_house
    ) end
  );
end;
$$;

create function operations_internal.receive(
  p_house uuid, p_branch uuid, p_product uuid, p_quantity numeric, p_request uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_entity uuid := public.current_entity_id();
  v_access text := operations_internal.access(p_house, v_entity);
  v_name text;
  v_unit text;
  v_receipt operations_internal.receipts%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from operations_internal.receiving_branches(p_house, v_entity, v_access) b where b.id = p_branch
  ) then
    raise insufficient_privilege using message = 'Receiving branch access required';
  end if;
  if p_request is null or p_quantity is null or p_quantity <= 0 or p_quantity > 1000000
    or p_quantity <> trunc(p_quantity, 3) then
    raise invalid_parameter_value using message = 'Invalid receipt quantity or reference';
  end if;

  -- Serialize receipts for the same product so its first received unit remains consistent.
  select i.name, coalesce(nullif(trim(to_jsonb(i)->>'uom'), ''), 'Unit') into v_name, v_unit
  from public.house_items hi join public.items i on i.id = hi.item_id
  where hi.house_id = p_house and hi.id = p_product
  for update of hi;
  if not found then
    raise invalid_parameter_value using message = 'Product is unavailable';
  end if;

  insert into operations_internal.receipts
    (house_id, request_id, branch_id, house_item_id, received_by, product_name, unit, quantity)
  values (p_house, p_request, p_branch, p_product, v_entity, v_name, coalesce((
    select r.unit from operations_internal.receipts r
    where r.house_id = p_house and r.house_item_id = p_product limit 1
  ), v_unit), p_quantity)
  on conflict (house_id, request_id) do nothing
  returning * into v_receipt;

  if not found then
    select * into strict v_receipt from operations_internal.receipts r
    where r.house_id = p_house and r.request_id = p_request;
    if (v_receipt.received_by, v_receipt.branch_id, v_receipt.house_item_id, v_receipt.quantity)
      is distinct from (v_entity, p_branch, p_product, p_quantity) then
      raise unique_violation using message = 'Receipt reference already used';
    end if;
  end if;

  return jsonb_build_object('product_name', v_receipt.product_name,
    'quantity', v_receipt.quantity, 'unit', v_receipt.unit);
end;
$$;

create function operations_internal.inventory(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or operations_internal.access(p_house, public.current_entity_id())
    is distinct from 'manage' then
    raise insufficient_privilege using message = 'Inventory access required';
  end if;
  return jsonb_build_object(
    'balances', (
      select coalesce(jsonb_agg(to_jsonb(balance) order by balance.branch_name, balance.product_name), '[]'::jsonb)
      from (
        select r.branch_id, r.house_item_id, b.name as branch_name,
          i.name as product_name, hi.sku, r.unit, sum(r.quantity) as quantity
        from operations_internal.receipts r
        join public.branches b on (b.house_id, b.id) = (r.house_id, r.branch_id)
        join public.house_items hi on (hi.house_id, hi.id) = (r.house_id, r.house_item_id)
        join public.items i on i.id = hi.item_id
        where r.house_id = p_house
        group by r.branch_id, r.house_item_id, b.name, i.name, hi.sku, r.unit
      ) balance
    ),
    'movements', (
      select coalesce(jsonb_agg(to_jsonb(movement) order by movement.received_at desc, movement.request_id), '[]'::jsonb)
      from (
        select r.request_id, b.name as branch_name, r.product_name, r.unit, r.quantity, r.received_at
        from operations_internal.receipts r
        join public.branches b on (b.house_id, b.id) = (r.house_id, r.branch_id)
        where r.house_id = p_house
        order by r.received_at desc, r.request_id limit 50
      ) movement
    )
  );
end;
$$;

create function public.operations_get_receiving(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.receiving(p_house);
$$;
create function public.operations_receive_stock(
  p_house uuid, p_branch uuid, p_product uuid, p_quantity numeric, p_request uuid
)
returns jsonb language sql security invoker set search_path = '' as $$
  select operations_internal.receive(p_house, p_branch, p_product, p_quantity, p_request);
$$;
create function public.operations_get_inventory(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.inventory(p_house);
$$;

revoke execute on all functions in schema operations_internal from public, anon, authenticated, service_role;
revoke execute on function public.operations_get_receiving(uuid),
  public.operations_receive_stock(uuid, uuid, uuid, numeric, uuid),
  public.operations_get_inventory(uuid) from public, anon, authenticated, service_role;
grant execute on function operations_internal.receiving(uuid),
  operations_internal.receive(uuid, uuid, uuid, numeric, uuid), operations_internal.inventory(uuid),
  public.operations_get_receiving(uuid), public.operations_receive_stock(uuid, uuid, uuid, numeric, uuid),
  public.operations_get_inventory(uuid) to authenticated;
notify pgrst, 'reload schema';
