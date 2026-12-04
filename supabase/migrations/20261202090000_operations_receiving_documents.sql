alter table operations_internal.deliveries add column receiving_details jsonb;
create index deliveries_supplier_suggestions on operations_internal.deliveries (house_id, received_at desc)
  where receiving_details->>'source' = 'supplier_delivery';

create function operations_internal.normalize_receiving_details(details jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_source text := details->>'source';
  v_document text := details->>'document';
  v_supplier text := nullif(trim(details->>'supplier'), '');
  v_reference text := nullif(trim(details->>'reference_number'), '');
  v_notes text := nullif(trim(details->>'notes'), '');
begin
  if jsonb_typeof(details) is distinct from 'object'
    or v_source is null or v_source not in ('supplier_delivery', 'own_procurement') then
    raise invalid_parameter_value using message = 'Choose the delivery source', detail = 'source';
  end if;
  if length(v_supplier) > 120 or (v_source = 'supplier_delivery' and v_supplier is null) then
    raise invalid_parameter_value using message = 'Check the supplier or seller name', detail = 'supplier';
  end if;
  if v_document is null
    or (v_source = 'supplier_delivery' and v_document not in ('dr','invoice','receipt'))
    or (v_source = 'own_procurement' and v_document not in ('receipt','none')) then
    raise invalid_parameter_value using message = 'Choose the delivery document', detail = 'document';
  end if;
  if length(v_reference) > 80 or (v_source = 'supplier_delivery' and v_reference is null)
    or (v_document = 'none' and v_reference is not null) then
    raise invalid_parameter_value using message = 'Check the document reference number', detail = 'reference_number';
  end if;
  if length(v_notes) > 500 then
    raise invalid_parameter_value using message = 'Use up to 500 characters for notes', detail = 'notes';
  end if;
  return jsonb_build_object('source', v_source, 'supplier', v_supplier, 'document', v_document,
    'reference_number', v_reference, 'notes', v_notes);
end;
$$;
revoke execute on function operations_internal.normalize_receiving_details(jsonb)
  from public, anon, authenticated, service_role;


create function operations_internal.receive_documented_delivery(
  p_house uuid, p_branch uuid, p_request uuid, p_lines jsonb, p_details jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.current_entity_id();
  v_access text := operations_internal.access(p_house, v_actor);
  v_saved operations_internal.deliveries%rowtype;
  v_line record;
  v_product uuid;
  v_receipt uuid;
  v_details jsonb;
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

  if p_details is not null then
    v_details := operations_internal.normalize_receiving_details(p_details);
  end if;

  insert into operations_internal.deliveries (house_id, branch_id, id, received_by, lines, receiving_details)
  values (p_house, p_branch, p_request, v_actor, p_lines, v_details)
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
    if (v_saved.branch_id, v_saved.received_by, v_saved.lines, v_saved.receiving_details)
      is distinct from (p_branch, v_actor, p_lines, v_details) then
      raise unique_violation using message = 'Delivery reference already used';
    end if;
  end if;

  return jsonb_build_object('id', v_saved.id, 'product_count', jsonb_array_length(v_saved.lines));
end;
$$;

create or replace function operations_internal.inventory_deliveries(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_data jsonb := operations_internal.inventory(p_house);
  v_history jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', recent.id, 'legacy', recent.legacy, 'received_at', recent.received_at, 'branch_name', b.name,
    'receiving_details', recent.receiving_details,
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
    select d.id, d.branch_id, d.received_at, false as legacy, d.receiving_details
    from operations_internal.deliveries d where d.house_id = p_house
    union all
    select r.request_id, r.branch_id, r.received_at, true, null::jsonb
    from operations_internal.receipts r where r.house_id = p_house and r.delivery_id is null
    order by received_at desc, id, legacy limit 50
  ) recent
  join public.branches b on b.house_id = p_house and b.id = recent.branch_id;
  return jsonb_build_object('balances', v_data->'balances', 'deliveries', v_history);
end;
$$;



create or replace function operations_internal.receive_delivery(
  p_house uuid, p_branch uuid, p_request uuid, p_lines jsonb
)
returns jsonb language sql security definer set search_path = '' as $$
  select operations_internal.receive_documented_delivery(p_house, p_branch, p_request, p_lines, null);
$$;

create function public.operations_receive_documented_delivery(
  p_house uuid, p_branch uuid, p_request uuid, p_lines jsonb, p_details jsonb
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if p_details is null then
    raise invalid_parameter_value using message = 'Choose the delivery source', detail = 'source';
  end if;
  return operations_internal.receive_documented_delivery(p_house,p_branch,p_request,p_lines,p_details);
end;
$$;

create function operations_internal.delivery_suppliers(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor uuid := public.current_entity_id();
  v_access text := operations_internal.access(p_house, v_actor);
  v_suppliers jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from operations_internal.receiving_branches(p_house, v_actor, v_access)
  ) then
    raise insufficient_privilege using message = 'Receiving branch access required';
  end if;

  select coalesce(jsonb_agg(s.name order by lower(s.name)), '[]'::jsonb) into v_suppliers
  from (
    select name from (
      select distinct on (lower(d.receiving_details->>'supplier'))
        d.receiving_details->>'supplier' as name, d.received_at
      from operations_internal.deliveries d
      join operations_internal.receiving_branches(p_house, v_actor, v_access) permitted
        on permitted.id = d.branch_id
      where d.house_id = p_house and d.receiving_details->>'source' = 'supplier_delivery'
      order by lower(d.receiving_details->>'supplier'), d.received_at desc, d.id
    ) recent order by received_at desc, name limit 100
  ) s;
  return v_suppliers;
end;
$$;

create function public.operations_delivery_suppliers(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.delivery_suppliers(p_house);
$$;

revoke execute on function operations_internal.receive_documented_delivery(uuid,uuid,uuid,jsonb,jsonb),
  public.operations_receive_documented_delivery(uuid,uuid,uuid,jsonb,jsonb),
  operations_internal.delivery_suppliers(uuid), public.operations_delivery_suppliers(uuid)
  from public, anon, authenticated, service_role;
grant execute on function operations_internal.receive_documented_delivery(uuid,uuid,uuid,jsonb,jsonb),
  public.operations_receive_documented_delivery(uuid,uuid,uuid,jsonb,jsonb),
  operations_internal.delivery_suppliers(uuid), public.operations_delivery_suppliers(uuid)
  to authenticated;

notify pgrst, 'reload schema';
