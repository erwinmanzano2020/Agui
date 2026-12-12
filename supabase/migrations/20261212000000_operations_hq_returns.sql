create table operations_internal.hq_returns (
  house_id uuid not null,
  id uuid not null,
  release_id uuid not null,
  branch_id uuid not null,
  received_by uuid not null,
  received_at timestamptz not null default clock_timestamp(),
  reason text not null check (length(trim(reason)) between 1 and 240),
  request_lines jsonb not null,
  primary key(house_id,id),
  unique(house_id,id,release_id),
  foreign key(house_id,release_id,branch_id) references operations_internal.hq_releases(house_id,id,branch_id)
);
create index hq_returns_release on operations_internal.hq_returns(house_id,release_id);
create index hq_returns_recent on operations_internal.hq_returns(house_id,received_at desc,id);

create table operations_internal.hq_return_lines (
  house_id uuid not null,
  return_id uuid not null,
  release_id uuid not null,
  product_id uuid not null,
  restocked numeric not null check (restocked >= 0 and restocked = trunc(restocked,3)),
  held numeric not null check (held >= 0 and held = trunc(held,3)),
  check (restocked + held > 0),
  primary key(house_id,return_id,product_id),
  foreign key(house_id,return_id,release_id) references operations_internal.hq_returns(house_id,id,release_id),
  foreign key(house_id,release_id,product_id) references operations_internal.hq_release_lines(house_id,release_id,product_id)
);
create index hq_return_lines_release on operations_internal.hq_return_lines(house_id,release_id,product_id);

alter table operations_internal.hq_returns enable row level security;
alter table operations_internal.hq_return_lines enable row level security;
revoke all on operations_internal.hq_returns,operations_internal.hq_return_lines from public,anon,authenticated,service_role;

create or replace view operations_internal.stock_deltas as
  select house_id,branch_id,house_item_id as product,unit,quantity from operations_internal.receipts
  union all
  select house_id,branch_id,product_id,unit,-quantity from operations_internal.hq_release_lines
  union all
  select l.house_id,b.branch_id,l.product,l.unit,l.quantity from operations_internal.processing_lines l
  join operations_internal.processing_batches b on (b.house_id,b.id)=(l.house_id,l.batch)
  union all
  select l.house_id,w.branch_id,l.product,l.unit,case when l.kind='hold' then -l.quantity else l.quantity end
  from operations_internal.processing_work_lines l
  join operations_internal.processing_work w on (w.house_id,w.id)=(l.house_id,l.work_id)
  union all
  select house_id,branch_id,product,unit,quantity from operations_internal.hq_opening_stock where quantity > 0
  union all
  select l.house_id,c.branch_id,l.product,l.unit,l.counted - l.expected
  from operations_internal.physical_count_lines l
  join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
  where c.status='posted' and l.counted<>l.expected
  union all
  select l.house_id,r.branch_id,l.product_id,s.unit,l.restocked
  from operations_internal.hq_return_lines l
  join operations_internal.hq_returns r on (r.house_id,r.id)=(l.house_id,l.return_id)
  join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(l.house_id,l.release_id,l.product_id)
  where l.restocked > 0;

create function public.operations_hq_return_details(p_house uuid,p_release uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select jsonb_build_object('destination',r.destination_name,'branch',b.name,'lines',(
      select coalesce(jsonb_agg(jsonb_build_object('product',s.product_id,'name',s.product_name,'unit',s.unit,
        'sent',s.quantity,'remaining',s.quantity-coalesce(used.quantity,0),'display',s.entered_display,
        'whole',config.whole) order by s.line_order),'[]'::jsonb)
      from operations_internal.hq_release_lines s
      left join lateral (
        select sum(l.restocked+l.held) as quantity from operations_internal.hq_return_lines l
        where (l.house_id,l.release_id,l.product_id)=(s.house_id,s.release_id,s.product_id)
      ) used on true
      cross join lateral operations_internal.physical_count_units(s.house_id,s.product_id,s.unit) config
      where (s.house_id,s.release_id)=(r.house_id,r.id) and config.code='base'
    )) from operations_internal.hq_releases r
    join public.branches b on (b.house_id,b.id)=(r.house_id,r.branch_id)
    where (r.house_id,r.id)=(p_house,p_release)
  );
end;
$$;

create function public.operations_record_hq_return(p_house uuid,p_release uuid,p_request uuid,p_reason text,p_lines jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  source operations_internal.hq_releases;
  prior operations_internal.hq_returns;
  line record;
  stock_line operations_internal.hq_release_lines;
  already_returned numeric;
begin
  p_reason:=trim(p_reason);
  if p_request is null or p_reason is null or length(p_reason) not between 1 and 240
    or jsonb_typeof(p_lines) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_lines) not between 1 and 50 then raise invalid_parameter_value; end if;

  -- Serialize all partial returns against this release before checking the remainder.
  select * into source from operations_internal.hq_releases where (house_id,id)=(p_house,p_release) for update;
  if not found then raise insufficient_privilege using message='Original release unavailable'; end if;
  insert into operations_internal.hq_returns(house_id,id,release_id,branch_id,received_by,reason,request_lines)
  values(p_house,p_request,p_release,source.branch_id,actor,p_reason,p_lines) on conflict do nothing;
  if not found then
    select * into prior from operations_internal.hq_returns where (house_id,id)=(p_house,p_request);
    if (prior.release_id,prior.received_by,prior.reason,prior.request_lines) is not distinct from (p_release,actor,p_reason,p_lines)
      then return p_request; end if;
    raise unique_violation using message='Return reference already used';
  end if;

  perform 1 from public.house_items hi where hi.house_id=p_house and hi.id in (
    select l.product from jsonb_to_recordset(p_lines) l(product uuid)
  ) order by hi.id for update of hi;
  for line in select * from jsonb_to_recordset(p_lines) l(product uuid,restocked numeric,held numeric) loop
    select * into stock_line from operations_internal.hq_release_lines
    where (house_id,release_id,product_id)=(p_house,p_release,line.product);
    if not found or line.restocked is null or line.held is null or line.restocked < 0 or line.held < 0
      or line.restocked <> trunc(line.restocked,3) or line.held <> trunc(line.held,3)
      or line.restocked + line.held <= 0 then
      raise invalid_parameter_value using message='Check the product and quantities';
    end if;
    select coalesce(sum(restocked+held),0) into already_returned from operations_internal.hq_return_lines
    where (house_id,release_id,product_id)=(p_house,p_release,line.product);
    if already_returned+line.restocked+line.held > stock_line.quantity then
      raise check_violation using message='Return quantity exceeds what remains on the original release';
    end if;
    if (line.restocked<>trunc(line.restocked) or line.held<>trunc(line.held)) and
      exists(select 1 from operations_internal.physical_count_units(p_house,line.product,stock_line.unit) where code='base' and whole)
    then raise invalid_parameter_value using message='Use whole numbers for products counted in whole units'; end if;
    if line.restocked>0 and exists(select 1 from operations_internal.stock_deltas s
      where (s.house_id,s.branch_id,s.product)=(p_house,source.branch_id,line.product) and s.unit<>stock_line.unit)
    then raise check_violation using message='The stock unit changed. Check this item before restocking it.'; end if;
    insert into operations_internal.hq_return_lines(house_id,return_id,release_id,product_id,restocked,held)
    values(p_house,p_request,p_release,line.product,line.restocked,line.held);
  end loop;
  return p_request;
end;
$$;

create function public.operations_hq_return_history(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'release',r.release_id,'at',r.received_at,
      'branch',b.name,'destination',s.destination_name,'reason',r.reason,
      'receiver',coalesce(nullif(trim(e.display_name),''),'Inventory manager'),'items',(
        select jsonb_agg(jsonb_build_object('name',sl.product_name,'unit',sl.unit,'restocked',l.restocked,'held',l.held) order by sl.line_order)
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

revoke all on function public.operations_hq_return_details(uuid,uuid),
  public.operations_record_hq_return(uuid,uuid,uuid,text,jsonb),public.operations_hq_return_history(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_hq_return_details(uuid,uuid),
  public.operations_record_hq_return(uuid,uuid,uuid,text,jsonb),public.operations_hq_return_history(uuid) to authenticated;
notify pgrst,'reload schema';
