-- Keep the public legacy release contract and use the same stock transaction for both entry points.
alter table operations_internal.hq_releases
  add column if not exists handoff_request jsonb,
  add column if not exists handoff_details jsonb;

create or replace function operations_internal.hq_dispatch_people(p_house uuid,p_actor uuid)
returns table(id text,name text,code text)
language sql stable set search_path = '' as $$
  select 'self'::text,coalesce(nullif(trim(e.display_name),''),'Signed-in manager'),null::text
  from (select p_actor as id) actor left join public.entities e on e.id=actor.id
  union all
  select e.id::text,trim(e.full_name),e.code
  from public.employees e
  where e.house_id=p_house and lower(e.status)='active' and nullif(trim(e.full_name),'') is not null
    and e.entity_id is distinct from p_actor
$$;

create or replace function operations_internal.picker(p_house uuid)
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
    'brand', nullif(trim(i.brand),''),
    'units', coalesce(units.choices, '[]'::jsonb)
  ) order by product.ordinality), '[]'::jsonb) into v_products
  from jsonb_array_elements(v_data->'products') with ordinality product
  join public.house_items hi on hi.house_id = p_house and hi.id = (product.value->>'id')::uuid
  join public.items i on i.id = hi.item_id
  left join operations_internal.picker_groups groups
    on (groups.house_id, groups.house_item_id) = (hi.house_id, hi.id)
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

create or replace function operations_internal.release_hq_stock_with_details(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb,p_details jsonb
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
    (house_id,id,branch_id,destination_id,destination_name,released_by,request_lines,handoff_request)
  values(p_house,p_request,p_branch,p_destination,destination,actor,p_lines,p_details)
  on conflict (house_id,id) do nothing;
  if not found then
    select * into strict prior from operations_internal.hq_releases where house_id=p_house and id=p_request;
    if (prior.branch_id,prior.destination_id,prior.released_by,prior.request_lines,prior.handoff_request)
      is distinct from (p_branch,p_destination,actor,p_lines,p_details) then
      raise unique_violation using message = 'Release reference already used';
    end if;
    return prior.id;
  end if;

  if p_details is not null then
    select person.name into prepared_name
    from operations_internal.hq_dispatch_people(p_house,actor) person where person.id=p_details->>'prepared_by';
    select person.name into checked_name
    from operations_internal.hq_dispatch_people(p_house,actor) person where person.id=p_details->>'checked_by';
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

create or replace function operations_internal.get_hq_dispatch(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := operations_internal.require_hq_manager(p_house);
  data jsonb;
begin
  data := operations_internal.picker(p_house);
  return data || jsonb_build_object(
    'people', (select jsonb_agg(to_jsonb(person) order by (person.id='self') desc, person.name, person.id)
      from operations_internal.hq_dispatch_people(p_house,actor) person),
    'balances', operations_internal.inventory(p_house)->'balances',
    'destinations', (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by lower(d.name)),'[]'::jsonb)
      from operations_internal.hq_destinations d where d.house_id=p_house),
    'releases', (select coalesce(jsonb_agg(jsonb_build_object(
        'id',r.id,'branch',b.name,'destination',r.destination_name,'released_at',r.released_at,'handoff',r.handoff_details,
        'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'display',l.entered_display) order by l.line_order)
          from operations_internal.hq_release_lines l where l.house_id=r.house_id and l.release_id=r.id)
      ) order by r.released_at desc,r.id),'[]'::jsonb)
      from (select * from operations_internal.hq_releases where house_id=p_house order by released_at desc,id limit 50) r
      join public.branches b on b.house_id=p_house and b.id=r.branch_id)
  );
end;
$$;

create or replace function operations_internal.release_hq_stock(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb
)
returns uuid language sql security definer set search_path = '' as $$
  select operations_internal.release_hq_stock_with_details(p_house,p_branch,p_destination,p_request,p_lines,null);
$$;

create or replace function operations_internal.release_hq_stock_with_handoff(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb,p_handoff jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_handoff) is distinct from 'object' then
    raise invalid_parameter_value using message = 'Complete the dispatch handoff';
  end if;
  return operations_internal.release_hq_stock_with_details(p_house,p_branch,p_destination,p_request,p_lines,p_handoff);
end;
$$;

create or replace function public.operations_release_hq_stock_with_handoff(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb,p_handoff jsonb
)
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.release_hq_stock_with_handoff(p_house,p_branch,p_destination,p_request,p_lines,p_handoff);
$$;

revoke execute on function operations_internal.hq_dispatch_people(uuid,uuid),
  operations_internal.release_hq_stock_with_details(uuid,uuid,uuid,uuid,jsonb,jsonb),
  operations_internal.release_hq_stock_with_handoff(uuid,uuid,uuid,uuid,jsonb,jsonb),
  public.operations_release_hq_stock_with_handoff(uuid,uuid,uuid,uuid,jsonb,jsonb)
from public,anon,authenticated,service_role;
grant execute on function operations_internal.release_hq_stock_with_handoff(uuid,uuid,uuid,uuid,jsonb,jsonb),
  public.operations_release_hq_stock_with_handoff(uuid,uuid,uuid,uuid,jsonb,jsonb)
to authenticated;
notify pgrst,'reload schema';
