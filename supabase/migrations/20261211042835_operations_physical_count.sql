create table operations_internal.physical_counts (
  house_id uuid not null,
  id uuid not null,
  branch_id uuid not null,
  counted_by uuid not null,
  submitted_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending' check (status in ('pending', 'posted', 'rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  reason text,
  primary key (house_id, id),
  foreign key (house_id, branch_id) references public.branches(house_id, id)
);
create table operations_internal.physical_count_lines (
  house_id uuid not null,
  count_id uuid not null,
  product uuid not null,
  product_name text not null,
  unit text not null,
  expected numeric not null,
  counted numeric not null check (counted >= 0 and counted < 1000000000 and counted = trunc(counted, 3)),
  primary key (house_id, count_id, product),
  foreign key (house_id, count_id) references operations_internal.physical_counts(house_id, id),
  foreign key (house_id, product) references public.house_items(house_id, id)
);
create index physical_counts_branch on operations_internal.physical_counts(house_id, branch_id, submitted_at desc);
create index physical_count_lines_product on operations_internal.physical_count_lines(house_id, product);
alter table operations_internal.physical_counts enable row level security;
alter table operations_internal.physical_count_lines enable row level security;
revoke all on operations_internal.physical_counts, operations_internal.physical_count_lines
  from public, anon, authenticated, service_role;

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
  where c.status='posted' and l.counted<>l.expected;

create function operations_internal.physical_count_products(p_house uuid, p_branch uuid)
returns table (id uuid, name text, sku text, unit text, expected numeric, whole boolean, mixed boolean)
language sql stable set search_path = '' as $$
  with balances as (
    select d.product, sum(d.quantity) as expected, min(d.unit) as unit, count(distinct d.unit)>1 as mixed
    from operations_internal.stock_deltas d where d.house_id=p_house and d.branch_id=p_branch group by d.product
  )
  select hi.id, i.name, hi.sku, selected.unit, coalesce(b.expected,0),
    exists(select 1 from operations_internal.receiving_units u where (u.house_id,u.house_item_id)=(hi.house_id,hi.id)
      and u.base_unit=selected.unit and u.factor=1 and u.whole),
    coalesce(b.mixed,false)
  from public.house_items hi join public.items i on i.id=hi.item_id
  left join balances b on b.product=hi.id
  cross join lateral (select coalesce(b.unit, (select r.unit from operations_internal.receipts r
      where (r.house_id,r.house_item_id)=(hi.house_id,hi.id) order by r.received_at,r.request_id limit 1),
    nullif(trim(i.uom),''),'Unit') as unit) selected
  where hi.house_id=p_house and (not i.operations_only or i.house_id=p_house)
    and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(hi.house_id,hi.id));
$$;

create function operations_internal.physical_count_history(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'branch',b.name,'at',c.reviewed_at,'reason',c.reason,'reviewedBy',
      coalesce(nullif(trim(e.display_name),''),'Inventory manager'),'items',(
        select jsonb_agg(jsonb_build_object('name',l.product_name,'unit',l.unit,'expected',l.expected,'counted',l.counted)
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

create function public.operations_physical_count_history(p_house uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select operations_internal.physical_count_history(p_house);
$$;

create function public.operations_physical_count_workspace(p_house uuid, p_branch uuid default null)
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
      select coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]'::jsonb)
      from operations_internal.physical_count_products(p_house,p_branch) p) end,
    'pending',case when p_branch is null or v_access<>'manage' then '[]'::jsonb else (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',c.id,'submittedAt',c.submitted_at,'countedBy',coalesce(nullif(trim(e.display_name),''),'Staff'),
        'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'unit',l.unit,'expected',l.expected,'counted',l.counted)
          order by l.product_name,l.product) from operations_internal.physical_count_lines l where (l.house_id,l.count_id)=(c.house_id,c.id))
      ) order by c.submitted_at,c.id),'[]'::jsonb)
      from operations_internal.physical_counts c
      left join public.entities e on e.id=c.counted_by
      where (c.house_id,c.branch_id)=(p_house,p_branch) and c.status='pending') end
  );
end;
$$;

create function public.operations_submit_physical_count(p_house uuid,p_branch uuid,p_count uuid,p_lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid:=public.current_entity_id();
  v_access text:=operations_internal.access(p_house,v_actor);
  v_prior operations_internal.physical_counts;
  v_count integer;
  v_valid integer;
begin
  if auth.uid() is null or not exists (
    select 1 from operations_internal.receiving_branches(p_house,v_actor,v_access) where id=p_branch
  ) then raise insufficient_privilege using message='You can only count stock for an assigned branch'; end if;
  if p_count is null or jsonb_typeof(p_lines) is distinct from 'array' then raise invalid_parameter_value; end if;
  v_count:=jsonb_array_length(p_lines);
  if v_count not between 1 and 500 then raise invalid_parameter_value using message='Count between 1 and 500 products'; end if;
  insert into operations_internal.physical_counts(house_id,id,branch_id,counted_by)
  values(p_house,p_count,p_branch,v_actor) on conflict do nothing;
  if not found then
    select * into v_prior from operations_internal.physical_counts where house_id=p_house and id=p_count;
    if v_prior.branch_id=p_branch and v_prior.counted_by=v_actor then return p_count; end if;
    raise insufficient_privilege;
  end if;

  -- Receive, Send, and Processing use these same catalog locks when writing stock.
  perform 1 from public.house_items hi where hi.house_id=p_house and hi.id in (
    select l.product from jsonb_to_recordset(p_lines) l(product uuid)
  ) order by hi.id for update of hi;
  insert into operations_internal.physical_count_lines(house_id,count_id,product,product_name,unit,expected,counted)
  select p_house,p_count,p.id,p.name,p.unit,p.expected,l.counted
  from jsonb_to_recordset(p_lines) l(product uuid,unit text,expected numeric,counted numeric)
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

create function public.operations_review_physical_count(p_house uuid,p_count uuid,p_approve boolean,p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid:=operations_internal.require_hq_manager(p_house);
  v_count operations_internal.physical_counts;
  v_result text:=case when p_approve then 'posted' else 'rejected' end;
  v_reason text:=trim(p_reason);
begin
  if p_approve is null or v_reason is null or char_length(v_reason) not between 1 and 240 then
    raise invalid_parameter_value using message='Enter a reason for this decision';
  end if;
  select * into v_count from operations_internal.physical_counts where house_id=p_house and id=p_count for update;
  if not found then raise insufficient_privilege using message='Count unavailable'; end if;
  if v_count.status=v_result then return v_result; end if;
  if v_count.status<>'pending' then raise invalid_parameter_value using message='This count has already been reviewed'; end if;
  if p_approve then
    perform 1 from public.house_items hi join operations_internal.physical_count_lines l
      on (l.house_id,l.product)=(hi.house_id,hi.id) where (l.house_id,l.count_id)=(p_house,p_count)
      order by hi.id for update of hi;
    if exists(select 1 from operations_internal.physical_count_lines l
      left join operations_internal.physical_count_products(p_house,v_count.branch_id) p on p.id=l.product
      where (l.house_id,l.count_id)=(p_house,p_count)
        and (p.id is null or p.mixed or p.unit<>l.unit or p.expected<>l.expected
          or (p.whole and l.counted<>trunc(l.counted)))) then
      raise sqlstate 'OPC01' using message='Stock or units changed after this count. Reject it and submit a new count.';
    end if;
  end if;
  update operations_internal.physical_counts
    set status=v_result,reviewed_by=v_actor,reviewed_at=clock_timestamp(),reason=v_reason
    where house_id=p_house and id=p_count;
  return v_result;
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
    and not exists(select 1 from public.item_barcodes where item_id=p_item)
    and not exists(select 1 from public.house_items where item_id=p_item and (house_id,id)<>(p_house,p_product));
$$;

revoke all on function operations_internal.physical_count_products(uuid,uuid),
  operations_internal.physical_count_history(uuid), public.operations_physical_count_history(uuid),
  public.operations_physical_count_workspace(uuid,uuid), public.operations_submit_physical_count(uuid,uuid,uuid,jsonb),
  public.operations_review_physical_count(uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.operations_physical_count_history(uuid), public.operations_physical_count_workspace(uuid,uuid),
  public.operations_submit_physical_count(uuid,uuid,uuid,jsonb), public.operations_review_physical_count(uuid,uuid,boolean,text)
  to authenticated;
notify pgrst,'reload schema';
