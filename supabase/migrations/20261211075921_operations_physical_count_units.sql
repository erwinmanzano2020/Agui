-- Use the saved catalog conversions while retaining the existing base-stock count ledger.
create function operations_internal.physical_count_units(p_house uuid, p_product uuid, p_unit text)
returns table (code text, label text, factor numeric, whole boolean)
language sql stable set search_path='' as $$
  select u.code,u.label,u.factor,u.whole
  from operations_internal.receiving_units u
  where (u.house_id,u.house_item_id,u.base_unit)=(p_house,p_product,p_unit)
    and not (u.factor=1 and lower(u.label)=lower(p_unit))
  union all
  select 'base',p_unit,1,exists(select 1 from operations_internal.receiving_units u
    where (u.house_id,u.house_item_id,u.base_unit)=(p_house,p_product,p_unit)
      and u.factor=1 and lower(u.label)=lower(p_unit) and u.whole);
$$;

create function public.operations_physical_count_unit_workspace(p_house uuid,p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  workspace jsonb:=public.operations_physical_count_workspace(p_house,p_branch);
begin
  return jsonb_set(workspace,'{products}',coalesce((
    select jsonb_agg(p.value || jsonb_build_object('units',(
      select jsonb_agg(to_jsonb(u) order by u.factor desc,u.code='base',u.label,u.code)
      from operations_internal.physical_count_units(p_house,(p.value->>'id')::uuid,p.value->>'unit') u
    )) order by p.ordinality)
    from jsonb_array_elements(workspace->'products') with ordinality p
  ),'[]'::jsonb));
end;
$$;

create function public.operations_submit_physical_count_units(p_house uuid,p_branch uuid,p_count uuid,p_lines jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=public.current_entity_id();
  converted jsonb:='[]'::jsonb;
  prior operations_internal.physical_counts;
  line record;
  entry record;
  unit record;
  total numeric;
  amount numeric;
begin
  if auth.uid() is null or not exists(select 1 from operations_internal.receiving_branches(
    p_house,actor,operations_internal.access(p_house,actor)) where id=p_branch)
  then raise insufficient_privilege; end if;
  if p_count is null or jsonb_typeof(p_lines) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_lines) not between 1 and 500 then raise invalid_parameter_value; end if;
  -- Unit configuration and stock writes use the same product locks.
  perform 1 from public.house_items hi where hi.house_id=p_house and hi.id in (
    select l.product from jsonb_to_recordset(p_lines) l(product uuid)
  ) order by hi.id for update of hi;
  select * into prior from operations_internal.physical_counts where house_id=p_house and id=p_count;
  if found then
    if prior.branch_id=p_branch and prior.counted_by=actor then return p_count; end if;
    raise insufficient_privilege;
  end if;
  for line in select * from jsonb_to_recordset(p_lines) l(product uuid,unit text,expected numeric,entries jsonb) loop
    if jsonb_typeof(line.entries) is distinct from 'object' or line.entries='{}'::jsonb then raise invalid_parameter_value; end if;
    total:=0;
    for entry in select * from jsonb_each(line.entries) loop
      select * into unit from operations_internal.physical_count_units(p_house,line.product,line.unit) where code=entry.key;
      if not found or entry.value->'factor' is distinct from to_jsonb(unit.factor)
        or entry.value->'whole' is distinct from to_jsonb(unit.whole)
      then raise sqlstate 'OPC01' using message='Counting units changed. Reload the count.'; end if;
      if coalesce(entry.value->>'amount','') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise invalid_parameter_value; end if;
      amount:=(entry.value->>'amount')::numeric;
      if unit.whole and amount<>trunc(amount) then raise invalid_parameter_value; end if;
      total:=total+amount*unit.factor;
    end loop;
    if total>=1000000000 or total<>trunc(total,3) then raise invalid_parameter_value; end if;
    converted:=converted || jsonb_build_array(jsonb_build_object(
      'product',line.product,'unit',line.unit,'expected',line.expected,'counted',total));
  end loop;
  return public.operations_submit_physical_count(p_house,p_branch,p_count,converted);
end;
$$;

revoke all on function operations_internal.physical_count_units(uuid,uuid,text),
  public.operations_physical_count_unit_workspace(uuid,uuid),
  public.operations_submit_physical_count_units(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.operations_physical_count_unit_workspace(uuid,uuid),
  public.operations_submit_physical_count_units(uuid,uuid,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
