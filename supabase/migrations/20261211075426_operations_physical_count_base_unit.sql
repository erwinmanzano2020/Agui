-- Alternate packages with a factor of 1 do not set whole-number rules for stock.
create or replace function operations_internal.physical_count_products(p_house uuid, p_branch uuid)
returns table (id uuid, name text, sku text, unit text, expected numeric, whole boolean, mixed boolean)
language sql stable set search_path = '' as $$
  with balances as (
    select d.product, sum(d.quantity) as expected, min(d.unit) as unit, count(distinct d.unit)>1 as mixed
    from operations_internal.stock_deltas d where d.house_id=p_house and d.branch_id=p_branch group by d.product
  )
  select hi.id, i.name, hi.sku, selected.unit, coalesce(b.expected,0),
    exists(select 1 from operations_internal.receiving_units u where (u.house_id,u.house_item_id)=(hi.house_id,hi.id)
      and u.base_unit=selected.unit and u.factor=1 and u.whole
      and lower(u.label)=lower(selected.unit)),
    coalesce(b.mixed,false)
  from public.house_items hi join public.items i on i.id=hi.item_id
  left join balances b on b.product=hi.id
  cross join lateral (select coalesce(b.unit, (select r.unit from operations_internal.receipts r
      where (r.house_id,r.house_item_id)=(hi.house_id,hi.id) order by r.received_at,r.request_id limit 1),
    nullif(trim(i.uom),''),'Unit') as unit) selected
  where hi.house_id=p_house and (not i.operations_only or i.house_id=p_house)
    and not exists(select 1 from operations_internal.archived_products a where (a.house_id,a.product_id)=(hi.house_id,hi.id));
$$;
