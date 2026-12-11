-- Return the original recorded release time without changing existing RPC contracts.
create function public.operations_release_hq_stock_receipt(
  p_house uuid,p_branch uuid,p_destination uuid,p_request uuid,p_lines jsonb,p_handoff jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  release_id uuid;
begin
  release_id:=public.operations_release_hq_stock_with_handoff(p_house,p_branch,p_destination,p_request,p_lines,p_handoff);
  return (select jsonb_build_object('id',r.id,'released_at',r.released_at,'destination',r.destination_name)
    from operations_internal.hq_releases r where (r.house_id,r.branch_id,r.id)=(p_house,p_branch,release_id));
end;
$$;

create function public.operations_hq_device_release_receipt(
  p_slug text,p_session text,p_dispatcher uuid,p_pin text,p_destination uuid,p_request uuid,p_lines jsonb,p_handoff jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,true);
  result jsonb;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  result:=public.operations_hq_device_release(p_slug,p_session,p_dispatcher,p_pin,p_destination,p_request,p_lines,p_handoff);
  if result->>'status'<>'released' then return result; end if;
  return result || (select jsonb_build_object('released_at',r.released_at,'destination',r.destination_name)
    from operations_internal.hq_releases r
    where (r.house_id,r.branch_id,r.id)=(station.house_id,station.branch_id,(result->>'id')::uuid));
end;
$$;

revoke all on function public.operations_release_hq_stock_receipt(uuid,uuid,uuid,uuid,jsonb,jsonb),
  public.operations_hq_device_release_receipt(text,text,uuid,text,uuid,uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_release_hq_stock_receipt(uuid,uuid,uuid,uuid,jsonb,jsonb) to authenticated;
grant execute on function public.operations_hq_device_release_receipt(text,text,uuid,text,uuid,uuid,jsonb,jsonb) to anon,authenticated;
notify pgrst,'reload schema';
