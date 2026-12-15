-- Include the existing paired-branch usage rate for form-level coverage.
create or replace function public.operations_paired_stock_forecast(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices := operations_internal.paired_station(p_slug,p_session,false);
  snapshot jsonb;
  today date;
begin
  if station.id is null then return null; end if;
  snapshot := operations_internal.stock_planning_snapshot(station.house_id,station.branch_id);
  today := (snapshot->>'today')::date;
  return (
    with products as (
      select (p->>'id')::uuid as id,(p->>'available')::numeric as available,(p->>'dailyUse')::numeric as rate,
        (p->>'mixed')::boolean as mixed,p->>'unit' as unit,p->'supply' as supply,
        coalesce((p->>'usageRecent')::boolean,false) as usage_recent,
        coalesce((p->>'activeDays')::integer,0) as active_days,
        v.group_id,v.pack_size,v.pack_unit
      from jsonb_array_elements(snapshot->'products') p
      left join operations_internal.catalog_variants v on (v.house_id,v.product_id)=(station.house_id,(p->>'id')::uuid)
      where not exists(select 1 from operations_internal.processing_only_products x
        where (x.house_id,x.product)=(station.house_id,(p->>'id')::uuid))
    ), arrivals as (
      select p.id,s->>'kind' as kind,(s->>'day')::date as day,(s->>'quantity')::numeric as quantity
      from products p cross join lateral jsonb_array_elements(p.supply) s
      where (s->>'matchesUnit')::boolean and (s->>'day')::date>=today
    ), outlook as (
      select p.*,n.day as next_day,n.kind as next_kind,greatest(7,n.day-today) as horizon
      from products p left join lateral (select a.kind,a.day from arrivals a
        where a.id=p.id order by a.day,a.kind limit 1) n on true
    ), gaps as (
      select p.*,
        case when p.available is not null and p.rate>0 then (
          select floor((greatest(p.available,0)+prior.quantity)/p.rate)::integer
          from (select distinct a.day-today as day from arrivals a where a.id=p.id and a.day<=today+p.horizon
            union select p.horizon) checkpoints
          cross join lateral (select coalesce(sum(a.quantity),0) as quantity from arrivals a
            where a.id=p.id and a.day<today+checkpoints.day) prior
          where greatest(p.available,0)+prior.quantity < checkpoints.day*p.rate
          order by checkpoints.day limit 1
        ) end as shortage_days
      from outlook p
    ), alerts as (
      select p.*,
        coalesce(p.available<=0,false) or p.mixed or exists(select 1 from jsonb_array_elements(p.supply) s
          where (s->>'day')::date<today or not (s->>'matchesUnit')::boolean)
        or p.shortage_days is not null as attention
      from gaps p
    ), groups as (
      select g.id,g.stock_breakdown,g.stock_substitutes, count(*) filter(where p.attention) as alerts,
        count(*)=count(p.available) and count(distinct operations_internal.planning_unit(p.unit))=1
          and count(distinct jsonb_build_array(p.pack_size,p.pack_unit))=1 as compatible,
        case when count(*)=count(p.available) and bool_and(p.available<=0) then 'out'
          when bool_or(p.mixed) or count(distinct operations_internal.planning_unit(p.unit))>1
            or count(distinct jsonb_build_array(p.pack_size,p.pack_unit))>1 then 'variants'
          when count(*)<>count(p.available) then 'unknown'
          else 'known' end as total_state,
        min(p.unit) as unit,sum(p.available) as available,
        case when g.stock_substitutes and count(*)=count(p.rate) and sum(p.rate)>0
          then sum(p.available)/sum(p.rate) end as days
      from operations_internal.catalog_groups g join alerts p on p.group_id=g.id
      where g.house_id=station.house_id group by g.house_id,g.id
    )
    select jsonb_build_object('today',today,
      'products',coalesce((select jsonb_object_agg(p.id,jsonb_build_object('days',
        case when p.available is not null and p.rate>0 then greatest(p.available,0)/p.rate end,
        'dailyUse',p.rate,
        'coverageReason',case when p.available<=0 then 'out'
          when p.mixed or p.available is null then 'stock'
          when p.rate>0 then null
          when p.rate=0 then 'no_usage'
          when p.active_days>=3 and not p.usage_recent then 'stale'
          else 'history' end,
        'attention',p.attention,'available',p.available,'mixed',p.mixed,'shortOn',today+p.shortage_days,'next',case when p.next_day is not null
          then jsonb_build_object('day',p.next_day,'kind',p.next_kind) end)) from alerts p),'{}'),
      'groups',coalesce((select jsonb_object_agg(g.id,jsonb_build_object(
        'breakdown',g.stock_breakdown,'substitutes',g.stock_substitutes,'totalState',g.total_state,'alerts',g.alerts,'unit',g.unit,
        'available',case when g.compatible then g.available end,'days',case when g.compatible then g.days end))
        from groups g),'{}'))
  );
end;
$$;
notify pgrst,'reload schema';
