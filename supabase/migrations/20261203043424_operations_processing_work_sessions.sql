alter table operations_internal.processing_templates
  add column stages text[] not null default '{}';

create table operations_internal.processing_work (
  house_id uuid not null,
  id uuid not null,
  branch_id uuid not null,
  template uuid,
  name text not null check (char_length(name) between 1 and 100),
  started_by uuid not null,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  revision integer not null default 0,
  status text not null default 'open' check (status in ('open','finished','cancelled')),
  primary key (house_id,id),
  foreign key (house_id,branch_id) references public.branches(house_id,id),
  foreign key (house_id,template) references operations_internal.processing_templates(house_id,id)
);
create index processing_work_recent on operations_internal.processing_work(house_id,status,changed_at desc);

create table operations_internal.processing_work_events (
  house_id uuid not null,
  work_id uuid not null,
  request_id uuid not null,
  sequence integer not null,
  action text not null check (action in ('progress','ready','complete','return','cancel')),
  stage text not null,
  note text not null,
  actor uuid not null,
  processors text[] not null,
  payload jsonb not null,
  recorded_at timestamptz not null default now(),
  primary key (house_id,work_id,request_id),
  unique (house_id,work_id,sequence),
  foreign key (house_id,work_id) references operations_internal.processing_work(house_id,id)
);

create table operations_internal.processing_work_lines (
  house_id uuid not null,
  work_id uuid not null,
  request_id uuid not null,
  product uuid not null,
  product_name text not null,
  unit text not null,
  kind text not null check (kind in ('hold','return','ready')),
  quantity numeric not null check (quantity>0),
  entered_display text not null,
  primary key (house_id,work_id,request_id,kind,product),
  foreign key (house_id,work_id,request_id)
    references operations_internal.processing_work_events(house_id,work_id,request_id),
  foreign key (house_id,product) references public.house_items(house_id,id)
);
create index processing_work_lines_stock on operations_internal.processing_work_lines(house_id,product,work_id);

alter table operations_internal.processing_work enable row level security;
alter table operations_internal.processing_work_events enable row level security;
alter table operations_internal.processing_work_lines enable row level security;
revoke all on operations_internal.processing_work,operations_internal.processing_work_events,
  operations_internal.processing_work_lines from public,anon,authenticated,service_role;

-- Every entry is a change to available stock. An open batch's held materials are reported separately.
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
  join operations_internal.processing_work w on (w.house_id,w.id)=(l.house_id,l.work_id);

create view operations_internal.processing_held as
  select house_id,work_id,product,unit,sum(case when kind='hold' then quantity else -quantity end) as quantity
  from operations_internal.processing_work_lines
  where kind in ('hold','return')
  group by house_id,work_id,product,unit
  having sum(case when kind='hold' then quantity else -quantity end)>0;
revoke all on operations_internal.processing_held from public,anon,authenticated,service_role;

create function operations_internal.create_staged_template(
  p_house uuid,p_name text,p_output uuid,p_materials uuid[],p_stages text[]
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_id uuid;
  v_stages text[];
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_stages is null or cardinality(p_stages)>10 or exists(select 1 from unnest(p_stages) s
    where s is null or char_length(trim(s)) not between 1 and 50)
    or (select count(distinct lower(trim(s))) from unnest(p_stages) s)<>cardinality(p_stages) then
    raise invalid_parameter_value using message='Enter up to ten different stage names.';
  end if;
  v_stages:=array(select trim(s) from unnest(p_stages) with ordinality as t(s,n) order by n);
  v_id:=operations_internal.create_processing_template(p_house,p_name,p_output,p_materials);
  update operations_internal.processing_templates set stages=v_stages where house_id=p_house and id=v_id;
  return v_id;
end;
$$;

create function operations_internal.get_processing_work(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_data jsonb := operations_internal.get_processing(p_house);
  v_actor uuid := public.current_entity_id();
  v_branches uuid[]:=array(select id from operations_internal.receiving_branches(
    p_house,v_actor,operations_internal.access(p_house,v_actor)));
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
        'actor',coalesce(nullif(trim(actor.display_name),''),'Signed-in staff'),'recorded_at',e.recorded_at,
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

create function operations_internal.change_processing_work(
  p_house uuid,p_work uuid,p_request uuid,p_branch uuid,p_template uuid,p_name text,
  p_revision integer,p_action text,p_inputs jsonb,p_outputs jsonb,p_people jsonb,p_stage text,p_note text
)
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=public.current_entity_id();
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
  if auth.uid() is null or not exists(select 1 from operations_internal.receiving_branches(
    p_house,v_actor,operations_internal.access(p_house,v_actor)) b where b.id=p_branch) then
    raise insufficient_privilege using message='Processing branch access required.';
  end if;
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
    insert into operations_internal.processing_work(house_id,id,branch_id,template,name,started_by)
    values(p_house,p_work,p_branch,p_template,v_title,v_actor) on conflict do nothing;
  end if;
  select * into v_work from operations_internal.processing_work
    where house_id=p_house and id=p_work and branch_id=p_branch for update;
  if not found or v_work.template is distinct from p_template then
    raise invalid_parameter_value using message='Batch unavailable in this branch.';
  end if;
  select * into v_prior from operations_internal.processing_work_events
    where house_id=p_house and work_id=p_work and request_id=p_request;
  if found then
    if v_prior.payload is distinct from v_payload or v_prior.actor is distinct from v_actor then
      raise unique_violation using message='This save reference was already used.';
    end if;
    return v_work.revision;
  end if;
  if v_work.status<>'open' or v_work.revision<>p_revision then
    raise sqlstate '40001' using message='This batch has changed. Reopen it to see the latest progress.';
  end if;

  select array_agg(coalesce(roster.name,nullif(trim(entry.value->>'name'),'')) order by entry.ordinality) into v_names
  from jsonb_array_elements(p_people) with ordinality entry
  left join operations_internal.processing_people(p_house,v_actor) roster on roster.id=entry.value->>'id'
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

  insert into operations_internal.processing_work_events(house_id,work_id,request_id,sequence,action,stage,note,actor,processors,payload)
  values(p_house,p_work,p_request,p_revision+1,p_action,v_stage,v_note,v_actor,v_names,v_payload);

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

create function public.operations_get_processing_work(p_house uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select operations_internal.get_processing_work(p_house);
$$;
create function public.operations_create_staged_processing_template(
  p_house uuid,p_name text,p_output uuid,p_materials uuid[],p_stages text[]
)
returns uuid language sql security invoker set search_path='' as $$
  select operations_internal.create_staged_template(p_house,p_name,p_output,p_materials,p_stages);
$$;
create function public.operations_change_processing_work(
  p_house uuid,p_work uuid,p_request uuid,p_branch uuid,p_template uuid,p_name text,
  p_revision integer,p_action text,p_inputs jsonb,p_outputs jsonb,p_people jsonb,p_stage text,p_note text
)
returns integer language sql security invoker set search_path='' as $$
  select operations_internal.change_processing_work(
    p_house,p_work,p_request,p_branch,p_template,p_name,p_revision,p_action,p_inputs,p_outputs,p_people,p_stage,p_note);
$$;

revoke execute on function operations_internal.get_processing_work(uuid),
  operations_internal.create_staged_template(uuid,text,uuid,uuid[],text[]),
  operations_internal.change_processing_work(uuid,uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,text,text),
  public.operations_get_processing_work(uuid),public.operations_create_staged_processing_template(uuid,text,uuid,uuid[],text[]),
  public.operations_change_processing_work(uuid,uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,text,text)
  from public,anon,authenticated,service_role;
grant execute on function operations_internal.get_processing_work(uuid),
  operations_internal.create_staged_template(uuid,text,uuid,uuid[],text[]),
  operations_internal.change_processing_work(uuid,uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,text,text),
  public.operations_get_processing_work(uuid),public.operations_create_staged_processing_template(uuid,text,uuid,uuid[],text[]),
  public.operations_change_processing_work(uuid,uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,text,text)
  to authenticated;

create or replace function operations_internal.can_delete_product(p_house uuid,p_product uuid,p_item uuid)
returns boolean language sql stable set search_path='' as $$
  select not exists(select 1 from operations_internal.receipts where house_id=p_house and house_item_id=p_product)
    and not exists(select 1 from operations_internal.hq_release_lines where house_id=p_house and product_id=p_product)
    and not exists(select 1 from operations_internal.processing_lines where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.processing_work_lines where house_id=p_house and product=p_product)
    and not exists(select 1 from operations_internal.processing_templates where house_id=p_house and output=p_product)
    and not exists(select 1 from operations_internal.processing_materials where house_id=p_house and product=p_product)
    and not exists(select 1 from public.item_barcodes where item_id=p_item)
    and not exists(select 1 from public.house_items where item_id=p_item and (house_id,id)<>(p_house,p_product));
$$;

create function operations_internal.guard_processing_archive()
returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select 1 from operations_internal.processing_held h
    join operations_internal.processing_work w on (w.house_id,w.id)=(h.house_id,h.work_id)
    where h.house_id=new.house_id and h.product=new.product_id and w.status='open') then
    raise invalid_parameter_value using message='This product is in an open processing batch.';
  end if;
  return new;
end;
$$;
revoke execute on function operations_internal.guard_processing_archive() from public,anon,authenticated,service_role;
create trigger processing_archive_guard before insert on operations_internal.archived_products
  for each row execute function operations_internal.guard_processing_archive();

create function operations_internal.get_processing_held_stock(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (
    select coalesce(jsonb_agg(to_jsonb(row) order by row.branch_name,row.product_name,row.batch_name),'[]'::jsonb)
    from (
      select w.id as batch_id,w.name as batch_name,b.name as branch_name,h.product as product_id,i.name as product_name,
        h.quantity,h.unit
      from operations_internal.processing_held h
      join operations_internal.processing_work w on (w.house_id,w.id)=(h.house_id,h.work_id)
      join public.branches b on (b.house_id,b.id)=(w.house_id,w.branch_id)
      join public.house_items hi on (hi.house_id,hi.id)=(h.house_id,h.product)
      join public.items i on i.id=hi.item_id
      where h.house_id=p_house and w.status='open'
    ) row
  );
end;
$$;
create function public.operations_get_processing_held_stock(p_house uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select operations_internal.get_processing_held_stock(p_house);
$$;
revoke execute on function operations_internal.get_processing_held_stock(uuid),public.operations_get_processing_held_stock(uuid)
  from public,anon,authenticated,service_role;
grant execute on function operations_internal.get_processing_held_stock(uuid),public.operations_get_processing_held_stock(uuid)
  to authenticated;

notify pgrst,'reload schema';
