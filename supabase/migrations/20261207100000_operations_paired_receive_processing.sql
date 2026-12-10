-- Send, Receive, and Processing grant independent capabilities on the paired branch.
alter table operations_internal.hq_dispatcher_pins
  add column can_send boolean not null default true,
  add column can_receive boolean not null default false,
  add column can_process boolean not null default false;

alter table operations_internal.deliveries
  alter column received_by drop not null,
  add column station_device_id uuid,
  add column operator_employee_id uuid,
  add column operator_name text,
  add foreign key (house_id,station_device_id,branch_id)
    references operations_internal.hq_station_devices(house_id,id,branch_id),
  add constraint delivery_actor_source check (
    (received_by is not null and station_device_id is null and operator_employee_id is null and operator_name is null)
    or (received_by is null and station_device_id is not null and operator_employee_id is not null and operator_name is not null)
  );

alter table operations_internal.receipts
  alter column received_by drop not null,
  add constraint receipt_actor_source check (received_by is not null or delivery_id is not null);

alter table operations_internal.processing_work
  alter column started_by drop not null,
  add column station_device_id uuid,
  add column operator_employee_id uuid,
  add column operator_name text,
  add foreign key (house_id,station_device_id,branch_id)
    references operations_internal.hq_station_devices(house_id,id,branch_id),
  add constraint processing_work_actor_source check (
    (started_by is not null and station_device_id is null and operator_employee_id is null and operator_name is null)
    or (started_by is null and station_device_id is not null and operator_employee_id is not null and operator_name is not null)
  );

alter table operations_internal.processing_work_events
  alter column actor drop not null,
  add column station_device_id uuid,
  add column operator_employee_id uuid,
  add column operator_name text,
  add foreign key (house_id,station_device_id) references operations_internal.hq_station_devices(house_id,id),
  add constraint processing_event_actor_source check (
    (actor is not null and station_device_id is null and operator_employee_id is null and operator_name is null)
    or (actor is null and station_device_id is not null and operator_employee_id is not null and operator_name is not null)
  );

create function operations_internal.paired_station(p_slug text,p_session text,p_lock boolean)
returns operations_internal.hq_station_devices language plpgsql set search_path='' as $$
declare station operations_internal.hq_station_devices;
begin
  if p_session is null or p_session !~ '^[a-f0-9]{64}$' then return null; end if;
  select d.* into station from operations_internal.hq_station_devices d
    join public.houses h on h.id=d.house_id
    where h.slug=p_slug and d.session_hash=sha256(convert_to(p_session,'UTF8'))
      and d.revoked_at is null and d.session_expires>clock_timestamp();
  if p_lock and station.id is not null then
    -- Serialize posting with revocation and recheck the session after taking the row lock.
    select d.* into station from operations_internal.hq_station_devices d
      where (d.house_id,d.id)=(station.house_id,station.id)
        and d.session_hash=sha256(convert_to(p_session,'UTF8'))
        and d.revoked_at is null and d.session_expires>clock_timestamp() for share;
  end if;
  return station;
end;
$$;

create function operations_internal.verify_station_operator(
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
    when 'process' then credential.can_process end,false)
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

create function public.operations_set_hq_operator_tasks(
  p_house uuid,p_employee uuid,p_pin text,p_send boolean,p_receive boolean,p_process boolean
) returns boolean language plpgsql security definer set search_path='' as $$
declare employee_branch uuid;
begin
  perform operations_internal.require_hq_owner(p_house);
  if p_send is null or p_receive is null or p_process is null then
    raise invalid_parameter_value using message='Choose station permissions.';
  end if;
  if not (p_send or p_receive or p_process) then
    delete from operations_internal.hq_dispatcher_pins where (house_id,employee_id)=(p_house,p_employee);
    return true;
  end if;
  select e.branch_id into employee_branch from public.employees e
    where (e.house_id,e.id)=(p_house,p_employee) and lower(e.status)='active' for share;
  if employee_branch is null then raise insufficient_privilege using message='Choose active staff assigned to a branch.'; end if;
  if p_pin is null then
    update operations_internal.hq_dispatcher_pins set can_send=p_send,can_receive=p_receive,can_process=p_process
    where (house_id,employee_id,branch_id)=(p_house,p_employee,employee_branch);
    if not found then raise invalid_parameter_value using message='Enter a six-digit personal PIN for this branch.'; end if;
  else
    if p_pin !~ '^[0-9]{6}$' then raise invalid_parameter_value using message='Enter a six-digit personal PIN.'; end if;
    insert into operations_internal.hq_dispatcher_pins(house_id,employee_id,branch_id,pin_hash,can_send,can_receive,can_process)
    values(p_house,p_employee,employee_branch,extensions.crypt(p_pin,extensions.gen_salt('bf',10)),p_send,p_receive,p_process)
    on conflict (house_id,employee_id) do update
    set branch_id=excluded.branch_id,pin_hash=excluded.pin_hash,can_send=excluded.can_send,
      can_receive=excluded.can_receive,can_process=excluded.can_process,failures=0,locked_until=null;
  end if;
  return true;
end;
$$;

create or replace function public.operations_hq_device_release(
  p_slug text,p_session text,p_dispatcher uuid,p_pin text,p_destination uuid,p_request uuid,p_lines jsonb,p_handoff jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  operator jsonb;
  release_id uuid;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  operator:=operations_internal.verify_station_operator(station.house_id,station.branch_id,p_dispatcher,p_pin,'send');
  if operator->>'status'<>'ok' then return operator; end if;
  release_id:=operations_internal.post_hq_release(station.house_id,station.branch_id,p_destination,p_request,
    p_lines,p_handoff,null,station.id,p_dispatcher,operator->>'name');
  return jsonb_build_object('status','released','id',release_id);
end;
$$;


-- Keep the existing dispatch contract available to station sessions already open during rollout.
create function public.operations_hq_device_release_checked(
  p_slug text,p_session text,p_dispatcher uuid,p_pin text,p_destination uuid,p_request uuid,p_lines jsonb,p_handoff jsonb
) returns jsonb language plpgsql set search_path='' as $$
begin
  if jsonb_typeof(p_handoff) is distinct from 'object' or p_handoff->>'checked_by' is distinct from p_dispatcher::text then
    raise invalid_parameter_value using message='The staff member who checked the stock must release it with their own PIN.';
  end if;
  return public.operations_hq_device_release(p_slug,p_session,p_dispatcher,p_pin,p_destination,p_request,p_lines,p_handoff);
end;
$$;

revoke all on function public.operations_hq_device_release_checked(text,text,uuid,text,uuid,uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_hq_device_release_checked(text,text,uuid,text,uuid,uuid,jsonb,jsonb)
  to anon,authenticated;

create or replace function public.operations_hq_device_setup(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_owner(p_house);
  return jsonb_build_object(
    'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name),'[]')
      from public.branches b where b.house_id=p_house),
    'people',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',e.id,'name',e.full_name,'branch',e.branch_id,'enabled',p.employee_id is not null,'send',coalesce(p.can_send,false),
        'receive',coalesce(p.can_receive,false),'process',coalesce(p.can_process,false)) order by e.full_name),'[]')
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

create or replace function public.operations_get_hq_device(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare device operations_internal.hq_station_devices%rowtype;
begin
  if p_session is null or p_session !~ '^[a-f0-9]{64}$' then return null; end if;
  select d.* into device from operations_internal.hq_station_devices d join public.houses h on h.id=d.house_id
  where h.slug=p_slug and d.session_hash=sha256(convert_to(p_session,'UTF8'))
    and d.revoked_at is null and d.session_expires>now();
  if not found then return null; end if;
  return jsonb_build_object(
    'branding',(select jsonb_build_object('name',coalesce(nullif(trim(h.brand_name),''),h.name),
      'logoUrl',h.logo_url,'theme',coalesce(t.theme,'pine'))
      from public.houses h left join operations_internal.house_brand_themes t on t.house_id=h.id
      where h.id=device.house_id),
    'label',device.label, 'can_manage',false, 'releases','[]'::jsonb,
    'branches',(select jsonb_build_array(jsonb_build_object('id',b.id,'name',b.name))
      from public.branches b where (b.house_id,b.id)=(device.house_id,device.branch_id)),
    'people',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]')
      from operations_internal.hq_release_people(device.house_id,device.branch_id,null,device.id) p),
    'dispatchers',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name) order by e.full_name,e.id),'[]')
      from operations_internal.hq_dispatcher_pins p join public.employees e
        on (e.house_id,e.id,e.branch_id)=(p.house_id,p.employee_id,p.branch_id)
      where (p.house_id,p.branch_id)=(device.house_id,device.branch_id) and lower(e.status)='active' and p.can_send),
    'destinations',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by d.name),'[]')
      from operations_internal.hq_destinations d where d.house_id=device.house_id),
    'products',(select coalesce(jsonb_agg(item.value order by item.ordinality),'[]')
      from jsonb_array_elements(operations_internal.hq_picker_catalog(device.house_id,operations_internal.hq_catalog(device.house_id)))
        with ordinality item
      where not exists(select 1 from operations_internal.processing_only_products restricted
        where (restricted.house_id,restricted.product)=(device.house_id,(item.value->>'id')::uuid))),
    'balances',(select coalesce(jsonb_agg(to_jsonb(balance)),'[]') from (
      select d.branch_id,d.product as house_item_id,d.unit,sum(d.quantity) as quantity
      from operations_internal.stock_deltas d where (d.house_id,d.branch_id)=(device.house_id,device.branch_id)
      group by d.branch_id,d.product,d.unit
    ) balance)
  );
end;
$$;

create function operations_internal.post_processing_work(
  p_house uuid,p_work uuid,p_request uuid,p_branch uuid,p_template uuid,p_name text,
  p_revision integer,p_action text,p_inputs jsonb,p_outputs jsonb,p_people jsonb,p_stage text,p_note text,
  p_actor uuid,p_device uuid,p_employee uuid,p_employee_name text
)
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_work operations_internal.processing_work%rowtype;
  v_template operations_internal.processing_templates%rowtype;
  v_prior operations_internal.processing_work_events%rowtype;
  v_payload jsonb;
  v_names text[];
  v_product uuid;
  v_line record;
  v_unit text;
  v_name text;
  v_amount numeric;
  v_display text;
  v_converted jsonb;
  v_available numeric;
  v_kind text;
  v_has_ready boolean;
  v_stage text:=coalesce(trim(p_stage),'');
  v_note text:=coalesce(trim(p_note),'');
  v_title text:=coalesce(nullif(trim(p_name),''),'Custom processing');
begin
  if p_work is null or p_request is null or p_revision is null or p_revision<0
    or coalesce(p_action,'') not in ('progress','ready','complete','return','cancel')
    or char_length(v_title)>100 or char_length(v_stage)>50 or char_length(v_note)>400
    or jsonb_typeof(p_inputs) is distinct from 'array' or jsonb_typeof(p_outputs) is distinct from 'array'
    or jsonb_typeof(p_people) is distinct from 'array' then
    raise invalid_parameter_value using message='Check the batch details.';
  end if;
  if jsonb_array_length(p_inputs)>30 or jsonb_array_length(p_outputs)>30 or jsonb_array_length(p_people) not between 1 and 20
    or exists(select 1 from jsonb_array_elements(p_inputs||p_outputs) line
      where coalesce(line->>'product','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or jsonb_typeof(line->'entries') is distinct from 'object')
    or (select count(distinct line->>'product') from jsonb_array_elements(p_inputs||p_outputs) line)
      <>jsonb_array_length(p_inputs)+jsonb_array_length(p_outputs) then
    raise invalid_parameter_value using message='Choose different products for each material and output, and name the processors.';
  end if;
  v_payload:=jsonb_build_object('revision',p_revision,'action',p_action,'inputs',p_inputs,'outputs',p_outputs,
    'people',p_people,'stage',v_stage,'note',v_note,'name',v_title);
  if p_template is not null then
    select * into v_template from operations_internal.processing_templates where house_id=p_house and id=p_template;
    if not found then raise invalid_parameter_value using message='Choose a processing template.'; end if;
    v_title:=v_template.name;
    if v_stage<>'' and cardinality(v_template.stages)>0 and not v_stage=any(v_template.stages) then
      raise invalid_parameter_value using message='Choose a stage from the template.';
    end if;
  end if;
  if p_revision=0 and p_action in ('progress','complete') then
    insert into operations_internal.processing_work(house_id,id,branch_id,template,name,started_by,station_device_id,operator_employee_id,operator_name)
    values(p_house,p_work,p_branch,p_template,v_title,p_actor,p_device,p_employee,p_employee_name) on conflict do nothing;
  end if;
  select * into v_work from operations_internal.processing_work
    where house_id=p_house and id=p_work and branch_id=p_branch for update;
  if not found or v_work.template is distinct from p_template then
    raise invalid_parameter_value using message='Batch unavailable in this branch.';
  end if;
  select * into v_prior from operations_internal.processing_work_events
    where house_id=p_house and work_id=p_work and request_id=p_request;
  if found then
    if v_prior.payload is distinct from v_payload or (v_prior.actor,v_prior.station_device_id,v_prior.operator_employee_id)
      is distinct from (p_actor,p_device,p_employee) then
      raise unique_violation using message='This save reference was already used.';
    end if;
    return v_work.revision;
  end if;
  if v_work.status<>'open' or v_work.revision<>p_revision then
    raise sqlstate '40001' using message='This batch has changed. Reopen it to see the latest progress.';
  end if;

  select array_agg(coalesce(roster.name,nullif(trim(entry.value->>'name'),'')) order by entry.ordinality) into v_names
  from jsonb_array_elements(p_people) with ordinality entry
  left join lateral (
    select person.id,person.name from operations_internal.processing_people(p_house,p_actor) person where p_device is null
    union all
    select person.id,person.name from operations_internal.hq_release_people(p_house,p_branch,null,p_device) person where p_device is not null
  ) roster on roster.id=entry.value->>'id'
  where (entry.value ? 'id' and roster.id is not null and not (entry.value ? 'name'))
    or (not (entry.value ? 'id') and jsonb_typeof(entry.value->'name')='string'
        and char_length(trim(entry.value->>'name')) between 1 and 100);
  if coalesce(cardinality(v_names),0)<>jsonb_array_length(p_people) then
    raise invalid_parameter_value using message='Check the processor names.';
  end if;
  select exists(select 1 from operations_internal.processing_work_lines
    where house_id=p_house and work_id=p_work and kind='ready') into v_has_ready;
  if (p_action in ('progress','return','cancel') and jsonb_array_length(p_outputs)>0)
    or (p_action in ('ready','cancel') and jsonb_array_length(p_inputs)>0)
    or (p_action='ready' and jsonb_array_length(p_outputs)=0)
    or (p_action='progress' and jsonb_array_length(p_inputs)=0 and v_stage='' and v_note='')
    or (p_action='return' and jsonb_array_length(p_inputs)=0)
    or (p_action in ('return','cancel') and v_has_ready) then
    raise invalid_parameter_value using message='Check the selected action. Held materials can be returned before any output is ready.';
  end if;
  -- There must be a material on a batch before it can produce stock.
  if p_action in ('ready','complete') and jsonb_array_length(p_inputs)=0 and not v_has_ready
    and not exists(select 1 from operations_internal.processing_held h where h.house_id=p_house and h.work_id=p_work) then
    raise invalid_parameter_value using message='Record the materials used first.';
  end if;
  if p_action='complete' and jsonb_array_length(p_outputs)=0 and not v_has_ready and v_note='' then
    raise invalid_parameter_value using message='Enter the finished output or explain why this batch yielded none.';
  end if;

  insert into operations_internal.processing_work_events(house_id,work_id,request_id,sequence,action,stage,note,actor,processors,payload,station_device_id,operator_employee_id,operator_name)
  values(p_house,p_work,p_request,p_revision+1,p_action,v_stage,v_note,p_actor,v_names,v_payload,p_device,p_employee,p_employee_name);

  -- Lock each product in the order used by receipts and releases.
  for v_line in select * from (
    select (line->>'product')::uuid as product,line->'entries' as entries,
      case when p_action='return' then 'return' else 'hold' end as kind,null::numeric as amount
      from jsonb_array_elements(p_inputs) line
    union all
    select (line->>'product')::uuid,line->'entries','ready',null::numeric
      from jsonb_array_elements(p_outputs) line
    union all
    select h.product,null::jsonb,'return',h.quantity from operations_internal.processing_held h
      where p_action='cancel' and h.house_id=p_house and h.work_id=p_work
  ) lines order by product
  loop
    v_product:=v_line.product;
    select i.name,coalesce(nullif(trim(i.uom),''),'Unit') into v_name,v_unit
    from public.house_items hi join public.items i on i.id=hi.item_id
    where hi.house_id=p_house and hi.id=v_product and (not i.operations_only or i.house_id=p_house)
    for update of hi;
    if not found or (v_line.kind<>'return' and exists(select 1 from operations_internal.archived_products a
      where a.house_id=p_house and a.product_id=v_product)) then
      raise invalid_parameter_value using message='An item is archived or unavailable.';
    end if;
    if p_template is not null and ((v_line.kind='ready' and v_product<>v_template.output)
      or (v_line.kind='hold' and not exists(select 1 from operations_internal.processing_materials m
        where m.house_id=p_house and m.template=p_template and m.product=v_product))) then
      raise invalid_parameter_value using message='Choose an item that belongs to this template.';
    end if;
    if v_line.kind in ('hold','ready') and exists(select 1 from operations_internal.processing_work_lines l
      where l.house_id=p_house and l.work_id=p_work and l.product=v_product
        and l.kind=case when v_line.kind='ready' then 'hold' else 'ready' end) then
      raise invalid_parameter_value using message='Use distinct variants for a material and its finished output.';
    end if;

    select coalesce((select r.unit from operations_internal.receipts r
      where r.house_id=p_house and r.house_item_id=v_product limit 1),v_unit) into v_unit;
    v_kind:=v_line.kind;
    if v_line.amount is null then
      v_converted:=operations_internal.convert_stock_units(p_house,v_product,v_unit,v_line.entries);
      v_amount:=(v_converted->>'quantity')::numeric;
      v_display:=v_converted->>'display';
    else
      v_amount:=v_line.amount;
      v_display:=trim_scale(v_amount)::text||' '||v_unit;
    end if;
    if v_kind='hold' and v_amount>operations_internal.stock_on_hand(p_house,p_branch,v_product) then
      raise check_violation using message='Not enough available stock for '||v_name;
    elsif v_kind='return' then
      select h.quantity into v_available from operations_internal.processing_held h
      where h.house_id=p_house and h.work_id=p_work and h.product=v_product and h.unit=v_unit;
      if v_amount>coalesce(v_available,0) then
        raise check_violation using message='The batch does not hold that amount of '||v_name;
      end if;
    end if;
    insert into operations_internal.processing_work_lines(house_id,work_id,request_id,product,product_name,unit,kind,quantity,entered_display)
    values(p_house,p_work,p_request,v_product,v_name,v_unit,v_kind,v_amount,v_display);
  end loop;
  update operations_internal.processing_work set revision=p_revision+1,changed_at=now(),
    status=case p_action when 'complete' then 'finished' when 'cancel' then 'cancelled' else 'open' end
  where house_id=p_house and id=p_work;
  return p_revision+1;
end;
$$;

create function operations_internal.processing_work_payload(p_house uuid,v_data jsonb,v_branches uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  return v_data || jsonb_build_object(
    'templates',(select coalesce(jsonb_agg(entry.value || jsonb_build_object('stages',t.stages) order by entry.ordinality),'[]'::jsonb)
      from jsonb_array_elements(v_data->'templates') with ordinality entry
      join operations_internal.processing_templates t on t.house_id=p_house and t.id=(entry.value->>'id')::uuid),
    'balances',(select coalesce(jsonb_agg(to_jsonb(b)),'[]'::jsonb) from (
      select branch_id,product,unit,sum(quantity) as quantity from operations_internal.stock_deltas
      where house_id=p_house and branch_id=any(v_branches) group by branch_id,product,unit
    ) b),
    'work',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',w.id,'branch_id',w.branch_id,'template',w.template,'name',w.name,'revision',w.revision,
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


create or replace function operations_internal.change_processing_work(
  p_house uuid,p_work uuid,p_request uuid,p_branch uuid,p_template uuid,p_name text,
  p_revision integer,p_action text,p_inputs jsonb,p_outputs jsonb,p_people jsonb,p_stage text,p_note text
) returns integer language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.current_entity_id();
begin
  if auth.uid() is null or not exists(select 1 from operations_internal.receiving_branches(
    p_house,actor,operations_internal.access(p_house,actor)) b where b.id=p_branch)
  then raise insufficient_privilege using message='Processing branch access required.'; end if;
  return operations_internal.post_processing_work(p_house,p_work,p_request,p_branch,p_template,p_name,
    p_revision,p_action,p_inputs,p_outputs,p_people,p_stage,p_note,actor,null,null,null);
end;
$$;

create or replace function operations_internal.get_processing_work(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=public.current_entity_id();
begin
  return operations_internal.processing_work_payload(p_house,operations_internal.get_processing(p_house),
    array(select id from operations_internal.receiving_branches(p_house,actor,operations_internal.access(p_house,actor))));
end;
$$;

create function public.operations_get_paired_tasks(p_slug text,p_session text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
  receivers jsonb;
  processors jsonb;
  catalog jsonb;
  picker jsonb;
  production jsonb;
begin
  if station.id is null then return null; end if;
  select
    coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name) order by e.full_name,e.id)
      filter(where p.can_receive),'[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name) order by e.full_name,e.id)
      filter(where p.can_process),'[]'::jsonb)
  into receivers,processors from operations_internal.hq_dispatcher_pins p join public.employees e
    on (e.house_id,e.id,e.branch_id)=(p.house_id,p.employee_id,p.branch_id)
  where (p.house_id,p.branch_id)=(station.house_id,station.branch_id) and lower(e.status)='active';

  if jsonb_array_length(receivers)>0 or jsonb_array_length(processors)>0 then
    catalog:=operations_internal.hq_picker_catalog(station.house_id,operations_internal.hq_catalog(station.house_id));
    picker:=jsonb_build_object('can_manage',false,'products',catalog,
      'branches',(select jsonb_build_array(jsonb_build_object('id',b.id,'name',b.name))
        from public.branches b where (b.house_id,b.id)=(station.house_id,station.branch_id)));
  end if;

  if jsonb_array_length(processors)>0 then
    production:=operations_internal.processing_work_payload(station.house_id,picker || jsonb_build_object(
      'people',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]'::jsonb)
        from operations_internal.hq_release_people(station.house_id,station.branch_id,null,station.id) p),
      'templates',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'output',t.output,
        'materials',(select coalesce(jsonb_agg(m.product order by m.product),'[]'::jsonb)
          from operations_internal.processing_materials m where (m.house_id,m.template)=(t.house_id,t.id)))
        order by t.name),'[]'::jsonb)
        from operations_internal.processing_templates t where t.house_id=station.house_id),
      'history',operations_internal.processing_history(station.house_id,array[station.branch_id])),array[station.branch_id]);
  end if;
  return jsonb_build_object('receivers',receivers,'processors',processors,'receiving',
    case when jsonb_array_length(receivers)>0 then picker end,'processing',production);
end;
$$;

create function public.operations_hq_device_process(
  p_slug text,p_session text,p_employee uuid,p_pin text,p_work jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  operator jsonb;
  revision integer;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  operator:=operations_internal.verify_station_operator(station.house_id,station.branch_id,p_employee,p_pin,'process');
  if operator->>'status'<>'ok' then return operator; end if;
  if jsonb_typeof(p_work) is distinct from 'object' or p_work->>'p_branch' is distinct from station.branch_id::text then
    raise insufficient_privilege using message='This batch is outside the paired branch.';
  end if;
  revision:=operations_internal.post_processing_work(
    station.house_id,(p_work->>'p_work')::uuid,(p_work->>'p_request')::uuid,station.branch_id,
    (p_work->>'p_template')::uuid,p_work->>'p_name',(p_work->>'p_revision')::integer,p_work->>'p_action',
    p_work->'p_inputs',p_work->'p_outputs',p_work->'p_people',p_work->>'p_stage',p_work->>'p_note',
    null,station.id,p_employee,operator->>'name');
  return jsonb_build_object('status','saved','revision',revision);
end;
$$;



create function public.operations_hq_device_receive(
  p_slug text,p_session text,p_employee uuid,p_pin text,p_request uuid,p_lines jsonb,p_details jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  operator jsonb;
  details jsonb;
  saved operations_internal.deliveries;
  line record;
  product uuid;
  product_name text;
  base_unit text;
  converted jsonb;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  operator:=operations_internal.verify_station_operator(station.house_id,station.branch_id,p_employee,p_pin,'receive');
  if operator->>'status'<>'ok' then return operator; end if;

  if p_request is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise invalid_parameter_value using message='Enter products for the delivery.';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 50 or exists (
    select 1 from jsonb_array_elements(p_lines) entry
      where coalesce(entry->>'product','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or jsonb_typeof(entry->'entries') is distinct from 'object'
  ) or (select count(distinct entry->>'product') from jsonb_array_elements(p_lines) entry) <> jsonb_array_length(p_lines)
  then raise invalid_parameter_value using message='Use one line per product, up to 50 products.'; end if;

  details:=operations_internal.normalize_receiving_details(p_details);
  insert into operations_internal.deliveries(house_id,branch_id,id,lines,receiving_details,station_device_id,operator_employee_id,operator_name)
    values(station.house_id,station.branch_id,p_request,p_lines,details,station.id,p_employee,operator->>'name')
    on conflict(house_id,id) do nothing returning * into saved;
  if not found then
    select * into strict saved from operations_internal.deliveries where house_id=station.house_id and id=p_request;
    if (saved.branch_id,saved.station_device_id,saved.operator_employee_id,saved.lines,saved.receiving_details)
        is distinct from (station.branch_id,station.id,p_employee,p_lines,details)
    then raise unique_violation using message='Delivery reference already used.'; end if;
    return jsonb_build_object('status','received','id',p_request,'product_count',jsonb_array_length(saved.lines));
  end if;

  for line in select value,ordinality from jsonb_array_elements(p_lines) with ordinality order by value->>'product'
  loop
    product:=(line.value->>'product')::uuid;
    select i.name,coalesce(nullif(trim(i.uom),''),'Unit') into product_name,base_unit
    from public.house_items hi join public.items i on i.id=hi.item_id
    where (hi.house_id,hi.id)=(station.house_id,product) and (not i.operations_only or i.house_id=station.house_id)
    for update of hi;
    if not found or exists(select 1 from operations_internal.archived_products a
      where (a.house_id,a.product_id)=(station.house_id,product))
    then raise invalid_parameter_value using message='Product unavailable.', detail=product::text; end if;
    select coalesce((select r.unit from operations_internal.receipts r
      where (r.house_id,r.house_item_id)=(station.house_id,product) limit 1),base_unit) into base_unit;
    begin
      converted:=operations_internal.convert_stock_units(station.house_id,product,base_unit,line.value->'entries');
    exception when invalid_parameter_value then
      raise invalid_parameter_value using message='Check the amount or units for this product.', detail=product::text;
    end;
    insert into operations_internal.receipts(house_id,request_id,branch_id,house_item_id,product_name,
      unit,quantity,entered_quantities,entered_display,delivery_id,delivery_line,delivery_caption)
    values(station.house_id,gen_random_uuid(),station.branch_id,product,product_name,base_unit,
      (converted->>'quantity')::numeric,line.value->'entries',converted->>'display',p_request,line.ordinality,
      (select nullif(concat_ws(' · ',coalesce(nullif(trim(g.caption),''),nullif(g.section,g.category)),nullif(trim(h.sku),'')),'')
        from public.house_items h left join operations_internal.picker_groups g on (g.house_id,g.house_item_id)=(h.house_id,h.id)
        where (h.house_id,h.id)=(station.house_id,product)));
  end loop;
  return jsonb_build_object('status','received','id',p_request,'product_count',jsonb_array_length(p_lines));
end;
$$;

revoke all on function operations_internal.paired_station(text,text,boolean),
  operations_internal.verify_station_operator(uuid,uuid,uuid,text,text),
  operations_internal.post_processing_work(uuid,uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,text,text,uuid,uuid,uuid,text),
  operations_internal.processing_work_payload(uuid,jsonb,uuid[]),
  public.operations_set_hq_operator_tasks(uuid,uuid,text,boolean,boolean,boolean),
  public.operations_get_paired_tasks(text,text),
  public.operations_hq_device_process(text,text,uuid,text,jsonb),
  public.operations_hq_device_receive(text,text,uuid,text,uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_set_hq_operator_tasks(uuid,uuid,text,boolean,boolean,boolean) to authenticated;
grant execute on function public.operations_get_paired_tasks(text,text),
  public.operations_hq_device_process(text,text,uuid,text,jsonb),
  public.operations_hq_device_receive(text,text,uuid,text,uuid,jsonb,jsonb) to anon,authenticated;

notify pgrst, 'reload schema';
