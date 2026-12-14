-- Keep the original sending-branch label for new receipts. Legacy rows use their branch's current label.
alter table operations_internal.hq_releases add column receipt_branch_name text;

create function operations_internal.capture_release_branch_name()
returns trigger language plpgsql set search_path='' as $$
begin
  select b.name into new.receipt_branch_name from public.branches b
  where (b.house_id,b.id)=(new.house_id,new.branch_id);
  return new;
end;
$$;

create trigger capture_release_branch_name before insert on operations_internal.hq_releases
for each row execute function operations_internal.capture_release_branch_name();

create function operations_internal.release_print_snapshot(p_house uuid,p_release uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'id',r.id,'branch',coalesce(r.receipt_branch_name,b.name),'destination',r.destination_name,
    'released_at',r.released_at,'handoff',r.handoff_details,'dispatcher',r.dispatcher_name,
    'lines',(select jsonb_agg(jsonb_build_object('name',l.product_name,'display',l.entered_display) order by l.line_order)
      from operations_internal.hq_release_lines l
      where (l.house_id,l.branch_id,l.release_id)=(r.house_id,r.branch_id,r.id)))
  from operations_internal.hq_releases r
  join public.branches b on (b.house_id,b.id)=(r.house_id,r.branch_id)
  where (r.house_id,r.id)=(p_house,p_release)
    and exists(select 1 from operations_internal.hq_release_lines l
      where (l.house_id,l.branch_id,l.release_id)=(r.house_id,r.branch_id,r.id));
$$;

create function public.operations_saved_release_receipt(p_house uuid,p_release uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform operations_internal.require_hq_manager(p_house);
  return operations_internal.release_print_snapshot(p_house,p_release);
end;
$$;

create index hq_release_device_print_latest on operations_internal.hq_releases
  (house_id,branch_id,station_device_id,released_at desc,id desc) where station_device_id is not null;

create function public.operations_paired_last_release_receipt(p_slug text,p_session text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  station operations_internal.hq_station_devices:=operations_internal.paired_station(p_slug,p_session,false);
  release_id uuid;
begin
  if station.id is null then return '{"status":"device"}'; end if;
  select r.id into release_id from operations_internal.hq_releases r
  where (r.house_id,r.branch_id,r.station_device_id)=(station.house_id,station.branch_id,station.id)
  order by r.released_at desc,r.id desc limit 1;
  if not found then return '{"status":"empty"}'; end if;
  return jsonb_build_object('status','found','receipt',operations_internal.release_print_snapshot(station.house_id,release_id));
end;
$$;

revoke all on function operations_internal.capture_release_branch_name(),
  operations_internal.release_print_snapshot(uuid,uuid),
  public.operations_saved_release_receipt(uuid,uuid), public.operations_paired_last_release_receipt(text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.operations_saved_release_receipt(uuid,uuid) to authenticated;
grant execute on function public.operations_paired_last_release_receipt(text,text) to anon,authenticated;

notify pgrst,'reload schema';
