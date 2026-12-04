create table operations_internal.deliveries (
  house_id uuid not null,
  branch_id uuid not null,
  id uuid not null,
  received_by uuid not null,
  received_at timestamptz not null default clock_timestamp(),
  lines jsonb not null,
  primary key (house_id, id),
  unique (house_id, branch_id, id),
  foreign key (house_id, branch_id) references public.branches (house_id, id)
);
alter table operations_internal.deliveries enable row level security;
revoke all on operations_internal.deliveries from public, anon, authenticated, service_role;
create index deliveries_history on operations_internal.deliveries (house_id, received_at desc, id);

alter table operations_internal.receipts
  add column delivery_id uuid,
  add column delivery_line integer,
  add column delivery_caption text,
  add foreign key (house_id, branch_id, delivery_id)
    references operations_internal.deliveries (house_id, branch_id, id),
  add check ((delivery_id is null and delivery_line is null) or
    (delivery_id is not null and delivery_line is not null and delivery_line between 1 and 50));
create unique index receipts_delivery_lines
  on operations_internal.receipts (house_id, delivery_id, delivery_line) where delivery_id is not null;
create index receipts_legacy_history
  on operations_internal.receipts (house_id, received_at desc, request_id) where delivery_id is null;

create function operations_internal.receive_delivery(
  p_house uuid, p_branch uuid, p_request uuid, p_lines jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.current_entity_id();
  v_access text := operations_internal.access(p_house, v_actor);
  v_saved operations_internal.deliveries%rowtype;
  v_line record;
  v_product uuid;
  v_receipt uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from operations_internal.receiving_branches(p_house, v_actor, v_access) b where b.id = p_branch
  ) then
    raise insufficient_privilege using message = 'Receiving branch access required';
  end if;
  if p_request is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Enter products for the delivery';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 50 or exists (
    select 1 from jsonb_array_elements(p_lines) line
    where coalesce(line->>'product', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       or jsonb_typeof(line->'entries') is distinct from 'object'
  ) or (
    select count(distinct line->>'product') from jsonb_array_elements(p_lines) line
  ) <> jsonb_array_length(p_lines) then
    raise invalid_parameter_value using message = 'Use one line per product, up to 50 products';
  end if;

  insert into operations_internal.deliveries (house_id, branch_id, id, received_by, lines)
  values (p_house, p_branch, p_request, v_actor, p_lines)
  on conflict (house_id, id) do nothing
  returning * into v_saved;

  if found then
    -- Lock products in the same order across deliveries. Keep the staff's order for history.
    for v_line in
      select value, ordinality from jsonb_array_elements(p_lines) with ordinality
      order by value->>'product'
    loop
      v_product := (v_line.value->>'product')::uuid;
      v_receipt := gen_random_uuid();
      begin
        perform operations_internal.receive_units(p_house, p_branch, v_product, v_line.value->'entries', v_receipt);
      exception when invalid_parameter_value then
        raise invalid_parameter_value using
          message = 'Check the amount or units for this product', detail = v_product::text;
      end;
      update operations_internal.receipts
      set delivery_id = p_request, delivery_line = v_line.ordinality,
          delivery_caption = (
            select nullif(concat_ws(' · ',
              coalesce(nullif(trim(g.caption), ''), nullif(g.section, g.category)),
              nullif(trim(h.sku), '')), '')
            from public.house_items h left join operations_internal.picker_groups g
              on (g.house_id, g.house_item_id) = (h.house_id, h.id)
            where h.house_id = p_house and h.id = v_product
          )
      where house_id = p_house and request_id = v_receipt;
    end loop;
  else
    select * into strict v_saved from operations_internal.deliveries where house_id = p_house and id = p_request;
    if (v_saved.branch_id, v_saved.received_by, v_saved.lines) is distinct from (p_branch, v_actor, p_lines) then
      raise unique_violation using message = 'Delivery reference already used';
    end if;
  end if;

  return jsonb_build_object('id', v_saved.id, 'product_count', jsonb_array_length(v_saved.lines));
end;
$$;

create function operations_internal.inventory_deliveries(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_data jsonb := operations_internal.inventory(p_house);
  v_history jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', recent.id, 'legacy', recent.legacy, 'received_at', recent.received_at, 'branch_name', b.name,
    'lines', (
      select jsonb_agg(jsonb_build_object(
        'id', r.request_id, 'product_name', r.product_name, 'quantity', r.quantity, 'unit', r.unit,
        'caption', r.delivery_caption, 'entered_display', r.entered_display
      ) order by r.delivery_line)
      from operations_internal.receipts r
      where r.house_id = p_house and r.branch_id = recent.branch_id
        and ((recent.legacy and r.request_id = recent.id and r.delivery_id is null)
          or (not recent.legacy and r.delivery_id = recent.id))
    )
  ) order by recent.received_at desc, recent.id, recent.legacy), '[]'::jsonb)
  into v_history
  from (
    select d.id, d.branch_id, d.received_at, false as legacy
    from operations_internal.deliveries d where d.house_id = p_house
    union all
    select r.request_id, r.branch_id, r.received_at, true
    from operations_internal.receipts r where r.house_id = p_house and r.delivery_id is null
    order by received_at desc, id, legacy limit 50
  ) recent
  join public.branches b on b.house_id = p_house and b.id = recent.branch_id;
  return jsonb_build_object('balances', v_data->'balances', 'deliveries', v_history);
end;
$$;

create function public.operations_receive_delivery(p_house uuid, p_branch uuid, p_request uuid, p_lines jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select operations_internal.receive_delivery(p_house, p_branch, p_request, p_lines);
$$;
create function public.operations_inventory_deliveries(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.inventory_deliveries(p_house);
$$;

revoke execute on function operations_internal.receive_delivery(uuid, uuid, uuid, jsonb),
  operations_internal.inventory_deliveries(uuid),
  public.operations_receive_delivery(uuid, uuid, uuid, jsonb), public.operations_inventory_deliveries(uuid)
  from public, anon, authenticated, service_role;
grant execute on function operations_internal.receive_delivery(uuid, uuid, uuid, jsonb),
  operations_internal.inventory_deliveries(uuid),
  public.operations_receive_delivery(uuid, uuid, uuid, jsonb), public.operations_inventory_deliveries(uuid)
  to authenticated;

notify pgrst, 'reload schema';
