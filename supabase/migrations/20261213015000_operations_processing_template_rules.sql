-- Rules can include future variants; a batch retains the resolved choices and brand rule used when started.
alter table operations_internal.catalog_variants add column supply_method text
  check (supply_method in ('purchased','in_house','both'));
alter table operations_internal.processing_templates
  add column material_group uuid, add column material_form text,
  add column output_group uuid, add column output_form text,
  add column same_brand boolean not null default false,
  add column min_output numeric check (min_output>0 and min_output<=1000000 and scale(min_output)<=3),
  add column duration_days integer check (duration_days between 0 and 90),
  add foreign key(house_id,material_group) references operations_internal.catalog_groups(house_id,id),
  add foreign key(house_id,output_group) references operations_internal.catalog_groups(house_id,id);
alter table operations_internal.processing_work add column brand_snapshot jsonb;

create function public.operations_create_processing_template_rules(
  p_house uuid,p_name text,p_output uuid,p_materials uuid[],p_stages text[],
  p_match_material uuid,p_match_output boolean,p_same_brand boolean,p_min_output numeric,p_duration integer
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  template_id uuid;
  material operations_internal.catalog_variants;
  output operations_internal.catalog_variants;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_match_material is not null then
    select * into material from operations_internal.catalog_variants where (house_id,product_id)=(p_house,p_match_material);
    if not found or nullif(trim(material.form),'') is null or not(p_match_material=any(p_materials)) then
      raise invalid_parameter_value using message='Choose a selected material variant with a product group and form.'; end if;
  end if;
  if p_match_output then
    select * into output from operations_internal.catalog_variants where (house_id,product_id)=(p_house,p_output);
    if not found or nullif(trim(output.form),'') is null then
      raise invalid_parameter_value using message='Choose an output variant with a product group and form.'; end if;
  end if;
  if p_match_material is not null and p_match_output and (material.group_id,lower(trim(material.form)))=(output.group_id,lower(trim(output.form))) then
    raise invalid_parameter_value using message='Material and output must use different group or form rules.'; end if;
  template_id:=operations_internal.create_staged_template(p_house,p_name,p_output,p_materials,p_stages);
  update operations_internal.processing_templates t
  set material_group=material.group_id,material_form=lower(trim(material.form)),output_group=output.group_id,
    output_form=lower(trim(output.form)),same_brand=p_same_brand,min_output=p_min_output,duration_days=p_duration
  where (t.house_id,t.id)=(p_house,template_id);
  return template_id;
end;
$$;
revoke all on function public.operations_create_processing_template_rules(uuid,text,uuid,uuid[],text[],uuid,boolean,boolean,numeric,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_create_processing_template_rules(uuid,text,uuid,uuid[],text[],uuid,boolean,boolean,numeric,integer)
  to authenticated;

create or replace function operations_internal.template_items(p_house uuid,p_template uuid,p_role text)
returns uuid[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(product order by product),'{}') from (
    select m.product from operations_internal.processing_materials m
    where (m.house_id,m.template)=(p_house,p_template) and p_role='material'
    union
    select t.output from operations_internal.processing_templates t
    where (t.house_id,t.id)=(p_house,p_template) and p_role='output'
    union
    select x.product from operations_internal.processing_variant_links x
    where (x.house_id,x.template,x.role)=(p_house,p_template,p_role)
    union
    select v.product_id from operations_internal.catalog_variants v
    join operations_internal.processing_templates t on (t.house_id,t.id)=(v.house_id,p_template)
    where v.house_id=p_house and
      (v.group_id,lower(trim(v.form)))=(
        case when p_role='material' then t.material_group else t.output_group end,
        case when p_role='material' then t.material_form else t.output_form end)
      and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(v.house_id,v.product_id))
      and not exists(select 1 from operations_internal.processing_variant_links x
        where (x.house_id,x.template,x.product)=(v.house_id,p_template,v.product_id) and x.role<>p_role)
  ) linked;
$$;

create or replace function operations_internal.snapshot_template_items()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.template is not null then
    new.allowed_materials:=operations_internal.template_items(new.house_id,new.template,'material');
    new.allowed_outputs:=operations_internal.template_items(new.house_id,new.template,'output');
    if exists(select 1 from operations_internal.processing_templates t where (t.house_id,t.id)=(new.house_id,new.template) and t.same_brand) then
      new.brand_snapshot := (select coalesce(jsonb_object_agg(v.product_id,lower(trim(v.brand))),'{}')
        from operations_internal.catalog_variants v where v.house_id=new.house_id
          and v.product_id=any(new.allowed_materials||new.allowed_outputs));
    end if;
  end if;
  return new;
end;
$$;

create or replace function operations_internal.post_processing_work(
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
    if v_line.kind='ready' and v_work.brand_snapshot is not null and (
      nullif(v_work.brand_snapshot->>v_product::text,'') is null or
      not exists (
        select 1 from operations_internal.processing_held l
        where (l.house_id,l.work_id)=(p_house,p_work) and l.quantity>0
          and v_work.brand_snapshot->>l.product::text=v_work.brand_snapshot->>v_product::text
        union all
        select 1 from jsonb_array_elements(p_inputs) m
        where v_work.brand_snapshot->>(m->>'product')=v_work.brand_snapshot->>v_product::text
      )) then raise invalid_parameter_value using message='Choose an output with the same brand as a material in this batch.'; end if;
    if p_template is not null and (
      (v_line.kind='ready' and not v_product=any(v_work.allowed_outputs))
      or (v_line.kind='hold' and not v_product=any(v_work.allowed_materials))) then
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

create or replace function operations_internal.processing_work_payload(p_house uuid,v_data jsonb,v_branches uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  return v_data || jsonb_build_object(
    'templates',(select coalesce(jsonb_agg(entry.value || jsonb_build_object('stages',t.stages,'materials',operations_internal.template_items(p_house,t.id,'material'),
        'outputs',operations_internal.template_items(p_house,t.id,'output'),
        'minOutput',t.min_output,'durationDays',t.duration_days) order by entry.ordinality),'[]'::jsonb)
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

create or replace function public.operations_product_template_choices(p_house uuid,p_product uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return jsonb_build_object('source',(select supply_method from operations_internal.catalog_variants
    where (house_id,product_id)=(p_house,p_product)),
    'templates',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,
    'materialGroup',t.material_group,'materialForm',t.material_form,'outputGroup',t.output_group,'outputForm',t.output_form,'role',
    case when t.output=p_product then 'output'
      when exists(select 1 from operations_internal.processing_materials m where (m.house_id,m.template,m.product)=(p_house,t.id,p_product)) then 'material'
      else x.role end,
    'fixed',t.output is not distinct from p_product or exists(select 1 from operations_internal.processing_materials m
      where (m.house_id,m.template,m.product)=(p_house,t.id,p_product))) order by t.name),'[]')
    from operations_internal.processing_templates t left join operations_internal.processing_variant_links x
      on (x.house_id,x.template,x.product)=(t.house_id,t.id,p_product)
    where t.house_id=p_house));
end;
$$;

create or replace function public.operations_save_catalog_with_templates(
  p_house uuid,p_product uuid,p_version text,p_info jsonb,p_whole boolean,p_units jsonb,p_links jsonb
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  saved uuid;
begin
  if p_version is null then
    saved:=public.operations_create_catalog_variant(p_house,p_product,(p_info-'supply_method'),p_whole,p_units);
  else
    perform public.operations_edit_catalog_variant(p_house,p_product,p_version,(p_info-'supply_method'),p_whole,p_units);
    saved:=p_product;
  end if;
  if p_info ? 'supply_method' then
    update operations_internal.catalog_variants set supply_method=nullif(p_info->>'supply_method','')
    where (house_id,product_id)=(p_house,saved);
  end if;
  perform operations_internal.save_product_template_links(p_house,saved,p_links);
  return saved;
end;
$$;

notify pgrst,'reload schema';
