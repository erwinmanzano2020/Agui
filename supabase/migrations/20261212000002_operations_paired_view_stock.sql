-- Read-only item detail for the paired ICC branch. The list uses the existing paired catalog and ledger balances.
create function public.operations_paired_stock_item(p_slug text,p_session text,p_product uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
begin
  if station.id is null or not exists (
    select 1 from public.house_items i join public.items product on product.id=i.item_id
    where (i.house_id,i.id)=(station.house_id,p_product) and (not product.operations_only or product.house_id=i.house_id)
      and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(i.house_id,i.id))
      and not exists(select 1 from operations_internal.processing_only_products x where (x.house_id,x.product)=(i.house_id,i.id))
  ) then return null; end if;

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
    'latest',(
      select jsonb_build_object('at',m.at,'label',m.label,'quantity',m.quantity,'unit',m.unit,'destination',m.destination)
      from (
        select r.received_at as at,r.request_id as id,'Received'::text as label,r.quantity,r.unit,null::text as destination
        from operations_internal.receipts r
        where (r.house_id,r.branch_id,r.house_item_id)=(station.house_id,station.branch_id,p_product)
        union all
        select r.released_at,r.id,'Sent',s.quantity,s.unit,r.destination_name
        from operations_internal.hq_release_lines s
        join operations_internal.hq_releases r on (r.house_id,r.id,r.branch_id)=(s.house_id,s.release_id,s.branch_id)
        where (s.house_id,s.branch_id,s.product_id)=(station.house_id,station.branch_id,p_product)
        union all
        select r.received_at,r.id,'Returned',l.restocked+l.held,s.unit,r0.destination_name
        from operations_internal.hq_return_lines l
        join operations_internal.hq_returns r on (r.house_id,r.id)=(l.house_id,l.return_id)
        join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(l.house_id,l.release_id,l.product_id)
        join operations_internal.hq_releases r0 on (r0.house_id,r0.id)=(r.house_id,r.release_id)
        where (r.house_id,r.branch_id,l.product_id)=(station.house_id,station.branch_id,p_product)
        union all
        select d.decided_at,d.id,'Return checked',d.restocked+d.written_off,s.unit,null
        from operations_internal.hq_return_decisions d
        join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(d.house_id,d.release_id,d.product_id)
        where (d.house_id,d.branch_id,d.product_id)=(station.house_id,station.branch_id,p_product)
        union all
        select b.posted_at,b.id,case when l.quantity<0 then 'Used in processing' else 'Produced' end,abs(l.quantity),l.unit,null
        from operations_internal.processing_lines l
        join operations_internal.processing_batches b on (b.house_id,b.id)=(l.house_id,l.batch)
        where (b.house_id,b.branch_id,l.product)=(station.house_id,station.branch_id,p_product)
        union all
        select e.recorded_at,e.request_id,
          case l.kind when 'hold' then 'Set aside for processing' when 'ready' then 'Output ready' else 'Returned from processing' end,
          l.quantity,l.unit,null
        from operations_internal.processing_work_lines l
        join operations_internal.processing_work w on (w.house_id,w.id)=(l.house_id,l.work_id)
        join operations_internal.processing_work_events e on (e.house_id,e.work_id,e.request_id)=(l.house_id,l.work_id,l.request_id)
        where (w.house_id,w.branch_id,l.product)=(station.house_id,station.branch_id,p_product)
        union all
        select c.reviewed_at,c.id,'Stock count adjustment',l.counted-l.expected,l.unit,null
        from operations_internal.physical_count_lines l
        join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
        where (c.house_id,c.branch_id,l.product)=(station.house_id,station.branch_id,p_product)
          and c.status='posted' and l.counted<>l.expected
      ) m where m.at is not null order by m.at desc,m.id,m.label limit 1
    )
  );
end;
$$;

revoke all on function public.operations_paired_stock_item(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operations_paired_stock_item(text,text,uuid) to anon,authenticated;
notify pgrst,'reload schema';
