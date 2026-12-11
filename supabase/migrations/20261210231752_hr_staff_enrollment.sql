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

-- Use the caller's employee policies and keep new identity creation in the same transaction as the insert.
create function public.hr_insert_employee_with_identity(p_house uuid, p_employee jsonb, p_email text, p_phone text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_employee public.employees := jsonb_populate_record(null::public.employees, p_employee);
  v_branch public.branches;
  v_identifiers jsonb := jsonb_build_object('email', p_email, 'phone', p_phone);
begin
  if auth.uid() is null or v_employee.entity_id is not null or
     (nullif(trim(p_email), '') is null and nullif(trim(p_phone), '') is null) then
    raise insufficient_privilege using message = 'Sign in and provide contact details for the employee';
  end if;
  if v_employee.staff_enrollment_id is not null and
     not exists (select from public.hr_pending_staff_enrollments(p_house, v_employee.staff_enrollment_id)) then
    raise sqlstate 'HEN02' using message = 'Enrollment is no longer available';
  end if;
  if v_employee.staff_enrollment_id is not null and
     exists (select from public.hr_lookup_entities_by_identifiers(p_house, v_identifiers)) then
    raise sqlstate 'PHE01' using message = 'Check contact details and review the identity again';
  end if;
  v_employee.entity_id := public.hr_find_or_create_entity_for_employee(p_house, v_employee.full_name, p_email, p_phone);
  if v_employee.entity_id is null or (v_employee.staff_enrollment_id is not null and
     exists (select from public.hr_lookup_entities_by_identifiers(p_house, v_identifiers))) then
    raise sqlstate 'PHE01' using message = 'Check contact details and review the identity again';
  end if;
  select * into v_branch from public.branches where id = v_employee.branch_id and house_id = p_house;
  if not found then raise insufficient_privilege using message = 'Choose a branch in this business'; end if;
  insert into public.employees(id, house_id, branch_id, full_name, entity_id, status, rate_per_day,
    position_title, photo_url, photo_path, staff_enrollment_id)
  values(coalesce(v_employee.id, gen_random_uuid()), p_house, v_branch.id, v_employee.full_name, v_employee.entity_id,
    v_employee.status, v_employee.rate_per_day, v_employee.position_title, v_employee.photo_url, v_employee.photo_path,
    v_employee.staff_enrollment_id) returning * into v_employee;
  return jsonb_build_object(
    'id', v_employee.id, 'house_id', v_employee.house_id, 'code', v_employee.code,
    'entity_id', v_employee.entity_id, 'full_name', v_employee.full_name, 'status', v_employee.status,
    'branch_id', v_employee.branch_id, 'rate_per_day', v_employee.rate_per_day, 'position_title', v_employee.position_title,
    'photo_url', v_employee.photo_url, 'photo_path', v_employee.photo_path, 'created_at', v_employee.created_at,
    'branches', jsonb_build_object('id', v_branch.id, 'name', v_branch.name, 'house_id', v_branch.house_id)
  );
end;
$$;

revoke all on function hr_enrollment_internal.require_manager(uuid),
  hr_enrollment_internal.complete_on_employee_insert(),
  public.hr_rotate_staff_enrollment_link(uuid, text), public.hr_revoke_staff_enrollment_link(uuid),
  public.hr_staff_enrollment_link_status(uuid), public.hr_staff_enrollment_business(text),
  public.hr_submit_staff_enrollment(text, text, text, text), public.hr_pending_staff_enrollments(uuid, uuid),
  public.hr_insert_employee_with_identity(uuid, jsonb, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.hr_staff_enrollment_business(text), public.hr_submit_staff_enrollment(text, text, text, text)
  to anon, authenticated;
grant execute on function public.hr_rotate_staff_enrollment_link(uuid, text), public.hr_revoke_staff_enrollment_link(uuid),
  public.hr_staff_enrollment_link_status(uuid), public.hr_pending_staff_enrollments(uuid, uuid),
  public.hr_insert_employee_with_identity(uuid, jsonb, text, text) to authenticated;

notify pgrst, 'reload schema';
