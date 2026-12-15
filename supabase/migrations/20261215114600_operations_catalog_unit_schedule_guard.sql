-- A scheduled output retains its original stock unit until the schedule is cancelled.
create or replace function operations_internal.correct_empty_catalog_stock_unit(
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
    or exists(select 1 from operations_internal.processing_schedule q where (q.house_id,q.product)=(p_house,p_product)
      and q.cancelled_at is null)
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
