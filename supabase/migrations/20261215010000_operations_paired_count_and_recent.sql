-- Paired counts share the manager review ledger. The paired kiosk cannot approve its own counts.
alter table operations_internal.hq_dispatcher_pins add column count_branch_id uuid,
  add foreign key (house_id,count_branch_id) references public.branches(house_id,id);

alter table operations_internal.physical_counts
  alter column counted_by drop not null,
  add column station_device_id uuid,
  add column operator_employee_id uuid,
  add column operator_name text,
  add column station_request_hash bytea,
  add foreign key (house_id,station_device_id,branch_id)
    references operations_internal.hq_station_devices(house_id,id,branch_id),
  add constraint physical_count_actor_source check (
    (counted_by is not null and station_device_id is null and operator_employee_id is null
      and operator_name is null and station_request_hash is null)
    or (counted_by is null and station_device_id is not null and operator_employee_id is not null
      and operator_name is not null and station_request_hash is not null)
  );

create or replace function operations_internal.verify_station_operator(
  p_house uuid,p_branch uuid,p_employee uuid,p_pin text,p_task text
) returns jsonb language plpgsql set search_path='' as $$
declare
  credential operations_internal.hq_dispatcher_pins;
  employee_name text;
begin
  select trim(e.full_name) into employee_name from public.employees e
    where (e.house_id,e.id,e.branch_id)=(p_house,p_employee,p_branch) and lower(e.status)='active' for share;
  if not found then return '{"status":"forbidden"}'; end if;

  select p.* into credential from operations_internal.hq_dispatcher_pins p
    where (p.house_id,p.employee_id,p.branch_id)=(p_house,p_employee,p_branch) for update;
  if not found or not coalesce(case p_task
    when 'send' then credential.can_send when 'receive' then credential.can_receive
    when 'process' then credential.can_process
    when 'return' then credential.can_return when 'check_return' then credential.can_check_return
    when 'count' then credential.count_branch_id=p_branch end,false)
  then return '{"status":"forbidden"}'; end if;
  if credential.locked_until>clock_timestamp() then return '{"status":"locked"}'; end if;

  if p_pin is null or p_pin !~ '^[0-9]{6}$' or extensions.crypt(p_pin,credential.pin_hash)<>credential.pin_hash then
    update operations_internal.hq_dispatcher_pins p set
      failures=case when credential.locked_until is not null then 1 else credential.failures+1 end,
      locked_until=case when credential.locked_until is null and credential.failures>=4
        then clock_timestamp()+interval '5 minutes' else null end
    where (p.house_id,p.employee_id)=(p_house,p_employee);
    return '{"status":"pin"}';
  end if;

  update operations_internal.hq_dispatcher_pins p set failures=0,locked_until=null
    where (p.house_id,p.employee_id)=(p_house,p_employee) and (p.failures>0 or p.locked_until is not null);
  return jsonb_build_object('status','ok','name',employee_name);
end;
$$;

create function public.operations_set_hq_operator_tasks_v3(
  p_house uuid,p_employee uuid,p_pin text,p_send boolean,p_receive boolean,p_process boolean,p_return boolean,p_check_return boolean,p_count boolean
) returns boolean language plpgsql security definer set search_path='' as $$
declare employee_branch uuid;
begin
  perform operations_internal.require_hq_owner(p_house);
  if p_send is null or p_receive is null or p_process is null or p_return is null or p_check_return is null or p_count is null then
    raise invalid_parameter_value using message='Choose station permissions.';
  end if;
  if not (p_send or p_receive or p_process or p_return or p_check_return or p_count) then
    delete from operations_internal.hq_dispatcher_pins where (house_id,employee_id)=(p_house,p_employee);
    return true;
  end if;
  select e.branch_id into employee_branch from public.employees e
    where (e.house_id,e.id)=(p_house,p_employee) and lower(e.status)='active' for share;
  if employee_branch is null then raise insufficient_privilege using message='Choose active staff assigned to a branch.'; end if;
  if p_pin is null then
    update operations_internal.hq_dispatcher_pins set can_send=p_send,can_receive=p_receive,can_process=p_process,
      can_return=p_return,can_check_return=p_check_return,count_branch_id=case when p_count then employee_branch end
    where (house_id,employee_id,branch_id)=(p_house,p_employee,employee_branch);
    if not found then raise invalid_parameter_value using message='Enter a six-digit personal PIN for this branch.'; end if;
  else
    if p_pin !~ '^[0-9]{6}$' then raise invalid_parameter_value using message='Enter a six-digit personal PIN.'; end if;
    insert into operations_internal.hq_dispatcher_pins(house_id,employee_id,branch_id,pin_hash,can_send,can_receive,can_process,can_return,can_check_return,count_branch_id)
    values(p_house,p_employee,employee_branch,extensions.crypt(p_pin,extensions.gen_salt('bf',10)),p_send,p_receive,p_process,p_return,p_check_return,case when p_count then employee_branch end)
    on conflict (house_id,employee_id) do update
    set branch_id=excluded.branch_id,pin_hash=excluded.pin_hash,can_send=excluded.can_send,
      can_receive=excluded.can_receive,can_process=excluded.can_process,can_return=excluded.can_return,can_check_return=excluded.can_check_return,count_branch_id=excluded.count_branch_id,
      failures=0,locked_until=null;
  end if;
  return true;
end;
$$;

create or replace function public.operations_hq_device_setup(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_owner(p_house);
  return jsonb_build_object(
    'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name),'[]')
      from public.branches b where b.house_id=p_house),
    'people',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',e.id,'name',e.full_name,'branch',e.branch_id,'enabled',p.employee_id is not null,'send',coalesce(p.can_send,false),
        'receive',coalesce(p.can_receive,false),'process',coalesce(p.can_process,false),'canReturn',coalesce(p.can_return,false),
        'canCheckReturn',coalesce(p.can_check_return,false),'canCount',coalesce(p.count_branch_id=e.branch_id,false)) order by e.full_name),'[]')
      from public.employees e left join operations_internal.hq_dispatcher_pins p
        on (p.house_id,p.employee_id,p.branch_id)=(e.house_id,e.id,e.branch_id)
      where e.house_id=p_house and lower(e.status)='active' and e.branch_id is not null),
    'devices',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',d.id,'name',d.label,'branch',d.branch_id,'paired',d.session_hash is not null,
        'expires',coalesce(d.session_expires,d.pairing_expires)) order by d.label),'[]')
      from operations_internal.hq_station_devices d where d.house_id=p_house and d.revoked_at is null
        and coalesce(d.session_expires,d.pairing_expires)>now())
  );
end;
$$;

create or replace function public.operations_physical_count_workspace(p_house uuid, p_branch uuid default null)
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
        'id',c.id,'submittedAt',c.submitted_at,'countedBy',coalesce(c.operator_name,nullif(trim(e.display_name),''),'Staff'),
        'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'unit',l.unit,'expected',l.expected,'counted',l.counted)
          order by l.product_name,l.product) from operations_internal.physical_count_lines l where (l.house_id,l.count_id)=(c.house_id,c.id))
      ) order by c.submitted_at,c.id),'[]'::jsonb)
      from operations_internal.physical_counts c
      left join public.entities e on e.id=c.counted_by
      where (c.house_id,c.branch_id)=(p_house,p_branch) and c.status='pending') end
  );
end;
$$;

create function operations_internal.paired_countable(p_house uuid,p_product uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.house_items hi join public.items i on i.id=hi.item_id
    where (hi.house_id,hi.id)=(p_house,p_product)
      and (not i.operations_only or i.house_id=p_house)
      and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(p_house,p_product))
      and not exists(select 1 from operations_internal.processing_only_products x where (x.house_id,x.product)=(p_house,p_product))
  );
$$;

create function public.operations_paired_count_item(p_slug text,p_session text,p_product uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
  product record;
  people jsonb;
begin
  if station.id is null or not operations_internal.paired_countable(station.house_id,p_product) then return null; end if;
  select jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name) order by e.full_name,e.id)
  into people from operations_internal.hq_dispatcher_pins p
  join public.employees e on (e.house_id,e.id,e.branch_id)=(p.house_id,p.employee_id,p.branch_id)
  where (p.house_id,p.branch_id,p.count_branch_id)=(station.house_id,station.branch_id,station.branch_id)
    and lower(e.status)='active';
  if people is null then return '{"status":"forbidden"}'::jsonb; end if;
  select * into product from operations_internal.physical_count_products(station.house_id,station.branch_id) where id=p_product;
  if not found then return null; end if;
  if product.mixed then return '{"status":"mixed"}'::jsonb; end if;
  return jsonb_build_object('status','ready','people',people,'unit',product.unit,'expected',product.expected,
    'units',(select jsonb_agg(to_jsonb(u) order by u.factor desc,u.code='base',u.label,u.code)
      from operations_internal.physical_count_units(station.house_id,p_product,product.unit) u));
end;
$$;

create function public.operations_paired_submit_count(p_slug text,p_session text,p_employee uuid,p_pin text,
  p_count uuid,p_product uuid,p_unit text,p_expected numeric,p_entries jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  operator jsonb;
  prior operations_internal.physical_counts;
  product record;
  entry record;
  unit record;
  amount numeric;
  total numeric:=0;
  request_hash bytea;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  operator:=operations_internal.verify_station_operator(station.house_id,station.branch_id,p_employee,p_pin,'count');
  if operator->>'status'<>'ok' then return operator; end if;
  if p_count is null or p_product is null or p_unit is null or p_expected is null
    or jsonb_typeof(p_entries) is distinct from 'object' or p_entries='{}'::jsonb
    then raise invalid_parameter_value; end if;

  request_hash:=sha256(convert_to(jsonb_build_array(p_product,p_unit,p_expected,p_entries)::text,'UTF8'));
  -- The insert serializes retries, including requests for different items that reuse the same reference.
  insert into operations_internal.physical_counts(house_id,id,branch_id,station_device_id,operator_employee_id,operator_name,station_request_hash)
  values(station.house_id,p_count,station.branch_id,station.id,p_employee,operator->>'name',request_hash)
  on conflict do nothing;
  if not found then
    select * into prior from operations_internal.physical_counts where (house_id,id)=(station.house_id,p_count);
    if (prior.branch_id,prior.station_device_id,prior.operator_employee_id,prior.station_request_hash)
      is not distinct from (station.branch_id,station.id,p_employee,request_hash)
      then return jsonb_build_object('status','saved','id',p_count); end if;
    raise unique_violation using message='This count reference was already used.';
  end if;

  perform 1 from public.house_items where (house_id,id)=(station.house_id,p_product) for update;
  if not found or not operations_internal.paired_countable(station.house_id,p_product) then raise insufficient_privilege; end if;
  select * into product from operations_internal.physical_count_products(station.house_id,station.branch_id) where id=p_product;
  if not found or product.mixed or product.unit<>p_unit or product.expected<>p_expected then
    raise sqlstate 'OPC01' using message='Stock or units changed. Open the count again.';
  end if;
  for entry in select * from jsonb_each(p_entries) loop
    select * into unit from operations_internal.physical_count_units(station.house_id,p_product,p_unit) where code=entry.key;
    if not found or entry.value->'factor' is distinct from to_jsonb(unit.factor)
      or entry.value->'whole' is distinct from to_jsonb(unit.whole)
      then raise sqlstate 'OPC01' using message='Counting units changed. Open the count again.'; end if;
    if coalesce(entry.value->>'amount','') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise invalid_parameter_value; end if;
    amount:=(entry.value->>'amount')::numeric;
    if unit.whole and amount<>trunc(amount) then raise invalid_parameter_value; end if;
    total:=total+amount*unit.factor;
  end loop;
  if total>=1000000000 or total<>trunc(total,3) or (product.whole and total<>trunc(total)) then raise invalid_parameter_value; end if;
  insert into operations_internal.physical_count_lines(house_id,count_id,product,product_name,unit,expected,counted)
    values(station.house_id,p_count,p_product,product.name,p_unit,p_expected,total);
  return jsonb_build_object('status','saved','id',p_count);
end;
$$;

-- Read-only item detail for the paired ICC branch. The list uses the existing paired catalog and ledger balances.
create or replace function public.operations_paired_stock_item(p_slug text,p_session text,p_product uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
  recent jsonb;
begin
  if station.id is null or not exists (
    select 1 from public.house_items i join public.items product on product.id=i.item_id
    where (i.house_id,i.id)=(station.house_id,p_product) and (not product.operations_only or product.house_id=i.house_id)
      and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(i.house_id,i.id))
      and not exists(select 1 from operations_internal.processing_only_products x where (x.house_id,x.product)=(i.house_id,i.id))
  ) then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object('at',m.at,'label',m.label,'quantity',m.quantity,
    'unit',m.unit,'destination',m.destination) order by m.at desc,m.id,m.label,m.unit),'[]'::jsonb)
  into recent from (
    select * from (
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
      ) events
    where events.at is not null order by events.at desc,events.id,events.label,events.unit limit 10
  ) m;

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
    'latest',recent->0,'recent',recent
  );
end;
$$;


revoke all on function operations_internal.paired_countable(uuid,uuid),
  public.operations_set_hq_operator_tasks_v3(uuid,uuid,text,boolean,boolean,boolean,boolean,boolean,boolean),
  public.operations_paired_count_item(text,text,uuid),
  public.operations_paired_submit_count(text,text,uuid,text,uuid,uuid,text,numeric,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_set_hq_operator_tasks_v3(uuid,uuid,text,boolean,boolean,boolean,boolean,boolean,boolean) to authenticated;
grant execute on function public.operations_paired_count_item(text,text,uuid),
  public.operations_paired_submit_count(text,text,uuid,text,uuid,uuid,text,numeric,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
