-- Share a branch forecast between the signed-in manager and a validated paired ICC.
create function operations_internal.stock_planning_snapshot(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  target_branch public.branches;
  is_hq boolean;
begin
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

revoke all on function operations_internal.stock_planning_snapshot(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.operations_stock_planning(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return operations_internal.stock_planning_snapshot(p_house,p_branch);
end;
$$;

create function public.operations_paired_stock_forecast(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices := operations_internal.paired_station(p_slug,p_session,false);
  snapshot jsonb;
begin
  if station.id is null then return null; end if;
  snapshot := operations_internal.stock_planning_snapshot(station.house_id,station.branch_id);
  return jsonb_build_object('today',snapshot->'today','products',(
    select coalesce(jsonb_object_agg(p->>'id',jsonb_build_object(
      'days',case when p->>'available' is not null and (p->>'dailyUse')::numeric>0 then greatest((p->>'available')::numeric,0)/((p->>'dailyUse')::numeric) end,
      'attention',(p->>'available')::numeric<=0 or (p->>'available')::numeric < (p->>'dailyUse')::numeric * 2
        or coalesce((p->>'mixed')::boolean,false) or exists (
          select 1 from jsonb_array_elements(p->'supply') s where (s->>'day') < snapshot->>'today'
        ),
      'next',(select jsonb_build_object('day',s->>'day','kind',s->>'kind')
        from jsonb_array_elements(p->'supply') s where (s->>'matchesUnit')::boolean and s->>'day'>=snapshot->>'today'
        order by s->>'day' limit 1)
    )), '{}'::jsonb)
    from jsonb_array_elements(snapshot->'products') p where not exists(
      select 1 from operations_internal.processing_only_products x where (x.house_id,x.product)=(station.house_id,(p->>'id')::uuid))
  ));
end;
$$;
revoke all on function public.operations_paired_stock_forecast(text,text) from public,anon,authenticated,service_role;
grant execute on function public.operations_paired_stock_forecast(text,text) to anon,authenticated;
notify pgrst,'reload schema';
