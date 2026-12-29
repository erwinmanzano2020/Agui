-- Operations Release 3. Stock still posts through the count ledger exactly once.
create table operations_internal.output_corrections (
  house_id uuid not null, branch_id uuid not null, work_id uuid not null, product uuid not null,
  count_id uuid not null, prior numeric not null, target numeric not null, reason text not null,
  primary key(house_id,count_id),
  foreign key(house_id,work_id) references operations_internal.processing_work(house_id,id),
  foreign key(house_id,count_id) references operations_internal.physical_counts(house_id,id),
  check (prior>=0 and target>=0 and prior<>target and length(trim(reason)) between 1 and 175)
);
alter table operations_internal.output_corrections enable row level security;
revoke all on operations_internal.output_corrections from public,anon,authenticated,service_role;

-- Pre-release manager corrections can carry just the eight-character printed reference.
-- Match only an unambiguous, single-product posted count after the finished output.
create function operations_internal.output_links(h uuid,b uuid)
returns table(work_id uuid,product uuid,count_id uuid,delta numeric,legacy boolean)
language sql stable set search_path='' as $$
  select a.work_id,a.product,a.count_id,a.target-a.prior,false
  from operations_internal.output_corrections a where (a.house_id,a.branch_id)=(h,b)
  union all
  select w.id,l.product,c.id,l.counted-l.expected,true
  from operations_internal.physical_counts c
  join operations_internal.physical_count_lines l on (l.house_id,l.count_id)=(c.house_id,c.id)
  join operations_internal.processing_work w on (w.house_id,w.branch_id)=(c.house_id,c.branch_id)
    and upper(left(w.id::text,8))=upper(substring(c.reason from 18 for 8))
  where (c.house_id,c.branch_id)=(h,b) and c.status='posted' and l.counted<>l.expected
    and c.reason ~* '^Processing batch [a-f0-9]{8}[^a-f0-9]' and c.reason ~* 'correct.*output'
    and w.status='finished' and c.reviewed_at>=w.changed_at
    and not exists(select 1 from operations_internal.output_corrections a where (a.house_id,a.count_id)=(h,c.id))
    and not exists(select 1 from operations_internal.physical_count_lines x where (x.house_id,x.count_id)=(h,c.id) and x.product<>l.product)
    and not exists(select 1 from operations_internal.processing_work x where (x.house_id,x.branch_id)=(h,b)
      and x.id<>w.id and left(x.id::text,8)=left(w.id::text,8))
    and exists(select 1 from operations_internal.processing_work_lines x
      where (x.house_id,x.work_id,x.product,x.unit,x.kind)=(h,w.id,l.product,l.unit,'ready'))
$$;
revoke all on function operations_internal.output_links(uuid,uuid) from public,anon,authenticated,service_role;

create function public.operations_correct_output(p_house uuid,p_branch uuid,p_work uuid,p_product uuid,p_request uuid,
  p_expected_output numeric,p_expected_balance numeric,p_target numeric,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  current_output numeric;
  current_stock numeric;
  new_stock numeric;
  u text;
  grams bigint;
  mode text;
  prev operations_internal.output_corrections;
begin
  if p_request is null or p_expected_output is null or p_expected_balance is null or
    p_target is null or p_target<0 or p_target>=1000000000 or p_target<>trunc(p_target,3)
    or p_target=p_expected_output or length(trim(coalesce(p_reason,''))) not between 1 and 175
    then raise invalid_parameter_value using message='Enter a changed total and a correction reason.'; end if;
  perform 1 from operations_internal.processing_work where (house_id,id,branch_id,status)=(p_house,p_work,p_branch,'finished') for update;
  if not found then raise insufficient_privilege using message='Finished batch unavailable'; end if;
  perform 1 from public.house_items where (house_id,id)=(p_house,p_product) for update;
  if not found then raise insufficient_privilege; end if;
  select * into prev from operations_internal.output_corrections where (house_id,count_id)=(p_house,p_request);
  if found then
    if (prev.branch_id,prev.work_id,prev.product,prev.prior,prev.target,prev.reason)
       is not distinct from (p_branch,p_work,p_product,p_expected_output,p_target,trim(p_reason))
       and exists(select 1 from operations_internal.physical_counts c join operations_internal.physical_count_lines l
        on (c.house_id,c.id)=(l.house_id,l.count_id) where (c.house_id,c.id,c.reviewed_by,l.expected)=(p_house,p_request,actor,p_expected_balance))
       then return p_request; end if;
    raise unique_violation;
  end if;
  if exists(select 1 from operations_internal.physical_counts where (house_id,id)=(p_house,p_request)) then raise unique_violation; end if;
  select sum(quantity),min(unit) into current_output,u from operations_internal.processing_work_lines
    where (house_id,work_id,product,kind)=(p_house,p_work,p_product,'ready') having count(distinct unit)=1;
  if current_output is null then raise invalid_parameter_value using message='Choose a finished output.'; end if;
  current_output:=current_output+coalesce((select sum(x.delta) from operations_internal.output_links(p_house,p_branch) x
    where (x.work_id,x.product)=(p_work,p_product)),0);
  select p.expected into current_stock from operations_internal.physical_count_products(p_house,p_branch) p
    where p.id=p_product and p.unit=u and not p.mixed;
  if current_output<>p_expected_output or current_stock is distinct from p_expected_balance then
    raise sqlstate 'OPC01' using message='Output or stock changed. Reload and check the tally.'; end if;
  new_stock:=current_stock+p_target-current_output;
  if new_stock<0 then raise check_violation using message='This would make stock negative.'; end if;
  select v.box_weight_mode,v.fixed_box_g into mode,grams from operations_internal.catalog_variants v
    where (v.house_id,v.product_id)=(p_house,p_product);
  if mode='variable' then raise invalid_parameter_value using message='Use a weighed physical count for this product.'; end if;
  perform public.operations_submit_physical_count(p_house,p_branch,p_request,jsonb_build_array(jsonb_build_object(
    'product',p_product,'unit',u,'expected',current_stock,'counted',new_stock,'counted_weight_g',grams*new_stock)));
  perform public.operations_review_physical_count(p_house,p_request,true,
    'Processing batch '||upper(p_work::text)||' · '||trim(p_reason));
  insert into operations_internal.output_corrections values(p_house,p_branch,p_work,p_product,p_request,current_output,p_target,trim(p_reason));
  return p_request;
end;
$$;
revoke all on function public.operations_correct_output(uuid,uuid,uuid,uuid,uuid,numeric,numeric,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.operations_correct_output(uuid,uuid,uuid,uuid,uuid,numeric,numeric,numeric,text) to authenticated;

create or replace function public.operations_inventory_trace(p_house uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  if not exists(select 1 from public.branches where (house_id,id)=(p_house,p_branch))
    then raise insufficient_privilege; end if;
  return (
    with jobs as (
      select w.id,w.name,w.created_at as started,w.changed_at as changed,w.status,false as legacy,
        coalesce((select jsonb_agg(jsonb_build_object('id',e.request_id,'at',e.recorded_at,'action',e.action,
          'stage',e.stage,'note',e.note,'people',e.processors) order by e.sequence)
          from operations_internal.processing_work_events e where (e.house_id,e.work_id)=(w.house_id,w.id)),'[]') as steps
      from operations_internal.processing_work w where (w.house_id,w.branch_id)=(p_house,p_branch)
      union all
      select b.id,b.name,b.posted_at,b.posted_at,'finished',true,'[]'::jsonb from operations_internal.processing_batches b
        where (b.house_id,b.branch_id)=(p_house,p_branch)
    ), ledger(at,kind,ref,product,name,unit,qty,grams,detail,work) as (
      select null::timestamptz,'opening',null::uuid,o.product,null::text,o.unit,o.quantity,null::bigint,'Opening stock',null::uuid
        from operations_internal.hq_opening_stock o where (o.house_id,o.branch_id)=(p_house,p_branch) and o.quantity>0
      union all
      select r.received_at,'receive',coalesce(r.delivery_id,r.request_id),r.house_item_id,r.product_name,r.unit,r.quantity,
        r.net_weight_g,coalesce(r.delivery_caption,r.entered_display),null from operations_internal.receipts r
        where (r.house_id,r.branch_id)=(p_house,p_branch)
      union all
      select r.released_at,'send',r.id,l.product_id,l.product_name,l.unit,-l.quantity,-l.net_weight_g,r.destination_name,null
        from operations_internal.hq_release_lines l join operations_internal.hq_releases r
        on (r.house_id,r.branch_id,r.id)=(l.house_id,l.branch_id,l.release_id) where (r.house_id,r.branch_id)=(p_house,p_branch)
      union all
      select b.posted_at,case when l.quantity<0 then 'hold' else 'ready' end,b.id,l.product,l.product_name,l.unit,l.quantity,null,b.name,b.id
        from operations_internal.processing_batches b join operations_internal.processing_lines l on (l.house_id,l.batch)=(b.house_id,b.id)
        where (b.house_id,b.branch_id)=(p_house,p_branch)
      union all
      select e.recorded_at,l.kind,e.request_id,l.product,l.product_name,l.unit,case when l.kind='hold' then -l.quantity else l.quantity end,
        null,w.name,w.id from operations_internal.processing_work w
        join operations_internal.processing_work_events e on (e.house_id,e.work_id)=(w.house_id,w.id)
        join operations_internal.processing_work_lines l on (l.house_id,l.work_id,l.request_id)=(e.house_id,e.work_id,e.request_id)
        where (w.house_id,w.branch_id)=(p_house,p_branch)
      union all
      select c.reviewed_at,case when x.work_id is null then 'count' when x.legacy then 'linked' else 'correction' end,
        c.id,l.product,l.product_name,l.unit,l.counted-l.expected,l.counted_weight_g-l.expected_weight_g,c.reason,x.work_id
        from operations_internal.physical_counts c join operations_internal.physical_count_lines l on (l.house_id,l.count_id)=(c.house_id,c.id)
        left join operations_internal.output_links(p_house,p_branch) x on (x.count_id,x.product)=(c.id,l.product)
        where (c.house_id,c.branch_id)=(p_house,p_branch) and c.status='posted'
          and (l.counted<>l.expected or l.counted_weight_g is distinct from l.expected_weight_g)
      union all
      select r.received_at,'restock',r.id,l.product_id,s.product_name,s.unit,l.restocked,l.restocked_weight_g,r.reason,null
        from operations_internal.hq_returns r join operations_internal.hq_return_lines l on (l.house_id,l.return_id)=(r.house_id,r.id)
        join operations_internal.hq_release_lines s on (s.house_id,s.branch_id,s.release_id,s.product_id)=(r.house_id,r.branch_id,r.release_id,l.product_id)
        where (r.house_id,r.branch_id)=(p_house,p_branch) and l.restocked>0
      union all
      select d.decided_at,'restock',d.id,d.product_id,s.product_name,s.unit,d.restocked,null,d.reason,null
        from operations_internal.hq_return_decisions d join operations_internal.hq_release_lines s
        on (s.house_id,s.branch_id,s.release_id,s.product_id)=(d.house_id,d.branch_id,d.release_id,d.product_id)
        where (d.house_id,d.branch_id)=(p_house,p_branch) and d.restocked>0
    )
    select jsonb_build_object('jobs',coalesce((select jsonb_agg(j order by j.changed desc) from jobs j),'[]'),
      'lines',coalesce((select jsonb_agg(to_jsonb(l) || jsonb_build_object('source',case
          when l.kind='receive' then case when exists(
            select 1 from operations_internal.receipts r where (r.house_id,r.branch_id,r.request_id)=(p_house,p_branch,l.ref)
              and r.delivery_id is null) then 'receive/true/' else 'receive/false/' end
          when l.kind='restock' then case when exists(
            select 1 from operations_internal.hq_return_decisions d where (d.house_id,d.branch_id,d.id)=(p_house,p_branch,l.ref))
              then 'return-check/' else 'return/' end
          when l.kind='send' then 'send/' when l.kind='count' then 'count/' end)
          order by l.at nulls first,l.ref,l.product,l.kind) from ledger l),'[]'),
      'weights',coalesce((select jsonb_object_agg(v.product_id,jsonb_build_object('mode',v.box_weight_mode,'pending',a.pending))
        from operations_internal.catalog_variants v cross join lateral operations_internal.box_progress_at(v.house_id,p_branch,v.product_id) a
        where v.house_id=p_house and v.box_weight_mode is not null),'{}'))
  );
end;
$$;
revoke all on function public.operations_inventory_trace(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operations_inventory_trace(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
