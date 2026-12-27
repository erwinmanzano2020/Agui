-- Inventory Release 2. Apply in one transaction after the catalog setup workflow.
set local lock_timeout = '5s';

-- 20261213020000_operations_icc_box_weight.sql
-- ICC box weights are opt-in per House item. Quantity and existing posting RPCs retain their contracts.
alter table operations_internal.catalog_variants
  add column box_weight_mode text check (box_weight_mode in ('fixed','variable')),
  add column fixed_box_g integer,
  add constraint catalog_variant_box_weight check (
    (box_weight_mode is null and fixed_box_g is null)
    or (box_weight_mode = 'fixed' and fixed_box_g is not null and fixed_box_g between 1 and 100000000)
    or (box_weight_mode = 'variable' and fixed_box_g is null)
  );

alter table operations_internal.receipts add column net_weight_g bigint, add column box_weights_g integer[];
alter table operations_internal.hq_release_lines add column net_weight_g bigint, add column box_weights_g integer[];

create function public.operations_save_catalog_box_weight(
  p_house uuid,p_product uuid,p_version text,p_info jsonb,p_whole boolean,p_units jsonb,p_links jsonb,
  p_weight_mode text,p_fixed_box_g integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  saved uuid;
  weight_mode text := nullif(p_weight_mode,'');
begin
  perform operations_internal.require_hq_manager(p_house);
  if weight_mode not in ('fixed','variable')
    or (weight_mode is not null and lower(trim(coalesce(p_info->>'unit',''))) not in ('box','boxes'))
    or (weight_mode = 'fixed' and (p_fixed_box_g is null or p_fixed_box_g not between 1 and 100000000))
    or (weight_mode is distinct from 'fixed' and p_fixed_box_g is not null)
  then raise invalid_parameter_value using message='Choose a weight setting for boxes and enter a valid net kg per box.'; end if;
  saved:=public.operations_save_catalog_with_templates(p_house,p_product,p_version,p_info,p_whole,p_units,p_links);
  update operations_internal.catalog_variants set box_weight_mode=weight_mode,fixed_box_g=p_fixed_box_g
  where (house_id,product_id)=(p_house,saved);
  return saved;
end;
$$;

create function operations_internal.box_weight_balance(p_house uuid,p_branch uuid,p_product uuid)
returns bigint language sql stable set search_path='' as $$
  with stock as (
    select coalesce(sum(quantity),0) qty,count(*) filter(where quantity<>0) movements
    from operations_internal.stock_deltas where (house_id,branch_id,product)=(p_house,p_branch,p_product)
  ), weights as (
    select net_weight_g as grams from operations_internal.receipts
      where (house_id,branch_id,house_item_id)=(p_house,p_branch,p_product) and net_weight_g is not null
    union all
    select -net_weight_g from operations_internal.hq_release_lines
      where (house_id,branch_id,product_id)=(p_house,p_branch,p_product) and net_weight_g is not null
  ), tracked as (select count(*) movements, sum(grams)::bigint grams from weights)
  select case when stock.qty=0 then 0
    when stock.qty>0 and stock.movements=tracked.movements and tracked.grams>0 then tracked.grams end
  from stock cross join tracked;
$$;

create function operations_internal.record_box_weight()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  product uuid;
  config operations_internal.catalog_variants;
  line jsonb;
  weights jsonb;
  available_g bigint;
  available_qty numeric;
  is_send boolean := tg_table_name='hq_release_lines';
begin
  if is_send then
    product:=new.product_id;
  else
    if new.delivery_id is null then return new; end if;
    if tg_op='UPDATE' and old.delivery_id is not null then return new; end if;
    product:=new.house_item_id;
  end if;
  -- Existing stock posting paths hold the same product lock before inserting lines.
  perform 1 from public.house_items where (house_id,id)=(new.house_id,product) for update;
  select * into config from operations_internal.catalog_variants
    where (house_id,product_id)=(new.house_id,product);
  if is_send then
    select a.line into line from operations_internal.hq_releases r
      cross join lateral jsonb_array_elements(r.request_lines) a(line)
      where (r.house_id,r.id)=(new.house_id,new.release_id) and a.line->>'product'=product::text;
  elsif new.delivery_id is not null then
    select a.line into line from operations_internal.deliveries r
      cross join lateral jsonb_array_elements(r.lines) a(line)
      where (r.house_id,r.id)=(new.house_id,new.delivery_id) and a.line->>'product'=product::text;
  end if;
  weights:=line->'box_weights_g';
  if config.box_weight_mode is null then
    if weights is not null or line ? 'fixed_box_g' then
      raise invalid_parameter_value using message='Box weight settings changed. Reopen the station before posting.',detail=product::text;
    end if;
    return new;
  end if;
  if line ? 'fixed_box_g' and (config.box_weight_mode is distinct from 'fixed'
    or to_jsonb(config.fixed_box_g) is distinct from line->'fixed_box_g') then
    raise invalid_parameter_value using message='The fixed net weight changed. Reopen the station before posting.',detail=product::text;
  end if;
  if new.quantity<>trunc(new.quantity) or new.quantity<=0 or lower(trim(new.unit)) not in ('box','boxes') then
    raise invalid_parameter_value using message='Weight-tracked stock must be posted in whole boxes.',detail=product::text;
  end if;
  if config.box_weight_mode='fixed' then
    if weights is not null then
      raise invalid_parameter_value using message='This item now uses fixed weight. Reopen the item and check the quantities.',detail=product::text;
    end if;
    new.net_weight_g:=new.quantity::bigint*config.fixed_box_g;
  else
    if jsonb_typeof(weights) is distinct from 'array' then
      raise invalid_parameter_value using message='Enter the actual net weight of every box.',detail=product::text;
    end if;
    if jsonb_array_length(weights)<>new.quantity or exists(
      select 1 from jsonb_array_elements(weights) w(value)
      where jsonb_typeof(w.value)<>'number' or w.value::text !~ '^[1-9][0-9]{0,7}$'
    ) then raise invalid_parameter_value using message='Enter one positive net weight per box.',detail=product::text; end if;
    select array_agg(w.value::integer order by w.ordinality),sum(w.value::integer)
      into new.box_weights_g,new.net_weight_g from jsonb_array_elements_text(weights) with ordinality w(value,ordinality);
  end if;
  if is_send then
    available_g:=operations_internal.box_weight_balance(new.house_id,new.branch_id,product);
    available_qty:=operations_internal.stock_on_hand(new.house_id,new.branch_id,product);
    if available_g is not null and (new.net_weight_g>available_g or
      ((new.quantity=available_qty) is distinct from (new.net_weight_g=available_g))) then
      raise check_violation using message='The quantity and weight do not match the remaining stock. Ask a manager to review this item.',detail=product::text;
    end if;
  end if;
  new.entered_display:=concat_ws(' · ',new.entered_display,trim_scale(new.net_weight_g::numeric/1000)::text||' kg');
  return new;
end;
$$;

create trigger icc_receipt_box_weight before insert or update of delivery_id on operations_internal.receipts
  for each row execute function operations_internal.record_box_weight();
create trigger icc_release_box_weight before insert on operations_internal.hq_release_lines
  for each row execute function operations_internal.record_box_weight();

create function public.operations_box_weight_catalog(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or operations_internal.access(p_house, public.current_entity_id()) is null then
    raise insufficient_privilege using message='Inventory access required.';
  end if;
  return coalesce((select jsonb_object_agg(v.product_id,jsonb_build_object('mode',v.box_weight_mode,'fixed_g',v.fixed_box_g))
    from operations_internal.catalog_variants v where v.house_id=p_house and v.box_weight_mode is not null),'{}'::jsonb);
end;
$$;

create function public.operations_paired_box_weights(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
begin
  if station.id is null then return '{}'::jsonb; end if;
  return coalesce((select jsonb_object_agg(v.product_id,jsonb_build_object(
    'mode',v.box_weight_mode,'fixed_g',v.fixed_box_g,
    'available_g',operations_internal.box_weight_balance(station.house_id,station.branch_id,v.product_id)))
    from operations_internal.catalog_variants v where v.house_id=station.house_id and v.box_weight_mode is not null),'{}'::jsonb);
end;
$$;

revoke all on function operations_internal.record_box_weight(), operations_internal.box_weight_balance(uuid,uuid,uuid),
  public.operations_save_catalog_box_weight(uuid,uuid,text,jsonb,boolean,jsonb,jsonb,text,integer),
  public.operations_box_weight_catalog(uuid), public.operations_paired_box_weights(text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_save_catalog_box_weight(uuid,uuid,text,jsonb,boolean,jsonb,jsonb,text,integer),
  public.operations_box_weight_catalog(uuid) to authenticated;
grant execute on function public.operations_paired_box_weights(text,text) to anon,authenticated;


-- 20261221000000_operations_hq_weight_pilot.sql
-- The pilot records measured balances through the existing, manager-approved count workflow.
alter table operations_internal.physical_count_lines
  add column expected_weight_g bigint,
  add column counted_weight_g bigint check (counted_weight_g between 0 and 99999999999999),
  add column weight_snapshot jsonb,
  add column measurement_order bigint,
  add column baseline_unknown bigint,
  add column baseline_movement_g bigint;
alter table operations_internal.physical_counts add column count_request_hash bytea;
create sequence operations_internal.weight_measurement_order;
create index physical_count_measurements on operations_internal.physical_count_lines
  (house_id,product,measurement_order desc) where measurement_order is not null;

alter table operations_internal.hq_return_lines
  add column restocked_weight_g bigint check (restocked_weight_g > 0),
  add column held_weight_g bigint check (held_weight_g > 0);

-- Compare all count events with the events that carried a confirmed weight.
create function operations_internal.box_weight_activity(p_house uuid,p_branch uuid,p_product uuid)
returns table(qty numeric, events bigint, known bigint, grams bigint)
language sql stable set search_path='' as $$
  with stock as (
    select coalesce(sum(quantity),0) qty,count(*) filter(where quantity<>0) events
    from operations_internal.stock_deltas where (house_id,branch_id,product)=(p_house,p_branch,p_product)
  ), weights as (
    select net_weight_g as grams from operations_internal.receipts
    where (house_id,branch_id,house_item_id)=(p_house,p_branch,p_product) and net_weight_g is not null
    union all
    select -net_weight_g from operations_internal.hq_release_lines
    where (house_id,branch_id,product_id)=(p_house,p_branch,p_product) and net_weight_g is not null
    union all
    select l.restocked_weight_g from operations_internal.hq_return_lines l
    join operations_internal.hq_returns r on (r.house_id,r.id)=(l.house_id,l.return_id)
    where (l.house_id,r.branch_id,l.product_id)=(p_house,p_branch,p_product) and l.restocked_weight_g is not null
  )
  select stock.qty,stock.events,w.known,w.grams from stock cross join
    (select count(*) known,coalesce(sum(grams),0)::bigint grams from weights) w;
$$;

create or replace function operations_internal.box_weight_balance(p_house uuid,p_branch uuid,p_product uuid)
returns bigint language sql stable set search_path='' as $$
  select case when s.qty=0 then 0
    when s.qty>0 and s.events-s.known=coalesce(b.baseline_unknown,0)
      and total.grams>0 then total.grams end
  from operations_internal.box_weight_activity(p_house,p_branch,p_product) s
  left join lateral (
    select l.counted_weight_g,l.baseline_unknown,l.baseline_movement_g
    from operations_internal.physical_count_lines l
    join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
    where (l.house_id,c.branch_id,l.product)=(p_house,p_branch,p_product) and l.measurement_order is not null and c.status='posted'
    order by l.measurement_order desc limit 1
  ) b on true
  cross join lateral (select coalesce(b.counted_weight_g,0)+s.grams-coalesce(b.baseline_movement_g,0) grams) total;
$$;

create function operations_internal.count_weight_snapshot(p_house uuid,p_branch uuid,p_product uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_array(v.box_weight_mode,v.fixed_box_g,s.qty,s.events,s.known,s.grams,
    (select max(l.measurement_order) from operations_internal.physical_count_lines l
     join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
     where (l.house_id,c.branch_id,l.product)=(p_house,p_branch,p_product) and c.status='posted'))
  from operations_internal.catalog_variants v
  cross join lateral operations_internal.box_weight_activity(p_house,p_branch,p_product) s
  where (v.house_id,v.product_id)=(p_house,p_product) and v.box_weight_mode is not null;
$$;

create function operations_internal.capture_count_weight()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  branch uuid;
begin
  select c.branch_id into strict branch from operations_internal.physical_counts c
  where (c.house_id,c.id)=(new.house_id,new.count_id);
  new.weight_snapshot:=operations_internal.count_weight_snapshot(new.house_id,branch,new.product);
  if new.counted_weight_g is not null and
    (new.weight_snapshot is null or lower(trim(new.unit)) not in ('box','boxes') or
      (new.counted=0) is distinct from (new.counted_weight_g=0)) then
    raise invalid_parameter_value using message='Enter net kg for the whole counted stock. Use zero kg only when no boxes were counted.';
  end if;
  if new.weight_snapshot is not null then
    new.expected_weight_g:=operations_internal.box_weight_balance(new.house_id,branch,new.product);
  end if;
  return new;
end;
$$;
create trigger capture_count_weight before insert on operations_internal.physical_count_lines
  for each row execute function operations_internal.capture_count_weight();

create function operations_internal.post_count_weight()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from operations_internal.physical_count_lines l where (l.house_id,l.count_id)=(new.house_id,new.id)
      and l.weight_snapshot is not null
      and l.weight_snapshot is distinct from operations_internal.count_weight_snapshot(new.house_id,new.branch_id,l.product)
  ) then raise sqlstate 'OPC01' using message='Stock or weight changed after this count. Reject it and submit a new count.'; end if;

  -- The count poster already holds the item locks. The count delta takes effect after this trigger.
  update operations_internal.physical_count_lines l set
    baseline_unknown=(l.weight_snapshot->>3)::bigint-(l.weight_snapshot->>4)::bigint + case when l.expected<>l.counted then 1 else 0 end,
    baseline_movement_g=(l.weight_snapshot->>5)::bigint,
    measurement_order=nextval('operations_internal.weight_measurement_order'::regclass)
  where (l.house_id,l.count_id)=(new.house_id,new.id) and l.counted_weight_g is not null;
  return new;
end;
$$;
create trigger post_count_weight before update of status on operations_internal.physical_counts
  for each row when (old.status='pending' and new.status='posted')
  execute function operations_internal.post_count_weight();

create function operations_internal.capture_return_weight()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  sent operations_internal.hq_release_lines;
  config text;
  fixed_g bigint;
  payload jsonb;
begin
  select * into strict sent from operations_internal.hq_release_lines
    where (house_id,release_id,product_id)=(new.house_id,new.release_id,new.product_id);
  select v.box_weight_mode into config from operations_internal.catalog_variants v
    where (v.house_id,v.product_id)=(new.house_id,new.product_id);
  select line.value into payload from operations_internal.hq_returns r
  cross join lateral jsonb_array_elements(r.request_lines) line(value)
  where (r.house_id,r.id)=(new.house_id,new.return_id) and line.value->>'product'=new.product_id::text;

  if sent.net_weight_g is not null and sent.box_weights_g is null then
    fixed_g:=(sent.net_weight_g/sent.quantity)::bigint;
  end if;
  if fixed_g is not null then
    if payload ? 'restocked_weight_g' or payload ? 'held_weight_g' then
      raise invalid_parameter_value using message='This release uses a saved fixed weight per box.';
    end if;
    new.restocked_weight_g:=nullif(new.restocked*fixed_g,0);
    new.held_weight_g:=nullif(new.held*fixed_g,0);
  elsif sent.net_weight_g is not null or config is not null then
    if (new.restocked>0 and coalesce(payload->>'restocked_weight_g','') !~ '^[1-9][0-9]{0,13}$')
      or (new.held>0 and coalesce(payload->>'held_weight_g','') !~ '^[1-9][0-9]{0,13}$')
      or (new.restocked=0 and payload ? 'restocked_weight_g')
      or (new.held=0 and payload ? 'held_weight_g') then
      raise invalid_parameter_value using message='Enter actual net kg for each portion being returned.';
    end if;
    new.restocked_weight_g:=(payload->>'restocked_weight_g')::bigint;
    new.held_weight_g:=(payload->>'held_weight_g')::bigint;
  elsif payload ? 'restocked_weight_g' or payload ? 'held_weight_g' then
    raise invalid_parameter_value using message='This item does not track net kg.';
  end if;
  if (new.restocked_weight_g is not null or new.held_weight_g is not null) and
    (lower(trim(sent.unit)) not in ('box','boxes') or new.restocked<>trunc(new.restocked) or new.held<>trunc(new.held)) then
    raise invalid_parameter_value using message='Weight-tracked returns must use whole boxes.';
  end if;
  return new;
end;
$$;
create trigger capture_return_weight before insert on operations_internal.hq_return_lines
  for each row execute function operations_internal.capture_return_weight();

create or replace function public.operations_submit_physical_count(p_house uuid,p_branch uuid,p_count uuid,p_lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid:=public.current_entity_id();
  v_access text:=operations_internal.access(p_house,v_actor);
  v_prior operations_internal.physical_counts;
  v_count integer;
  v_valid integer;
  request_hash bytea;
begin
  if auth.uid() is null or not exists (
    select 1 from operations_internal.receiving_branches(p_house,v_actor,v_access) where id=p_branch
  ) then raise insufficient_privilege using message='You can only count stock for an assigned branch'; end if;
  if p_count is null or jsonb_typeof(p_lines) is distinct from 'array' then raise invalid_parameter_value; end if;
  v_count:=jsonb_array_length(p_lines);
  if v_count not between 1 and 500 then raise invalid_parameter_value using message='Count between 1 and 500 products'; end if;
  request_hash:=sha256(convert_to(p_lines::text,'UTF8'));
  insert into operations_internal.physical_counts(house_id,id,branch_id,counted_by,count_request_hash)
  values(p_house,p_count,p_branch,v_actor,request_hash) on conflict do nothing;
  if not found then
    select * into v_prior from operations_internal.physical_counts where house_id=p_house and id=p_count;
    if v_prior.branch_id=p_branch and v_prior.counted_by=v_actor then
      if v_prior.count_request_hash is null or v_prior.count_request_hash=request_hash then return p_count; end if;
      raise unique_violation using message='This count reference was already used.';
    end if;
    raise insufficient_privilege;
  end if;

  -- Receive, Send, and Processing use these same catalog locks when writing stock.
  perform 1 from public.house_items hi where hi.house_id=p_house and hi.id in (
    select l.product from jsonb_to_recordset(p_lines) l(product uuid)
  ) order by hi.id for update of hi;
  insert into operations_internal.physical_count_lines(house_id,count_id,product,product_name,unit,expected,counted,counted_weight_g)
  select p_house,p_count,p.id,p.name,p.unit,p.expected,l.counted,l.counted_weight_g
  from jsonb_to_recordset(p_lines) l(product uuid,unit text,expected numeric,counted numeric,counted_weight_g bigint)
  join operations_internal.physical_count_products(p_house,p_branch) p on p.id=l.product
  where not p.mixed and p.unit=l.unit and p.expected=l.expected
    and l.counted>=0 and l.counted<1000000000 and l.counted=trunc(l.counted,3)
    and (not p.whole or l.counted=trunc(l.counted))
  on conflict do nothing;
  get diagnostics v_valid=row_count;
  if v_valid<>v_count then
    raise sqlstate 'OPC01' using message='Stock, units, or product details changed. Check the quantities and reload the count.';
  end if;
  return p_count;
end;
$$;

create or replace function public.operations_submit_physical_count_units(p_house uuid,p_branch uuid,p_count uuid,p_lines jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=public.current_entity_id();
  converted jsonb:='[]'::jsonb;
  line record;
  entry record;
  unit record;
  total numeric;
  amount numeric;
begin
  if auth.uid() is null or not exists(select 1 from operations_internal.receiving_branches(
    p_house,actor,operations_internal.access(p_house,actor)) where id=p_branch)
  then raise insufficient_privilege; end if;
  if p_count is null or jsonb_typeof(p_lines) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_lines) not between 1 and 500 then raise invalid_parameter_value; end if;
  -- Unit configuration and stock writes use the same product locks.
  perform 1 from public.house_items hi where hi.house_id=p_house and hi.id in (
    select l.product from jsonb_to_recordset(p_lines) l(product uuid)
  ) order by hi.id for update of hi;
  for line in select * from jsonb_to_recordset(p_lines) l(product uuid,unit text,expected numeric,entries jsonb,counted_weight_g bigint) loop
    if jsonb_typeof(line.entries) is distinct from 'object' or line.entries='{}'::jsonb then raise invalid_parameter_value; end if;
    total:=0;
    for entry in select * from jsonb_each(line.entries) loop
      select * into unit from operations_internal.physical_count_units(p_house,line.product,line.unit) where code=entry.key;
      if not found or entry.value->'factor' is distinct from to_jsonb(unit.factor)
        or entry.value->'whole' is distinct from to_jsonb(unit.whole)
      then raise sqlstate 'OPC01' using message='Counting units changed. Reload the count.'; end if;
      if coalesce(entry.value->>'amount','') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise invalid_parameter_value; end if;
      amount:=(entry.value->>'amount')::numeric;
      if unit.whole and amount<>trunc(amount) then raise invalid_parameter_value; end if;
      total:=total+amount*unit.factor;
    end loop;
    if total>=1000000000 or total<>trunc(total,3) then raise invalid_parameter_value; end if;
    converted:=converted || jsonb_build_array(jsonb_build_object(
      'product',line.product,'unit',line.unit,'expected',line.expected,'counted',total,'counted_weight_g',line.counted_weight_g));
  end loop;
  return public.operations_submit_physical_count(p_house,p_branch,p_count,converted);
end;
$$;

create or replace function public.operations_paired_submit_count(p_slug text,p_session text,p_employee uuid,p_pin text,
  p_count uuid,p_product uuid,p_unit text,p_expected numeric,p_entries jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  operator jsonb;
  prior operations_internal.physical_counts;
  product record;
  entry record;
  unit record;
  amount numeric;
  total numeric:=0;
  request_hash bytea;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  operator:=operations_internal.verify_station_operator(station.house_id,station.branch_id,p_employee,p_pin,'count');
  if operator->>'status'<>'ok' then return operator; end if;
  if p_count is null or p_product is null or p_unit is null or p_expected is null
    or jsonb_typeof(p_entries) is distinct from 'object' or p_entries-'net_weight_g'='{}'::jsonb
    then raise invalid_parameter_value; end if;

  request_hash:=sha256(convert_to(jsonb_build_array(p_product,p_unit,p_expected,p_entries)::text,'UTF8'));
  -- The insert serializes retries, including requests for different items that reuse the same reference.
  insert into operations_internal.physical_counts(house_id,id,branch_id,station_device_id,operator_employee_id,operator_name,station_request_hash)
  values(station.house_id,p_count,station.branch_id,station.id,p_employee,operator->>'name',request_hash)
  on conflict do nothing;
  if not found then
    select * into prior from operations_internal.physical_counts where (house_id,id)=(station.house_id,p_count);
    if (prior.branch_id,prior.station_device_id,prior.operator_employee_id,prior.station_request_hash)
      is not distinct from (station.branch_id,station.id,p_employee,request_hash)
      then return jsonb_build_object('status','saved','id',p_count); end if;
    raise unique_violation using message='This count reference was already used.';
  end if;

  perform 1 from public.house_items where (house_id,id)=(station.house_id,p_product) for update;
  if not found or not operations_internal.paired_countable(station.house_id,p_product) then raise insufficient_privilege; end if;
  select * into product from operations_internal.physical_count_products(station.house_id,station.branch_id) where id=p_product;
  if not found or product.mixed or product.unit<>p_unit or product.expected<>p_expected then
    raise sqlstate 'OPC01' using message='Stock or units changed. Open the count again.';
  end if;
  for entry in select * from jsonb_each(p_entries-'net_weight_g') loop
    select * into unit from operations_internal.physical_count_units(station.house_id,p_product,p_unit) where code=entry.key;
    if not found or entry.value->'factor' is distinct from to_jsonb(unit.factor)
      or entry.value->'whole' is distinct from to_jsonb(unit.whole)
      then raise sqlstate 'OPC01' using message='Counting units changed. Open the count again.'; end if;
    if coalesce(entry.value->>'amount','') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise invalid_parameter_value; end if;
    amount:=(entry.value->>'amount')::numeric;
    if unit.whole and amount<>trunc(amount) then raise invalid_parameter_value; end if;
    total:=total+amount*unit.factor;
  end loop;
  if total>=1000000000 or total<>trunc(total,3) or (product.whole and total<>trunc(total)) then raise invalid_parameter_value; end if;
  insert into operations_internal.physical_count_lines(house_id,count_id,product,product_name,unit,expected,counted,counted_weight_g)
    values(station.house_id,p_count,p_product,product.name,p_unit,p_expected,total,(p_entries->>'net_weight_g')::bigint);
  return jsonb_build_object('status','saved','id',p_count);
end;
$$;

create or replace function operations_internal.physical_count_history(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'branch',b.name,'at',c.reviewed_at,'reason',c.reason,'reviewedBy',
      coalesce(nullif(trim(e.display_name),''),'Inventory manager'),'items',(
        select jsonb_agg(jsonb_build_object('name',l.product_name,'unit',l.unit,'expected',l.expected,'counted',l.counted,
          'expectedWeightG',l.expected_weight_g,'countedWeightG',l.counted_weight_g,'tracksWeight',l.weight_snapshot is not null)
          order by l.product_name,l.product)
        from operations_internal.physical_count_lines l where (l.house_id,l.count_id)=(c.house_id,c.id)
      )) order by c.reviewed_at desc,c.id),'[]'::jsonb)
    from (select * from operations_internal.physical_counts where house_id=p_house and status='posted'
      order by reviewed_at desc,id limit 50) c
    join public.branches b on (b.house_id,b.id)=(c.house_id,c.branch_id)
    left join public.entities e on e.id=c.reviewed_by
  );
end;
$$;

create or replace function public.operations_physical_count_workspace(p_house uuid, p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor uuid:=public.current_entity_id();
  v_access text:=operations_internal.access(p_house,v_actor);
begin
  if auth.uid() is null or v_access is null or (p_branch is not null and not exists (
    select 1 from operations_internal.receiving_branches(p_house,v_actor,v_access) where id=p_branch
  )) then raise insufficient_privilege using message='Physical Count access required'; end if;
  return jsonb_build_object(
    'canManage',v_access='manage',
    'branches',(select coalesce(jsonb_agg(to_jsonb(b) order by b.name,b.id),'[]'::jsonb)
      from operations_internal.receiving_branches(p_house,v_actor,v_access) b),
    'products',case when p_branch is null then '[]'::jsonb else (
      select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('tracksWeight', v.box_weight_mode is not null,
        'expectedWeightG',case when v.box_weight_mode is not null then operations_internal.box_weight_balance(p_house,p_branch,p.id) end)
        order by p.name,p.id),'[]'::jsonb)
      from operations_internal.physical_count_products(p_house,p_branch) p
      left join operations_internal.catalog_variants v on (v.house_id,v.product_id)=(p_house,p.id)) end,
    'pending',case when p_branch is null or v_access<>'manage' then '[]'::jsonb else (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',c.id,'submittedAt',c.submitted_at,'countedBy',coalesce(c.operator_name,nullif(trim(e.display_name),''),'Staff'),
        'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'unit',l.unit,'expected',l.expected,'counted',l.counted,
          'expectedWeightG',l.expected_weight_g,'countedWeightG',l.counted_weight_g,'tracksWeight',l.weight_snapshot is not null)
          order by l.product_name,l.product) from operations_internal.physical_count_lines l where (l.house_id,l.count_id)=(c.house_id,c.id))
      ) order by c.submitted_at,c.id),'[]'::jsonb)
      from operations_internal.physical_counts c
      left join public.entities e on e.id=c.counted_by
      where (c.house_id,c.branch_id)=(p_house,p_branch) and c.status='pending') end
  );
end;
$$;

create or replace function operations_internal.hq_return_details(p_house uuid,p_release uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  return (
    select jsonb_build_object('destination',r.destination_name,'branch',b.name,'lines',(
      select coalesce(jsonb_agg(jsonb_build_object('product',s.product_id,'name',s.product_name,'unit',s.unit,
        'sent',s.quantity,'remaining',s.quantity-coalesce(used.quantity,0),'display',s.entered_display,
        'whole',config.whole,
        'weightMode',case when s.net_weight_g is not null and s.box_weights_g is null then 'fixed'
          when s.net_weight_g is not null or v.box_weight_mode is not null then 'variable' end,
        'fixedWeightG',case when s.net_weight_g is not null and s.box_weights_g is null then s.net_weight_g/s.quantity end) order by s.line_order),'[]'::jsonb)
      from operations_internal.hq_release_lines s
      left join operations_internal.catalog_variants v on (v.house_id,v.product_id)=(s.house_id,s.product_id)
      left join lateral (
        select sum(l.restocked+l.held) as quantity from operations_internal.hq_return_lines l
        where (l.house_id,l.release_id,l.product_id)=(s.house_id,s.release_id,s.product_id)
      ) used on true
      cross join lateral operations_internal.physical_count_units(s.house_id,s.product_id,s.unit) config
      where (s.house_id,s.release_id)=(r.house_id,r.id) and config.code='base'
    )) from operations_internal.hq_releases r
    join public.branches b on (b.house_id,b.id)=(r.house_id,r.branch_id)
    where (r.house_id,r.id)=(p_house,p_release) and (p_branch is null or r.branch_id=p_branch)
  );
end;
$$;

create or replace function public.operations_hq_return_history(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'release',r.release_id,'at',r.received_at,
      'branch',b.name,'destination',s.destination_name,'reason',r.reason,
      'receiver',coalesce(r.operator_name,nullif(trim(e.display_name),''),'Inventory manager'),'items',(
        select jsonb_agg(jsonb_build_object('name',sl.product_name,'unit',sl.unit,'restocked',l.restocked,'held',l.held,
          'restockedWeightG',l.restocked_weight_g,'heldWeightG',l.held_weight_g) order by sl.line_order)
        from operations_internal.hq_return_lines l
        join operations_internal.hq_release_lines sl on (sl.house_id,sl.release_id,sl.product_id)=(l.house_id,l.release_id,l.product_id)
        where (l.house_id,l.return_id)=(r.house_id,r.id)
      )) order by r.received_at desc,r.id),'[]'::jsonb)
    from (select * from operations_internal.hq_returns where house_id=p_house order by received_at desc,id limit 50) r
    join operations_internal.hq_releases s on (s.house_id,s.id)=(r.house_id,r.release_id)
    join public.branches b on (b.house_id,b.id)=(r.house_id,r.branch_id)
    left join public.entities e on e.id=r.received_by
  );
end;
$$;

revoke all on function operations_internal.box_weight_activity(uuid,uuid,uuid),
  operations_internal.count_weight_snapshot(uuid,uuid,uuid),operations_internal.capture_count_weight(),
  operations_internal.post_count_weight(),operations_internal.capture_return_weight() from public,anon,authenticated,service_role;
revoke all on sequence operations_internal.weight_measurement_order from public,anon,authenticated,service_role;

create or replace function public.operations_paired_stock_item(p_slug text,p_session text,p_product uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
  recent jsonb;
begin
  if station.id is null or not exists (
    select 1 from public.house_items i join public.items product on product.id=i.item_id
    where (i.house_id,i.id)=(station.house_id,p_product) and (not product.operations_only or product.house_id=i.house_id)
      and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(i.house_id,i.id))
      and not exists(select 1 from operations_internal.processing_only_products x where (x.house_id,x.product)=(i.house_id,i.id))
  ) then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object('at',m.at,'label',m.label,'quantity',m.quantity,
    'unit',m.unit,'destination',m.destination,'weightG',m.weight_g) order by m.at desc,m.id,m.label,m.unit),'[]'::jsonb)
  into recent from (
    select * from (
        select r.received_at as at,r.request_id as id,'Received'::text as label,r.quantity,r.unit,null::text as destination,r.net_weight_g as weight_g
        from operations_internal.receipts r
        where (r.house_id,r.branch_id,r.house_item_id)=(station.house_id,station.branch_id,p_product)
        union all
        select r.released_at,r.id,'Sent',s.quantity,s.unit,r.destination_name,s.net_weight_g
        from operations_internal.hq_release_lines s
        join operations_internal.hq_releases r on (r.house_id,r.id,r.branch_id)=(s.house_id,s.release_id,s.branch_id)
        where (s.house_id,s.branch_id,s.product_id)=(station.house_id,station.branch_id,p_product)
        union all
        select r.received_at,r.id,'Returned',l.restocked+l.held,s.unit,r0.destination_name,
          case when l.restocked_weight_g is not null or l.held_weight_g is not null
            then coalesce(l.restocked_weight_g,0)+coalesce(l.held_weight_g,0) end
        from operations_internal.hq_return_lines l
        join operations_internal.hq_returns r on (r.house_id,r.id)=(l.house_id,l.return_id)
        join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(l.house_id,l.release_id,l.product_id)
        join operations_internal.hq_releases r0 on (r0.house_id,r0.id)=(r.house_id,r.release_id)
        where (r.house_id,r.branch_id,l.product_id)=(station.house_id,station.branch_id,p_product)
        union all
        select d.decided_at,d.id,'Return checked',d.restocked+d.written_off,s.unit,null,null::bigint
        from operations_internal.hq_return_decisions d
        join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(d.house_id,d.release_id,d.product_id)
        where (d.house_id,d.branch_id,d.product_id)=(station.house_id,station.branch_id,p_product)
        union all
        select b.posted_at,b.id,case when l.quantity<0 then 'Used in processing' else 'Produced' end,abs(l.quantity),l.unit,null,null::bigint
        from operations_internal.processing_lines l
        join operations_internal.processing_batches b on (b.house_id,b.id)=(l.house_id,l.batch)
        where (b.house_id,b.branch_id,l.product)=(station.house_id,station.branch_id,p_product)
        union all
        select e.recorded_at,e.request_id,
          case l.kind when 'hold' then 'Set aside for processing' when 'ready' then 'Output ready' else 'Returned from processing' end,
          l.quantity,l.unit,null,null::bigint
        from operations_internal.processing_work_lines l
        join operations_internal.processing_work w on (w.house_id,w.id)=(l.house_id,l.work_id)
        join operations_internal.processing_work_events e on (e.house_id,e.work_id,e.request_id)=(l.house_id,l.work_id,l.request_id)
        where (w.house_id,w.branch_id,l.product)=(station.house_id,station.branch_id,p_product)
        union all
        select c.reviewed_at,c.id,case when l.counted_weight_g is not null then 'Measured stock' else 'Stock count adjustment' end,
          case when l.counted_weight_g is not null then l.counted else l.counted-l.expected end,l.unit,null,l.counted_weight_g
        from operations_internal.physical_count_lines l
        join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
        where (c.house_id,c.branch_id,l.product)=(station.house_id,station.branch_id,p_product)
          and c.status='posted' and (l.counted<>l.expected or l.counted_weight_g is not null)
      ) events
    where events.at is not null order by events.at desc,events.id,events.label,events.unit limit 10
  ) m;

  return jsonb_build_object(
    'checking',(
      select coalesce(jsonb_agg(jsonb_build_object('unit',held.unit,'quantity',held.quantity) order by held.unit),'[]')
      from (
        select s.unit,sum(l.held-coalesce(d.quantity,0)) as quantity
        from operations_internal.hq_returns r
        join operations_internal.hq_return_lines l on (l.house_id,l.return_id)=(r.house_id,r.id)
        join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(l.house_id,l.release_id,l.product_id)
        left join lateral (
          select sum(x.restocked+x.written_off) as quantity
          from operations_internal.hq_return_decisions x where (x.house_id,x.return_id,x.product_id)=(l.house_id,l.return_id,l.product_id)
        ) d on true
        where (r.house_id,r.branch_id,l.product_id)=(station.house_id,station.branch_id,p_product)
          and l.held>coalesce(d.quantity,0)
        group by s.unit
      ) held
    ),
    'processing',(
      select coalesce(jsonb_agg(jsonb_build_object('unit',held.unit,'quantity',held.quantity) order by held.unit),'[]')
      from (
        select h.unit,sum(h.quantity) as quantity
        from operations_internal.processing_held h
        join operations_internal.processing_work w on (w.house_id,w.id)=(h.house_id,h.work_id)
        where (w.house_id,w.branch_id,h.product)=(station.house_id,station.branch_id,p_product) and w.status='open'
        group by h.unit
      ) held
    ),
    'latest',recent->0,'recent',recent
  );
end;
$$;

create or replace function operations_internal.release_print_snapshot(p_house uuid,p_release uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'id',r.id,'branch',coalesce(r.receipt_branch_name,b.name),'destination',r.destination_name,
    'released_at',r.released_at,'handoff',r.handoff_details,'dispatcher',r.dispatcher_name,
    'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'display',l.entered_display,'net_weight_g',l.net_weight_g) order by l.line_order)
      from operations_internal.hq_release_lines l
      where (l.house_id,l.branch_id,l.release_id)=(r.house_id,r.branch_id,r.id)))
  from operations_internal.hq_releases r
  join public.branches b on (b.house_id,b.id)=(r.house_id,r.branch_id)
  where (r.house_id,r.id)=(p_house,p_release)
    and exists(select 1 from operations_internal.hq_release_lines l
      where (l.house_id,l.branch_id,l.release_id)=(r.house_id,r.branch_id,r.id));
$$;


-- 20261221010000_operations_movement_report.sql
-- Bounded, branch-scoped movement reporting from the posted ledgers.
create or replace function public.operations_movement_report(p_house uuid,p_branch uuid,p_kind text,p_windows jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  earliest timestamptz;
  latest timestamptz;
begin
  perform operations_internal.require_hq_manager(p_house);
  if not exists (select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch))
  then raise insufficient_privilege using message='Movement report unavailable for this branch.'; end if;

  if p_kind is null or p_kind not in ('send','receive','return','processing','output','count')
    or jsonb_typeof(p_windows) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_windows) not between 1 and 7 or exists(
    select 1 from jsonb_to_recordset(p_windows) w(start_at timestamptz,end_at timestamptz)
    where w.start_at is null or w.end_at is null or not isfinite(w.start_at) or not isfinite(w.end_at)
      or w.start_at<'2000-01-01T00:00:00+08'::timestamptz or w.end_at<=w.start_at
      or w.end_at-w.start_at>interval '31 days' or w.end_at>statement_timestamp()+interval '1 minute'
  ) then raise invalid_parameter_value using message='Choose up to seven periods of at most 31 days each.'; end if;
  select min(w.start_at),max(w.end_at) into earliest,latest
  from jsonb_to_recordset(p_windows) w(start_at timestamptz,end_at timestamptz);

  return (
    with events as (
      select r.id as reference,l.product_id as product,l.product_name as name,l.unit,l.quantity,
        l.net_weight_g as weight_g,r.released_at as at,r.destination_name as context,
        ('Dispatch to '||r.destination_name)::text as label
      from operations_internal.hq_releases r
      join operations_internal.hq_release_lines l on (l.house_id,l.branch_id,l.release_id)=(r.house_id,r.branch_id,r.id)
      where p_kind='send' and (r.house_id,r.branch_id)=(p_house,p_branch)
        and r.released_at>=earliest and r.released_at<latest
      union all
      select coalesce(r.delivery_id,r.request_id),r.house_item_id,r.product_name,r.unit,r.quantity,r.net_weight_g,
        r.received_at,null,'Stock received'
      from operations_internal.receipts r
      where p_kind='receive' and (r.house_id,r.branch_id)=(p_house,p_branch)
        and r.received_at>=earliest and r.received_at<latest
      union all
      select r.id,l.product_id,s.product_name,s.unit,l.restocked+l.held,
        case when l.restocked_weight_g is not null or l.held_weight_g is not null
          then coalesce(l.restocked_weight_g,0)+coalesce(l.held_weight_g,0) end,
        r.received_at,r.reason,'Stock returned'
      from operations_internal.hq_returns r
      join operations_internal.hq_return_lines l on (l.house_id,l.return_id)=(r.house_id,r.id)
      join operations_internal.hq_release_lines s on (s.house_id,s.branch_id,s.release_id,s.product_id)=(r.house_id,r.branch_id,r.release_id,l.product_id)
      where p_kind='return' and (r.house_id,r.branch_id)=(p_house,p_branch)
        and r.received_at>=earliest and r.received_at<latest
      union all
      select b.id,l.product,l.product_name,l.unit,abs(l.quantity),null,b.posted_at,b.name,
        case when l.quantity<0 then 'Used in processing' else 'Output produced' end
      from operations_internal.processing_batches b
      join operations_internal.processing_lines l on (l.house_id,l.batch)=(b.house_id,b.id)
      where ((p_kind='processing' and l.quantity<0) or (p_kind='output' and l.quantity>0))
        and (b.house_id,b.branch_id)=(p_house,p_branch) and b.posted_at>=earliest and b.posted_at<latest
      union all
      select e.request_id,l.product,l.product_name,l.unit,l.quantity,null,e.recorded_at,w.name,
        case when l.kind='hold' then 'Set aside for processing' else 'Output ready' end
      from operations_internal.processing_work w
      join operations_internal.processing_work_events e on (e.house_id,e.work_id)=(w.house_id,w.id)
      join operations_internal.processing_work_lines l on (l.house_id,l.work_id,l.request_id)=(e.house_id,e.work_id,e.request_id)
      where ((p_kind='processing' and l.kind='hold') or (p_kind='output' and l.kind='ready'))
        and (w.house_id,w.branch_id)=(p_house,p_branch) and e.recorded_at>=earliest and e.recorded_at<latest
      union all
      select c.id,l.product,l.product_name,l.unit,l.counted-l.expected,null,c.reviewed_at,c.reason,'Count adjustment'
      from operations_internal.physical_counts c
      join operations_internal.physical_count_lines l on (l.house_id,l.count_id)=(c.house_id,c.id)
      where p_kind='count' and (c.house_id,c.branch_id)=(p_house,p_branch) and c.status='posted'
        and l.counted<>l.expected and c.reviewed_at>=earliest and c.reviewed_at<latest
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'reference',e.reference,'unit',e.unit,'quantity',e.quantity,'weightG',e.weight_g,'at',e.at,
      'context',e.context,'label',e.label,'item',jsonb_build_object('id',e.product,'name',e.name,
        'groupId',g.id,'group',g.name,'category',g.category,'brand',v.brand,'line',v.product_line,
        'form',v.form,'packSize',v.pack_size,'packUnit',v.pack_unit,'packFormat',v.pack_format)
    ) order by e.at desc,e.reference,e.product),'[]'::jsonb)
    from events e
    left join operations_internal.catalog_variants v on (v.house_id,v.product_id)=(p_house,e.product)
    left join operations_internal.catalog_groups g on (g.house_id,g.id)=(v.house_id,v.group_id)
    where exists (select 1 from jsonb_to_recordset(p_windows) w(start_at timestamptz,end_at timestamptz)
      where e.at>=w.start_at and e.at<w.end_at)
  );
end;
$$;

revoke all on function public.operations_movement_report(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.operations_movement_report(uuid,uuid,text,jsonb) to authenticated;

-- 20261222010000_operations_planning_weights.sql
create function public.operations_planning_weights(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  business_today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  source_start date;
  uses_dispatch boolean;
begin
  perform operations_internal.require_hq_manager(p_house);
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then
    raise insufficient_privilege;
  end if;
  select s.source='dispatch',s.dispatch_history_start into uses_dispatch,source_start
  from operations_internal.planning_branch_sources s where (s.house_id,s.branch_id)=(p_house,p_branch);
  return (
    with dispatch as (
      select l.product_id,l.net_weight_g,(r.released_at at time zone 'Asia/Manila')::date as day
      from operations_internal.hq_release_lines l
      join operations_internal.hq_releases r
        on (r.house_id,r.branch_id,r.id)=(l.house_id,l.branch_id,l.release_id)
      where uses_dispatch and (l.house_id,l.branch_id)=(p_house,p_branch)
        and r.released_at>=((business_today-29)::timestamp at time zone 'Asia/Manila')
        and r.released_at<(business_today::timestamp at time zone 'Asia/Manila')
        and operations_internal.planning_unit(l.unit)='box'
    ), periods as (
      select product_id,greatest(business_today-28,source_start,
        min(day) filter(where net_weight_g is not null)+1,
        max(day) filter(where net_weight_g is null)+1) as starts,
        bool_or(net_weight_g is not null) as measured
      from dispatch group by product_id
    ), rates as (
      select p.product_id, sum(d.net_weight_g)::numeric / (business_today-p.starts) / 1000 as daily_kg
      from periods p join dispatch d on d.product_id=p.product_id and d.day>=p.starts
      where p.measured and business_today-p.starts>=7
      group by p.product_id,p.starts
    )
    select coalesce(jsonb_object_agg(v.product_id,jsonb_build_object(
      'availableKg',operations_internal.box_weight_balance(p_house,p_branch,v.product_id)::numeric/1000,
      'dailyKg',r.daily_kg,'fixedKg',v.fixed_box_g::numeric/1000
    )),'{}'::jsonb)
    from operations_internal.catalog_variants v
    left join rates r on r.product_id=v.product_id
    where v.house_id=p_house and v.box_weight_mode is not null
  );
end;
$$;

revoke all on function public.operations_planning_weights(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operations_planning_weights(uuid,uuid) to authenticated;

-- 20261222011000_operations_catalog_planning_rules.sql
alter table operations_internal.catalog_groups
  add column planning_basis text not null default 'auto' check (planning_basis in ('auto','count','kg')),
  add column planning_card_substitutes boolean not null default false;

alter table operations_internal.catalog_variants
  add column planning_lead_days integer check (planning_lead_days between 1 and 90);

create or replace function public.operations_planning_groups(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'category',category,'breakdown',stock_breakdown,'substitutes',stock_substitutes,
    'restockDays',restock_days,'bufferDays',buffer_days,'basis',planning_basis,
    'cardSubstitutes',planning_card_substitutes) order by category,name),'[]')
    from operations_internal.catalog_groups where house_id=p_house);
end;
$$;

create function public.operations_save_inventory_planning_group(
  p_house uuid,p_group uuid,p_breakdown text,p_substitutes boolean,p_card_substitutes boolean,
  p_basis text,p_restock_days integer,p_buffer_days integer
)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_basis is null or p_basis not in ('auto','count','kg') or p_card_substitutes is null then
    raise invalid_parameter_value using message='Choose a planning unit and substitution rule.';
  end if;
  perform public.operations_save_planning_group(p_house,p_group,p_breakdown,p_substitutes,p_restock_days,p_buffer_days);
  update operations_internal.catalog_groups set planning_basis=p_basis,planning_card_substitutes=p_card_substitutes
  where (house_id,id)=(p_house,p_group);
end;
$$;

create function public.operations_product_planning_lead(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (select coalesce(jsonb_object_agg(v.product_id,v.planning_lead_days),'{}')
    from operations_internal.catalog_variants v where v.house_id=p_house and v.planning_lead_days is not null);
end;
$$;

create function public.operations_save_catalog_planning_product(
  p_house uuid,p_product uuid,p_version text,p_info jsonb,p_whole boolean,p_units jsonb,p_links jsonb,
  p_weight_mode text,p_fixed_box_g integer,p_lead_days integer
)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
  previous_group uuid;
  previous_mode text;
  previous_weight integer;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_lead_days is not null and p_lead_days not between 1 and 90 then
    raise invalid_parameter_value using message='Enter a lead time between 1 and 90 days.';
  end if;
  if p_version is not null then
    select v.group_id,v.box_weight_mode,v.fixed_box_g into previous_group,previous_mode,previous_weight
    from operations_internal.catalog_variants v where (v.house_id,v.product_id)=(p_house,p_product);
    if previous_group is not null and previous_group::text is distinct from nullif(p_info->>'group_id','')
      and p_info->>'confirm_group_move' is distinct from 'true' then
      raise invalid_parameter_value using message='Confirm the product group change before saving.';
    end if;
    if found and (previous_mode is distinct from nullif(p_weight_mode,'') or previous_weight is distinct from p_fixed_box_g)
      and p_info->>'confirm_weight_change' is distinct from 'true' then
      raise invalid_parameter_value using message='Confirm the weight change before saving.';
    end if;
  end if;
  saved:=public.operations_save_catalog_box_weight(
    p_house,p_product,p_version,p_info,p_whole,p_units,p_links,p_weight_mode,p_fixed_box_g
  );
  update operations_internal.catalog_variants set planning_lead_days=p_lead_days
  where (house_id,product_id)=(p_house,saved);
  return saved;
end;
$$;

revoke all on function public.operations_save_inventory_planning_group(uuid,uuid,text,boolean,boolean,text,integer,integer),
  public.operations_product_planning_lead(uuid),
  public.operations_save_catalog_planning_product(uuid,uuid,text,jsonb,boolean,jsonb,jsonb,text,integer,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_save_inventory_planning_group(uuid,uuid,text,boolean,boolean,text,integer,integer),
  public.operations_product_planning_lead(uuid),
  public.operations_save_catalog_planning_product(uuid,uuid,text,jsonb,boolean,jsonb,jsonb,text,integer,integer)
  to authenticated;

-- 20261222012000_operations_product_picker_appearance.sql
-- Save a shared tile edit with the product and preserve layout order and revision checks.
create or replace function public.operations_save_catalog_planning_product(
  p_house uuid,p_product uuid,p_version text,p_info jsonb,p_whole boolean,p_units jsonb,p_links jsonb,
  p_weight_mode text,p_fixed_box_g integer,p_lead_days integer
)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
  previous_group uuid;
  previous_mode text;
  previous_weight integer;
  card_edit jsonb := p_info->'picker_card_appearance';
  card_key text := card_edit->>'key';
  saved_group text;
  saved_mode text;
  cards jsonb;
  card_appearance jsonb;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_lead_days is not null and p_lead_days not between 1 and 90 then
    raise invalid_parameter_value using message='Enter a lead time between 1 and 90 days.';
  end if;
  if card_edit is not null then
    if jsonb_typeof(card_edit) is distinct from 'object' or jsonb_typeof(card_edit->'revision') is distinct from 'number'
      or card_edit->>'revision' !~ '^\d{1,9}$' or card_key is null or length(card_key) not between 1 and 400 then
      raise invalid_parameter_value using message='Check the picker tile and reload the product.';
    end if;
    perform 1 from public.houses where id=p_house for no key update;
  end if;
  if p_version is not null then
    select v.group_id,v.box_weight_mode,v.fixed_box_g into previous_group,previous_mode,previous_weight
    from operations_internal.catalog_variants v where (v.house_id,v.product_id)=(p_house,p_product);
    if previous_group is not null and previous_group::text is distinct from nullif(p_info->>'group_id','')
      and p_info->>'confirm_group_move' is distinct from 'true' then
      raise invalid_parameter_value using message='Confirm the product group change before saving.';
    end if;
    if found and (previous_mode is distinct from nullif(p_weight_mode,'') or previous_weight is distinct from p_fixed_box_g)
      and p_info->>'confirm_weight_change' is distinct from 'true' then
      raise invalid_parameter_value using message='Confirm the weight change before saving.';
    end if;
    if previous_mode is null and nullif(p_weight_mode,'') is not null and exists (
      select 1 from operations_internal.stock_deltas d
      where (d.house_id,d.product)=(p_house,p_product)
      group by d.branch_id having sum(d.quantity)<>trunc(sum(d.quantity))
    ) then
      raise invalid_parameter_value using message='Whole boxes are required for weighing. Correct the fractional box balance in Physical Count before enabling box weight.';
    end if;
  end if;
  saved:=public.operations_save_catalog_box_weight(
    p_house,p_product,p_version,p_info,p_whole or nullif(p_weight_mode,'') is not null,p_units,p_links,p_weight_mode,p_fixed_box_g
  );
  update operations_internal.catalog_variants set planning_lead_days=p_lead_days
  where (house_id,product_id)=(p_house,saved);
  if card_edit is not null then
    select g.id::text,g.card_by into strict saved_group,saved_mode
    from operations_internal.catalog_variants v join operations_internal.catalog_groups g
      on (g.house_id,g.id)=(v.house_id,v.group_id)
    where (v.house_id,v.product_id)=(p_house,saved);
    if split_part(card_key,':',1)<>saved_mode then
      raise invalid_parameter_value using message='The picker grouping changed. Reload the product.';
    end if;
    select l.cards into cards from operations_internal.picker_layouts l
      where (l.house_id,l.group_key)=(p_house,saved_group);
    card_appearance:=jsonb_build_object('key',card_key,'appearance',
      jsonb_build_object('label',card_edit->'label','color',card_edit->'color'));
    if coalesce(cards,'[]') @> jsonb_build_array(jsonb_build_object('key',card_key)) then
      select jsonb_agg(case when c.card->>'key'=card_key then card_appearance else c.card end order by c.position)
        into cards from jsonb_array_elements(cards) with ordinality c(card,position);
    else
      cards:=coalesce(cards,'[]')||jsonb_build_array(card_appearance);
    end if;
    perform public.operations_save_picker_layout(p_house,saved_group,(card_edit->>'revision')::integer,cards);
  end if;
  return saved;
end;
$$;


-- 20261226010000_operations_dual_units.sql
-- Release 2. Keep the quantity ledger authoritative. Each checkpoint covers
-- one location and item, and can only be used at the matching ledger revision.
create table operations_internal.box_progress (
  house_id uuid not null, branch_id uuid not null, product uuid not null,
  quantity numeric not null, events bigint not null, pending numeric not null,
  known_g bigint not null check(known_g>=0),
  primary key(house_id,branch_id,product),
  check (pending between 0 and quantity and (pending=quantity)=(known_g=0))
);
create table operations_internal.box_setup_history (
  house_id uuid not null, product uuid not null, changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid, previous_mode text, previous_g integer, new_mode text, new_g integer
);
alter table operations_internal.box_progress enable row level security;
alter table operations_internal.box_setup_history enable row level security;
revoke all on operations_internal.box_progress, operations_internal.box_setup_history from public,anon,authenticated,service_role;

-- Preserve verified pilot measurements on upgrade. No changes to historical movements.
insert into operations_internal.box_progress
select v.house_id,b.id,v.product_id,a.qty,a.events,case when w.g is null then a.qty else 0 end,coalesce(w.g,0)
from operations_internal.catalog_variants v join public.branches b on b.house_id=v.house_id
cross join lateral operations_internal.box_weight_activity(v.house_id,b.id,v.product_id) a
cross join lateral (select operations_internal.box_weight_balance(v.house_id,b.id,v.product_id) g) w
where v.box_weight_mode='variable' and a.qty>0;

create function operations_internal.box_progress_at(p_house uuid,p_branch uuid,p_product uuid)
returns table(qty numeric,pending numeric,known_g bigint,total_g bigint)
language sql stable set search_path='' as $$
  with ledger as (
    select coalesce(sum(d.quantity),0) qty,count(*) filter(where d.quantity<>0) events
    from operations_internal.stock_deltas d where (d.house_id,d.branch_id,d.product)=(p_house,p_branch,p_product)
  ), balance as (
    select l.qty,case when v.box_weight_mode='fixed' and l.qty=trunc(l.qty) then 0
        else coalesce(c.pending,l.qty) end pending,
      case when v.box_weight_mode='fixed' and l.qty=trunc(l.qty) then (l.qty*v.fixed_box_g)::bigint
        else coalesce(c.known_g,0) end known_g
    from ledger l join operations_internal.catalog_variants v on (v.house_id,v.product_id)=(p_house,p_product)
    left join operations_internal.box_progress c on (c.house_id,c.branch_id,c.product)=(p_house,p_branch,p_product)
      and c.quantity=l.qty and c.events=l.events and v.box_weight_mode='variable'
    where v.box_weight_mode is not null
  )
  select qty,pending,known_g,case when pending=0 and qty>=0 then known_g end from balance;
$$;
create or replace function operations_internal.box_weight_balance(p_house uuid,p_branch uuid,p_product uuid)
returns bigint language sql stable set search_path='' as $$
  select total_g from operations_internal.box_progress_at(p_house,p_branch,p_product);
$$;

create function operations_internal.on_weight_setup()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (old.box_weight_mode,old.fixed_box_g) is not distinct from (new.box_weight_mode,new.fixed_box_g) then return new; end if;
  if new.box_weight_mode is not null and exists (
    select 1 from operations_internal.stock_deltas d where (d.house_id,d.product)=(new.house_id,new.product_id)
    group by d.branch_id having sum(d.quantity)<>trunc(sum(d.quantity)) or sum(d.quantity)<0
      or bool_or(lower(trim(d.unit)) not in ('box','boxes') and d.quantity<>0)
  ) then raise invalid_parameter_value using message='Check stock units and whole box balances before changing weight settings.'; end if;
  delete from operations_internal.box_progress where (house_id,product)=(new.house_id,new.product_id);
  insert into operations_internal.box_setup_history(house_id,product,changed_by,previous_mode,previous_g,new_mode,new_g)
  values(new.house_id,new.product_id,auth.uid(),old.box_weight_mode,old.fixed_box_g,new.box_weight_mode,new.fixed_box_g);
  return new;
end;
$$;
create trigger on_weight_setup after update of box_weight_mode,fixed_box_g on operations_internal.catalog_variants
  for each row execute function operations_internal.on_weight_setup();

create function operations_internal.track_box_movement()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  loc uuid; item uuid; delta numeric; grams bigint; old_boxes numeric; old_g bigint;
  qty numeric; rev bigint; pending_count numeric; known bigint; payload jsonb;
begin
  if tg_table_name='receipts' then
    if new.net_weight_g is null or (tg_op='UPDATE' and old.delivery_id is not null) then return new; end if;
    loc:=new.branch_id; item:=new.house_item_id; delta:=new.quantity; grams:=new.net_weight_g;
  elsif tg_table_name='hq_return_lines' then
    if new.restocked_weight_g is null or new.restocked<=0 then return new; end if;
    select branch_id into strict loc from operations_internal.hq_returns where (house_id,id)=(new.house_id,new.return_id);
    item:=new.product_id; delta:=new.restocked; grams:=new.restocked_weight_g;
  else
    if new.net_weight_g is null then return new; end if;
    loc:=new.branch_id; item:=new.product_id; delta:=-new.quantity; grams:=-new.net_weight_g;
  end if;
  if not exists(select 1 from operations_internal.catalog_variants v
      where (v.house_id,v.product_id)=(new.house_id,item) and v.box_weight_mode='variable') then return new; end if;
  perform 1 from public.house_items where (house_id,id)=(new.house_id,item) for update;
  select coalesce(sum(d.quantity),0),count(*) filter(where d.quantity<>0) into qty,rev
    from operations_internal.stock_deltas d where (d.house_id,d.branch_id,d.product)=(new.house_id,loc,item);
  select c.pending,c.known_g into pending_count,known from operations_internal.box_progress c
    where (c.house_id,c.branch_id,c.product)=(new.house_id,loc,item) and c.quantity=qty-delta and c.events=rev-1;
  -- Unmeasured adjustments invalidate the checkpoint. Never guess which boxes left.
  if not found then pending_count:=qty-delta; known:=0; end if;
  if delta<0 then
    select x.line into payload from operations_internal.hq_releases r
      cross join lateral jsonb_array_elements(r.request_lines) x(line)
      where (r.house_id,r.branch_id,r.id)=(new.house_id,loc,new.release_id) and x.line->>'product'=item::text;
    if payload ? 'unweighed_boxes' then
      if coalesce(payload->>'unweighed_boxes','') !~ '^[0-9]{1,9}$' then raise invalid_parameter_value; end if;
      old_boxes:=(payload->>'unweighed_boxes')::numeric;
    elsif known=0 then old_boxes:=-delta;
    elsif pending_count=0 then old_boxes:=0;
    else
      -- Unknown origin. Keep the dispatch measurement, reset only the residual balance.
      pending_count:=qty; known:=0; grams:=0;
    end if;
    if old_boxes is not null then
      if old_boxes>pending_count or old_boxes> -delta or pending_count-old_boxes>qty then
        raise invalid_parameter_value using message='Box sources changed. Check which boxes you are sending.',detail=item::text;
      end if;
      select coalesce(sum(g),0) into old_g from unnest(new.box_weights_g) with ordinality w(g,n) where n<=old_boxes;
      pending_count:=pending_count-old_boxes;
      grams:=grams+old_g;
    end if;
  end if;
  known:=known+grams;
  if known<0 or (qty=pending_count) is distinct from (known=0) then
    raise check_violation using message='Check the weight and source of the tracked boxes.',detail=item::text;
  end if;
  insert into operations_internal.box_progress values(new.house_id,loc,item,qty,rev,pending_count,known)
    on conflict(house_id,branch_id,product) do update set quantity=excluded.quantity,events=excluded.events,
      pending=excluded.pending,known_g=excluded.known_g;
  return new;
end;
$$;
create trigger track_receipt after insert or update of delivery_id on operations_internal.receipts
  for each row execute function operations_internal.track_box_movement();
create trigger track_release after insert on operations_internal.hq_release_lines
  for each row execute function operations_internal.track_box_movement();
create trigger track_return after insert on operations_internal.hq_return_lines
  for each row execute function operations_internal.track_box_movement();

create function operations_internal.reconcile_box_count()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from operations_internal.physical_count_lines l join operations_internal.catalog_variants v
    on (v.house_id,v.product_id)=(l.house_id,l.product)
    where (l.house_id,l.count_id)=(new.house_id,new.id) and v.box_weight_mode is not null and
     (l.counted<>trunc(l.counted) or (v.box_weight_mode='fixed' and l.counted_weight_g<>l.counted*v.fixed_box_g))) then
    raise invalid_parameter_value using message='Check whole boxes and fixed net kg before approving this count.';
  end if;
  insert into operations_internal.box_progress
    select l.house_id,new.branch_id,l.product,l.counted,a.events,0,l.counted_weight_g
    from operations_internal.physical_count_lines l join operations_internal.catalog_variants v
      on (v.house_id,v.product_id)=(l.house_id,l.product)
    cross join lateral operations_internal.box_weight_activity(l.house_id,new.branch_id,l.product) a
    where (l.house_id,l.count_id)=(new.house_id,new.id) and v.box_weight_mode='variable' and l.counted_weight_g is not null
    on conflict(house_id,branch_id,product) do update set quantity=excluded.quantity,events=excluded.events,
      pending=excluded.pending,known_g=excluded.known_g;
  return new;
end;
$$;
create trigger reconcile_box_count after update of status on operations_internal.physical_counts
  for each row when (old.status='pending' and new.status='posted') execute function operations_internal.reconcile_box_count();

create function public.operations_box_setup_options(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    with stock as (
      select d.product,d.branch_id,sum(d.quantity) qty, count(*) events
      from operations_internal.stock_deltas d where d.house_id=p_house group by d.product,d.branch_id
    ), balances as (
      select product,sum(qty) qty,bool_and(qty>=0 and qty=trunc(qty)) valid,
        jsonb_agg(jsonb_build_array(branch_id,qty,events) order by branch_id) snapshot
      from stock group by product
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',v.product_id,'name',p->>'name','group',p->>'section','unit',p->>'base_unit',
      'quantity',coalesce(b.qty,0),'eligible',coalesce(b.valid,true),
      'mode',v.box_weight_mode,'fixed_g',v.fixed_box_g,
      'version',md5(jsonb_build_array(p,b.snapshot,v.box_weight_mode,v.fixed_box_g)::text)
    ) order by p->>'section',p->>'name',v.product_id),'[]'::jsonb)
    from jsonb_array_elements(operations_internal.product_lifecycle(p_house)) p
    join operations_internal.catalog_variants v on (v.house_id,v.product_id)=(p_house,(p->>'id')::uuid)
    join operations_internal.catalog_groups g on (g.house_id,g.id)=(v.house_id,v.group_id) and not g.archived
    left join balances b on b.product=v.product_id
    where p->>'archived'='false' and lower(trim(p->>'base_unit')) in ('box','boxes')
  );
end;
$$;

create function public.operations_apply_box_setup(p_house uuid,p_changes jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  choices jsonb; change jsonb; option_row jsonb; item uuid; n integer; mode text; grams integer;
begin
  perform operations_internal.require_hq_manager(p_house);
  if jsonb_typeof(p_changes) is distinct from 'array' then raise invalid_parameter_value; end if;
  n:=jsonb_array_length(p_changes);
  if n not between 1 and 250 or n<>(select count(distinct (x->>'id')::uuid) from jsonb_array_elements(p_changes) x)
    then raise invalid_parameter_value using message='Select 1 to 250 distinct products.'; end if;
  perform 1 from public.house_items hi join jsonb_array_elements(p_changes) x on hi.id=(x->>'id')::uuid
    where hi.house_id=p_house order by hi.id for update of hi;
  choices:=public.operations_box_setup_options(p_house);
  for change in select value from jsonb_array_elements(p_changes) loop
    item:=(change->>'id')::uuid;
    select p into option_row from jsonb_array_elements(choices) p where p->>'id'=item::text;
    if option_row is null or option_row->>'eligible'<>'true' or option_row->>'version' is distinct from change->>'version' then
      raise invalid_parameter_value using message='Product or stock changed. Reload and review the selection.';
    end if;
    mode:=change->>'mode';
    if mode is null or mode not in ('fixed','variable')
       or (mode='fixed' and coalesce(change->>'fixed_g','') !~ '^[1-9][0-9]{0,8}$')
       or (mode='variable' and change->>'fixed_g' is not null) then raise invalid_parameter_value; end if;
    grams:=(change->>'fixed_g')::integer;
    if grams>100000000 then raise invalid_parameter_value; end if;
    if not exists(select 1 from operations_internal.receiving_units u
      where (u.house_id,u.house_item_id)=(p_house,item) and u.factor=1 and u.base_unit=option_row->>'unit'
        and lower(u.label)=lower(u.base_unit) and u.whole) then
      delete from operations_internal.receiving_units u where (u.house_id,u.house_item_id)=(p_house,item) and u.code='stock';
      insert into operations_internal.receiving_units(house_id,house_item_id,code,label,base_unit,factor,whole,sort_order)
        values(p_house,item,'stock-whole',option_row->>'unit',option_row->>'unit',1,true,100);
    end if;
    update operations_internal.catalog_variants set box_weight_mode=mode,fixed_box_g=grams
      where (house_id,product_id)=(p_house,item);
    if not found then raise invalid_parameter_value; end if;
  end loop;
  return n;
end;
$$;

revoke all on function operations_internal.box_progress_at(uuid,uuid,uuid),
  operations_internal.on_weight_setup(),operations_internal.track_box_movement(),operations_internal.reconcile_box_count(),
  public.operations_box_setup_options(uuid),public.operations_apply_box_setup(uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_box_setup_options(uuid),public.operations_apply_box_setup(uuid,jsonb) to authenticated;

create or replace function public.operations_paired_box_weights(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
begin
  if station.id is null then return '{}'::jsonb; end if;
  return coalesce((select jsonb_object_agg(v.product_id,jsonb_build_object(
    'mode',v.box_weight_mode,'fixed_g',v.fixed_box_g,
    'available_g',a.total_g,'pending_boxes',a.pending,'known_g',a.known_g))
    from operations_internal.catalog_variants v cross join lateral operations_internal.box_progress_at(station.house_id,station.branch_id,v.product_id) a where v.house_id=station.house_id and v.box_weight_mode is not null),'{}'::jsonb);
end;
$$;

create or replace function public.operations_planning_weights(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  business_today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  source_start date;
  uses_dispatch boolean;
begin
  perform operations_internal.require_hq_manager(p_house);
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then
    raise insufficient_privilege;
  end if;
  select s.source='dispatch',s.dispatch_history_start into uses_dispatch,source_start
  from operations_internal.planning_branch_sources s where (s.house_id,s.branch_id)=(p_house,p_branch);
  return (
    with dispatch as (
      select l.product_id,l.net_weight_g,(r.released_at at time zone 'Asia/Manila')::date as day
      from operations_internal.hq_release_lines l
      join operations_internal.hq_releases r
        on (r.house_id,r.branch_id,r.id)=(l.house_id,l.branch_id,l.release_id)
      where uses_dispatch and (l.house_id,l.branch_id)=(p_house,p_branch)
        and r.released_at>=((business_today-29)::timestamp at time zone 'Asia/Manila')
        and r.released_at<(business_today::timestamp at time zone 'Asia/Manila')
        and operations_internal.planning_unit(l.unit)='box'
    ), periods as (
      select product_id,greatest(business_today-28,source_start,
        min(day) filter(where net_weight_g is not null)+1,
        max(day) filter(where net_weight_g is null)+1) as starts,
        bool_or(net_weight_g is not null) as measured
      from dispatch group by product_id
    ), rates as (
      select p.product_id, sum(d.net_weight_g)::numeric / (business_today-p.starts) / 1000 as daily_kg
      from periods p join dispatch d on d.product_id=p.product_id and d.day>=p.starts
      where p.measured and business_today-p.starts>=7
      group by p.product_id,p.starts
    )
    select coalesce(jsonb_object_agg(v.product_id,jsonb_build_object(
      'availableKg',a.total_g::numeric/1000,'pendingBoxes',a.pending,'knownKg',a.known_g::numeric/1000,
      'dailyKg',r.daily_kg,'fixedKg',v.fixed_box_g::numeric/1000
    )),'{}'::jsonb)
    from operations_internal.catalog_variants v
    cross join lateral operations_internal.box_progress_at(p_house,p_branch,v.product_id) a
    left join rates r on r.product_id=v.product_id
    where v.house_id=p_house and v.box_weight_mode is not null
  );
end;
$$;

revoke all on function public.operations_planning_weights(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operations_planning_weights(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
