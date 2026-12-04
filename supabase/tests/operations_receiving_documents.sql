-- Local regression. Test workspace, supplier names, and stock movements roll back.
begin;
create temp table docs_test as
select h.id house_a, b.id branch_a, h.guild_id, h.house_type, gen_random_uuid() as house_b,
  gen_random_uuid() branch_b, gen_random_uuid() owner_a, gen_random_uuid() owner_b,
  gen_random_uuid() staff_a, gen_random_uuid() item_a, gen_random_uuid() product_a,
  gen_random_uuid() item_b, gen_random_uuid() product_b,
  gen_random_uuid() dr_id, gen_random_uuid() invoice_id, gen_random_uuid() receipt_id,
  gen_random_uuid() paperless_id, gen_random_uuid() optional_number_id,
  gen_random_uuid() foreign_id, gen_random_uuid() legacy_id
from public.houses h join public.branches b on b.house_id=h.id
where h.slug='agui-local-hr' and b.name='Main Branch';

insert into public.entities(id,display_name)
select owner_a,'Receiving Docs QA Owner' from docs_test union all
select owner_b,'Receiving Docs QA Foreign Owner' from docs_test union all
select staff_a,'Receiving Docs QA Staff' from docs_test;
insert into public.houses(id,guild_id,slug,name,house_type)
select house_b,guild_id,'docs-qa-'||house_b,'Receiving Docs QA Other House',house_type from docs_test;
insert into public.branches(id,house_id,name)
select branch_b,house_b,'Receiving Docs QA Branch' from docs_test;
insert into public.house_roles(house_id,entity_id,role)
select house_a,owner_a,'house_owner' from docs_test union all
select house_b,owner_b,'house_owner' from docs_test union all select house_a,staff_a,'house_staff' from docs_test;
insert into public.employees(house_id,entity_id,branch_id,full_name,code,rate_per_day,status)
select house_a,staff_a,branch_a,'Receiving Docs QA Staff','DOCS-'||left(staff_a::text,8),1,'active' from docs_test;
insert into public.items(id,house_id,name,uom,operations_only)
select item_a,house_a,'Receiving Docs QA Product','pack',true from docs_test
union all select item_b,house_b,'Receiving Docs QA Foreign Product','pack',true from docs_test;
insert into public.house_items(id,house_id,item_id)
select product_a,house_a,item_a from docs_test union all select product_b,house_b,item_b from docs_test;

grant select on docs_test to authenticated;
do $$
begin
  if has_function_privilege('anon','public.operations_receive_documented_delivery(uuid,uuid,uuid,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.operations_delivery_suppliers(uuid)','EXECUTE')
    or has_table_privilege('authenticated','operations_internal.deliveries','SELECT') then
    raise exception 'Delivery details grants are broader than intended';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  t docs_test%rowtype;
  products jsonb;
  official constant jsonb := '{"source":"supplier_delivery","supplier":"  QA Supplier A  ","document":"dr",
    "reference_number":" 00024 ","notes":" One package arrived damaged. "}';
  paperless constant jsonb := '{"source":"own_procurement","supplier":"QA Public Market","document":"none"}';
  invalid jsonb;
  previous jsonb;
  history jsonb;
  expected_count integer;
begin
  select * into strict t from docs_test;
  products := jsonb_build_array(jsonb_build_object('product',t.product_a,'entries','{"base":"2"}'::jsonb));
  perform set_config('request.jwt.claim.sub',t.owner_b::text,true);
  perform public.operations_receive_documented_delivery(t.house_b,t.branch_b,t.foreign_id,
    jsonb_build_array(jsonb_build_object('product',t.product_b,'entries','{"base":"1"}'::jsonb)),
    official || '{"supplier":"QA Private Supplier B"}'::jsonb);

  perform set_config('request.jwt.claim.sub',t.staff_a::text,true);
  for invalid in select value from jsonb_array_elements(jsonb_build_array(
    official - 'supplier', official - 'reference_number', official || '{"document":"none"}',
    paperless || '{"reference_number":"00024"}', official || jsonb_build_object('notes',repeat('X',501)), 'null'::jsonb
  )) loop
    begin
      perform public.operations_receive_documented_delivery(t.house_a,t.branch_a,gen_random_uuid(),products,invalid);
      raise exception 'Invalid document details were accepted';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  begin
    perform public.operations_receive_documented_delivery(t.house_b,t.branch_b,gen_random_uuid(),products,official);
    raise exception 'Staff could submit details to another House';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operations_delivery_suppliers(t.house_b);
    raise exception 'Staff could list another House suppliers';
  exception when insufficient_privilege then null;
  end;

  previous := public.operations_receive_documented_delivery(t.house_a,t.branch_a,t.dr_id,products,official);
  if previous is distinct from public.operations_receive_documented_delivery(t.house_a,t.branch_a,t.dr_id,
    products, official || '{"supplier":"QA Supplier A","reference_number":"00024","notes":"One package arrived damaged."}'::jsonb)
    then raise exception 'Retry with normalized details did not match the existing delivery'; end if;
  begin
    perform public.operations_receive_documented_delivery(t.house_a,t.branch_a,t.dr_id,products,
      official || '{"notes":"Different details"}'::jsonb);
    raise exception 'Retry could replace delivery details';
  exception when unique_violation then null;
  end;
  perform public.operations_receive_documented_delivery(t.house_a,t.branch_a,t.invoice_id,products,
    official || '{"document":"invoice","reference_number":"INV-555"}'::jsonb);
  perform public.operations_receive_documented_delivery(t.house_a,t.branch_a,t.receipt_id,products,
    official || '{"document":"receipt","reference_number":"OR-102","notes":null}'::jsonb);
  perform public.operations_receive_documented_delivery(t.house_a,t.branch_a,t.paperless_id,products,paperless);
  perform public.operations_receive_documented_delivery(t.house_a,t.branch_a,t.optional_number_id,products,
    '{"source":"own_procurement","document":"receipt"}');
  perform public.operations_receive_delivery(t.house_a,t.branch_a,t.legacy_id,products);

  history := public.operations_delivery_suppliers(t.house_a);
  select count(*) into expected_count from jsonb_array_elements_text(history) supplier where supplier='QA Supplier A';
  if expected_count <> 1 or history ? 'QA Private Supplier B' or history ? 'QA Public Market' then
    raise exception 'Unexpected supplier suggestions';
  end if;
  begin
    perform public.operations_inventory_deliveries(t.house_a);
    raise exception 'Staff could read owner document history';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',t.owner_a::text,true);
  history := public.operations_inventory_deliveries(t.house_a);
  if not (history->'deliveries') @> jsonb_build_array(
    jsonb_build_object('id',t.dr_id,'receiving_details','{"source":"supplier_delivery","supplier":"QA Supplier A",
      "document":"dr","reference_number":"00024","notes":"One package arrived damaged."}'::jsonb),
    jsonb_build_object('id',t.invoice_id,'receiving_details','{"document":"invoice","reference_number":"INV-555"}'::jsonb),
    jsonb_build_object('id',t.receipt_id,'receiving_details','{"document":"receipt","reference_number":"OR-102","notes":null}'::jsonb),
    jsonb_build_object('id',t.paperless_id,'receiving_details','{"source":"own_procurement","supplier":"QA Public Market","document":"none","reference_number":null}'::jsonb),
    jsonb_build_object('id',t.optional_number_id,'receiving_details','{"source":"own_procurement","document":"receipt","reference_number":null}'::jsonb),
    jsonb_build_object('id',t.legacy_id,'receiving_details',null)
  ) or (history->'deliveries') @> jsonb_build_array(jsonb_build_object('id',t.foreign_id))
    or not (history->'balances') @> jsonb_build_array(jsonb_build_object('house_item_id',t.product_a,'quantity',12)) then
    raise exception 'Movement history or balance lost valid delivery data';
  end if;
end;
$$;
reset role;
rollback;
