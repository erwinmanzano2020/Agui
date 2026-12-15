-- Reusable, House-scoped catalog choices and atomic edits to existing variants.
create table operations_internal.catalog_choices (
  house_id uuid not null references public.houses(id),
  kind text not null check (kind in ('unit','department','category','brand','form')),
  parent text not null default '',
  label text not null,
  added_by uuid not null,
  added_at timestamptz not null default clock_timestamp(),
  check (label=trim(label) and length(label) between 1 and case when kind='unit' then 30 else 80 end),
  check (parent=lower(trim(parent)) and length(parent)<=80 and (kind='category' or parent=''))
);
create unique index catalog_choices_label on operations_internal.catalog_choices(house_id,kind,parent,lower(label));
alter table operations_internal.catalog_choices enable row level security;
revoke all on operations_internal.catalog_choices from public,anon,authenticated,service_role;

create function public.operations_catalog_choices(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'parent',c.parent,'label',c.label)
    order by c.kind,c.parent,lower(c.label)) from operations_internal.catalog_choices c where c.house_id=p_house),'[]'::jsonb);
end;
$$;

create function public.operations_add_catalog_choice(p_house uuid,p_kind text,p_parent text,p_label text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  label_value text:=trim(p_label);
  scope_value text:=lower(trim(coalesce(p_parent,'')));
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_kind is null or p_kind not in ('unit','department','category','brand','form') or label_value is null
    or length(label_value) not between 1 and (case when p_kind='unit' then 30 else 80 end)
    or length(scope_value)>80 or (p_kind<>'category' and scope_value<>'')
  then raise invalid_parameter_value using message='Check the option name and type.'; end if;
  if scope_value<>'' and not exists (
    select 1 from operations_internal.catalog_choices c where c.house_id=p_house and c.kind='department' and lower(c.label)=scope_value
    union all select 1 from operations_internal.catalog_groups g where g.house_id=p_house and lower(g.department)=scope_value
  ) then raise invalid_parameter_value using message='Choose a department in this workspace.'; end if;
  insert into operations_internal.catalog_choices(house_id,kind,parent,label,added_by)
  values(p_house,p_kind,scope_value,label_value,public.current_entity_id()) on conflict do nothing;
  return found;
end;
$$;

create function public.operations_bulk_edit_catalog(p_house uuid,p_changes jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  change jsonb;
  snapshot jsonb;
  item jsonb;
  item_id uuid;
begin
  perform operations_internal.require_hq_manager(p_house);
  if jsonb_typeof(p_changes) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_changes) not between 1 and 100 then
    raise invalid_parameter_value using message='Save between 1 and 100 changed rows.';
  end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(p_changes))<>jsonb_array_length(p_changes) then
    raise invalid_parameter_value using message='Each product may appear only once.';
  end if;

  -- Use the same House and product locks as the single-product catalog editor.
  perform 1 from public.houses where id=p_house for no key update;
  snapshot:=operations_internal.picker_settings(p_house);
  for change in select value from jsonb_array_elements(p_changes) order by value->>'id' loop
    item_id:=(change->>'id')::uuid;
    select value into item from jsonb_array_elements(snapshot) where value->>'id'=item_id::text;
    if not found or exists (select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(p_house,item_id)) then
      raise invalid_parameter_value using message='A product is no longer available. Reload the list.';
    end if;
    if change->>'version' is distinct from item->>'edit_version' then
      raise invalid_parameter_value using message='A product changed while you were editing. Reload the list.';
    end if;
    if coalesce(change->>'group_id','')='' then
      raise invalid_parameter_value using message='Choose a product group for every changed row.';
    end if;
    perform operations_internal.edit_catalog_variant(p_house,item_id,change->>'version',
      jsonb_build_object('name',change->>'name','sku',change->>'sku','group_id',change->>'group_id',
        'brand',change->>'brand','form',change->>'form','pack_format',change->>'pack_format',
        'pack_size',change->>'pack_size','pack_unit',change->>'pack_unit','unit',item->>'base_unit'),
      (item->>'base_whole')::boolean,item->'units');
  end loop;
  return jsonb_array_length(p_changes);
end;
$$;

-- Keep the original count line and use its zero as evidence after a corrected unit label.
create table operations_internal.catalog_stock_unit_corrections (
  house_id uuid not null,
  product_id uuid not null,
  old_unit text not null,
  new_unit text not null,
  reason text not null check (length(trim(reason)) between 1 and 240),
  corrected_by uuid not null,
  corrected_at timestamptz not null default clock_timestamp(),
  primary key (house_id,product_id),
  foreign key (house_id,product_id) references public.house_items(house_id,id)
);
alter table operations_internal.catalog_stock_unit_corrections enable row level security;
revoke all on operations_internal.catalog_stock_unit_corrections from public,anon,authenticated,service_role;

-- This one-off maintenance tool is private. Product editors keep the normal stock-unit lock.
create function operations_internal.correct_empty_catalog_stock_unit(
  p_house uuid,p_product uuid,p_old_unit text,p_new_unit text,p_reason text
) returns boolean language plpgsql security definer set search_path='' as $$
declare item record;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_old_unit is null or p_new_unit is null or p_old_unit=trim(p_new_unit)
    or length(trim(p_new_unit)) not between 1 and 30 or p_reason is null or length(trim(p_reason)) not between 1 and 240
  then raise invalid_parameter_value; end if;
  perform 1 from public.houses where id=p_house for no key update;
  select i.id as item_id,i.uom into item from public.house_items hi join public.items i on i.id=hi.item_id
  where (hi.house_id,hi.id,i.house_id)=(p_house,p_product,p_house) and i.operations_only
    and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(p_house,p_product))
  for update of hi,i;
  if not found then raise insufficient_privilege; end if;
  if exists(select 1 from operations_internal.catalog_stock_unit_corrections a
    where (a.house_id,a.product_id,a.old_unit,a.new_unit)=(p_house,p_product,p_old_unit,trim(p_new_unit)))
    and item.uom=trim(p_new_unit) then return false; end if;
  if item.uom is distinct from p_old_unit then raise invalid_parameter_value using message='The current stock unit changed.'; end if;

  if exists(select 1 from operations_internal.stock_deltas d where (d.house_id,d.product)=(p_house,p_product))
    or exists(select 1 from operations_internal.hq_opening_stock o where (o.house_id,o.product)=(p_house,p_product))
    or exists(select 1 from operations_internal.planning_daily_usage u where (u.house_id,u.product_id)=(p_house,p_product))
    or exists(select 1 from operations_internal.planning_confirmed_supply s where (s.house_id,s.product_id)=(p_house,p_product))
    or exists(select 1 from operations_internal.processing_variant_links x where (x.house_id,x.product)=(p_house,p_product))
    or exists(select 1 from operations_internal.processing_templates t where (t.house_id,t.output)=(p_house,p_product))
    or exists(select 1 from operations_internal.processing_materials x where (x.house_id,x.product)=(p_house,p_product))
    or exists(select 1 from operations_internal.processing_work w where w.house_id=p_house
      and w.status='open' and (p_product=any(w.allowed_materials) or p_product=any(w.allowed_outputs)))
    or exists(select 1 from operations_internal.physical_count_lines l
      join operations_internal.physical_counts c on (c.house_id,c.id)=(l.house_id,l.count_id)
      where (l.house_id,l.product)=(p_house,p_product) and (c.status='pending' or
        (c.status='posted' and (l.expected<>0 or l.counted<>0 or l.unit<>p_old_unit))))
    or exists(select 1 from operations_internal.receiving_units u where (u.house_id,u.house_item_id)=(p_house,p_product)
      and (u.factor<>1 or u.base_unit<>p_old_unit or lower(u.label)<>lower(p_old_unit)))
  then raise invalid_parameter_value using message='This product has activity or conversions that need a separate unit migration.'; end if;

  insert into operations_internal.catalog_stock_unit_corrections(house_id,product_id,old_unit,new_unit,reason,corrected_by)
  values(p_house,p_product,p_old_unit,trim(p_new_unit),trim(p_reason),public.current_entity_id());
  update public.items set uom=trim(p_new_unit) where id=item.item_id and house_id=p_house;
  update operations_internal.receiving_units set base_unit=trim(p_new_unit),label=trim(p_new_unit)
  where (house_id,house_item_id,base_unit)=(p_house,p_product,p_old_unit);
  return true;
end;
$$;

revoke all on function public.operations_catalog_choices(uuid),public.operations_add_catalog_choice(uuid,text,text,text),
  public.operations_bulk_edit_catalog(uuid,jsonb),operations_internal.correct_empty_catalog_stock_unit(uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_catalog_choices(uuid),public.operations_add_catalog_choice(uuid,text,text,text),
  public.operations_bulk_edit_catalog(uuid,jsonb) to authenticated;

create or replace function operations_internal.stock_planning_snapshot(p_house uuid,p_branch uuid)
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
        and r.released_at>=((today-28)::timestamp at time zone 'Asia/Manila')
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
        and r.released_at>=((today-1120)::timestamp at time zone 'Asia/Manila')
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
        case when is_hq then coalesce(today-d.first_day,0) else coalesce(u.days,0) end as usage_days,
        case when is_hq then coalesce(d.active_days,0) else coalesce(u.active_days,0) end as active_days,
        coalesce((case when is_hq then d.last_day else u.last_day end)>=today-7,false) as usage_recent,
        case when is_hq and today-d.first_day>=7 and d.active_days>=3 and d.last_day>=today-7 then coalesce(h.rate,d.total/(today-d.first_day))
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
