alter table operations_internal.catalog_groups
  add column stock_breakdown text not null default 'brand' check (stock_breakdown in ('brand','form','variant')),
  add column stock_substitutes boolean not null default false,
  add column restock_days integer check (restock_days between 1 and 90),
  add column buffer_days integer not null default 0 check (buffer_days between 0 and 30);

create function public.operations_planning_groups(p_house uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'category',category,'breakdown',stock_breakdown,'substitutes',stock_substitutes,
    'restockDays',restock_days,'bufferDays',buffer_days) order by category,name),'[]')
    from operations_internal.catalog_groups where house_id=p_house);
end;
$$;

create function public.operations_save_planning_group(
  p_house uuid,p_group uuid,p_breakdown text,p_substitutes boolean,p_restock_days integer,p_buffer_days integer
)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  update operations_internal.catalog_groups
  set stock_breakdown=p_breakdown,stock_substitutes=p_substitutes,restock_days=p_restock_days,buffer_days=p_buffer_days
  where (house_id,id)=(p_house,p_group);
  if not found then raise invalid_parameter_value using message='Product group unavailable'; end if;
end;
$$;
revoke all on function public.operations_planning_groups(uuid),
  public.operations_save_planning_group(uuid,uuid,text,boolean,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.operations_planning_groups(uuid),
  public.operations_save_planning_group(uuid,uuid,text,boolean,integer,integer) to authenticated;
notify pgrst,'reload schema';
