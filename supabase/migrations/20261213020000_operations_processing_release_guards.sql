create or replace function public.operations_confirm_planning_supply(
  p_house uuid,p_branch uuid,p_product uuid,p_request uuid,p_kind text,p_day date,p_quantity numeric,p_reference text,p_batch uuid
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=operations_internal.require_hq_manager(p_house);
  today date:=(statement_timestamp() at time zone 'Asia/Manila')::date;
  stock_unit text;
  batch operations_internal.processing_work;
  existing operations_internal.planning_confirmed_supply;
  ready_before numeric:=0;
begin
  if not exists(select 1 from public.branches b where (b.house_id,b.id)=(p_house,p_branch)) then raise insufficient_privilege; end if;
  p_reference:=trim(p_reference);
  select s.* into existing from operations_internal.planning_confirmed_supply s where (s.house_id,s.id)=(p_house,p_request);
  if found then
    if (existing.branch_id,existing.product_id,existing.kind,existing.batch_id,existing.expected_on,existing.quantity,existing.confirmed_by)
      is not distinct from (p_branch,p_product,p_kind,p_batch,p_day,p_quantity,actor)
      and (p_kind='batch' or existing.reference=p_reference) then return true; end if;
    raise unique_violation using message='This confirmation was already used. Refresh the planning view.';
  end if;
  if p_request is null or p_day is null or p_day<today or p_day>today+366 or p_quantity is null
    or p_quantity not between 0.001 and 100000000 or p_quantity<>trunc(p_quantity,3)
    or p_kind is null or p_kind not in ('delivery','batch') or (p_kind='batch')<>(p_batch is not null) then
    raise invalid_parameter_value using message='Check the type, confirmed date, and quantity.';
  end if;
  select p->>'unit' into stock_unit from jsonb_array_elements(operations_internal.hq_catalog(p_house)) p
    where p->>'id'=p_product::text;
  if not found then raise insufficient_privilege; end if;
  if p_quantity<>trunc(p_quantity) and exists(select 1 from operations_internal.physical_count_units(p_house,p_product,stock_unit) where code='base' and whole) then
    raise invalid_parameter_value using message='Enter a whole quantity for this item.';
  end if;
  if p_kind='batch' then
    select w.* into batch from operations_internal.processing_work w
    where (w.house_id,w.branch_id,w.id)=(p_house,p_branch,p_batch) and w.status='open' for share;
    if not found then raise check_violation using message='Choose an open batch from this branch.'; end if;
    if batch.template is not null and not (p_product=any(batch.allowed_outputs)) then
      raise check_violation using message='Choose an eligible output for this batch.';
    end if;
    p_reference:=batch.name;
    select coalesce(sum(quantity),0) into ready_before from operations_internal.processing_work_lines l
    where (l.house_id,l.work_id,l.product,l.unit)=(p_house,p_batch,p_product,stock_unit) and l.kind='ready';
  end if;
  if p_reference is null or length(p_reference) not between 1 and 100 then
    raise invalid_parameter_value using message='Enter a short supplier or delivery reference.';
  end if;
  insert into operations_internal.planning_confirmed_supply(house_id,branch_id,id,product_id,kind,batch_id,expected_on,unit,quantity,
    ready_at_confirmation,reference,confirmed_by)
  values(p_house,p_branch,p_request,p_product,p_kind,p_batch,p_day,stock_unit,p_quantity,ready_before,p_reference,actor)
  on conflict (house_id,id) do nothing;
  if found then return true; end if;
  select s.* into strict existing from operations_internal.planning_confirmed_supply s where (s.house_id,s.id)=(p_house,p_request);
  if (existing.branch_id,existing.product_id,existing.kind,existing.batch_id,existing.expected_on,existing.unit,existing.quantity,
      existing.reference,existing.confirmed_by)
    is not distinct from (p_branch,p_product,p_kind,p_batch,p_day,stock_unit,p_quantity,p_reference,actor) then return true; end if;
  raise unique_violation using message='This confirmation was already used. Refresh the planning view.';
end;
$$;

-- Catalog edits can also update manual links in the same transaction. Validate the final choices.
create function operations_internal.check_scheduled_output_after_catalog_edit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from operations_internal.processing_schedule s
    where (s.house_id,s.product)=(new.house_id,new.product_id)
      and s.cancelled_at is null
      and not exists (
        select 1 from operations_internal.processing_work w where (w.house_id,w.id)=(s.house_id,s.id)
      )
      and not (s.product=any(operations_internal.template_items(s.house_id,s.template,'output')))
  ) then
    raise invalid_parameter_value using message='This output is needed by a scheduled batch.';
  end if;
  return null;
end;
$$;

revoke all on function operations_internal.check_scheduled_output_after_catalog_edit() from public,anon,authenticated,service_role;

create constraint trigger check_scheduled_output_after_catalog_edit
after update of group_id,form on operations_internal.catalog_variants
deferrable initially deferred for each row
when ((old.group_id,lower(trim(old.form))) is distinct from (new.group_id,lower(trim(new.form))))
execute function operations_internal.check_scheduled_output_after_catalog_edit();

notify pgrst,'reload schema';
