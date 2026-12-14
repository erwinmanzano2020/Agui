-- Manage the same supplemental links from an existing template or the product form.
create function public.operations_edit_template_variant(
  p_house uuid,p_template uuid,p_product uuid,p_role text
)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  perform 1 from public.houses where id=p_house for no key update;
  perform 1 from operations_internal.processing_templates t where (t.house_id,t.id)=(p_house,p_template) for update;
  if not found or not exists(select 1 from public.house_items i where (i.house_id,i.id)=(p_house,p_product))
    or (p_role is not null and p_role not in ('material','output'))
    or exists(select 1 from operations_internal.archived_products x where (x.house_id,x.product_id)=(p_house,p_product))
  then raise invalid_parameter_value using message='Choose an active product and template.'; end if;
  if exists(select 1 from operations_internal.processing_templates t where (t.house_id,t.id,t.output)=(p_house,p_template,p_product))
    or exists(select 1 from operations_internal.processing_materials m where (m.house_id,m.template,m.product)=(p_house,p_template,p_product))
  then raise invalid_parameter_value using message='This is an original item on the template.'; end if;
  if p_role is distinct from 'output' and exists (
    select 1 from operations_internal.processing_schedule s where (s.house_id,s.template,s.product)=(p_house,p_template,p_product)
      and s.cancelled_at is null and not exists(select 1 from operations_internal.processing_work w where (w.house_id,w.id)=(s.house_id,s.id))
  ) then raise invalid_parameter_value using message='This output is needed by a scheduled batch.'; end if;
  if p_role is null then
    delete from operations_internal.processing_variant_links where (house_id,template,product)=(p_house,p_template,p_product);
  else
    insert into operations_internal.processing_variant_links(house_id,template,product,role)
    values(p_house,p_template,p_product,p_role)
    on conflict(house_id,template,product) do update set role=excluded.role;
  end if;
end;
$$;
revoke all on function public.operations_edit_template_variant(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.operations_edit_template_variant(uuid,uuid,uuid,text) to authenticated;
create or replace function operations_internal.save_product_template_links(p_house uuid,p_product uuid,p_links jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  link record;
begin
  perform operations_internal.require_hq_manager(p_house);
  if jsonb_typeof(p_links) is distinct from 'object' then
    raise invalid_parameter_value using message='Check the processing template links.';
  end if;
  if exists(select 1 from operations_internal.processing_variant_links x
    join operations_internal.processing_schedule s on (s.house_id,s.template,s.product)=(x.house_id,x.template,x.product)
    where (x.house_id,x.product,x.role)=(p_house,p_product,'output') and s.cancelled_at is null
      and (p_links->>x.template::text) is distinct from 'output'
      and not exists(select 1 from operations_internal.processing_work w where (w.house_id,w.id)=(s.house_id,s.id)))
  then raise invalid_parameter_value using message='This output is needed by a scheduled batch.'; end if;
  delete from operations_internal.processing_variant_links where (house_id,product)=(p_house,p_product);
  for link in select key::uuid as template,value as role from jsonb_each_text(p_links) loop
    if not exists(select 1 from operations_internal.processing_templates t where (t.house_id,t.id)=(p_house,link.template))
      or link.role is null or link.role not in ('material','output')
      or exists(select 1 from operations_internal.processing_templates t
        where (t.house_id,t.id,t.output)=(p_house,link.template,p_product))
      or exists(select 1 from operations_internal.processing_materials m
        where (m.house_id,m.template,m.product)=(p_house,link.template,p_product))
    then raise invalid_parameter_value using message='Check the processing template links.'; end if;
    insert into operations_internal.processing_variant_links values(p_house,link.template,p_product,link.role);
  end loop;
end;
$$;

notify pgrst,'reload schema';
