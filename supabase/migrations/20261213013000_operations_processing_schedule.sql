-- Signed-in managers can schedule a batch for an eligible output; stations can start it on the scheduled branch.
create table operations_internal.processing_schedule (
  house_id uuid not null,
  id uuid not null,
  branch_id uuid not null,
  template uuid not null,
  product uuid not null,
  start_on date not null,
  ready_on date not null check (ready_on>=start_on),
  quantity numeric not null check (quantity>0 and quantity<=100000000 and scale(quantity)<=3),
  unit text not null,
  cancelled_at timestamptz,
  primary key(house_id,id),
  foreign key(house_id,branch_id) references public.branches(house_id,id),
  foreign key(house_id,template) references operations_internal.processing_templates(house_id,id),
  foreign key(house_id,product) references public.house_items(house_id,id)
);
alter table operations_internal.processing_schedule enable row level security;
revoke all on operations_internal.processing_schedule from public,anon,authenticated,service_role;

create function public.operations_schedule_processing(
  p_house uuid,p_id uuid,p_branch uuid,p_template uuid,p_product uuid,p_start date,p_ready date,p_quantity numeric
)
returns void language plpgsql security definer set search_path='' as $$
declare
  stock_unit text;
  today date := (statement_timestamp() at time zone 'Asia/Manila')::date;
begin
  perform operations_internal.require_hq_manager(p_house);
  perform 1 from public.houses where id=p_house for no key update;
  select p->>'unit' into stock_unit from jsonb_array_elements(operations_internal.hq_catalog(p_house)) p where p->>'id'=p_product::text;
  if stock_unit is null or not(p_product=any(operations_internal.template_items(p_house,p_template,'output')))
    or p_start is null or p_start<today or p_ready is null or p_ready<p_start or p_ready>today+366
    or (exists(select 1 from jsonb_array_elements(operations_internal.hq_catalog(p_house)) p,
      jsonb_array_elements(p->'units') u where p->>'id'=p_product::text
      and u->>'label'=stock_unit and coalesce((u->>'whole')::boolean,false)) and trunc(p_quantity)<>p_quantity)
  then raise invalid_parameter_value using message='Check the output, quantity, and schedule.'; end if;
  insert into operations_internal.processing_schedule values
    (p_house,p_id,p_branch,p_template,p_product,p_start,p_ready,p_quantity,stock_unit,null)
  on conflict(house_id,id) do nothing;
  if not found and not exists(select 1 from operations_internal.processing_schedule q
    where (q.house_id,q.id,q.branch_id,q.template,q.product,q.start_on,q.ready_on,q.quantity,q.unit)
      =(p_house,p_id,p_branch,p_template,p_product,p_start,p_ready,p_quantity,stock_unit) and q.cancelled_at is null)
  then raise invalid_parameter_value using message='Refresh the schedule and try again.'; end if;
end;
$$;

create function public.operations_cancel_scheduled_processing(p_house uuid,p_branch uuid,p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  perform 1 from operations_internal.processing_schedule q
    where (q.house_id,q.branch_id,q.id)=(p_house,p_branch,p_id) for update;
  if not found or exists(select 1 from operations_internal.processing_work w where (w.house_id,w.id)=(p_house,p_id))
  then raise invalid_parameter_value using message='This scheduled batch has already started or is unavailable.'; end if;
  update operations_internal.processing_schedule set cancelled_at=coalesce(cancelled_at,statement_timestamp())
    where (house_id,branch_id,id)=(p_house,p_branch,p_id);
end;
$$;

create function operations_internal.guard_scheduled_work()
returns trigger language plpgsql set search_path='' as $$
declare
  scheduled operations_internal.processing_schedule;
begin
  select * into scheduled from operations_internal.processing_schedule q
    where (q.house_id,q.id)=(new.house_id,new.id) for update;
  if found and (scheduled.cancelled_at is not null or (new.branch_id,new.template) is distinct from
    (scheduled.branch_id,scheduled.template) or not(scheduled.product=any(new.allowed_outputs)))
  then raise invalid_parameter_value using message='This scheduled batch is unavailable.'; end if;
  return new;
end;
$$;

create trigger verify_scheduled_work before insert on operations_internal.processing_work
for each row execute function operations_internal.guard_scheduled_work();

create function operations_internal.scheduled_processing_payload(p_house uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'branch',q.branch_id,'template',q.template,'product',q.product,
    'start',q.start_on,'ready',q.ready_on,'quantity',q.quantity,'unit',q.unit) order by q.start_on,q.id),'[]')
  from operations_internal.processing_schedule q
  where q.house_id=p_house and q.cancelled_at is null and not exists (
    select 1 from operations_internal.processing_work w where (w.house_id,w.id)=(q.house_id,q.id));
$$;
revoke all on function operations_internal.guard_scheduled_work(),operations_internal.scheduled_processing_payload(uuid),
  public.operations_schedule_processing(uuid,uuid,uuid,uuid,uuid,date,date,numeric),
  public.operations_cancel_scheduled_processing(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operations_schedule_processing(uuid,uuid,uuid,uuid,uuid,date,date,numeric),
  public.operations_cancel_scheduled_processing(uuid,uuid,uuid) to authenticated;

create or replace function operations_internal.processing_work_payload(p_house uuid,v_data jsonb,v_branches uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  return v_data || jsonb_build_object(
    'templates',(select coalesce(jsonb_agg(entry.value || jsonb_build_object('stages',t.stages,'materials',operations_internal.template_items(p_house,t.id,'material'),
        'outputs',operations_internal.template_items(p_house,t.id,'output')) order by entry.ordinality),'[]'::jsonb)
      from jsonb_array_elements(v_data->'templates') with ordinality entry
      join operations_internal.processing_templates t on t.house_id=p_house and t.id=(entry.value->>'id')::uuid),
    'balances',(select coalesce(jsonb_agg(to_jsonb(b)),'[]'::jsonb) from (
      select branch_id,product,unit,sum(quantity) as quantity from operations_internal.stock_deltas
      where house_id=p_house and branch_id=any(v_branches) group by branch_id,product,unit
    ) b),
    'scheduled',(select coalesce(jsonb_agg(q),'[]') from jsonb_array_elements(operations_internal.scheduled_processing_payload(p_house)) q
      where (q->>'branch')::uuid=any(v_branches)),
    'work',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',w.id,'branch_id',w.branch_id,'template',w.template,'allowedMaterials',w.allowed_materials,'allowedOutputs',w.allowed_outputs,'name',w.name,'revision',w.revision,
      'status',w.status,'changed_at',w.changed_at,
      'held',(select coalesce(jsonb_agg(jsonb_build_object('product',h.product,'quantity',h.quantity,'unit',h.unit)),'[]'::jsonb)
        from operations_internal.processing_held h where (h.house_id,h.work_id)=(w.house_id,w.id)),
      'events',(select coalesce(jsonb_agg(jsonb_build_object(
        'sequence',e.sequence,'action',e.action,'stage',e.stage,'note',e.note,'processors',e.processors,
        'actor',coalesce(e.operator_name,nullif(trim(actor.display_name),''),'Signed-in staff'),'recorded_at',e.recorded_at,
        'lines',(select coalesce(jsonb_agg(jsonb_build_object('product',l.product,'name',l.product_name,
          'kind',l.kind,'quantity',l.quantity,'unit',l.unit,'display',l.entered_display) order by l.kind,l.product_name),'[]'::jsonb)
          from operations_internal.processing_work_lines l
          where (l.house_id,l.work_id,l.request_id)=(e.house_id,e.work_id,e.request_id))
      ) order by e.sequence),'[]'::jsonb)
      from operations_internal.processing_work_events e
      left join public.entities actor on actor.id=e.actor
      where (e.house_id,e.work_id)=(w.house_id,w.id))
    ) order by w.changed_at desc,w.id),'[]'::jsonb)
    from (
      select * from operations_internal.processing_work where house_id=p_house and branch_id=any(v_branches)
        and status='open'
      union all
      select * from (select * from operations_internal.processing_work
        where house_id=p_house and branch_id=any(v_branches) and status<>'open'
        order by changed_at desc,id limit 50) recent
    ) w)
  );
end;
$$;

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
          'quantity',c.remaining,'unit',c.unit,'batch',c.batch_id,'scheduled',exists(select 1 from operations_internal.processing_schedule q where (q.house_id,q.id)=(p_house,c.id)),'matchesUnit',lower(trim(c.unit))=lower(trim(p.unit)))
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

notify pgrst,'reload schema';
