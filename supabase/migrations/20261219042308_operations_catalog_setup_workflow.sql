alter table operations_internal.catalog_choices
  add column archived boolean not null default false,
  drop constraint catalog_choices_kind_check,
  add constraint catalog_choices_kind_check
    check (kind in ('unit','department','category','brand','form','product_line'));

alter table operations_internal.catalog_groups
  add column archived boolean not null default false,
  add column tile_color text check (tile_color in ('green','blue','amber','violet','rose'));

create or replace function public.operations_catalog_choices(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'parent',c.parent,
    'label',c.label,'archived',c.archived) order by c.kind,c.parent,lower(c.label))
    from operations_internal.catalog_choices c where c.house_id=p_house),'[]'::jsonb);
end;
$$;

create or replace function public.operations_add_catalog_choice(p_house uuid,p_kind text,p_parent text,p_label text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  label_value text:=trim(p_label);
  scope_value text:=lower(trim(coalesce(p_parent,'')));
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_kind is null or p_kind not in ('unit','department','category','brand','form','product_line')
    or label_value is null or length(label_value) not between 1 and (case when p_kind='unit' then 30 else 80 end)
    or label_value ~ '[[:cntrl:]]' or length(scope_value)>80 or (p_kind<>'category' and scope_value<>'')
  then raise invalid_parameter_value using message='Check the option name and type.'; end if;
  perform 1 from public.houses where id=p_house for no key update;
  if scope_value<>'' and (not exists (
    select 1 from operations_internal.catalog_choices c where c.house_id=p_house and c.kind='department' and lower(c.label)=scope_value and not c.archived
    union all select 1 from operations_internal.catalog_groups g where g.house_id=p_house and lower(g.department)=scope_value
  ) or exists (select 1 from operations_internal.catalog_choices c
    where c.house_id=p_house and c.kind='department' and lower(c.label)=scope_value and c.archived))
  then raise invalid_parameter_value using message='Choose an active department in this workspace.'; end if;
  if exists (select 1 from operations_internal.catalog_choices c
    where (c.house_id,c.kind,c.parent,lower(c.label))=(p_house,p_kind,scope_value,lower(label_value)) and c.archived)
  then raise invalid_parameter_value using message='This option is archived. Restore it in Catalog Settings.'; end if;
  insert into operations_internal.catalog_choices(house_id,kind,parent,label,added_by)
  values(p_house,p_kind,scope_value,label_value,public.current_entity_id()) on conflict do nothing;
  return found;
end;
$$;

create function operations_internal.rename_picker_card(p_house uuid,p_group uuid,p_old text,p_new text)
returns void language sql set search_path='' as $$
  update operations_internal.picker_layouts l
  set revision=l.revision+1,
      cards=(select coalesce(jsonb_agg(
        case when card->>'key'=p_old then jsonb_set(card,'{key}',to_jsonb(p_new)) else card end
        order by position),'[]'::jsonb)
        from jsonb_array_elements(l.cards) with ordinality c(card,position)
        where card->>'key'<>p_old or not l.cards @> jsonb_build_array(jsonb_build_object('key',p_new)))
  where (l.house_id,l.group_key)=(p_house,p_group::text) and p_old<>p_new
    and l.cards @> jsonb_build_array(jsonb_build_object('key',p_old))
$$;

create function public.operations_change_catalog_choice(
  p_house uuid,p_kind text,p_parent text,p_label text,p_action text,p_target text
) returns void language plpgsql security definer set search_path='' as $$
declare
  source_key text:=lower(trim(p_label));
  scope_value text:=lower(trim(coalesce(p_parent,'')));
  target_label text:=trim(p_target);
  target_key text:=lower(target_label);
  saved_target operations_internal.catalog_choices%rowtype;
  existing_product_ids uuid[];
  card_change record;
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_action is null or p_action not in ('rename','merge','archive','restore')
    or p_kind is null or p_kind not in ('unit','department','category','brand','form','product_line')
    or source_key is null or length(source_key) not between 1 and (case when p_kind='unit' then 30 else 80 end)
    or source_key ~ '[[:cntrl:]]' or length(scope_value)>80 or (p_kind<>'category' and scope_value<>'')
  then raise invalid_parameter_value using message='Check the catalog option.'; end if;
  perform 1 from public.houses where id=p_house for no key update;

  if p_action in ('archive','restore') then
    insert into operations_internal.catalog_choices(house_id,kind,parent,label,added_by,archived)
    values(p_house,p_kind,scope_value,trim(p_label),public.current_entity_id(),p_action='archive')
    on conflict (house_id,kind,parent,lower(label)) do update set archived=excluded.archived;
    return;
  end if;

  if target_label is null or length(target_label) not between 1 and (case when p_kind='unit' then 30 else 80 end)
    or target_label ~ '[[:cntrl:]]' or (p_action='merge' and source_key=target_key) then
    raise invalid_parameter_value using message='Enter a valid replacement name.';
  end if;
  select * into saved_target from operations_internal.catalog_choices c
    where (c.house_id,c.kind,c.parent,lower(c.label))=(p_house,p_kind,scope_value,target_key);
  if (saved_target.label is not null and (saved_target.archived or (p_action='rename' and source_key<>target_key)))
    or (p_action='rename' and source_key<>target_key and (
      exists(select 1 from operations_internal.catalog_groups g where g.house_id=p_house and
        ((p_kind='department' and lower(g.department)=target_key)
         or (p_kind='category' and lower(g.department)=scope_value and lower(g.category)=target_key)))
      or exists(select 1 from operations_internal.catalog_variants v where v.house_id=p_house and
        lower(case p_kind when 'brand' then v.brand when 'form' then v.form when 'product_line' then v.product_line end)=target_key)
    ))
  then raise invalid_parameter_value using message='That name already exists. Choose Merge or restore the archived option.'; end if;
  if p_action='merge' and saved_target.label is not null then target_label:=saved_target.label; end if;

  -- Unit labels are reusable options. The ledger and each product's conversions retain their recorded units.
  if p_kind='department' then
    update operations_internal.catalog_groups g set department=target_label
      where g.house_id=p_house and lower(g.department)=source_key;
    if source_key<>target_key then
      insert into operations_internal.catalog_choices(house_id,kind,parent,label,added_by,archived)
        select p_house,'category',target_key,c.label,c.added_by,c.archived from operations_internal.catalog_choices c
        where (c.house_id,c.kind,c.parent)=(p_house,'category',source_key) on conflict do nothing;
      delete from operations_internal.catalog_choices c where (c.house_id,c.kind,c.parent)=(p_house,'category',source_key);
    end if;
  elsif p_kind='category' then
    update operations_internal.catalog_groups g set category=target_label
      where g.house_id=p_house and lower(g.department)=scope_value and lower(g.category)=source_key;
  elsif p_kind in ('brand','form','product_line') then
    select array_agg(v.product_id) into existing_product_ids from operations_internal.catalog_variants v
      where v.house_id=p_house and
        lower(case p_kind when 'brand' then v.brand when 'form' then v.form else v.product_line end)=source_key;
    for card_change in
      select distinct v.group_id,
        case when p_kind='brand' then 'brand:'||source_key
          else 'form:'||lower(concat_ws(' · ',v.form,size.label)) end as old_key,
        case when p_kind='brand' then 'brand:'||target_key
          else 'form:'||lower(concat_ws(' · ',target_label,case when lower(target_label) is distinct from lower(size.label) then size.label end)) end as new_key
      from operations_internal.catalog_variants v
      cross join lateral (select case when v.pack_size is not null then concat_ws(' ',trim_scale(v.pack_size),v.pack_unit)
        when lower(v.pack_format)='loose' then 'Loose' end as label) size
      where v.house_id=p_house and v.product_id=any(existing_product_ids) and p_kind in ('brand','form')
    loop
      perform operations_internal.rename_picker_card(p_house,card_change.group_id,card_change.old_key,card_change.new_key);
    end loop;
    update operations_internal.catalog_variants v
    set brand=case when p_kind='brand' then target_label else v.brand end,
        form=case when p_kind='form' then target_label else v.form end,
        product_line=case when p_kind='product_line' then target_label else v.product_line end,
        variant_key=jsonb_set(v.variant_key,
          array[case p_kind when 'brand' then '0' when 'form' then '1' else '6' end],to_jsonb(target_key))
    where v.house_id=p_house and v.product_id=any(existing_product_ids);
    if p_kind='form' then
      update operations_internal.processing_templates t
      set material_form=case when t.material_form=source_key then target_key else t.material_form end,
          output_form=case when t.output_form=source_key then target_key else t.output_form end
      where t.house_id=p_house and (t.material_form=source_key or t.output_form=source_key);
    end if;
    update public.items i set name=n.display
    from public.house_items hi join operations_internal.catalog_variants v on (v.house_id,v.product_id)=(hi.house_id,hi.id)
    join operations_internal.catalog_groups g on (g.house_id,g.id)=(v.house_id,v.group_id)
    cross join lateral (
      select case when v.product_line is not null then concat_ws(' · ',
        concat_ws(' ',nullif(v.brand,''),case when lower(v.form) not in ('','standard') then v.form end,v.product_line),
        case when v.pack_size is not null then concat_ws(' ',trim_scale(v.pack_size),v.pack_unit) end)
      else concat_ws(' · ',nullif(v.brand,''),g.name,nullif(v.form,''),
        nullif(concat_ws(' ',trim_scale(v.pack_size),nullif(v.pack_unit,''),nullif(v.pack_format,'')),'')) end as display
    ) n
    where hi.house_id=p_house and v.product_id=any(existing_product_ids) and i.id=hi.item_id and i.house_id=p_house
      and i.operations_only and v.auto_display_name;
  end if;
  if source_key<>target_key then
    insert into operations_internal.catalog_choices(house_id,kind,parent,label,added_by,archived)
    values(p_house,p_kind,scope_value,trim(p_label),public.current_entity_id(),true)
    on conflict(house_id,kind,parent,lower(label)) do update set archived=true;
  end if;
  insert into operations_internal.catalog_choices(house_id,kind,parent,label,added_by)
  values(p_house,p_kind,scope_value,target_label,public.current_entity_id())
  on conflict(house_id,kind,parent,lower(label)) do update set label=excluded.label,archived=false;
exception when unique_violation then
  raise invalid_parameter_value using message='This change would create matching groups or product variants. Resolve the duplicates first.';
end;
$$;

create or replace function operations_internal.get_catalog_groups(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'department',g.department,'category',g.category,
    'name',g.name,'card_by',g.card_by,'archived',g.archived,'tile_color',g.tile_color,'version',g.xmin::text)
    order by g.department,g.category,g.name) from operations_internal.catalog_groups g where g.house_id=p_house),'[]'::jsonb);
end;
$$;

create function public.operations_save_catalog_group(p_house uuid,p_id uuid,p_version text,p_info jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  group_id uuid;
  previous_name text;
  department_label text:=trim(coalesce(p_info->>'department',''));
  category_label text:=trim(p_info->>'category');
  group_label text:=trim(p_info->>'name');
  mode text:=p_info->>'card_by';
  color text:=nullif(p_info->>'tile_color','');
  hidden boolean:=coalesce((p_info->>'archived')='true',false);
begin
  perform operations_internal.require_hq_manager(p_house);
  if category_label is null or length(category_label) not between 1 and 80
    or group_label is null or length(group_label) not between 1 and 80 or length(department_label)>80
    or concat(department_label,category_label,group_label) ~ '[[:cntrl:]]'
    or mode is null or mode not in ('item','brand','form','pack') or color not in ('green','blue','amber','violet','rose')
  then raise invalid_parameter_value using message='Check the group name, category, and tile settings.'; end if;
  perform 1 from public.houses where id=p_house for no key update;
  if p_id is null then
    insert into operations_internal.catalog_groups(house_id,department,category,name,card_by,tile_color)
    values(p_house,department_label,category_label,group_label,mode,color) returning id into group_id;
  else
    select g.name into previous_name from operations_internal.catalog_groups g
    where (g.house_id,g.id)=(p_house,p_id) and g.xmin::text=p_version;
    update operations_internal.catalog_groups g
    set department=department_label,category=category_label,name=group_label,card_by=mode,tile_color=color,archived=hidden
    where (g.house_id,g.id)=(p_house,p_id) and g.xmin::text=p_version returning g.id into group_id;
    if not found then raise invalid_parameter_value using message='This group changed. Reload before saving.'; end if;
    perform operations_internal.rename_picker_card(p_house,group_id,'item:'||lower(previous_name),'item:'||lower(group_label));
  end if;
  return group_id;
exception when unique_violation then
  raise invalid_parameter_value using message='This product group already exists in that department and category.';
end;
$$;

create function operations_internal.require_active_variant_group()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  previous_group uuid;
  previous_brand text;
  previous_form text;
  previous_line text;
begin
  if tg_op='UPDATE' then
    previous_group:=old.group_id;
    previous_brand:=old.brand;
    previous_form:=old.form;
    previous_line:=old.product_line;
  end if;
  if new.group_id is distinct from previous_group and exists(
    select 1 from operations_internal.catalog_groups g where (g.house_id,g.id)=(new.house_id,new.group_id) and g.archived
  )
  then raise invalid_parameter_value using message='Choose an active product group.'; end if;
  if exists (select 1 from operations_internal.catalog_choices c where c.house_id=new.house_id and c.archived and (
    (c.kind='brand' and lower(c.label)=lower(new.brand) and lower(new.brand) is distinct from lower(previous_brand))
    or (c.kind='form' and lower(c.label)=lower(new.form) and lower(new.form) is distinct from lower(previous_form))
    or (c.kind='product_line' and lower(c.label)=lower(new.product_line) and lower(new.product_line) is distinct from lower(previous_line))
  )) then raise invalid_parameter_value using message='Restore the archived catalog option or choose another value.'; end if;
  return new;
end;
$$;
-- The editor upserts variants, so check the resulting group after the insert or update.
create trigger require_active_variant_group after insert or update of group_id,brand,form,product_line on operations_internal.catalog_variants
for each row execute function operations_internal.require_active_variant_group();

create or replace function operations_internal.picker_layout_payload(p_house uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'can_edit',coalesce(auth.uid() is not null and operations_internal.access(p_house,public.current_entity_id())='manage',false),
    'groups',coalesce(jsonb_object_agg(l.group_key,jsonb_build_object('revision',l.revision,'cards',l.cards)),'{}'::jsonb),
    'group_order',(select jsonb_build_object('revision',o.revision,'keys',o.group_keys)
      from operations_internal.picker_group_orders o where o.house_id=p_house),
    'group_colors',coalesce((select jsonb_object_agg(g.id,g.tile_color)
      from operations_internal.catalog_groups g where g.house_id=p_house and g.tile_color is not null),'{}'::jsonb))
  from operations_internal.picker_layouts l where l.house_id=p_house;
$$;

revoke all on function public.operations_change_catalog_choice(uuid,text,text,text,text,text),
  public.operations_save_catalog_group(uuid,uuid,text,jsonb), operations_internal.require_active_variant_group(),
  operations_internal.rename_picker_card(uuid,uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_change_catalog_choice(uuid,text,text,text,text,text),
  public.operations_save_catalog_group(uuid,uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
