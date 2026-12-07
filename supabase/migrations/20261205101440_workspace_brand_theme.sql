create table operations_internal.house_brand_themes (
  house_id uuid primary key references public.houses(id) on delete cascade,
  theme text not null check (theme in ('pine', 'ocean', 'amber'))
);

alter table operations_internal.house_brand_themes enable row level security;
revoke all on operations_internal.house_brand_themes from public, anon, authenticated, service_role;

create function operations_internal.get_workspace_brand_theme(p_house uuid)
returns text language sql stable security definer set search_path = '' as $$
  select t.theme from operations_internal.house_brand_themes t
  where t.house_id = p_house and auth.uid() is not null and exists (
    select 1 from public.house_roles r
    where r.house_id = p_house and r.entity_id = public.current_entity_id()
  );
$$;

create function public.get_workspace_brand_theme(p_house uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select operations_internal.get_workspace_brand_theme(p_house);
$$;

create function operations_internal.save_workspace_brand_theme(p_house uuid, p_theme text, p_branding jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  if p_theme is null or p_theme not in ('pine', 'ocean', 'amber')
    or jsonb_typeof(p_branding) is distinct from 'object'
    or (p_branding ? 'logo_url' and p_branding->>'logo_url' is not null
      and p_branding->>'logo_url' !~* '^https?://') then
    raise invalid_parameter_value using message = 'Invalid branding choice';
  end if;

  insert into operations_internal.house_brand_themes (house_id, theme)
  values (p_house, p_theme)
  on conflict (house_id) do update set theme = excluded.theme;

  if p_branding ? 'brand_name' or p_branding ? 'logo_url' then
    update public.houses as h
    set brand_name = case when p_branding ? 'brand_name' then p_branding->>'brand_name' else h.brand_name end,
        logo_url = case when p_branding ? 'logo_url' then p_branding->>'logo_url' else h.logo_url end
    where h.id = p_house;
  end if;
end;
$$;

create function public.save_workspace_brand_theme(p_house uuid, p_theme text, p_branding jsonb)
returns void language sql security invoker set search_path = '' as $$
  select operations_internal.save_workspace_brand_theme(p_house, p_theme, p_branding);
$$;

revoke all on function operations_internal.get_workspace_brand_theme(uuid),
  operations_internal.save_workspace_brand_theme(uuid, text, jsonb),
  public.get_workspace_brand_theme(uuid), public.save_workspace_brand_theme(uuid, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function operations_internal.get_workspace_brand_theme(uuid),
  operations_internal.save_workspace_brand_theme(uuid, text, jsonb),
  public.get_workspace_brand_theme(uuid), public.save_workspace_brand_theme(uuid, text, jsonb)
  to authenticated;

-- Keep current device validation and grants. Return branding only for the verified House.
create or replace function public.operations_get_hq_device(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare device operations_internal.hq_station_devices%rowtype;
begin
  if p_session is null or p_session !~ '^[a-f0-9]{64}$' then return null; end if;
  select d.* into device from operations_internal.hq_station_devices d join public.houses h on h.id=d.house_id
  where h.slug=p_slug and d.session_hash=sha256(convert_to(p_session,'UTF8'))
    and d.revoked_at is null and d.session_expires>now();
  if not found then return null; end if;
  return jsonb_build_object(
    'branding',(select jsonb_build_object('name',coalesce(nullif(trim(h.brand_name),''),h.name),
      'logoUrl',h.logo_url,'theme',coalesce(t.theme,'pine'))
      from public.houses h left join operations_internal.house_brand_themes t on t.house_id=h.id
      where h.id=device.house_id),
    'label',device.label, 'can_manage',false, 'releases','[]'::jsonb,
    'branches',(select jsonb_build_array(jsonb_build_object('id',b.id,'name',b.name))
      from public.branches b where (b.house_id,b.id)=(device.house_id,device.branch_id)),
    'people',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]')
      from operations_internal.hq_release_people(device.house_id,device.branch_id,null,device.id) p),
    'dispatchers',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name) order by e.full_name,e.id),'[]')
      from operations_internal.hq_dispatcher_pins p join public.employees e
        on (e.house_id,e.id,e.branch_id)=(p.house_id,p.employee_id,p.branch_id)
      where (p.house_id,p.branch_id)=(device.house_id,device.branch_id) and lower(e.status)='active'),
    'destinations',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by d.name),'[]')
      from operations_internal.hq_destinations d where d.house_id=device.house_id),
    'products',(select coalesce(jsonb_agg(item.value order by item.ordinality),'[]')
      from jsonb_array_elements(operations_internal.hq_picker_catalog(device.house_id,operations_internal.hq_catalog(device.house_id)))
        with ordinality item
      where not exists(select 1 from operations_internal.processing_only_products restricted
        where (restricted.house_id,restricted.product)=(device.house_id,(item.value->>'id')::uuid))),
    'balances',(select coalesce(jsonb_agg(to_jsonb(balance)),'[]') from (
      select d.branch_id,d.product as house_item_id,d.unit,sum(d.quantity) as quantity
      from operations_internal.stock_deltas d where (d.house_id,d.branch_id)=(device.house_id,device.branch_id)
      group by d.branch_id,d.product,d.unit
    ) balance)
  );
end;
$$;

notify pgrst, 'reload schema';
