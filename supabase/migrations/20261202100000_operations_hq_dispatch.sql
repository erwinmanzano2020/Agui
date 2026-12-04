create table operations_internal.hq_destinations (
  house_id uuid not null references public.houses(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  primary key (house_id,id)
);
create unique index hq_destination_name on operations_internal.hq_destinations (house_id,lower(name));
create table operations_internal.hq_releases (
  house_id uuid not null,
  id uuid not null,
  branch_id uuid not null,
  destination_id uuid not null,
  destination_name text not null,
  receiving_mode text not null default 'record_only' check (receiving_mode = 'record_only'),
  released_by uuid not null,
  released_at timestamptz not null default clock_timestamp(),
  request_lines jsonb not null,
  primary key (house_id,id),
  unique (house_id,id,branch_id),
  foreign key (house_id,branch_id) references public.branches(house_id,id),
  foreign key (house_id,destination_id) references operations_internal.hq_destinations(house_id,id)
);
create table operations_internal.hq_release_lines (
  house_id uuid not null,
  release_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  product_name text not null,
  quantity numeric not null check (quantity > 0),
  unit text not null,
  entered_display text not null,
  line_order integer not null,
  primary key (house_id,release_id,product_id),
  foreign key (house_id,release_id,branch_id) references operations_internal.hq_releases(house_id,id,branch_id),
  foreign key (house_id,product_id) references public.house_items(house_id,id)
);
create index hq_release_stock on operations_internal.hq_release_lines (house_id,branch_id,product_id);
create index hq_release_recent on operations_internal.hq_releases(house_id,released_at desc,id);
alter table operations_internal.hq_destinations enable row level security;
alter table operations_internal.hq_releases enable row level security;
alter table operations_internal.hq_release_lines enable row level security;
revoke all on operations_internal.hq_destinations, operations_internal.hq_releases,
  operations_internal.hq_release_lines from public, anon, authenticated, service_role;

create function operations_internal.require_hq_manager(p_house uuid)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  actor uuid := public.current_entity_id();
begin
  if auth.uid() is null or operations_internal.access(p_house,actor) is distinct from 'manage' then
    raise insufficient_privilege using message = 'HQ stock management access required';
  end if;
  return actor;
end;
$$;

create function operations_internal.add_hq_destination(p_house uuid,p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  destination uuid;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_name is null or char_length(trim(p_name)) not between 1 and 120 then
    raise invalid_parameter_value using message = 'Enter a destination name';
  end if;
  insert into operations_internal.hq_destinations(house_id,name)
  values(p_house,trim(p_name)) returning id into destination;
  return destination;
end;
$$;


create function operations_internal.convert_stock_units(p_house uuid,p_product uuid,v_base_unit text,p_entries jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_total numeric := 0;
  v_amount numeric;
  v_entry record;
  v_labels text[];
begin
  if jsonb_typeof(p_entries) is distinct from 'object' then
    raise invalid_parameter_value using message = 'Enter the amount';
  end if;
  if (select count(*) from jsonb_object_keys(p_entries)) not between 1 and 12 then
    raise invalid_parameter_value using message = 'Choose units and enter the amount';
  end if;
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


  if v_total <= 0 or v_total > 1000000 or v_total <> trunc(v_total,3) then
    raise invalid_parameter_value using message = 'Invalid stock quantity';
  end if;
  return jsonb_build_object('quantity',v_total,'display',array_to_string(v_labels,' + '));
end;
$$;
create or replace function operations_internal.receive_units(
  p_house uuid, p_branch uuid, p_product uuid, p_entries jsonb, p_request uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_entity uuid := public.current_entity_id();
  v_access text := operations_internal.access(p_house, v_entity);
  v_previous operations_internal.receipts%rowtype;
  v_base_unit text;
  v_result jsonb;
  v_conversion jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from operations_internal.receiving_branches(p_house, v_entity, v_access) b where b.id = p_branch
  ) then
    raise insufficient_privilege using message = 'Receiving branch access required';
  end if;
  if p_request is null or jsonb_typeof(p_entries) is distinct from 'object' then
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

  v_conversion := operations_internal.convert_stock_units(p_house,p_product,v_base_unit,p_entries);
  v_result := operations_internal.receive(p_house, p_branch, p_product, (v_conversion->>'quantity')::numeric, p_request);
  update operations_internal.receipts
  set entered_quantities = p_entries, entered_display = v_conversion->>'display'
  where house_id = p_house and request_id = p_request and entered_quantities is null
  returning entered_display into v_previous.entered_display;
  if not found then
    raise unique_violation using message = 'Receipt reference already used';
  end if;

  return v_result || jsonb_build_object('entered_display', v_previous.entered_display);
end;
$$;


create or replace function operations_internal.inventory(p_house uuid)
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
          i.name as product_name, hi.sku, r.unit, sum(r.quantity) - coalesce((
            select sum(l.quantity) from operations_internal.hq_release_lines l
            where l.house_id=p_house and l.branch_id=r.branch_id and l.product_id=r.house_item_id
          ),0) as quantity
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



create function operations_internal.release_hq_stock(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := operations_internal.require_hq_manager(p_house);
  destination text;
  prior operations_internal.hq_releases%rowtype;
  line record;
  product uuid;
  product_name text;
  base_unit text;
  converted jsonb;
  qty numeric;
  available numeric;
begin
  if not exists (select 1 from public.branches b where b.house_id=p_house and b.id=p_branch) then
    raise insufficient_privilege using message = 'HQ branch unavailable';
  end if;
  select d.name into destination from operations_internal.hq_destinations d
  where d.house_id=p_house and d.id=p_destination;
  if not found then raise invalid_parameter_value using message = 'Choose an available destination'; end if;
  if p_request is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Choose the products to send';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 50 or exists (
    select 1 from jsonb_array_elements(p_lines) l
    where coalesce(l->>'product','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or jsonb_typeof(l->'entries') is distinct from 'object'
  ) or (select count(distinct l->>'product') from jsonb_array_elements(p_lines) l) <> jsonb_array_length(p_lines)
    then raise invalid_parameter_value using message = 'Use one line per product, up to 50 products'; end if;

  insert into operations_internal.hq_releases(house_id,id,branch_id,destination_id,destination_name,released_by,request_lines)
  values(p_house,p_request,p_branch,p_destination,destination,actor,p_lines)
  on conflict (house_id,id) do nothing;
  if not found then
    select * into strict prior from operations_internal.hq_releases where house_id=p_house and id=p_request;
    if (prior.branch_id,prior.destination_id,prior.released_by,prior.request_lines)
      is distinct from (p_branch,p_destination,actor,p_lines) then
      raise unique_violation using message = 'Release reference already used';
    end if;
    return prior.id;
  end if;

  for line in select value,ordinality from jsonb_array_elements(p_lines) with ordinality order by value->>'product'
  loop
    product := (line.value->>'product')::uuid;
    select i.name, coalesce(nullif(trim(to_jsonb(i)->>'uom'),''),'Unit')
    into product_name,base_unit
    from public.house_items hi join public.items i on i.id=hi.item_id
    where hi.house_id=p_house and hi.id=product and (not i.operations_only or i.house_id=p_house)
    for update of hi;
    if not found then raise invalid_parameter_value using message = 'Product unavailable', detail = product::text; end if;

    -- Share the receipt/product lock and its pinned stock unit.
    select coalesce((select r.unit from operations_internal.receipts r
      where r.house_id=p_house and r.house_item_id=product limit 1),base_unit) into base_unit;
    begin
      converted := operations_internal.convert_stock_units(p_house,product,base_unit,line.value->'entries');
    exception when invalid_parameter_value then
      raise invalid_parameter_value using message = 'Check this product’s amounts or units', detail = product::text;
    end;
    qty := (converted->>'quantity')::numeric;

    select coalesce((
      select sum(r.quantity) from operations_internal.receipts r
      where r.house_id=p_house and r.branch_id=p_branch and r.house_item_id=product
    ),0) - coalesce((
      select sum(l.quantity) from operations_internal.hq_release_lines l
      where l.house_id=p_house and l.branch_id=p_branch and l.product_id=product
    ),0) into available;
    if qty > available then
      raise check_violation using message = 'Not enough stock at this branch', detail = product::text;
    end if;
    insert into operations_internal.hq_release_lines
      (house_id,release_id,branch_id,product_id,product_name,quantity,unit,entered_display,line_order)
    values(p_house,p_request,p_branch,product,product_name,qty,base_unit,converted->>'display',line.ordinality);
  end loop;
  return p_request;
end;
$$;

create function operations_internal.get_hq_dispatch(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  data jsonb;
begin
  perform operations_internal.require_hq_manager(p_house);
  data := operations_internal.picker(p_house);
  return data || jsonb_build_object(
    'balances', operations_internal.inventory(p_house)->'balances',
    'destinations', (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by lower(d.name)),'[]'::jsonb)
      from operations_internal.hq_destinations d where d.house_id=p_house),
    'releases', (select coalesce(jsonb_agg(jsonb_build_object(
        'id',r.id,'branch',b.name,'destination',r.destination_name,'released_at',r.released_at,
        'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'display',l.entered_display) order by l.line_order)
          from operations_internal.hq_release_lines l where l.house_id=r.house_id and l.release_id=r.id)
      ) order by r.released_at desc,r.id),'[]'::jsonb)
      from (select * from operations_internal.hq_releases where house_id=p_house order by released_at desc,id limit 50) r
      join public.branches b on b.house_id=p_house and b.id=r.branch_id)
  );
end;
$$;

create function public.operations_get_hq_dispatch(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.get_hq_dispatch(p_house);
$$;
create function public.operations_add_hq_destination(p_house uuid,p_name text)
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.add_hq_destination(p_house,p_name);
$$;
create function public.operations_release_hq_stock(p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.release_hq_stock(p_house,p_branch,p_destination,p_request,p_lines);
$$;

revoke execute on function operations_internal.require_hq_manager(uuid),
  operations_internal.convert_stock_units(uuid,uuid,text,jsonb),
  operations_internal.get_hq_dispatch(uuid), operations_internal.add_hq_destination(uuid,text),
  operations_internal.release_hq_stock(uuid,uuid,uuid,uuid,jsonb),
  public.operations_get_hq_dispatch(uuid), public.operations_add_hq_destination(uuid,text),
  public.operations_release_hq_stock(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function operations_internal.get_hq_dispatch(uuid), operations_internal.add_hq_destination(uuid,text),
  operations_internal.release_hq_stock(uuid,uuid,uuid,uuid,jsonb),
  public.operations_get_hq_dispatch(uuid), public.operations_add_hq_destination(uuid,text),
  public.operations_release_hq_stock(uuid,uuid,uuid,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
