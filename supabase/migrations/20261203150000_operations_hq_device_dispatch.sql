-- Device capabilities belong to one House and branch.
create table operations_internal.hq_station_devices (
  house_id uuid not null,
  id uuid not null default gen_random_uuid(),
  branch_id uuid not null,
  label text not null,
  paired_by uuid not null,
  pairing_hash bytea unique,
  pairing_expires timestamptz not null,
  session_hash bytea unique,
  session_expires timestamptz,
  revoked_at timestamptz,
  primary key (house_id,id),
  unique (house_id,id,branch_id),
  foreign key (house_id,branch_id) references public.branches(house_id,id)
);
create table operations_internal.hq_dispatcher_pins (
  house_id uuid not null,
  employee_id uuid not null,
  branch_id uuid not null,
  pin_hash text not null,
  failures integer not null default 0,
  locked_until timestamptz,
  primary key (house_id,employee_id),
  foreign key (house_id,employee_id) references public.employees(house_id,id) on delete cascade,
  foreign key (house_id,branch_id) references public.branches(house_id,id)
);
alter table operations_internal.hq_station_devices enable row level security;
alter table operations_internal.hq_dispatcher_pins enable row level security;
revoke all on operations_internal.hq_station_devices,operations_internal.hq_dispatcher_pins from public,anon,authenticated,service_role;

alter table operations_internal.hq_releases
  alter column released_by drop not null,
  add column station_device_id uuid,
  add column dispatcher_employee_id uuid,
  add column dispatcher_name text,
  add constraint hq_release_actor_source check (
    (released_by is not null and station_device_id is null and dispatcher_employee_id is null and dispatcher_name is null)
    or (released_by is null and station_device_id is not null and dispatcher_employee_id is not null and dispatcher_name is not null)
  ),
  add foreign key (house_id,station_device_id,branch_id) references operations_internal.hq_station_devices(house_id,id,branch_id);
-- Dispatcher ID and name are historical snapshots and survive employee deletion.

create function operations_internal.hq_release_people(p_house uuid,p_branch uuid,p_actor uuid,p_device uuid)
returns table(id text,name text,code text) language sql stable set search_path = '' as $$
  select p.id,p.name,p.code from operations_internal.hq_dispatch_people(p_house,p_actor) p where p_device is null
  union all
  select e.id::text,trim(e.full_name),null::text from public.employees e
  where p_device is not null and (e.house_id,e.branch_id)=(p_house,p_branch) and lower(e.status)='active';
$$;

create function operations_internal.hq_catalog(p_house uuid)
returns jsonb language sql stable set search_path = '' as $$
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
$$;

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
      select operations_internal.hq_catalog(p_house)
    ) end
  );
end;
$$;

create function operations_internal.hq_picker_catalog(p_house uuid,p_products jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare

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
  from jsonb_array_elements(p_products) with ordinality product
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

  return v_products;
end;
$$;

create function operations_internal.post_hq_release(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb,p_details jsonb,p_actor uuid,p_device uuid,p_employee uuid,p_employee_name text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := p_actor;
  destination text;
  prior operations_internal.hq_releases%rowtype;
  line record;
  product uuid;
  product_name text;
  base_unit text;
  converted jsonb;
  qty numeric;
  available numeric;
  prepared_name text;
  checked_name text;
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

  if p_details is not null and (
    jsonb_typeof(p_details) is distinct from 'object'
    or jsonb_typeof(p_details->'prepared_by') is distinct from 'string'
    or jsonb_typeof(p_details->'checked_by') is distinct from 'string'
    or (p_details->>'prepared_by') !~ '^(self|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$'
    or (p_details->>'checked_by') !~ '^(self|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$'
    or coalesce(p_details->>'handoff_mode','') not in ('delivery','pickup')
    or jsonb_typeof(p_details->'handoff_to') is distinct from 'string'
    or char_length(trim(p_details->>'handoff_to')) not between 1 and 120
    or (p_details->>'handoff_to') !~ '[^[:space:]]'
  ) then
    raise invalid_parameter_value using message = 'Choose a preparer and checker and enter who will take the stock';
  end if;

  if p_details is not null then
    p_details := jsonb_build_object('prepared_by',p_details->>'prepared_by','checked_by',p_details->>'checked_by',
      'handoff_mode',p_details->>'handoff_mode','handoff_to',trim(p_details->>'handoff_to'));
  end if;

  insert into operations_internal.hq_releases
    (house_id,id,branch_id,destination_id,destination_name,released_by,request_lines,handoff_request,station_device_id,dispatcher_employee_id,dispatcher_name)
  values(p_house,p_request,p_branch,p_destination,destination,actor,p_lines,p_details,p_device,p_employee,p_employee_name)
  on conflict (house_id,id) do nothing;
  if not found then
    select * into strict prior from operations_internal.hq_releases where house_id=p_house and id=p_request;
    if (prior.branch_id,prior.destination_id,prior.released_by,prior.request_lines,prior.handoff_request,prior.station_device_id,prior.dispatcher_employee_id)
      is distinct from (p_branch,p_destination,actor,p_lines,p_details,p_device,p_employee) then
      raise unique_violation using message = 'Release reference already used';
    end if;
    return prior.id;
  end if;

  if p_details is not null then
    select person.name into prepared_name
    from operations_internal.hq_release_people(p_house,p_branch,actor,p_device) person where person.id=p_details->>'prepared_by';
    select person.name into checked_name
    from operations_internal.hq_release_people(p_house,p_branch,actor,p_device) person where person.id=p_details->>'checked_by';
    if prepared_name is null or checked_name is null then
      raise invalid_parameter_value using message = 'Choose an available preparer and checker from this workspace';
    end if;

    update operations_internal.hq_releases set
      handoff_details=jsonb_build_object('prepared_by',prepared_name,'checked_by',checked_name,
        'mode',p_details->>'handoff_mode','to',trim(p_details->>'handoff_to'))
    where house_id=p_house and id=p_request;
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

    if exists(select 1 from operations_internal.processing_only_products p
      where p.house_id=p_house and p.product=(line.value->>'product')::uuid) then
      raise invalid_parameter_value using message = 'This product is reserved for processing.', detail=product::text;
    end if;
    available := operations_internal.stock_on_hand(p_house,p_branch,product);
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

create or replace function operations_internal.picker(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  data jsonb := operations_internal.receiving(p_house);
begin
  return jsonb_set(data,'{products}',operations_internal.hq_picker_catalog(p_house,data->'products'));
end;
$$;

create or replace function operations_internal.release_hq_stock_with_details(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb,p_details jsonb
) returns uuid language sql security definer set search_path = '' as $$
  select operations_internal.post_hq_release(p_house,p_branch,p_destination,p_request,p_lines,p_details,
    operations_internal.require_hq_manager(p_house),null,null,null);
$$;

create or replace function operations_internal.get_hq_dispatch(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := operations_internal.require_hq_manager(p_house);
  data jsonb;
begin
  data := operations_internal.picker(p_house);
  data := jsonb_set(data,'{products}',(
    select coalesce(jsonb_agg(p.value order by p.ordinality),'[]'::jsonb)
    from jsonb_array_elements(data->'products') with ordinality p
    where not exists(select 1 from operations_internal.processing_only_products restricted
      where restricted.house_id=p_house and restricted.product=(p.value->>'id')::uuid)
  ));
  return data || jsonb_build_object(
    'people', (select jsonb_agg(to_jsonb(person) order by (person.id='self') desc, person.name, person.id)
      from operations_internal.hq_dispatch_people(p_house,actor) person),
    'balances', operations_internal.inventory(p_house)->'balances',
    'destinations', (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by lower(d.name)),'[]'::jsonb)
      from operations_internal.hq_destinations d where d.house_id=p_house),
    'releases', (select coalesce(jsonb_agg(jsonb_build_object(
        'id',r.id,'branch',b.name,'destination',r.destination_name,'released_at',r.released_at,'handoff',r.handoff_details,'dispatcher',r.dispatcher_name,
        'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'display',l.entered_display) order by l.line_order)
          from operations_internal.hq_release_lines l where l.house_id=r.house_id and l.release_id=r.id)
      ) order by r.released_at desc,r.id),'[]'::jsonb)
      from (select * from operations_internal.hq_releases where house_id=p_house order by released_at desc,id limit 50) r
      join public.branches b on b.house_id=p_house and b.id=r.branch_id)
  );
end;
$$;
create function operations_internal.require_hq_owner(p_house uuid)
returns uuid language plpgsql stable set search_path = '' as $$
declare actor uuid := public.current_entity_id();
begin
  if auth.uid() is null or not exists (
    select 1 from public.house_roles r where r.house_id=p_house and r.entity_id=actor and r.role='house_owner'
  ) then raise insufficient_privilege using message = 'HQ device setup requires the workspace owner'; end if;
  return actor;
end;
$$;

create function public.operations_hq_device_setup(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_owner(p_house);
  return jsonb_build_object(
    'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name),'[]')
      from public.branches b where b.house_id=p_house),
    'people',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',e.id,'name',e.full_name,'branch',e.branch_id,'enabled',p.employee_id is not null) order by e.full_name),'[]')
      from public.employees e left join operations_internal.hq_dispatcher_pins p
        on (p.house_id,p.employee_id,p.branch_id)=(e.house_id,e.id,e.branch_id)
      where e.house_id=p_house and lower(e.status)='active' and e.branch_id is not null),
    'devices',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',d.id,'name',d.label,'branch',d.branch_id,'paired',d.session_hash is not null,
        'expires',coalesce(d.session_expires,d.pairing_expires)) order by d.label),'[]')
      from operations_internal.hq_station_devices d where d.house_id=p_house and d.revoked_at is null
        and coalesce(d.session_expires,d.pairing_expires)>now())
  );
end;
$$;

create function public.operations_create_hq_device(p_house uuid,p_branch uuid,p_label text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := operations_internal.require_hq_owner(p_house);
  pairing_code text := encode(extensions.gen_random_bytes(16),'hex');
begin
  if p_label is null or length(trim(p_label)) not between 1 and 80 then
    raise invalid_parameter_value using message = 'Enter the device name';
  end if;
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then
    raise insufficient_privilege using message = 'HQ branch unavailable';
  end if;
  insert into operations_internal.hq_station_devices(house_id,branch_id,label,paired_by,pairing_hash,pairing_expires)
  values(p_house,p_branch,trim(p_label),actor,sha256(convert_to(pairing_code,'UTF8')),now()+interval '15 minutes');
  return pairing_code;
end;
$$;

create function public.operations_revoke_hq_device(p_house uuid,p_device uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_owner(p_house);
  update operations_internal.hq_station_devices set revoked_at=clock_timestamp(),pairing_hash=null,session_hash=null
  where (house_id,id)=(p_house,p_device) and revoked_at is null;
  return found;
end;
$$;

create function public.operations_set_hq_dispatcher_pin(p_house uuid,p_employee uuid,p_pin text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare employee_branch uuid;
begin
  perform operations_internal.require_hq_owner(p_house);
  if p_pin is null then
    delete from operations_internal.hq_dispatcher_pins where (house_id,employee_id)=(p_house,p_employee);
    return found;
  end if;
  if p_pin !~ '^[0-9]{6}$' then raise invalid_parameter_value using message = 'Enter a six-digit PIN'; end if;
  select e.branch_id into employee_branch from public.employees e
    where (e.house_id,e.id)=(p_house,p_employee) and lower(e.status)='active' for share;
  if employee_branch is null then raise insufficient_privilege using message = 'Choose an active employee assigned to a branch'; end if;
  insert into operations_internal.hq_dispatcher_pins(house_id,employee_id,branch_id,pin_hash)
  values(p_house,p_employee,employee_branch,extensions.crypt(p_pin,extensions.gen_salt('bf',10)))
  on conflict (house_id,employee_id) do update set branch_id=excluded.branch_id,pin_hash=excluded.pin_hash,failures=0,locked_until=null;
  return true;
end;
$$;

create function public.operations_pair_hq_device(p_slug text,p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare session_key text := encode(extensions.gen_random_bytes(32),'hex');
begin
  if p_code is null or p_code !~ '^[a-f0-9]{32}$' then return null; end if;
  update operations_internal.hq_station_devices d
  set pairing_hash=null,session_hash=sha256(convert_to(session_key,'UTF8')),session_expires=now()+interval '30 days'
  from public.houses h where h.id=d.house_id and h.slug=p_slug and d.revoked_at is null
    and d.pairing_expires>now() and d.pairing_hash=sha256(convert_to(p_code,'UTF8'));
  if not found then return null; end if;
  return session_key;
end;
$$;

create function public.operations_get_hq_device(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare device operations_internal.hq_station_devices%rowtype;
begin
  if p_session is null or p_session !~ '^[a-f0-9]{64}$' then return null; end if;
  select d.* into device from operations_internal.hq_station_devices d join public.houses h on h.id=d.house_id
  where h.slug=p_slug and d.session_hash=sha256(convert_to(p_session,'UTF8'))
    and d.revoked_at is null and d.session_expires>now();
  if not found then return null; end if;
  return jsonb_build_object(
    'label',device.label, 'can_manage',false, 'releases','[]'::jsonb,
    'branches',(select jsonb_build_array(jsonb_build_object('id',b.id,'name',b.name))
      from public.branches b where (b.house_id,b.id)=(device.house_id,device.branch_id)),
    'people',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]')
      from operations_internal.hq_release_people(device.house_id,device.branch_id,null,device.id) p),
    'dispatchers',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name) order by e.full_name,e.id),'[]')
      from operations_internal.hq_dispatcher_pins p join public.employees e
        on (e.house_id,e.id,e.branch_id)=(p.house_id,p.employee_id,p.branch_id)
      where (p.house_id,p.branch_id)=(device.house_id,device.branch_id) and lower(e.status)='active'),
    'destinations',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by d.name),'[]')
      from operations_internal.hq_destinations d where d.house_id=device.house_id),
    'products',(select coalesce(jsonb_agg(item.value order by item.ordinality),'[]')
      from jsonb_array_elements(operations_internal.hq_picker_catalog(device.house_id,operations_internal.hq_catalog(device.house_id)))
        with ordinality item
      where not exists(select 1 from operations_internal.processing_only_products restricted
        where (restricted.house_id,restricted.product)=(device.house_id,(item.value->>'id')::uuid))),
    'balances',(select coalesce(jsonb_agg(to_jsonb(balance)),'[]') from (
      select d.branch_id,d.product as house_item_id,d.unit,sum(d.quantity) as quantity
      from operations_internal.stock_deltas d where (d.house_id,d.branch_id)=(device.house_id,device.branch_id)
      group by d.branch_id,d.product,d.unit
    ) balance)
  );
end;
$$;

create function public.operations_hq_device_release(
  p_slug text,p_session text,p_dispatcher uuid,p_pin text,p_destination uuid,p_request uuid,p_lines jsonb,p_handoff jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  device operations_internal.hq_station_devices%rowtype;
  credential operations_internal.hq_dispatcher_pins%rowtype;
  dispatcher_name text;
  release_id uuid;
begin
  if p_session is null or p_session !~ '^[a-f0-9]{64}$' then return '{"status":"device"}'; end if;
  select d.* into device from operations_internal.hq_station_devices d join public.houses h on h.id=d.house_id
  where h.slug=p_slug and d.session_hash=sha256(convert_to(p_session,'UTF8'))
    and d.revoked_at is null and d.session_expires>clock_timestamp() for share of d;
  if not found then return '{"status":"device"}'; end if;

  select trim(e.full_name) into dispatcher_name from public.employees e
  where (e.house_id,e.id,e.branch_id)=(device.house_id,p_dispatcher,device.branch_id) and lower(e.status)='active'
  for share;
  if not found then return '{"status":"forbidden"}'; end if;
  select p.* into credential from operations_internal.hq_dispatcher_pins p
  where (p.house_id,p.employee_id,p.branch_id)=(device.house_id,p_dispatcher,device.branch_id)
  for update;
  if not found then return '{"status":"forbidden"}'; end if;
  if credential.locked_until>clock_timestamp() then return '{"status":"locked"}'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' or extensions.crypt(p_pin,credential.pin_hash)<>credential.pin_hash then
    update operations_internal.hq_dispatcher_pins p set
      failures=case when credential.locked_until is not null then 1 else credential.failures+1 end,
      locked_until=case when credential.locked_until is null and credential.failures>=4
        then clock_timestamp()+interval '5 minutes' else null end
    where (p.house_id,p.employee_id)=(device.house_id,p_dispatcher);
    return '{"status":"pin"}';
  end if;
  update operations_internal.hq_dispatcher_pins p set failures=0,locked_until=null
  where (p.house_id,p.employee_id)=(device.house_id,p_dispatcher) and (p.failures>0 or p.locked_until is not null);
  if jsonb_typeof(p_handoff) is distinct from 'object' then
    raise invalid_parameter_value using message = 'Complete the dispatch handoff';
  end if;
  release_id := operations_internal.post_hq_release(device.house_id,device.branch_id,p_destination,p_request,
    p_lines,p_handoff,null,device.id,p_dispatcher,dispatcher_name);
  return jsonb_build_object('status','released','id',release_id);
end;
$$;

revoke execute on function operations_internal.hq_catalog(uuid),operations_internal.hq_picker_catalog(uuid,jsonb),
  operations_internal.hq_release_people(uuid,uuid,uuid,uuid),operations_internal.require_hq_owner(uuid),
  operations_internal.post_hq_release(uuid,uuid,uuid,uuid,jsonb,jsonb,uuid,uuid,uuid,text),
  public.operations_hq_device_setup(uuid),public.operations_create_hq_device(uuid,uuid,text),
  public.operations_revoke_hq_device(uuid,uuid),public.operations_set_hq_dispatcher_pin(uuid,uuid,text),
  public.operations_pair_hq_device(text,text),public.operations_get_hq_device(text,text),
  public.operations_hq_device_release(text,text,uuid,text,uuid,uuid,jsonb,jsonb)
from public,anon,authenticated,service_role;
grant execute on function public.operations_hq_device_setup(uuid),public.operations_create_hq_device(uuid,uuid,text),
  public.operations_revoke_hq_device(uuid,uuid),public.operations_set_hq_dispatcher_pin(uuid,uuid,text) to authenticated;
grant execute on function public.operations_pair_hq_device(text,text),public.operations_get_hq_device(text,text),
  public.operations_hq_device_release(text,text,uuid,text,uuid,uuid,jsonb,jsonb) to anon,authenticated;
notify pgrst, 'reload schema';
