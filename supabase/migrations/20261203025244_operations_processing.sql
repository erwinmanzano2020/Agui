create table operations_internal.processing_templates (
  house_id uuid not null references public.houses(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  output uuid not null,
  primary key (house_id, id),
  foreign key (house_id, output) references public.house_items(house_id, id)
);
create unique index processing_template_name on operations_internal.processing_templates(house_id, lower(name));

create table operations_internal.processing_materials (
  house_id uuid not null,
  template uuid not null,
  product uuid not null,
  primary key (house_id, template, product),
  foreign key (house_id, template) references operations_internal.processing_templates(house_id, id) on delete cascade,
  foreign key (house_id, product) references public.house_items(house_id, id)
);

create table operations_internal.processing_batches (
  house_id uuid not null,
  id uuid not null,
  branch_id uuid not null,
  template uuid not null,
  name text not null,
  submitted_by uuid not null,
  processors text[] not null,
  request jsonb not null,
  posted_at timestamptz not null default now(),
  primary key (house_id, id),
  foreign key (house_id, branch_id) references public.branches(house_id, id),
  foreign key (house_id, template) references operations_internal.processing_templates(house_id, id)
);

create table operations_internal.processing_lines (
  house_id uuid not null,
  batch uuid not null,
  product uuid not null,
  product_name text not null,
  unit text not null,
  quantity numeric not null check (quantity <> 0),
  entered_display text not null,
  primary key (house_id, batch, product),
  foreign key (house_id, batch) references operations_internal.processing_batches(house_id, id),
  foreign key (house_id, product) references public.house_items(house_id, id)
);
create index processing_stock on operations_internal.processing_lines(house_id, product, batch);
create index processing_history on operations_internal.processing_batches(house_id, posted_at desc, id);

create table operations_internal.processing_only_products (
  house_id uuid not null,
  product uuid not null,
  primary key (house_id, product),
  foreign key (house_id, product) references public.house_items(house_id, id) on delete cascade
);

alter table operations_internal.processing_templates enable row level security;
alter table operations_internal.processing_materials enable row level security;
alter table operations_internal.processing_batches enable row level security;
alter table operations_internal.processing_lines enable row level security;
alter table operations_internal.processing_only_products enable row level security;
revoke all on operations_internal.processing_templates, operations_internal.processing_materials,
  operations_internal.processing_batches, operations_internal.processing_lines, operations_internal.processing_only_products
  from public, anon, authenticated, service_role;

create view operations_internal.stock_deltas as
  select house_id, branch_id, house_item_id as product, unit, quantity from operations_internal.receipts
  union all
  select house_id, branch_id, product_id, unit, -quantity from operations_internal.hq_release_lines
  union all
  select l.house_id, b.branch_id, l.product, l.unit, l.quantity
  from operations_internal.processing_lines l
  join operations_internal.processing_batches b on (b.house_id,b.id)=(l.house_id,l.batch);
revoke all on operations_internal.stock_deltas from public, anon, authenticated, service_role;

create function operations_internal.stock_on_hand(p_house uuid,p_branch uuid,p_product uuid)
returns numeric language sql stable set search_path = '' as $$
  select coalesce(sum(quantity),0) from operations_internal.stock_deltas
  where house_id=p_house and branch_id=p_branch and product=p_product;
$$;

create function operations_internal.processing_history(p_house uuid,p_branches uuid[])
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',b.id,'name',b.name,'branch',br.name,'posted_at',b.posted_at,'processors',b.processors,
    'lines',(select jsonb_agg(jsonb_build_object('product_name',l.product_name,
      'quantity',l.quantity,'unit',l.unit,'entered_display',l.entered_display) order by l.quantity>0,l.product_name)
      from operations_internal.processing_lines l where (l.house_id,l.batch)=(b.house_id,b.id))
  ) order by b.posted_at desc,b.id),'[]'::jsonb)
  from (select * from operations_internal.processing_batches
    where house_id=p_house and branch_id=any(p_branches) order by posted_at desc,id limit 50) b
  join public.branches br on (br.house_id,br.id)=(b.house_id,b.branch_id);
$$;

create function operations_internal.processing_people(p_house uuid,p_actor uuid)
returns table(id text,name text,code text) language sql stable set search_path = '' as $$
  select person.id,person.name,person.code
  from operations_internal.hq_dispatch_people(p_house,p_actor) person
  where person.id='self' or operations_internal.access(p_house,p_actor)='manage'
    or exists(select 1 from public.employees e
      join operations_internal.receiving_branches(p_house,p_actor,'receive') b on b.id=e.branch_id
      where e.house_id=p_house and e.id::text=person.id);
$$;

create function operations_internal.get_processing(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := public.current_entity_id();
  access_level text := operations_internal.access(p_house,actor);
  data jsonb := operations_internal.picker(p_house);
begin
  if auth.uid() is null or access_level is null then
    raise insufficient_privilege using message = 'Processing access required';
  end if;
  return data || jsonb_build_object(
    'templates',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'output',t.output,
        'materials',(select jsonb_agg(m.product order by m.product)
          from operations_internal.processing_materials m where (m.house_id,m.template)=(t.house_id,t.id)))
      order by t.name),'[]'::jsonb)
      from operations_internal.processing_templates t where t.house_id=p_house),
    'people',(select coalesce(jsonb_agg(to_jsonb(person) order by (person.id='self') desc,person.name),'[]'::jsonb)
      from operations_internal.processing_people(p_house,actor) person),
    'history',operations_internal.processing_history(p_house,array(
      select id from operations_internal.receiving_branches(p_house,actor,access_level)))
  );
end;
$$;

create function operations_internal.create_processing_template(p_house uuid,p_name text,p_output uuid,p_materials uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  template_id uuid;
  v_product uuid;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_name is null or char_length(trim(p_name)) not between 1 and 100 or p_output is null
    or coalesce(cardinality(p_materials),0) not between 1 and 30
    or (select count(distinct m) from unnest(p_materials) m) <> cardinality(p_materials)
    or p_output=any(p_materials) then
    raise invalid_parameter_value using message = 'Choose a finished product and its eligible materials.';
  end if;
  foreach v_product in array array(select p from unnest(p_materials || p_output) p order by p) loop
    perform 1 from public.house_items hi join public.items i on i.id=hi.item_id
    where hi.house_id=p_house and hi.id=v_product and (not i.operations_only or i.house_id=p_house) for update of hi;
    if not found or exists(select 1 from operations_internal.archived_products a
      where a.house_id=p_house and a.product_id=v_product) then
      raise invalid_parameter_value using message = 'Choose active products in this workspace.';
    end if;
  end loop;
  insert into operations_internal.processing_templates(house_id,name,output)
  values(p_house,trim(p_name),p_output) returning id into template_id;
  insert into operations_internal.processing_materials(house_id,template,product)
  select p_house,template_id,m from unnest(p_materials) m;
  return template_id;
end;
$$;

create function operations_internal.set_processing_only(p_house uuid,p_product uuid,p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  perform 1 from public.house_items hi join public.items i on i.id=hi.item_id
  where hi.house_id=p_house and hi.id=p_product and (not i.operations_only or i.house_id=p_house) for update of hi;
  if not found or p_enabled is null then raise invalid_parameter_value using message = 'Product unavailable.'; end if;
  if p_enabled then
    insert into operations_internal.processing_only_products values (p_house,p_product) on conflict do nothing;
  else
    delete from operations_internal.processing_only_products where house_id=p_house and product=p_product;
  end if;
end;
$$;

create function operations_internal.post_processing(
  p_house uuid,p_branch uuid,p_request uuid,p_template uuid,p_inputs jsonb,p_output jsonb,p_people jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.current_entity_id();
  chosen operations_internal.processing_templates%rowtype;
  prior operations_internal.processing_batches%rowtype;
  payload jsonb := jsonb_build_object('inputs',p_inputs,'output',p_output,'people',p_people);
  name_list text[];
  line record;
  v_product uuid;
  item_name text;
  stock_unit text;
  converted jsonb;
  amount numeric;
begin
  if auth.uid() is null or not exists (select 1 from operations_internal.receiving_branches(
    p_house,actor,operations_internal.access(p_house,actor)) b where b.id=p_branch) then
    raise insufficient_privilege using message = 'Processing branch access required.';
  end if;
  if p_request is null or jsonb_typeof(p_inputs) is distinct from 'array'
    or jsonb_typeof(p_output) is distinct from 'object' or jsonb_typeof(p_people) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Complete the materials, finished output and processors.';
  end if;
  select * into prior from operations_internal.processing_batches where house_id=p_house and id=p_request;
  if found then
    if (prior.branch_id,prior.template,prior.submitted_by,prior.request)
      is distinct from (p_branch,p_template,actor,payload) then
      raise unique_violation using message = 'Processing reference already used.';
    end if;
    return prior.id;
  end if;
  select * into chosen from operations_internal.processing_templates where house_id=p_house and id=p_template;
  if not found then raise invalid_parameter_value using message = 'Choose a processing template.'; end if;
  if jsonb_array_length(p_inputs) not between 1 and 30 or jsonb_array_length(p_people) not between 1 and 20
    or exists (select 1 from jsonb_array_elements(p_inputs) l where
      coalesce(l->>'product','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or jsonb_typeof(l->'entries') is distinct from 'object')
    or (select count(distinct l->>'product') from jsonb_array_elements(p_inputs) l) <> jsonb_array_length(p_inputs) then
    raise invalid_parameter_value using message = 'Choose one quantity per material and name at least one processor.';
  end if;
  -- Roster IDs are resolved inside the current House. Temporary names are explicit labels.
  select array_agg(coalesce(roster.name,nullif(trim(entry.value->>'name'),'')) order by entry.ordinality) into name_list
  from jsonb_array_elements(p_people) with ordinality entry
  left join operations_internal.processing_people(p_house,actor) roster on roster.id=entry.value->>'id'
  where (entry.value ? 'id' and roster.id is not null and not (entry.value ? 'name'))
    or (not (entry.value ? 'id') and jsonb_typeof(entry.value->'name')='string'
        and char_length(trim(entry.value->>'name')) between 1 and 100);
  if coalesce(cardinality(name_list),0) <> jsonb_array_length(p_people) then
    raise invalid_parameter_value using message = 'Check the processor names.';
  end if;
  insert into operations_internal.processing_batches(house_id,id,branch_id,template,name,submitted_by,processors,request)
  values(p_house,p_request,p_branch,p_template,chosen.name,actor,name_list,payload)
  on conflict (house_id,id) do nothing;
  if not found then
    select * into strict prior from operations_internal.processing_batches where house_id=p_house and id=p_request;
    if (prior.branch_id,prior.template,prior.submitted_by,prior.request)
      is distinct from (p_branch,p_template,actor,payload) then
      raise unique_violation using message = 'Processing reference already used.';
    end if;
    return prior.id;
  end if;

  for line in
    select * from (
      select (l->>'product')::uuid as product,l->'entries' as entries,true as material
      from jsonb_array_elements(p_inputs) l
      union all select chosen.output,p_output,false
    ) lines order by product
  loop
    v_product := line.product;
    if line.material and not exists(select 1 from operations_internal.processing_materials m
      where m.house_id=p_house and m.template=p_template and m.product=v_product) then
      raise invalid_parameter_value using message = 'A selected material is unavailable for this template.';
    end if;
    select i.name,coalesce(nullif(trim(i.uom),''),'Unit') into item_name,stock_unit
    from public.house_items hi join public.items i on i.id=hi.item_id
    where hi.house_id=p_house and hi.id=v_product and (not i.operations_only or i.house_id=p_house) for update of hi;
    if not found or exists(select 1 from operations_internal.archived_products a where a.house_id=p_house and a.product_id=v_product) then
      raise invalid_parameter_value using message = 'A product is archived or unavailable.';
    end if;
    select coalesce((select r.unit from operations_internal.receipts r
      where r.house_id=p_house and r.house_item_id=v_product limit 1),stock_unit) into stock_unit;
    converted := operations_internal.convert_stock_units(p_house,v_product,stock_unit,line.entries);
    amount := (converted->>'quantity')::numeric;
    if line.material and amount > operations_internal.stock_on_hand(p_house,p_branch,v_product) then
      raise check_violation using message = 'Not enough stock at this branch for ' || item_name;
    end if;
    insert into operations_internal.processing_lines(house_id,batch,product,product_name,unit,quantity,entered_display)
    values(p_house,p_request,v_product,item_name,stock_unit,case when line.material then -amount else amount end,converted->>'display');
  end loop;
  return p_request;
end;
$$;

create function public.operations_get_processing(p_house uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select operations_internal.get_processing(p_house);
$$;
create function public.operations_create_processing_template(p_house uuid,p_name text,p_output uuid,p_materials uuid[])
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.create_processing_template(p_house,p_name,p_output,p_materials);
$$;
create function public.operations_set_processing_only(p_house uuid,p_product uuid,p_enabled boolean)
returns void language sql security invoker set search_path = '' as $$
  select operations_internal.set_processing_only(p_house,p_product,p_enabled);
$$;
create function public.operations_post_processing(
  p_house uuid,p_branch uuid,p_request uuid,p_template uuid,p_inputs jsonb,p_output jsonb,p_people jsonb
)
returns uuid language sql security invoker set search_path = '' as $$
  select operations_internal.post_processing(p_house,p_branch,p_request,p_template,p_inputs,p_output,p_people);
$$;

revoke execute on function operations_internal.stock_on_hand(uuid,uuid,uuid),
  operations_internal.processing_history(uuid,uuid[]), operations_internal.processing_people(uuid,uuid), operations_internal.get_processing(uuid),
  operations_internal.create_processing_template(uuid,text,uuid,uuid[]), operations_internal.set_processing_only(uuid,uuid,boolean),
  operations_internal.post_processing(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb),
  public.operations_get_processing(uuid), public.operations_create_processing_template(uuid,text,uuid,uuid[]),
  public.operations_set_processing_only(uuid,uuid,boolean), public.operations_post_processing(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function operations_internal.get_processing(uuid),
  operations_internal.create_processing_template(uuid,text,uuid,uuid[]), operations_internal.set_processing_only(uuid,uuid,boolean),
  operations_internal.post_processing(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb),
  public.operations_get_processing(uuid), public.operations_create_processing_template(uuid,text,uuid,uuid[]),
  public.operations_set_processing_only(uuid,uuid,boolean), public.operations_post_processing(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb)
  to authenticated;

-- Use the same stock balance in Inventory, dispatch and processing.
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
        select d.branch_id, d.product as house_item_id, b.name as branch_name,
          i.name as product_name, hi.sku, d.unit, sum(d.quantity) as quantity
        from operations_internal.stock_deltas d
        join public.branches b on (b.house_id,b.id)=(d.house_id,d.branch_id)
        join public.house_items hi on (hi.house_id,hi.id)=(d.house_id,d.product)
        join public.items i on i.id=hi.item_id
        where d.house_id=p_house
        group by d.branch_id,d.product,b.name,i.name,hi.sku,d.unit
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
        'id',r.id,'branch',b.name,'destination',r.destination_name,'released_at',r.released_at,'handoff',r.handoff_details,
        'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'display',l.entered_display) order by l.line_order)
          from operations_internal.hq_release_lines l where l.house_id=r.house_id and l.release_id=r.id)
      ) order by r.released_at desc,r.id),'[]'::jsonb)
      from (select * from operations_internal.hq_releases where house_id=p_house order by released_at desc,id limit 50) r
      join public.branches b on b.house_id=p_house and b.id=r.branch_id)
  );
end;
$$;

create or replace function operations_internal.can_delete_product(p_house uuid, p_product uuid, p_item uuid)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select 1 from operations_internal.receipts where house_id = p_house and house_item_id = p_product
  ) and not exists (
    select 1 from operations_internal.hq_release_lines where house_id = p_house and product_id = p_product
  ) and not exists (
    select 1 from operations_internal.processing_lines where house_id=p_house and product=p_product
  ) and not exists (
    select 1 from operations_internal.processing_templates where house_id=p_house and output=p_product
  ) and not exists (
    select 1 from operations_internal.processing_materials where house_id=p_house and product=p_product
  ) and not exists (
    select 1 from public.item_barcodes where item_id = p_item
  ) and not exists (
    select 1 from public.house_items where item_id = p_item and (house_id, id) <> (p_house, p_product)
  );
$$;

create or replace function operations_internal.product_lifecycle(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(row.value || jsonb_build_object(
      'archived', archived.product_id is not null,
      'processing_only',exists(select 1 from operations_internal.processing_only_products restricted
        where restricted.house_id=hi.house_id and restricted.product=hi.id),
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

notify pgrst,'reload schema';
