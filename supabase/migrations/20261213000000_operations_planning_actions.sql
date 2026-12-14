-- Preserve the planning source by branch identity and track how confirmed deliveries are fulfilled.
create table operations_internal.planning_branch_sources (
  house_id uuid not null,
  branch_id uuid not null,
  source text not null check (source in ('dispatch','recorded')),
  primary key(house_id,branch_id),
  foreign key(house_id,branch_id) references public.branches(house_id,id)
);
insert into operations_internal.planning_branch_sources(house_id,branch_id,source)
select house_id,id,case when lower(trim(name))='hq' then 'dispatch' else 'recorded' end from public.branches;

alter table operations_internal.planning_confirmed_supply
  add unique(house_id,branch_id,id,product_id);
alter table operations_internal.receipts
  add unique(house_id,branch_id,request_id,house_item_id);

create table operations_internal.planning_receipt_matches (
  house_id uuid not null,
  branch_id uuid not null,
  supply_id uuid not null,
  receipt_id uuid not null,
  product_id uuid not null,
  quantity numeric not null check (quantity>0 and quantity=trunc(quantity,3)),
  matched_by uuid not null,
  matched_at timestamptz not null default clock_timestamp(),
  primary key(house_id,supply_id,receipt_id),
  foreign key(house_id,branch_id,supply_id,product_id)
    references operations_internal.planning_confirmed_supply(house_id,branch_id,id,product_id),
  foreign key(house_id,branch_id,receipt_id,product_id)
    references operations_internal.receipts(house_id,branch_id,request_id,house_item_id)
);
create index planning_matches_receipt on operations_internal.planning_receipt_matches(house_id,receipt_id);

create table operations_internal.planning_supply_reschedules (
  house_id uuid not null,
  id uuid not null default gen_random_uuid(),
  supply_id uuid not null,
  previous_day date not null,
  next_day date not null,
  changed_by uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  primary key(house_id,id),
  foreign key(house_id,supply_id) references operations_internal.planning_confirmed_supply(house_id,id)
);

alter table operations_internal.planning_branch_sources enable row level security;
alter table operations_internal.planning_receipt_matches enable row level security;
alter table operations_internal.planning_supply_reschedules enable row level security;
revoke all on operations_internal.planning_branch_sources,operations_internal.planning_receipt_matches,
  operations_internal.planning_supply_reschedules from public,anon,authenticated,service_role;

create function public.operations_set_planning_source(p_house uuid,p_branch uuid,p_source text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_source is null or p_source not in ('dispatch','recorded') then raise invalid_parameter_value; end if;
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then raise insufficient_privilege; end if;
  insert into operations_internal.planning_branch_sources(house_id,branch_id,source)
  values(p_house,p_branch,p_source) on conflict(house_id,branch_id) do update set source=excluded.source;
  return true;
end;
$$;

create function public.operations_record_planning_usage_batch(p_house uuid,p_branch uuid,p_day date,p_lines jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  catalog jsonb;
begin
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then raise insufficient_privilege; end if;
  if p_day is null or p_day<today-28 or p_day>=today or jsonb_typeof(p_lines) is distinct from 'array' then
    raise invalid_parameter_value using message='Choose a completed date within the last 28 days.';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise invalid_parameter_value using message='Enter quantities for 1 to 100 products per save.';
  end if;
  if (select count(distinct l.product) from jsonb_to_recordset(p_lines) l(product uuid,quantity numeric))<>jsonb_array_length(p_lines) then
    raise invalid_parameter_value using message='Enter each product only once.';
  end if;
  catalog:=operations_internal.hq_catalog(p_house);
  if exists(
    select 1 from jsonb_to_recordset(p_lines) l(product uuid,quantity numeric)
    left join jsonb_array_elements(catalog) c on c->>'id'=l.product::text
    where c is null or l.quantity is null or l.quantity not between 0 and 100000000
      or l.quantity<>trunc(l.quantity,3)
      or (l.quantity<>trunc(l.quantity) and exists(select 1
        from operations_internal.physical_count_units(p_house,l.product,c->>'unit') where code='base' and whole))
  ) then raise invalid_parameter_value using message='Check that all products and quantities are valid for their stock units.'; end if;

  insert into operations_internal.planning_daily_usage(house_id,branch_id,product_id,business_date,unit,quantity,recorded_by)
  select p_house,p_branch,l.product,p_day,c->>'unit',l.quantity,actor
  from jsonb_to_recordset(p_lines) l(product uuid,quantity numeric)
  join jsonb_array_elements(catalog) c on c->>'id'=l.product::text order by l.product
  on conflict(house_id,branch_id,product_id,business_date) do update
  set unit=excluded.unit,quantity=excluded.quantity,recorded_by=actor,recorded_at=clock_timestamp();
  return true;
end;
$$;

create or replace function public.operations_record_planning_usage(p_house uuid,p_branch uuid,p_product uuid,p_day date,p_quantity numeric)
returns boolean language sql security definer set search_path='' as $$
  select public.operations_record_planning_usage_batch(p_house,p_branch,p_day,
    jsonb_build_array(jsonb_build_object('product',p_product,'quantity',p_quantity)));
$$;

create function public.operations_planning_usage_day(p_house uuid,p_branch uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('product',u.product_id,'quantity',u.quantity,'unit',u.unit) order by u.product_id),'[]')
    from operations_internal.planning_daily_usage u where (u.house_id,u.branch_id,u.business_date)=(p_house,p_branch,p_day));
end;
$$;

create function public.operations_reschedule_planning_supply(p_house uuid,p_branch uuid,p_supply uuid,p_day date)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  supply operations_internal.planning_confirmed_supply;
begin
  if p_day is null or p_day<today or p_day>today+366 then raise invalid_parameter_value using message='Choose a new confirmed date.'; end if;
  select s.* into supply from operations_internal.planning_confirmed_supply s
    where (s.house_id,s.branch_id,s.id)=(p_house,p_branch,p_supply) and s.closed_at is null for update;
  if not found then return false; end if;
  if supply.expected_on=p_day then return true; end if;
  update operations_internal.planning_confirmed_supply set expected_on=p_day where (house_id,id)=(p_house,p_supply);
  insert into operations_internal.planning_supply_reschedules(house_id,supply_id,previous_day,next_day,changed_by)
    values(p_house,p_supply,supply.expected_on,p_day,actor);
  return true;
end;
$$;

create function operations_internal.planning_receipt_options(p_house uuid,p_branch uuid,p_supply uuid)
returns table(receipt_id uuid,delivery_id uuid,received_at timestamptz,quantity numeric,free numeric)
language sql stable set search_path='' as $$
  select r.request_id,coalesce(r.delivery_id,r.request_id),r.received_at,r.quantity,r.quantity-coalesce(m.quantity,0)
  from operations_internal.planning_confirmed_supply s
  join operations_internal.receipts r on (r.house_id,r.branch_id,r.house_item_id)=(s.house_id,s.branch_id,s.product_id)
    and lower(trim(r.unit))=lower(trim(s.unit)) and r.received_at>=s.confirmed_at
  left join lateral (
    select sum(x.quantity) as quantity from operations_internal.planning_receipt_matches x
    where (x.house_id,x.receipt_id)=(r.house_id,r.request_id)
  ) m on true
  where (s.house_id,s.branch_id,s.id)=(p_house,p_branch,p_supply) and s.kind='delivery' and s.closed_at is null
    and r.quantity>coalesce(m.quantity,0)
    and s.quantity > (select coalesce(sum(x.quantity),0) from operations_internal.planning_receipt_matches x
      where (x.house_id,x.supply_id)=(s.house_id,s.id))
    and not exists(select 1 from operations_internal.planning_receipt_matches x
      where (x.house_id,x.supply_id,x.receipt_id)=(s.house_id,s.id,r.request_id));
$$;

create function public.operations_planning_receipts(p_house uuid,p_branch uuid,p_supply uuid,p_delivery uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id',r.receipt_id,'delivery',r.delivery_id,'at',r.received_at,
      'quantity',r.quantity,'free',r.free) order by r.received_at desc,r.receipt_id),'[]')
    from (select *
      from operations_internal.planning_receipt_options(p_house,p_branch,p_supply) o
      where p_delivery is null or o.delivery_id=p_delivery order by o.received_at desc,o.receipt_id limit 40) r
  );
end;
$$;

create function public.operations_planning_receipt_products(p_house uuid,p_branch uuid,p_delivery uuid)
returns uuid[] language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(array_agg(distinct s.product_id),'{}')
    from operations_internal.planning_confirmed_supply s
    join lateral operations_internal.planning_receipt_options(p_house,p_branch,s.id) r on r.delivery_id=p_delivery
    where (s.house_id,s.branch_id)=(p_house,p_branch) and s.kind='delivery' and s.closed_at is null
  );
end;
$$;

create function public.operations_match_planning_receipt(p_house uuid,p_branch uuid,p_supply uuid,p_receipt uuid,p_quantity numeric)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  s operations_internal.planning_confirmed_supply;
  r operations_internal.receipts;
  prior numeric;
  fulfilled numeric;
  allocated numeric;
begin
  if p_quantity is null or p_quantity not between 0.001 and 100000000 or p_quantity<>trunc(p_quantity,3) then
    raise invalid_parameter_value using message='Enter a valid receipt quantity.';
  end if;
  select * into s from operations_internal.planning_confirmed_supply where (house_id,branch_id,id)=(p_house,p_branch,p_supply) for update;
  if not found or s.kind<>'delivery' then raise insufficient_privilege using message='This delivery confirmation is unavailable.'; end if;
  select * into r from operations_internal.receipts
    where (house_id,branch_id,request_id,house_item_id)=(p_house,p_branch,p_receipt,s.product_id) for update;
  if not found or lower(trim(r.unit))<>lower(trim(s.unit)) or r.received_at<s.confirmed_at then
    raise check_violation using message='The receipt must match the branch, product and unit, and be posted after confirmation.';
  end if;
  select m.quantity into prior from operations_internal.planning_receipt_matches m
    where (m.house_id,m.supply_id,m.receipt_id)=(p_house,p_supply,p_receipt);
  if found then
    if prior=p_quantity then return true; end if;
    raise unique_violation using message='This receipt has already been matched to this confirmation.';
  end if;
  select coalesce(sum(m.quantity),0) into fulfilled from operations_internal.planning_receipt_matches m
    where (m.house_id,m.supply_id)=(p_house,p_supply);
  select coalesce(sum(m.quantity),0) into allocated from operations_internal.planning_receipt_matches m
    where (m.house_id,m.receipt_id)=(p_house,p_receipt);
  if s.closed_at is not null or p_quantity>s.quantity-fulfilled or p_quantity>r.quantity-allocated then
    raise check_violation using message='The quantity left to match changed. Refresh and try again.';
  end if;
  if p_quantity<>trunc(p_quantity) and exists(
    select 1 from operations_internal.physical_count_units(p_house,s.product_id,s.unit) where code='base' and whole
  ) then raise invalid_parameter_value using message='Enter a whole quantity for this item.'; end if;
  insert into operations_internal.planning_receipt_matches(house_id,branch_id,supply_id,receipt_id,product_id,quantity,matched_by)
    values(p_house,p_branch,p_supply,p_receipt,s.product_id,p_quantity,actor);
  return true;
end;
$$;

revoke all on function operations_internal.planning_receipt_options(uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.operations_set_planning_source(uuid,uuid,text),
  public.operations_record_planning_usage_batch(uuid,uuid,date,jsonb),public.operations_planning_usage_day(uuid,uuid,date),
  public.operations_reschedule_planning_supply(uuid,uuid,uuid,date),public.operations_planning_receipts(uuid,uuid,uuid,uuid),
  public.operations_planning_receipt_products(uuid,uuid,uuid),public.operations_match_planning_receipt(uuid,uuid,uuid,uuid,numeric)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_set_planning_source(uuid,uuid,text),
  public.operations_record_planning_usage_batch(uuid,uuid,date,jsonb),public.operations_planning_usage_day(uuid,uuid,date),
  public.operations_reschedule_planning_supply(uuid,uuid,uuid,date),public.operations_planning_receipts(uuid,uuid,uuid,uuid),
  public.operations_planning_receipt_products(uuid,uuid,uuid),public.operations_match_planning_receipt(uuid,uuid,uuid,uuid,numeric)
  to authenticated;

create or replace function public.operations_stock_planning(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  target_branch public.branches;
  is_hq boolean;
begin
  perform operations_internal.require_hq_manager(p_house);
  select b.* into target_branch from public.branches b where (b.house_id,b.id)=(p_house,p_branch);
  if not found then return null; end if;
  is_hq:=coalesce((select s.source from operations_internal.planning_branch_sources s
    where (s.house_id,s.branch_id)=(p_house,p_branch)),'recorded')='dispatch';
  return (
    with catalog as (
      select (p->>'id')::uuid as id,p->>'name' as name,p->>'sku' as sku,p->>'unit' as unit
      from jsonb_array_elements(operations_internal.hq_catalog(p_house)) p
    ), balances as (
      select d.product,sum(d.quantity) as available,
        count(distinct lower(trim(d.unit))) as units,min(lower(trim(d.unit))) as stock_unit
      from operations_internal.stock_deltas d where (d.house_id,d.branch_id)=(p_house,p_branch) group by d.product
      union all
      select o.product,0,1,lower(trim(o.unit)) from operations_internal.hq_opening_stock o
      where (o.house_id,o.branch_id)=(p_house,p_branch) and o.quantity=0 and not exists(
        select 1 from operations_internal.stock_deltas d where (d.house_id,d.branch_id,d.product)=(o.house_id,o.branch_id,o.product))
    ), zero_counts as (
      select distinct l.product,lower(trim(l.unit)) as stock_unit from operations_internal.physical_count_lines l
      join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
      where (c.house_id,c.branch_id)=(p_house,p_branch) and c.status='posted' and l.counted=0
    ), dispatch_usage as (
      select l.product_id as product,min((r.released_at at time zone 'Asia/Manila')::date) as first_day,
        count(distinct (r.released_at at time zone 'Asia/Manila')::date)::integer as active_days,
        sum(l.quantity) as total,max((r.released_at at time zone 'Asia/Manila')::date) as last_day
      from operations_internal.hq_release_lines l
      join operations_internal.hq_releases r on (r.house_id,r.id,r.branch_id)=(l.house_id,l.release_id,l.branch_id)
      join catalog p on p.id=l.product_id and lower(trim(p.unit))=lower(trim(l.unit))
      where is_hq and (l.house_id,l.branch_id)=(p_house,p_branch)
        and r.released_at>=((today-28)::timestamp at time zone 'Asia/Manila')
        and r.released_at<(today::timestamp at time zone 'Asia/Manila')
      group by l.product_id
    ), recorded_usage as (
      select u.product_id as product,count(*)::integer as days,(count(*) filter(where u.quantity>0))::integer as active_days,
        sum(u.quantity) as total,min(u.business_date) as first_day,max(u.business_date) as last_day
      from operations_internal.planning_daily_usage u join catalog p
        on p.id=u.product_id and lower(trim(p.unit))=lower(trim(u.unit))
      where not is_hq and (u.house_id,u.branch_id)=(p_house,p_branch) and u.business_date>=today-28 and u.business_date<today
      group by u.product_id
    ), commitments as (
      select s.id,s.product_id,s.kind,s.batch_id,s.expected_on,s.reference,s.unit,
        greatest(s.quantity-greatest(coalesce(a.ready,s.ready_at_confirmation)-s.ready_at_confirmation,0)-coalesce(m.quantity,0),0) as remaining
      from operations_internal.planning_confirmed_supply s
      left join operations_internal.processing_work w on (w.house_id,w.branch_id,w.id)=(s.house_id,s.branch_id,s.batch_id)
      left join lateral (
        select sum(l.quantity) as ready from operations_internal.processing_work_lines l
        where s.batch_id is not null and (l.house_id,l.work_id,l.product,l.unit)=(s.house_id,s.batch_id,s.product_id,s.unit) and l.kind='ready'
      ) a on true
      left join lateral (
        select sum(x.quantity) as quantity from operations_internal.planning_receipt_matches x
        where s.kind='delivery' and (x.house_id,x.supply_id)=(s.house_id,s.id)
      ) m on true
      where (s.house_id,s.branch_id)=(p_house,p_branch) and s.closed_at is null
        and (s.kind='delivery' or w.status='open')
    ), products as (
      select p.*,case when b.units=1 and b.stock_unit=lower(trim(p.unit)) then b.available
        when b.product is null and exists(select 1 from zero_counts z where z.product=p.id and z.stock_unit=lower(trim(p.unit))) then 0 end as available,
        case when b.product is not null and (b.units<>1 or b.stock_unit<>lower(trim(p.unit))) then true else false end as mixed,
        case when is_hq then coalesce(today-d.first_day,0) else coalesce(u.days,0) end as usage_days,
        case when is_hq then coalesce(d.active_days,0) else coalesce(u.active_days,0) end as active_days,
        coalesce((case when is_hq then d.last_day else u.last_day end)>=today-7,false) as usage_recent,
        case when is_hq and today-d.first_day>=7 and d.active_days>=3 and d.last_day>=today-7 then d.total/(today-d.first_day)
          when not is_hq and u.days>=7 and u.last_day>=today-7
            and (u.active_days>=3 or u.total=0) then u.total/u.days end as daily_use,
        coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'day',c.expected_on,'label',c.reference,
          'quantity',c.remaining,'unit',c.unit,'batch',c.batch_id,'matchesUnit',lower(trim(c.unit))=lower(trim(p.unit)))
          order by c.expected_on,c.id) from commitments c where c.product_id=p.id and c.remaining>0),'[]') as supply
      from catalog p left join balances b on b.product=p.id
      left join dispatch_usage d on d.product=p.id left join recorded_usage u on u.product=p.id
    )
    select jsonb_build_object(
      'today',today,'branch',jsonb_build_object('id',target_branch.id,'name',target_branch.name),
      'source',case when is_hq then 'dispatch' else 'recorded' end,
      'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'unit',p.unit,
        'available',p.available,'mixed',p.mixed,'usageDays',p.usage_days,'activeDays',p.active_days,
        'usageRecent',p.usage_recent,'dailyUse',p.daily_use,'supply',p.supply)
        order by lower(p.name),p.id) from products p),'[]'),
      'batches',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'output',t.output) order by w.name,w.id)
        from operations_internal.processing_work w left join operations_internal.processing_templates t on (t.house_id,t.id)=(w.house_id,w.template)
        where (w.house_id,w.branch_id)=(p_house,p_branch) and w.status='open'),'[]')
    )
  );
end;
$$;

notify pgrst,'reload schema';
