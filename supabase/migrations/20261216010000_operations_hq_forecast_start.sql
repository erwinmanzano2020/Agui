-- Only dispatch-based forecasts can opt into an official recording start.
alter table operations_internal.planning_branch_sources
  add column dispatch_history_start date;

-- Seed the approved cutoff for VVS HQ in production and the local fixture.
update operations_internal.planning_branch_sources s
set dispatch_history_start=date '2026-12-13'
from public.houses h,public.branches b
where h.slug in ('vangie-variety-store', 'vvs-local') and b.name='HQ' and s.source='dispatch'
  and (s.house_id,s.branch_id)=(h.id,b.id) and b.house_id=h.id;

create or replace function operations_internal.stock_planning_snapshot(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  target_branch public.branches;
  is_hq boolean;
  dispatch_start date;
  completed_dispatch_days integer;
begin
  select b.* into target_branch from public.branches b where (b.house_id,b.id)=(p_house,p_branch);
  if not found then return null; end if;
  select s.source='dispatch',s.dispatch_history_start into is_hq,dispatch_start
  from operations_internal.planning_branch_sources s
  where (s.house_id,s.branch_id)=(p_house,p_branch);
  is_hq:=coalesce(is_hq,false);
  completed_dispatch_days:=greatest(0,today-greatest(today-28,dispatch_start));
  return (
    with catalog as (
      select (p->>'id')::uuid as id,p->>'name' as name,p->>'sku' as sku,p->>'unit' as unit
      from jsonb_array_elements(operations_internal.hq_catalog(p_house)) p
    ), balances as (
      select d.product,sum(d.quantity) as available,
        count(distinct operations_internal.planning_unit(d.unit)) as units,min(operations_internal.planning_unit(d.unit)) as stock_unit
      from operations_internal.stock_deltas d where (d.house_id,d.branch_id)=(p_house,p_branch) group by d.product
      union all
      select o.product,0,1,operations_internal.planning_unit(o.unit) from operations_internal.hq_opening_stock o
      where (o.house_id,o.branch_id)=(p_house,p_branch) and o.quantity=0 and not exists(
        select 1 from operations_internal.stock_deltas d where (d.house_id,d.branch_id,d.product)=(o.house_id,o.branch_id,o.product))
    ), zero_counts as (
      select distinct l.product,operations_internal.planning_unit(coalesce(a.new_unit,l.unit)) as stock_unit
      from operations_internal.physical_count_lines l
      join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
      left join operations_internal.catalog_stock_unit_corrections a
        on (a.house_id,a.product_id,a.old_unit)=(l.house_id,l.product,l.unit)
        and a.corrected_at>=c.reviewed_at and l.expected=0
      where (c.house_id,c.branch_id)=(p_house,p_branch) and c.status='posted' and l.counted=0
    ), dispatch_usage as (
      select l.product_id as product,min((r.released_at at time zone 'Asia/Manila')::date) as first_day,
        count(distinct (r.released_at at time zone 'Asia/Manila')::date)::integer as active_days,
        sum(l.quantity) as total,max((r.released_at at time zone 'Asia/Manila')::date) as last_day
      from operations_internal.hq_release_lines l
      join operations_internal.hq_releases r on (r.house_id,r.id,r.branch_id)=(l.house_id,l.release_id,l.branch_id)
      join catalog p on p.id=l.product_id and operations_internal.planning_unit(p.unit)=operations_internal.planning_unit(l.unit)
      where is_hq and (l.house_id,l.branch_id)=(p_house,p_branch)
        and r.released_at>=(greatest(today-28,dispatch_start)::timestamp at time zone 'Asia/Manila')
        and r.released_at<(today::timestamp at time zone 'Asia/Manila')
      group by l.product_id
    ), recorded_usage as (
      select u.product_id as product,count(*)::integer as days,(count(*) filter(where u.quantity>0))::integer as active_days,
        sum(u.quantity) as total,min(u.business_date) as first_day,max(u.business_date) as last_day
      from operations_internal.planning_daily_usage u join catalog p
        on p.id=u.product_id and operations_internal.planning_unit(p.unit)=operations_internal.planning_unit(u.unit)
      where not is_hq and (u.house_id,u.branch_id)=(p_house,p_branch) and u.business_date>=today-28 and u.business_date<today
      group by u.product_id
    ), history as materialized (
      select l.product_id as product,(r.released_at at time zone 'Asia/Manila')::date as business_day,sum(l.quantity) as quantity
      from operations_internal.hq_release_lines l
      join operations_internal.hq_releases r on (r.house_id,r.id,r.branch_id)=(l.house_id,l.release_id,l.branch_id)
      join catalog p on p.id=l.product_id and operations_internal.planning_unit(p.unit)=operations_internal.planning_unit(l.unit)
      where is_hq and (l.house_id,l.branch_id)=(p_house,p_branch)
        and r.released_at>=(greatest(today-1120,dispatch_start)::timestamp at time zone 'Asia/Manila')
        and r.released_at<(today::timestamp at time zone 'Asia/Manila')
      group by l.product_id,(r.released_at at time zone 'Asia/Manila')::date
      union all
      select u.product_id,u.business_date,u.quantity
      from operations_internal.planning_daily_usage u join catalog p
        on p.id=u.product_id and operations_internal.planning_unit(p.unit)=operations_internal.planning_unit(u.unit)
      where not is_hq and (u.house_id,u.branch_id)=(p_house,p_branch)
        and u.business_date>=today-1120 and u.business_date<today
    ), periods(lag,label) as (values (7,'weekly'),(28,'four-week'),(364,'yearly')),
    baseline as (
      select h.*,
        avg(quantity) over recent as rate,count(*) over recent as observations
      from history h where h.business_day>=today-70
      window recent as (
        partition by product order by business_day-date '2000-01-01' range between 28 preceding and 1 preceding)
    ), comparison as (
      select a.product,a.business_day,a.quantity,a.rate,k.lag,avg(h.quantity) as estimate
      from baseline a cross join periods k cross join generate_series(1,3) rep
      cross join history h
      where h.product=a.product and h.business_day=a.business_day-k.lag*rep
        and a.business_day between today-42 and today-1 and a.observations>=7
      group by a.product,a.business_day,a.quantity,a.rate,k.lag
    ), evaluated as (
      select product,lag,avg(abs(quantity-estimate)) as model_error,avg(abs(quantity-rate)) as recent_error
      from comparison group by product,lag having count(*)>=7
    ), forecast_windows as (
      select f.product,f.lag,k.label,f.model_error,
        (select avg(day_rate) from (
          select avg(h.quantity) as day_rate from generate_series(0,6) d cross join generate_series(1,3) rep
          join history h on h.product=f.product and h.business_day=today+d-f.lag*rep
          group by d
        ) days having count(*)=7) as rate
      from evaluated f join periods k using(lag) where f.model_error<f.recent_error*0.95
    ), best_history as (
      select distinct on(product) product,label,rate from forecast_windows where rate is not null order by product,model_error,lag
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
        and (s.kind='delivery' or (w.status='open' and not exists(select 1 from operations_internal.processing_schedule q
          where (q.house_id,q.id,q.product)=(s.house_id,s.batch_id,s.product_id))))
      union all
      select q.id,q.product,'batch',w.id,q.ready_on,t.name,q.unit,
        greatest(q.quantity-coalesce(a.ready,0),0)
      from operations_internal.processing_schedule q
      join operations_internal.processing_templates t on (t.house_id,t.id)=(q.house_id,q.template)
      left join operations_internal.processing_work w on (w.house_id,w.id,w.branch_id,w.template)=(q.house_id,q.id,q.branch_id,q.template)
      left join lateral (
        select sum(l.quantity) as ready from operations_internal.processing_work_lines l
        where (l.house_id,l.work_id,l.product,l.unit)=(q.house_id,q.id,q.product,q.unit) and l.kind='ready'
      ) a on true
      where (q.house_id,q.branch_id)=(p_house,p_branch) and q.cancelled_at is null
        and (w.id is null or w.status='open')
    ), products as (
      select p.*,case when b.units=1 and b.stock_unit=operations_internal.planning_unit(p.unit) then b.available
        when b.product is null and exists(select 1 from zero_counts z where z.product=p.id and z.stock_unit=operations_internal.planning_unit(p.unit)) then 0 end as available,
        case when b.product is not null and (b.units<>1 or b.stock_unit<>operations_internal.planning_unit(p.unit)) then true else false end as mixed,
        case when is_hq and dispatch_start is not null then completed_dispatch_days
          when is_hq then coalesce(today-d.first_day,0) else coalesce(u.days,0) end as usage_days,
        case when is_hq then coalesce(d.active_days,0) else coalesce(u.active_days,0) end as active_days,
        coalesce((case when is_hq then d.last_day else u.last_day end)>=today-7,false) as usage_recent,
        case when is_hq
          and (case when dispatch_start is not null then completed_dispatch_days else today-d.first_day end)>=7
          and d.active_days>=3 and d.last_day>=today-7
          then coalesce(h.rate,d.total/(case when dispatch_start is not null then completed_dispatch_days else today-d.first_day end))
          when not is_hq and u.days>=7 and u.last_day>=today-7
            and (u.active_days>=3 or u.total=0) then coalesce(h.rate,u.total/u.days) end as daily_use,
        h.label as history_model,
        coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'day',c.expected_on,'label',c.reference,
          'quantity',c.remaining,'unit',c.unit,'batch',c.batch_id,'scheduled',exists(select 1 from operations_internal.processing_schedule q where (q.house_id,q.id)=(p_house,c.id)),'matchesUnit',operations_internal.planning_unit(c.unit)=operations_internal.planning_unit(p.unit))
          order by c.expected_on,c.id) from commitments c where c.product_id=p.id and c.remaining>0),'[]') as supply
      from catalog p left join balances b on b.product=p.id
      left join dispatch_usage d on d.product=p.id left join recorded_usage u on u.product=p.id left join best_history h on h.product=p.id
    )
    select jsonb_build_object(
      'today',today,'branch',jsonb_build_object('id',target_branch.id,'name',target_branch.name),
      'source',case when is_hq then 'dispatch' else 'recorded' end,
      'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'unit',p.unit,
        'available',p.available,'mixed',p.mixed,'usageDays',p.usage_days,'activeDays',p.active_days,
        'usageRecent',p.usage_recent,'dailyUse',p.daily_use,'historyModel',case when p.daily_use is not null then coalesce(p.history_model,'recent') end,'supply',p.supply)
        order by lower(p.name),p.id) from products p),'[]'),
      'batches',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'output',expected.product) order by w.name,w.id,expected.product)
        from operations_internal.processing_work w left join lateral unnest(w.allowed_outputs) expected(product) on true
        where (w.house_id,w.branch_id)=(p_house,p_branch) and w.status='open'),'[]')
    )
  );
end;
$$;

notify pgrst,'reload schema';
