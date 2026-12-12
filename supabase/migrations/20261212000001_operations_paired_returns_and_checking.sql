-- Paired Return Stock and independent For Checking access reuse the device credential.
alter table operations_internal.hq_dispatcher_pins
  add column can_return boolean not null default false,
  add column can_check_return boolean not null default false;

alter table operations_internal.hq_returns
  alter column received_by drop not null,
  add column station_device_id uuid,
  add column operator_employee_id uuid,
  add column operator_name text,
  add unique (house_id,id,release_id,branch_id),
  add foreign key (house_id,station_device_id,branch_id)
    references operations_internal.hq_station_devices(house_id,id,branch_id),
  add constraint return_actor_source check (
    (received_by is not null and station_device_id is null and operator_employee_id is null and operator_name is null)
    or (received_by is null and station_device_id is not null and operator_employee_id is not null and operator_name is not null)
  );

create table operations_internal.hq_return_decisions (
  house_id uuid not null,
  id uuid not null,
  return_id uuid not null,
  release_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  station_device_id uuid not null,
  operator_employee_id uuid not null,
  operator_name text not null,
  decided_at timestamptz not null default clock_timestamp(),
  reason text not null check (length(trim(reason)) between 1 and 240),
  restocked numeric not null check (restocked >= 0 and restocked = trunc(restocked,3)),
  written_off numeric not null check (written_off >= 0 and written_off = trunc(written_off,3)),
  check (restocked + written_off > 0),
  primary key (house_id,id),
  foreign key (house_id,return_id,release_id,branch_id)
    references operations_internal.hq_returns(house_id,id,release_id,branch_id),
  foreign key (house_id,return_id,product_id)
    references operations_internal.hq_return_lines(house_id,return_id,product_id),
  foreign key (house_id,station_device_id,branch_id)
    references operations_internal.hq_station_devices(house_id,id,branch_id)
);
create index hq_return_decisions_line on operations_internal.hq_return_decisions(house_id,return_id,product_id);
create index hq_return_decisions_recent on operations_internal.hq_return_decisions(house_id,decided_at desc,id);
alter table operations_internal.hq_return_decisions enable row level security;
revoke all on operations_internal.hq_return_decisions from public,anon,authenticated,service_role;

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
  where l.restocked > 0
  union all
  select d.house_id,d.branch_id,d.product_id,s.unit,d.restocked
  from operations_internal.hq_return_decisions d
  join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(d.house_id,d.release_id,d.product_id)
  where d.restocked > 0;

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
    when 'return' then credential.can_return when 'check_return' then credential.can_check_return end,false)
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

create function public.operations_set_hq_operator_tasks_v2(
  p_house uuid,p_employee uuid,p_pin text,p_send boolean,p_receive boolean,p_process boolean,p_return boolean,p_check_return boolean
) returns boolean language plpgsql security definer set search_path='' as $$
declare employee_branch uuid;
begin
  perform operations_internal.require_hq_owner(p_house);
  if p_send is null or p_receive is null or p_process is null or p_return is null or p_check_return is null then
    raise invalid_parameter_value using message='Choose station permissions.';
  end if;
  if not (p_send or p_receive or p_process or p_return or p_check_return) then
    delete from operations_internal.hq_dispatcher_pins where (house_id,employee_id)=(p_house,p_employee);
    return true;
  end if;
  select e.branch_id into employee_branch from public.employees e
    where (e.house_id,e.id)=(p_house,p_employee) and lower(e.status)='active' for share;
  if employee_branch is null then raise insufficient_privilege using message='Choose active staff assigned to a branch.'; end if;
  if p_pin is null then
    update operations_internal.hq_dispatcher_pins set can_send=p_send,can_receive=p_receive,can_process=p_process,
      can_return=p_return,can_check_return=p_check_return
    where (house_id,employee_id,branch_id)=(p_house,p_employee,employee_branch);
    if not found then raise invalid_parameter_value using message='Enter a six-digit personal PIN for this branch.'; end if;
  else
    if p_pin !~ '^[0-9]{6}$' then raise invalid_parameter_value using message='Enter a six-digit personal PIN.'; end if;
    insert into operations_internal.hq_dispatcher_pins(house_id,employee_id,branch_id,pin_hash,can_send,can_receive,can_process,can_return,can_check_return)
    values(p_house,p_employee,employee_branch,extensions.crypt(p_pin,extensions.gen_salt('bf',10)),p_send,p_receive,p_process,p_return,p_check_return)
    on conflict (house_id,employee_id) do update
    set branch_id=excluded.branch_id,pin_hash=excluded.pin_hash,can_send=excluded.can_send,
      can_receive=excluded.can_receive,can_process=excluded.can_process,can_return=excluded.can_return,can_check_return=excluded.can_check_return,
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
        'canCheckReturn',coalesce(p.can_check_return,false)) order by e.full_name),'[]')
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

create function operations_internal.hq_return_details(p_house uuid,p_release uuid,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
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
    where (r.house_id,r.id)=(p_house,p_release) and (p_branch is null or r.branch_id=p_branch)
  );
end;
$$;

create function operations_internal.post_hq_return(
  p_house uuid,p_release uuid,p_request uuid,p_reason text,p_lines jsonb,
  p_actor uuid,p_device uuid,p_branch uuid,p_employee uuid,p_name text
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  source operations_internal.hq_releases;
  prior operations_internal.hq_returns;
  line record;
  stock_line operations_internal.hq_release_lines;
  already_returned numeric;
begin
  p_reason:=trim(p_reason);
  if p_request is null or p_reason is null or length(p_reason) not between 1 and 240
    or jsonb_typeof(p_lines) is distinct from 'array' then raise invalid_parameter_value using message='Check the return reason and quantities.'; end if;
  if jsonb_array_length(p_lines) not between 1 and 50 then raise invalid_parameter_value using message='Check the return reason and quantities.'; end if;

  -- Serialize all partial returns against this release before checking the remainder.
  select * into source from operations_internal.hq_releases where (house_id,id)=(p_house,p_release) and (p_branch is null or branch_id=p_branch) for update;
  if not found then raise insufficient_privilege using message='Original release unavailable'; end if;
  insert into operations_internal.hq_returns(house_id,id,release_id,branch_id,received_by,reason,request_lines,station_device_id,operator_employee_id,operator_name)
  values(p_house,p_request,p_release,source.branch_id,p_actor,p_reason,p_lines,p_device,p_employee,p_name) on conflict do nothing;
  if not found then
    select * into prior from operations_internal.hq_returns where (house_id,id)=(p_house,p_request);
    if (prior.release_id,prior.received_by,prior.reason,prior.request_lines,prior.station_device_id,prior.operator_employee_id) is not distinct from (p_release,p_actor,p_reason,p_lines,p_device,p_employee)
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

create or replace function public.operations_hq_return_history(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'release',r.release_id,'at',r.received_at,
      'branch',b.name,'destination',s.destination_name,'reason',r.reason,
      'receiver',coalesce(r.operator_name,nullif(trim(e.display_name),''),'Inventory manager'),'items',(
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


-- Keep the existing callable signature and preserve new grants at the current branch.
create or replace function public.operations_set_hq_operator_tasks(
  p_house uuid,p_employee uuid,p_pin text,p_send boolean,p_receive boolean,p_process boolean
) returns boolean language plpgsql security definer set search_path='' as $$
declare credential operations_internal.hq_dispatcher_pins;
begin
  perform operations_internal.require_hq_owner(p_house);
  select p.* into credential from public.employees e
    join operations_internal.hq_dispatcher_pins p on (p.house_id,p.employee_id,p.branch_id)=(e.house_id,e.id,e.branch_id)
    where (e.house_id,e.id)=(p_house,p_employee);
  return public.operations_set_hq_operator_tasks_v2(p_house,p_employee,p_pin,p_send,p_receive,p_process,
    coalesce(credential.can_return,false),coalesce(credential.can_check_return,false));
end;
$$;

create or replace function public.operations_hq_return_details(p_house uuid,p_release uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return operations_internal.hq_return_details(p_house,p_release,null);
end;
$$;

create or replace function public.operations_record_hq_return(p_house uuid,p_release uuid,p_request uuid,p_reason text,p_lines jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  return operations_internal.post_hq_return(
    p_house,p_release,p_request,p_reason,p_lines,operations_internal.require_hq_manager(p_house),null,null,null,null);
end;
$$;

create function public.operations_paired_returns(p_slug text,p_session text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
begin
  if station.id is null then return null; end if;
  return (
    with operators as (
      select e.id,e.full_name as name,p.can_return,p.can_check_return
      from operations_internal.hq_dispatcher_pins p
      join public.employees e on (e.house_id,e.id,e.branch_id)=(p.house_id,p.employee_id,p.branch_id)
      where (p.house_id,p.branch_id)=(station.house_id,station.branch_id) and lower(e.status)='active'
    )
    select jsonb_build_object(
      'receivers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id)
        from operators where can_return),'[]'),
      'checkers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id)
        from operators where can_check_return),'[]'),
      'queue',case when exists(select 1 from operators where can_check_return) then (
        select coalesce(jsonb_agg(jsonb_build_object(
          'receipt',r.id,'release',r.release_id,'product',l.product_id,'name',s.product_name,'unit',s.unit,
          'pending',l.held-resolved.quantity,'reason',r.reason,'at',r.received_at,
          'destination',rel.destination_name,'whole',config.whole
        ) order by r.received_at,r.id,s.line_order),'[]')
        from operations_internal.hq_returns r
        join operations_internal.hq_return_lines l on (l.house_id,l.return_id)=(r.house_id,r.id)
        join operations_internal.hq_releases rel on (rel.house_id,rel.id)=(r.house_id,r.release_id)
        join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(l.house_id,l.release_id,l.product_id)
        cross join lateral operations_internal.physical_count_units(s.house_id,s.product_id,s.unit) config
        cross join lateral (
          select coalesce(sum(d.restocked+d.written_off),0) as quantity from operations_internal.hq_return_decisions d
          where (d.house_id,d.return_id,d.product_id)=(l.house_id,l.return_id,l.product_id)
        ) resolved
        where (r.house_id,r.branch_id)=(station.house_id,station.branch_id) and l.held>resolved.quantity and config.code='base'
      ) else '[]'::jsonb end
    )
  );
end;
$$;

create function public.operations_paired_find_releases(p_slug text,p_session text,p_query text,p_release uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
begin
  if station.id is null or not exists (
    select 1 from operations_internal.hq_dispatcher_pins p
    join public.employees e on (e.house_id,e.id,e.branch_id)=(p.house_id,p.employee_id,p.branch_id)
    where (p.house_id,p.branch_id)=(station.house_id,station.branch_id) and p.can_return and lower(e.status)='active'
  ) then return null; end if;
  if p_release is not null then
    return jsonb_build_object('detail',operations_internal.hq_return_details(station.house_id,p_release,station.branch_id));
  end if;
  p_query:=lower(left(trim(coalesce(p_query,'')),80));
  return jsonb_build_object('releases',(
    select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'destination',r.destination_name,'at',r.released_at)
      order by r.released_at desc,r.id),'[]')
    from (
      select r.* from operations_internal.hq_releases r
      where (r.house_id,r.branch_id)=(station.house_id,station.branch_id)
        and (p_query='' or left(r.id::text,length(p_query))=p_query or strpos(lower(r.destination_name),p_query)>0)
        and exists (
          select 1 from operations_internal.hq_release_lines l
          where (l.house_id,l.release_id)=(r.house_id,r.id)
            and l.quantity > (select coalesce(sum(x.restocked+x.held),0) from operations_internal.hq_return_lines x
              where (x.house_id,x.release_id,x.product_id)=(l.house_id,l.release_id,l.product_id))
        )
      order by r.released_at desc,r.id limit 30
    ) r
  ));
end;
$$;

create function public.operations_paired_record_return(
  p_slug text,p_session text,p_employee uuid,p_pin text,p_release uuid,p_request uuid,p_reason text,p_lines jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  operator jsonb;
  receipt uuid;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  operator:=operations_internal.verify_station_operator(station.house_id,station.branch_id,p_employee,p_pin,'return');
  if operator->>'status'<>'ok' then return operator; end if;
  receipt:=operations_internal.post_hq_return(station.house_id,p_release,p_request,p_reason,p_lines,
    null,station.id,station.branch_id,p_employee,operator->>'name');
  return jsonb_build_object('status','saved','id',receipt);
end;
$$;

create function public.operations_paired_decide_return(
  p_slug text,p_session text,p_employee uuid,p_pin text,p_return uuid,p_product uuid,p_request uuid,
  p_restocked numeric,p_written_off numeric,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  operator jsonb;
  line operations_internal.hq_return_lines;
  prior operations_internal.hq_return_decisions;
  stock_unit text;
  resolved numeric;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  operator:=operations_internal.verify_station_operator(station.house_id,station.branch_id,p_employee,p_pin,'check_return');
  if operator->>'status'<>'ok' then return operator; end if;
  p_reason:=trim(p_reason);
  if p_request is null or p_reason is null or length(p_reason) not between 1 and 240
    or p_restocked is null or p_written_off is null
    or p_restocked::text in ('NaN','Infinity','-Infinity') or p_written_off::text in ('NaN','Infinity','-Infinity')
    or p_restocked<0 or p_written_off<0 or p_restocked+p_written_off<=0
    or p_restocked<>trunc(p_restocked,3) or p_written_off<>trunc(p_written_off,3) then
    raise invalid_parameter_value using message='Enter a quantity to restock or write off and a reason.';
  end if;

  select l.* into line from operations_internal.hq_return_lines l
  join operations_internal.hq_returns r on (r.house_id,r.id)=(l.house_id,l.return_id)
  where (l.house_id,l.return_id,l.product_id,r.branch_id)=(station.house_id,p_return,p_product,station.branch_id)
    and l.held>0 for update of l;
  if not found then raise insufficient_privilege using message='This held item is unavailable at this branch.'; end if;
  select d.* into prior from operations_internal.hq_return_decisions d where (d.house_id,d.id)=(station.house_id,p_request);
  if found then
    if (prior.return_id,prior.product_id,prior.station_device_id,prior.operator_employee_id,prior.restocked,prior.written_off,prior.reason)
      is not distinct from (p_return,p_product,station.id,p_employee,p_restocked,p_written_off,p_reason)
    then return jsonb_build_object('status','saved','id',p_request); end if;
    raise unique_violation using message='This checking reference is already in use.';
  end if;
  select coalesce(sum(d.restocked+d.written_off),0) into resolved from operations_internal.hq_return_decisions d
    where (d.house_id,d.return_id,d.product_id)=(station.house_id,p_return,p_product);
  if resolved+p_restocked+p_written_off>line.held then
    raise check_violation using message='The pending quantity changed. Go back and reopen this item.';
  end if;

  perform 1 from public.house_items i where (i.house_id,i.id)=(station.house_id,p_product) for update;
  select s.unit into strict stock_unit from operations_internal.hq_release_lines s
    where (s.house_id,s.release_id,s.product_id)=(station.house_id,line.release_id,p_product);
  if (p_restocked<>trunc(p_restocked) or p_written_off<>trunc(p_written_off)) and exists (
    select 1 from operations_internal.physical_count_units(station.house_id,p_product,stock_unit) where code='base' and whole
  ) then raise invalid_parameter_value using message='Enter whole numbers for this item.'; end if;
  if p_restocked>0 and exists (
    select 1 from operations_internal.stock_deltas s
    where (s.house_id,s.branch_id,s.product)=(station.house_id,station.branch_id,p_product) and s.unit<>stock_unit
  ) then raise check_violation using message='The stock unit changed. Check this item before restocking it.'; end if;

  insert into operations_internal.hq_return_decisions(house_id,id,return_id,release_id,branch_id,product_id,
    station_device_id,operator_employee_id,operator_name,reason,restocked,written_off)
  values(station.house_id,p_request,p_return,line.release_id,station.branch_id,p_product,station.id,p_employee,
    operator->>'name',p_reason,p_restocked,p_written_off);
  return jsonb_build_object('status','saved','id',p_request);
end;
$$;

create function public.operations_hq_return_decision_history(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',d.id,'receipt',d.return_id,'release',d.release_id,'at',d.decided_at,'branch',b.name,
      'destination',r.destination_name,'checker',d.operator_name,'reason',d.reason,
      'name',s.product_name,'unit',s.unit,'restocked',d.restocked,'writtenOff',d.written_off
    ) order by d.decided_at desc,d.id),'[]')
    from (select * from operations_internal.hq_return_decisions where house_id=p_house order by decided_at desc,id limit 50) d
    join operations_internal.hq_releases r on (r.house_id,r.id)=(d.house_id,d.release_id)
    join operations_internal.hq_release_lines s on (s.house_id,s.release_id,s.product_id)=(d.house_id,d.release_id,d.product_id)
    join public.branches b on (b.house_id,b.id)=(d.house_id,d.branch_id)
  );
end;
$$;

revoke all on function operations_internal.hq_return_details(uuid,uuid,uuid),
  operations_internal.post_hq_return(uuid,uuid,uuid,text,jsonb,uuid,uuid,uuid,uuid,text)
  from public,anon,authenticated,service_role;
revoke all on function public.operations_set_hq_operator_tasks_v2(uuid,uuid,text,boolean,boolean,boolean,boolean,boolean),
  public.operations_hq_return_decision_history(uuid),public.operations_paired_returns(text,text),
  public.operations_paired_find_releases(text,text,text,uuid),
  public.operations_paired_record_return(text,text,uuid,text,uuid,uuid,text,jsonb),
  public.operations_paired_decide_return(text,text,uuid,text,uuid,uuid,uuid,numeric,numeric,text)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_set_hq_operator_tasks_v2(uuid,uuid,text,boolean,boolean,boolean,boolean,boolean),
  public.operations_hq_return_decision_history(uuid) to authenticated;
grant execute on function public.operations_paired_returns(text,text),public.operations_paired_find_releases(text,text,text,uuid),
  public.operations_paired_record_return(text,text,uuid,text,uuid,uuid,text,jsonb),
  public.operations_paired_decide_return(text,text,uuid,text,uuid,uuid,uuid,numeric,numeric,text) to anon,authenticated;
notify pgrst,'reload schema';
