-- Exercise signed-in lifecycle and stock RPCs. Fixtures roll back.
begin;
create temp table lifecycle_test as
select h.id house_id, b.id branch_id, h.guild_id, h.house_type,
  gen_random_uuid() owner_id, gen_random_uuid() staff_id,
  gen_random_uuid() other_house, gen_random_uuid() other_owner,
  gen_random_uuid() shared_item, gen_random_uuid() local_link, gen_random_uuid() other_link,
  gen_random_uuid() barcode_item, gen_random_uuid() barcode_product
from public.houses h join public.branches b on b.house_id = h.id
where h.slug = 'agui-local-hr' and b.name = 'Main Branch';
insert into public.entities(id, display_name)
select owner_id, 'Lifecycle QA Owner' from lifecycle_test
union all select staff_id, 'Lifecycle QA Staff' from lifecycle_test
union all select other_owner, 'Lifecycle QA Other Owner' from lifecycle_test;
insert into public.houses(id, guild_id, slug, name, house_type)
select other_house, guild_id, 'lifecycle-qa-' || other_house, 'Lifecycle QA House', house_type from lifecycle_test;
insert into public.house_roles(house_id, entity_id, role)
select house_id, owner_id, 'house_owner' from lifecycle_test
union all select house_id, staff_id, 'house_staff' from lifecycle_test
union all select other_house, other_owner, 'house_owner' from lifecycle_test;
insert into public.items(id, name, uom) select shared_item, 'Lifecycle QA Shared', 'piece' from lifecycle_test;
insert into public.house_items(id, house_id, item_id)
select local_link, house_id, shared_item from lifecycle_test
union all select other_link, other_house, shared_item from lifecycle_test;
insert into public.items(id, house_id, name, uom, operations_only, allow_in_pos, is_sellable)
select barcode_item, house_id, 'Lifecycle QA Barcode', 'piece', true, false, false from lifecycle_test;
insert into public.house_items(id, house_id, item_id)
select barcode_product, house_id, barcode_item from lifecycle_test;
insert into public.item_barcodes(item_id, barcode)
select barcode_item, 'lifecycle-qa-' || barcode_item from lifecycle_test;
grant select on lifecycle_test to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.operations_change_product_lifecycle(uuid,uuid,text)', 'EXECUTE')
    or has_table_privilege('authenticated', 'operations_internal.archived_products', 'SELECT') then
    raise exception 'Lifecycle grants are too broad';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t lifecycle_test%rowtype;
  used_product uuid;
  unused_product uuid;
  unused_item uuid := gen_random_uuid();
  destination uuid;
  receipt_id uuid := gen_random_uuid();
  release_id uuid := gen_random_uuid();
  release_draft jsonb;
  data jsonb;
begin
  select * into strict t from lifecycle_test;
  perform set_config('request.jwt.claim.sub', t.owner_id::text, true);
  used_product := public.operations_add_product(t.house_id, gen_random_uuid(), 'Lifecycle QA Used', 'piece', null);
  unused_product := public.operations_add_product(t.house_id, unused_item, 'Lifecycle QA Unused', 'piece', null);
  perform public.operations_receive_stock(t.house_id, t.branch_id, used_product, 5, receipt_id);
  destination := public.operations_add_hq_destination(t.house_id, 'Lifecycle QA destination');
  release_draft := jsonb_build_array(jsonb_build_object('product', used_product, 'entries', '{"base":"2"}'::jsonb));
  perform public.operations_release_hq_stock(t.house_id, t.branch_id, destination, release_id, release_draft);

  perform public.operations_change_product_lifecycle(t.house_id, used_product, 'archive');
  perform public.operations_change_product_lifecycle(t.house_id, used_product, 'archive');
  data := public.operations_product_lifecycle(t.house_id);
  if not data @> jsonb_build_array(jsonb_build_object('id', used_product, 'archived', true, 'can_delete', false))
    or not data @> jsonb_build_array(jsonb_build_object('id', unused_product, 'archived', false, 'can_delete', true))
    or not data @> jsonb_build_array(jsonb_build_object('id', t.barcode_product, 'can_delete', false))
    or public.operations_get_picker(t.house_id)->'products' @> jsonb_build_array(jsonb_build_object('id', used_product)) then
    raise exception 'Archive status or station picker is wrong';
  end if;
  data := public.operations_get_hq_dispatch(t.house_id);
  if data->'products' @> jsonb_build_array(jsonb_build_object('id', used_product))
    or not data->'balances' @> jsonb_build_array(jsonb_build_object('house_item_id', used_product, 'quantity', 3))
    or not data->'releases' @> jsonb_build_array(jsonb_build_object('id', release_id)) then
    raise exception 'Archive changed stock or dispatch history';
  end if;
  data := public.operations_inventory_deliveries(t.house_id);
  if not data->'deliveries' @> '[{"lines":[{"product_name":"Lifecycle QA Used","quantity":5}]}]' then
    raise exception 'Archive hid receiving history';
  end if;

  perform public.operations_receive_stock(t.house_id, t.branch_id, used_product, 5, receipt_id);
  if public.operations_release_hq_stock(t.house_id, t.branch_id, destination, release_id, release_draft) <> release_id then
    raise exception 'Archive broke a posted release retry';
  end if;
  begin
    perform public.operations_receive_units(t.house_id, t.branch_id, used_product, '{"base":"1"}', gen_random_uuid());
    raise exception 'Archived receipt was accepted';
  exception when invalid_parameter_value then
    if sqlerrm not like 'This product is archived.%' then raise; end if;
  end;
  begin
    perform public.operations_release_hq_stock(t.house_id, t.branch_id, destination, gen_random_uuid(), release_draft);
    raise exception 'Archived dispatch was accepted';
  exception when invalid_parameter_value then
    if sqlerrm not like 'This product is archived.%' then raise; end if;
  end;
  begin
    perform public.operations_change_product_lifecycle(t.house_id, used_product, 'delete');
    raise exception 'Used product was deleted';
  exception when invalid_parameter_value then null;
  end;

  perform public.operations_change_product_lifecycle(t.house_id, used_product, 'restore');
  perform public.operations_change_product_lifecycle(t.house_id, used_product, 'restore');
  perform public.operations_release_hq_stock(t.house_id, t.branch_id, destination, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('product', used_product, 'entries', '{"base":"3"}'::jsonb)));
  begin
    perform public.operations_change_product_lifecycle(t.house_id, used_product, 'delete');
    raise exception 'Zero-stock product with history was deleted';
  exception when invalid_parameter_value then null;
  end;
  perform public.operations_change_product_lifecycle(t.house_id, unused_product, 'delete');
  if public.operations_product_lifecycle(t.house_id) @> jsonb_build_array(jsonb_build_object('id', unused_product)) then
    raise exception 'Unused product still exists after deletion';
  end if;
  begin
    perform public.operations_change_product_lifecycle(t.house_id, t.barcode_product, 'delete');
    raise exception 'Product with a linked barcode was deleted';
  exception when invalid_parameter_value then null;
  end;

  perform public.operations_change_product_lifecycle(t.house_id, t.local_link, 'archive');
  begin
    perform public.operations_change_product_lifecycle(t.house_id, t.local_link, 'delete');
    raise exception 'Shared product was deleted';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub', t.other_owner::text, true);
  if not public.operations_product_lifecycle(t.other_house) @> jsonb_build_array(
    jsonb_build_object('id', t.other_link, 'archived', false, 'can_delete', false)) then
    raise exception 'Archive changed the shared product in another House';
  end if;
  begin
    perform public.operations_change_product_lifecycle(t.other_house, used_product, 'archive');
    raise exception 'Foreign product could be archived';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub', t.staff_id::text, true);
  begin
    perform public.operations_change_product_lifecycle(t.house_id, used_product, 'archive');
    raise exception 'Staff received lifecycle permissions';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
rollback;
