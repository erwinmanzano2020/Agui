-- Opening stock contributes to available stock. Imported VVS history is read-only.
create table operations_internal.hq_cutovers (
  house_id uuid not null,
  branch_id uuid not null,
  closing_date date not null,
  imported_at timestamptz not null default clock_timestamp(),
  primary key (house_id, branch_id),
  foreign key (house_id, branch_id) references public.branches(house_id, id)
);

create table operations_internal.hq_opening_stock (
  house_id uuid not null,
  branch_id uuid not null,
  product uuid not null,
  unit text not null check (length(trim(unit)) between 1 and 30),
  quantity numeric not null check (quantity >= 0 and quantity < 1000000000 and scale(quantity) <= 3),
  primary key (house_id, branch_id, product),
  foreign key (house_id, branch_id) references operations_internal.hq_cutovers(house_id, branch_id),
  foreign key (house_id, product) references public.house_items(house_id, id)
);

create table operations_internal.hq_imported_history (
  house_id uuid not null,
  branch_id uuid not null,
  source_key text not null check (length(trim(source_key)) between 1 and 100),
  business_date date not null,
  recorded_at timestamptz not null,
  reference text not null check (length(trim(reference)) between 1 and 100),
  kind text not null check (kind in ('receive','send','processing')),
  title text not null,
  detail text,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  primary key (house_id, branch_id, source_key),
  foreign key (house_id, branch_id) references operations_internal.hq_cutovers(house_id, branch_id)
);

alter table operations_internal.hq_cutovers enable row level security;
alter table operations_internal.hq_opening_stock enable row level security;
alter table operations_internal.hq_imported_history enable row level security;
revoke all on operations_internal.hq_cutovers, operations_internal.hq_opening_stock,
  operations_internal.hq_imported_history from public, anon, authenticated, service_role;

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
  select house_id,branch_id,product,unit,quantity from operations_internal.hq_opening_stock
  where quantity > 0;

create or replace function operations_internal.can_delete_product(p_house uuid,p_product uuid,p_item uuid)
returns boolean language sql stable set search_path='' as $$
  select not exists(select 1 from operations_internal.receipts where house_id=p_house and house_item_id=p_product)
    and not exists(select 1 from operations_internal.hq_release_lines where house_id=p_house and product_id=p_product)
    and not exists(select 1 from operations_internal.processing_lines where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.processing_work_lines where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.processing_templates where house_id=p_house and output=p_product)
    and not exists(select 1 from operations_internal.processing_materials where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.hq_opening_stock where house_id=p_house and product=p_product)
    and not exists(select 1 from public.item_barcodes where item_id=p_item)
    and not exists(select 1 from public.house_items where item_id=p_item and (house_id,id)<>(p_house,p_product));
$$;

create function operations_internal.imported_hq_history(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'key',m.source_key,'reference',m.reference,'kind',m.kind,'title',m.title,
      'branch',b.name,'at',m.recorded_at,'businessDate',m.business_date,'detail',m.detail,'items',m.items
    ) order by m.business_date desc,m.recorded_at desc,m.source_key), '[]'::jsonb)
    from operations_internal.hq_imported_history m
    join public.branches b on (b.house_id,b.id)=(m.house_id,m.branch_id)
    where m.house_id=p_house
  );
end;
$$;

create function public.operations_imported_hq_history(p_house uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select operations_internal.imported_hq_history(p_house);
$$;

revoke all on function operations_internal.imported_hq_history(uuid), public.operations_imported_hq_history(uuid)
  from public,anon,authenticated,service_role;
grant execute on function operations_internal.imported_hq_history(uuid), public.operations_imported_hq_history(uuid)
  to authenticated;

notify pgrst, 'reload schema';
