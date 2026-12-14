-- Planning inputs are observations and confirmed commitments. They do not post inventory.
create table operations_internal.planning_daily_usage (
  house_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  business_date date not null,
  unit text not null,
  quantity numeric not null check (quantity between 0 and 100000000 and quantity=trunc(quantity,3)),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (house_id,branch_id,product_id,business_date),
  foreign key (house_id,branch_id) references public.branches(house_id,id),
  foreign key (house_id,product_id) references public.house_items(house_id,id)
);

create table operations_internal.planning_confirmed_supply (
  house_id uuid not null,
  branch_id uuid not null,
  id uuid not null,
  product_id uuid not null,
  kind text not null check (kind in ('delivery','batch')),
  batch_id uuid,
  expected_on date not null,
  unit text not null,
  quantity numeric not null check (quantity>0 and quantity<=100000000 and quantity=trunc(quantity,3)),
  ready_at_confirmation numeric not null default 0,
  reference text not null check (length(trim(reference)) between 1 and 100),
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default clock_timestamp(),
  closed_by uuid,
  closed_at timestamptz,
  check ((kind='batch')=(batch_id is not null)),
  check ((closed_by is null)=(closed_at is null)),
  primary key (house_id,id),
  foreign key (house_id,branch_id) references public.branches(house_id,id),
  foreign key (house_id,product_id) references public.house_items(house_id,id),
  foreign key (house_id,batch_id) references operations_internal.processing_work(house_id,id)
);
create index planning_supply_branch on operations_internal.planning_confirmed_supply(house_id,branch_id,expected_on,product_id)
  where closed_at is null;
create unique index planning_supply_open_batch on operations_internal.planning_confirmed_supply(house_id,batch_id,product_id)
  where batch_id is not null and closed_at is null;
create unique index planning_supply_open_delivery on operations_internal.planning_confirmed_supply(
  house_id,branch_id,product_id,expected_on,lower(reference)
) where kind='delivery' and closed_at is null;

alter table operations_internal.planning_daily_usage enable row level security;
alter table operations_internal.planning_confirmed_supply enable row level security;
revoke all on operations_internal.planning_daily_usage,operations_internal.planning_confirmed_supply
  from public,anon,authenticated,service_role;

create function public.operations_record_planning_usage(p_house uuid,p_branch uuid,p_product uuid,p_day date,p_quantity numeric)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  stock_unit text;
begin
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then raise insufficient_privilege; end if;
  if p_day is null or p_day<today-28 or p_day>=today or p_quantity is null
    or p_quantity not between 0 and 100000000 or p_quantity<>trunc(p_quantity,3) then
    raise invalid_parameter_value using message='Choose a completed date within the last 28 days and a valid quantity.';
  end if;
  select p->>'unit' into stock_unit from jsonb_array_elements(operations_internal.hq_catalog(p_house)) p
    where p->>'id'=p_product::text;
  if not found then raise insufficient_privilege; end if;
  if p_quantity<>trunc(p_quantity) and exists(select 1 from operations_internal.physical_count_units(p_house,p_product,stock_unit) where code='base' and whole) then
    raise invalid_parameter_value using message='Enter a whole quantity for this item.';
  end if;
  insert into operations_internal.planning_daily_usage(house_id,branch_id,product_id,business_date,unit,quantity,recorded_by)
  values(p_house,p_branch,p_product,p_day,stock_unit,p_quantity,actor)
  on conflict (house_id,branch_id,product_id,business_date)
  do update set quantity=excluded.quantity,unit=excluded.unit,recorded_by=actor,recorded_at=clock_timestamp();
  return true;
end;
$$;

create function public.operations_confirm_planning_supply(
  p_house uuid,p_branch uuid,p_product uuid,p_request uuid,p_kind text,p_day date,p_quantity numeric,p_reference text,p_batch uuid
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  stock_unit text;
  batch operations_internal.processing_work;
  existing operations_internal.planning_confirmed_supply;
  ready_before numeric:=0;
begin
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then raise insufficient_privilege; end if;
  p_reference:=trim(p_reference);
  select s.* into existing from operations_internal.planning_confirmed_supply s where (s.house_id,s.id)=(p_house,p_request);
  if found then
    if (existing.branch_id,existing.product_id,existing.kind,existing.batch_id,existing.expected_on,existing.quantity,existing.confirmed_by)
      is not distinct from (p_branch,p_product,p_kind,p_batch,p_day,p_quantity,actor)
      and (p_kind='batch' or existing.reference=p_reference) then return true; end if;
    raise unique_violation using message='This confirmation was already used. Refresh the planning view.';
  end if;
  if p_request is null or p_day is null or p_day<today or p_day>today+366 or p_quantity is null
    or p_quantity not between 0.001 and 100000000 or p_quantity<>trunc(p_quantity,3)
    or p_kind is null or p_kind not in ('delivery','batch') or (p_kind='batch')<>(p_batch is not null) then
    raise invalid_parameter_value using message='Check the type, confirmed date, and quantity.';
  end if;
  select p->>'unit' into stock_unit from jsonb_array_elements(operations_internal.hq_catalog(p_house)) p
    where p->>'id'=p_product::text;
  if not found then raise insufficient_privilege; end if;
  if p_quantity<>trunc(p_quantity) and exists(select 1 from operations_internal.physical_count_units(p_house,p_product,stock_unit) where code='base' and whole) then
    raise invalid_parameter_value using message='Enter a whole quantity for this item.';
  end if;
  if p_kind='batch' then
    select w.* into batch from operations_internal.processing_work w
    where (w.house_id,w.branch_id,w.id)=(p_house,p_branch,p_batch) and w.status='open' for share;
    if not found then raise check_violation using message='Choose an open batch from this branch.'; end if;
    if batch.template is not null and not exists(select 1 from operations_internal.processing_templates t
      where (t.house_id,t.id,t.output)=(p_house,batch.template,p_product)) then
      raise check_violation using message='Choose the output product used by this batch template.';
    end if;
    p_reference:=batch.name;
    select coalesce(sum(quantity),0) into ready_before from operations_internal.processing_work_lines l
    where (l.house_id,l.work_id,l.product,l.unit)=(p_house,p_batch,p_product,stock_unit) and l.kind='ready';
  end if;
  if p_reference is null or length(p_reference) not between 1 and 100 then
    raise invalid_parameter_value using message='Enter a short supplier or delivery reference.';
  end if;
  insert into operations_internal.planning_confirmed_supply(house_id,branch_id,id,product_id,kind,batch_id,expected_on,unit,quantity,
    ready_at_confirmation,reference,confirmed_by)
  values(p_house,p_branch,p_request,p_product,p_kind,p_batch,p_day,stock_unit,p_quantity,ready_before,p_reference,actor)
  on conflict (house_id,id) do nothing;
  if found then return true; end if;
  select s.* into strict existing from operations_internal.planning_confirmed_supply s where (s.house_id,s.id)=(p_house,p_request);
  if (existing.branch_id,existing.product_id,existing.kind,existing.batch_id,existing.expected_on,existing.unit,existing.quantity,
      existing.reference,existing.confirmed_by)
    is not distinct from (p_branch,p_product,p_kind,p_batch,p_day,stock_unit,p_quantity,p_reference,actor) then return true; end if;
  raise unique_violation using message='This confirmation was already used. Refresh the planning view.';
end;
$$;

create function public.operations_close_planning_supply(p_house uuid,p_branch uuid,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=operations_internal.require_hq_manager(p_house);
begin
  update operations_internal.planning_confirmed_supply s
    set closed_by=coalesce(s.closed_by,actor),closed_at=coalesce(s.closed_at,clock_timestamp())
    where (s.house_id,s.branch_id,s.id)=(p_house,p_branch,p_request);
  return found;
end;
$$;

create function public.operations_stock_planning(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  target_branch public.branches;
  is_hq boolean;
begin
  perform operations_internal.require_hq_manager(p_house);
  select b.* into target_branch from public.branches b where (b.house_id,b.id)=(p_house,p_branch);
  if not found then return null; end if;
  is_hq:=lower(trim(target_branch.name))='hq';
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
      select s.id,s.product_id,s.kind,s.expected_on,s.reference,s.unit,
        greatest(s.quantity-greatest(coalesce(a.ready,s.ready_at_confirmation)-s.ready_at_confirmation,0),0) as remaining
      from operations_internal.planning_confirmed_supply s
      left join operations_internal.processing_work w on (w.house_id,w.branch_id,w.id)=(s.house_id,s.branch_id,s.batch_id)
      left join lateral (
        select sum(l.quantity) as ready from operations_internal.processing_work_lines l
        where s.batch_id is not null and (l.house_id,l.work_id,l.product,l.unit)=(s.house_id,s.batch_id,s.product_id,s.unit) and l.kind='ready'
      ) a on true
      where (s.house_id,s.branch_id)=(p_house,p_branch) and s.closed_at is null
        and (s.kind='delivery' or w.status='open')
    ), products as (
      select p.*,case when b.units=1 and b.stock_unit=lower(trim(p.unit)) then b.available
        when b.product is null and exists(select 1 from zero_counts z where z.product=p.id and z.stock_unit=lower(trim(p.unit))) then 0 end as available,
        case when b.product is not null and (b.units<>1 or b.stock_unit<>lower(trim(p.unit))) then true else false end as mixed,
        case when is_hq then coalesce(today-d.first_day,0) else coalesce(u.days,0) end as usage_days,
        case when is_hq and today-d.first_day>=7 and d.active_days>=3 and d.last_day>=today-7 then d.total/(today-d.first_day)
          when not is_hq and u.days>=7 and u.last_day>=today-7
            and (u.active_days>=3 or u.total=0) then u.total/u.days end as daily_use,
        coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'day',c.expected_on,'label',c.reference,
          'quantity',c.remaining,'unit',c.unit,'matchesUnit',lower(trim(c.unit))=lower(trim(p.unit)))
          order by c.expected_on,c.id) from commitments c where c.product_id=p.id and c.remaining>0),'[]') as supply
      from catalog p left join balances b on b.product=p.id
      left join dispatch_usage d on d.product=p.id left join recorded_usage u on u.product=p.id
    )
    select jsonb_build_object(
      'today',today,'branch',jsonb_build_object('id',target_branch.id,'name',target_branch.name),
      'source',case when is_hq then 'dispatch' else 'recorded' end,
      'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'unit',p.unit,
        'available',p.available,'mixed',p.mixed,'usageDays',p.usage_days,'dailyUse',p.daily_use,'supply',p.supply)
        order by lower(p.name),p.id) from products p),'[]'),
      'batches',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'output',t.output) order by w.name,w.id)
        from operations_internal.processing_work w left join operations_internal.processing_templates t on (t.house_id,t.id)=(w.house_id,w.template)
        where (w.house_id,w.branch_id)=(p_house,p_branch) and w.status='open'),'[]')
    )
  );
end;
$$;

revoke all on function public.operations_stock_planning(uuid,uuid),public.operations_record_planning_usage(uuid,uuid,uuid,date,numeric),
  public.operations_confirm_planning_supply(uuid,uuid,uuid,uuid,text,date,numeric,text,uuid),
  public.operations_close_planning_supply(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operations_stock_planning(uuid,uuid),public.operations_record_planning_usage(uuid,uuid,uuid,date,numeric),
  public.operations_confirm_planning_supply(uuid,uuid,uuid,uuid,text,date,numeric,text,uuid),
  public.operations_close_planning_supply(uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
