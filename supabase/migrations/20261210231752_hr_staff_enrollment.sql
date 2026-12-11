create schema if not exists hr_enrollment_internal;
revoke all on schema hr_enrollment_internal from public, anon, authenticated;

create table hr_enrollment_internal.links (
  house_id uuid primary key references public.houses(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null
);

create table hr_enrollment_internal.submissions (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses(id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  submitted_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (house_id, id)
);
create unique index hr_enrollment_pending_details
  on hr_enrollment_internal.submissions (house_id, lower(full_name), coalesce(email, ''), coalesce(phone, ''))
  where completed_at is null;
create index hr_enrollment_pending_house on hr_enrollment_internal.submissions (house_id, submitted_at, id)
  where completed_at is null;
alter table hr_enrollment_internal.links enable row level security;
alter table hr_enrollment_internal.submissions enable row level security;
revoke all on all tables in schema hr_enrollment_internal from public, anon, authenticated, service_role;

create function hr_enrollment_internal.require_manager(p_house uuid)
returns void language plpgsql stable set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.house_roles
    where house_id = p_house and entity_id = public.current_entity_id()
      and role in ('house_owner', 'business_owner', 'BUSINESS_OWNER', 'house_manager',
        'business_admin', 'business_manager', 'BUSINESS_ADMIN', 'BUSINESS_MANAGER')
  ) then raise insufficient_privilege using message = 'House-wide HR access required';
  end if;
end;
$$;

create function public.hr_rotate_staff_enrollment_link(p_house uuid, p_hash text)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare v_expiry timestamptz := now() + interval '7 days';
begin
  perform hr_enrollment_internal.require_manager(p_house);
  if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then raise invalid_parameter_value;
  end if;
  insert into hr_enrollment_internal.links (house_id, token_hash, expires_at)
  values (p_house, decode(p_hash, 'hex'), v_expiry)
  on conflict (house_id) do update set token_hash = excluded.token_hash, expires_at = excluded.expires_at;
  return v_expiry;
end;
$$;

create function public.hr_revoke_staff_enrollment_link(p_house uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform hr_enrollment_internal.require_manager(p_house);
  delete from hr_enrollment_internal.links where house_id = p_house;
end;
$$;

create function public.hr_staff_enrollment_link_status(p_house uuid)
returns timestamptz language plpgsql stable security definer set search_path = ''
as $$
begin
  perform hr_enrollment_internal.require_manager(p_house);
  return (select expires_at from hr_enrollment_internal.links where house_id = p_house and expires_at > now());
end;
$$;

create function public.hr_staff_enrollment_business(p_token text)
returns text language sql stable security definer set search_path = ''
as $$
  select h.name from hr_enrollment_internal.links l join public.houses h on h.id = l.house_id
  where p_token ~ '^[a-f0-9]{64}$' and l.token_hash = sha256(convert_to(p_token, 'UTF8')) and l.expires_at > now();
$$;

create function public.hr_submit_staff_enrollment(p_token text, p_full_name text, p_email text, p_phone text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_house uuid;
  v_name text := regexp_replace(trim(p_full_name), '[[:space:]]+', ' ', 'g');
  v_email text := nullif(lower(trim(p_email)), '');
  v_phone text := nullif(trim(p_phone), '');
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise sqlstate 'HEN01' using message = 'Link unavailable';
  end if;
  select house_id into v_house from hr_enrollment_internal.links
  where token_hash = sha256(convert_to(p_token, 'UTF8')) and expires_at > clock_timestamp() for share;
  if not found then raise sqlstate 'HEN01' using message = 'Link unavailable';
  end if;
  if v_name is null or char_length(v_name) not between 2 and 200
     or (v_phone is null and v_email is null)
     or (v_phone is not null and v_phone !~ '^\+639[0-9]{9}$')
     or (v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
  then raise invalid_parameter_value using message = 'Enter a name and valid contact details';
  end if;
  insert into hr_enrollment_internal.submissions (house_id, full_name, email, phone)
  values (v_house, v_name, v_email, v_phone) on conflict do nothing;
end;
$$;

create function public.hr_pending_staff_enrollments(p_house uuid, p_submission uuid default null)
returns table (id uuid, full_name text, email text, phone text, submitted_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform hr_enrollment_internal.require_manager(p_house);
  return query select s.id, s.full_name, s.email, s.phone, s.submitted_at
  from hr_enrollment_internal.submissions s
  where s.house_id = p_house and s.completed_at is null and (p_submission is null or s.id = p_submission)
  order by s.submitted_at, s.id;
end;
$$;

-- A successful employee insert and the completion of its selected enrollment are one transaction.
alter table public.employees add column staff_enrollment_id uuid,
  add constraint employees_staff_enrollment_house_fk foreign key (house_id, staff_enrollment_id)
    references hr_enrollment_internal.submissions(house_id, id);
create unique index employees_staff_enrollment_uidx on public.employees (staff_enrollment_id)
  where staff_enrollment_id is not null;

create function hr_enrollment_internal.complete_on_employee_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.staff_enrollment_id is distinct from old.staff_enrollment_id
       or (old.staff_enrollment_id is not null and new.house_id is distinct from old.house_id)
    then raise insufficient_privilege using message = 'Employee enrollment cannot be reassigned';
    end if;
  elsif new.staff_enrollment_id is not null then
    perform hr_enrollment_internal.require_manager(new.house_id);
    update hr_enrollment_internal.submissions set completed_at = now()
    where house_id = new.house_id and id = new.staff_enrollment_id and completed_at is null;
    if not found then raise sqlstate 'HEN02' using message = 'Enrollment is no longer available';
    end if;
  end if;
  return new;
end;
$$;
create trigger zz_hr_complete_staff_enrollment
  before insert or update of staff_enrollment_id, house_id on public.employees
  for each row execute function hr_enrollment_internal.complete_on_employee_insert();

revoke all on function hr_enrollment_internal.require_manager(uuid),
  hr_enrollment_internal.complete_on_employee_insert(),
  public.hr_rotate_staff_enrollment_link(uuid, text), public.hr_revoke_staff_enrollment_link(uuid),
  public.hr_staff_enrollment_link_status(uuid), public.hr_staff_enrollment_business(text),
  public.hr_submit_staff_enrollment(text, text, text, text), public.hr_pending_staff_enrollments(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.hr_staff_enrollment_business(text), public.hr_submit_staff_enrollment(text, text, text, text)
  to anon, authenticated;
grant execute on function public.hr_rotate_staff_enrollment_link(uuid, text), public.hr_revoke_staff_enrollment_link(uuid),
  public.hr_staff_enrollment_link_status(uuid), public.hr_pending_staff_enrollments(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
