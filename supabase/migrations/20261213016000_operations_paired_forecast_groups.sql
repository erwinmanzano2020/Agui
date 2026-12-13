-- Device sees only the paired branch and only public-facing forecast fields.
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
    ), alerts as (
      select p.*,
        coalesce(p.available<=0,false) or p.mixed or exists(select 1 from jsonb_array_elements(p.supply) s
          where (s->>'day')::date<today or not (s->>'matchesUnit')::boolean)
        or coalesce(p.rate>0 and exists (
          select 1
          from (select distinct a.day-today as day from arrivals a where a.id=p.id and a.day<=today+p.horizon
            union select p.horizon) checkpoints
          where greatest(p.available,0) + coalesce((select sum(a.quantity) from arrivals a
            where a.id=p.id and a.day<today+checkpoints.day),0) < checkpoints.day*p.rate
        ) and p.available is not null,false) as attention
      from outlook p
    ), groups as (
      select g.id,g.stock_breakdown,g.stock_substitutes, count(*) filter(where p.attention) as alerts,
        count(*)=count(p.available) and count(distinct operations_internal.planning_unit(p.unit))=1
          and count(distinct jsonb_build_array(p.pack_size,p.pack_unit))=1 as compatible,
        min(p.unit) as unit,sum(p.available) as available,
        case when g.stock_substitutes and count(*)=count(p.rate) and sum(p.rate)>0
          then sum(p.available)/sum(p.rate) end as days
      from operations_internal.catalog_groups g join alerts p on p.group_id=g.id
      where g.house_id=station.house_id group by g.house_id,g.id
    )
    select jsonb_build_object('today',today,
      'products',coalesce((select jsonb_object_agg(p.id,jsonb_build_object('days',
        case when p.available is not null and p.rate>0 then greatest(p.available,0)/p.rate end,
        'attention',p.attention,'next',case when p.next_day is not null
          then jsonb_build_object('day',p.next_day,'kind',p.next_kind) end)) from alerts p),'{}'),
      'groups',coalesce((select jsonb_object_agg(g.id,jsonb_build_object(
        'breakdown',g.stock_breakdown,'alerts',g.alerts,'unit',g.unit,
        'available',case when g.compatible then g.available end,'days',case when g.compatible then g.days end))
        from groups g),'{}'))
  );
end;
$$;
create or replace function operations_internal.can_delete_product(p_house uuid,p_product uuid,p_item uuid)
returns boolean language sql stable set search_path='' as $$
  select not exists(select 1 from operations_internal.receipts where house_id=p_house and house_item_id=p_product)
    and not exists(select 1 from operations_internal.hq_release_lines where house_id=p_house and product_id=p_product)
    and not exists(select 1 from operations_internal.processing_lines where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.processing_work_lines where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.processing_templates where house_id=p_house and output=p_product)
    and not exists(select 1 from operations_internal.processing_materials where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.hq_opening_stock where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.physical_count_lines where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.processing_variant_links where (house_id,product)=(p_house,p_product))
    and not exists(select 1 from operations_internal.processing_schedule where (house_id,product)=(p_house,p_product))
    and not exists(select 1 from operations_internal.processing_work where house_id=p_house and status='open'
      and (p_product=any(allowed_materials) or p_product=any(allowed_outputs)))
    and not exists(select 1 from public.item_barcodes where item_id=p_item)
    and not exists(select 1 from public.house_items where item_id=p_item and (house_id,id)<>(p_house,p_product));
$$;

create or replace function operations_internal.guard_processing_archive()
returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select 1 from operations_internal.processing_held h
    join operations_internal.processing_work w on (w.house_id,w.id)=(h.house_id,h.work_id)
    where h.house_id=new.house_id and h.product=new.product_id and w.status='open')
  or exists(select 1 from operations_internal.processing_work w where w.house_id=new.house_id and w.status='open'
    and (new.product_id=any(w.allowed_materials) or new.product_id=any(w.allowed_outputs)))
  or exists(select 1 from operations_internal.processing_schedule s where (s.house_id,s.product)=(new.house_id,new.product_id)
    and s.cancelled_at is null and not exists(select 1 from operations_internal.processing_work w
      where (w.house_id,w.id)=(s.house_id,s.id) and w.status<>'open'))
  then
    raise invalid_parameter_value using message='This product is needed by a scheduled or open processing batch.';
  end if;
  return new;
end;
$$;

notify pgrst,'reload schema';
