-- Enforce the requested House boundary before disclosing or reusing a person.
-- Preserve the HR-1 RPC signatures, result fields, and role gates.
create or replace function public.hr_lookup_entities_by_identifiers(
  p_house_id uuid,
  p_identifiers jsonb default '{}'::jsonb
)
returns table (
  entity_id uuid,
  display_name text,
  matched_identifiers jsonb,
  match_confidence text
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := public.current_entity_id();
  v_email text := nullif(lower(trim(coalesce(p_identifiers->>'email', p_identifiers->>'EMAIL'))), '');
  v_phone_raw text := regexp_replace(coalesce(p_identifiers->>'phone', p_identifiers->>'PHONE', ''), '[^0-9+]', '', 'g');
  v_phone_e164 text;
  v_phone_legacy text;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;

  if not exists (select 1 from public.houses h where h.id = p_house_id)
     or not (
       public.current_entity_is_gm()
       or exists (
         select 1 from public.house_roles hr
         where hr.house_id = p_house_id
           and hr.entity_id = v_actor
           and hr.role in ('house_owner', 'house_manager')
       )
     ) then
    raise exception 'Not allowed to look up identities for this house';
  end if;

  if v_phone_raw like '+63%' then
    v_phone_e164 := v_phone_raw;
    v_phone_legacy := '0' || substring(v_phone_raw from 4);
  elsif v_phone_raw like '63%' then
    v_phone_e164 := '+' || v_phone_raw;
    v_phone_legacy := '0' || substring(v_phone_raw from 3);
  elsif v_phone_raw like '09%' then
    v_phone_legacy := v_phone_raw;
    v_phone_e164 := '+63' || substring(v_phone_raw from 2);
  elsif v_phone_raw like '9%' and length(v_phone_raw) >= 10 then
    v_phone_legacy := '0' || v_phone_raw;
    v_phone_e164 := '+63' || v_phone_raw;
  end if;

  return query
    with house_matches as (
      select ei.entity_id, ei.identifier_type::text as matched_type,
             case when ei.identifier_type = 'EMAIL' then v_email else v_phone_e164 end as matched_value
      from public.entity_identifiers ei
      where (
          (ei.identifier_type = 'EMAIL' and ei.identifier_value = v_email)
          or (ei.identifier_type = 'PHONE' and ei.identifier_value in (v_phone_e164, v_phone_legacy))
        )
        and (
          exists (select 1 from public.house_roles hr where hr.house_id = p_house_id and hr.entity_id = ei.entity_id)
          or exists (select 1 from public.employees emp where emp.house_id = p_house_id and emp.entity_id = ei.entity_id)
        )
    ),
    grouped as (
      select m.entity_id,
             jsonb_agg(distinct jsonb_build_object(
               'type', m.matched_type,
               'value_masked', public.mask_identifier_value(m.matched_type, m.matched_value)
             )) as masked
      from house_matches m
      group by m.entity_id
    )
    select g.entity_id, e.display_name, g.masked,
           case when count(*) over () = 1 then 'single' else 'multiple' end
    from grouped g
    join public.entities e on e.id = g.entity_id;
end;
$$;

create or replace function public.hr_find_or_create_entity_for_employee(
  p_house_id uuid,
  p_display_name text,
  p_email text default null,
  p_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := public.current_entity_id();
  v_email text := nullif(lower(trim(p_email)), '');
  v_phone_raw text := regexp_replace(coalesce(trim(p_phone), ''), '[^0-9+]', '', 'g');
  v_phone_e164 text;
  v_phone_legacy text;
  v_candidates uuid[];
  v_entity uuid;
  v_display text;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;

  if not exists (select 1 from public.houses h where h.id = p_house_id)
     or not (
       public.current_entity_is_gm()
       or exists (
         select 1 from public.house_roles hr
         where hr.house_id = p_house_id
           and hr.entity_id = v_actor
           and hr.role in ('house_owner', 'house_manager')
       )
     ) then
    raise exception 'Not allowed to manage identities for this house';
  end if;

  if v_phone_raw like '+63%' then
    v_phone_e164 := v_phone_raw;
    v_phone_legacy := '0' || substring(v_phone_raw from 4);
  elsif v_phone_raw like '63%' then
    v_phone_e164 := '+' || v_phone_raw;
    v_phone_legacy := '0' || substring(v_phone_raw from 3);
  elsif v_phone_raw like '09%' then
    v_phone_legacy := v_phone_raw;
    v_phone_e164 := '+63' || substring(v_phone_raw from 2);
  elsif v_phone_raw like '9%' and length(v_phone_raw) >= 10 then
    v_phone_legacy := '0' || v_phone_raw;
    v_phone_e164 := '+63' || v_phone_raw;
  end if;

  select array_agg(distinct ei.entity_id) into v_candidates
  from public.entity_identifiers ei
  where (ei.identifier_type = 'EMAIL' and ei.identifier_value = v_email)
     or (ei.identifier_type = 'PHONE' and ei.identifier_value in (v_phone_e164, v_phone_legacy));

  if cardinality(v_candidates) > 1 then
    raise exception using errcode = 'PHE01', message = 'Conflicting employee identity matches';
  end if;

  if cardinality(v_candidates) = 1 then
    v_entity := v_candidates[1];
    if not (
          exists (select 1 from public.house_roles hr where hr.house_id = p_house_id and hr.entity_id = v_entity)
          or exists (select 1 from public.employees emp where emp.house_id = p_house_id and emp.entity_id = v_entity)
        ) then
      raise exception using errcode = 'PHE01', message = 'Employee identity needs review';
    end if;
    return v_entity;
  end if;

  v_display := coalesce(nullif(trim(p_display_name), ''), v_email, v_phone_e164, v_phone_legacy, 'Employee');

  insert into public.entities (display_name)
  values (v_display)
  returning id into v_entity;

  if v_email is not null then
    insert into public.entity_identifiers (entity_id, identifier_type, identifier_value, is_primary)
    values (v_entity, 'EMAIL', v_email, true);
  end if;

  if v_phone_e164 is not null then
    insert into public.entity_identifiers (entity_id, identifier_type, identifier_value, is_primary)
    values (v_entity, 'PHONE', v_phone_e164, v_email is null);
  end if;

  if v_phone_legacy is not null and v_phone_legacy <> v_phone_e164 then
    insert into public.entity_identifiers (entity_id, identifier_type, identifier_value)
    values (v_entity, 'PHONE', v_phone_legacy);
  end if;

  return v_entity;
exception when unique_violation then
  -- Roll back the person and identifier inserts together on a concurrent collision.
  raise exception using errcode = 'PHE01', message = 'Employee identity changed during creation';
end;
$$;

notify pgrst, 'reload schema';
