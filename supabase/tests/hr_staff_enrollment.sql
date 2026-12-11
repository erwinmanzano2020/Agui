-- Local integration test. All fixtures and changes roll back.
begin;

create temp table enrollment_test as
select h.id as house_id, b.id as branch_id, u.id as owner_id, gen_random_uuid() as outsider_id,
       gen_random_uuid() as employee_entity, gen_random_uuid() as employee_id,
       replace(gen_random_uuid()::text, '-', '') || repeat('1', 32) as old_token,
       replace(gen_random_uuid()::text, '-', '') || repeat('2', 32) as current_token,
       gen_random_uuid() || '@example.com' as contact
from public.houses h join public.branches b on b.house_id = h.id
cross join auth.users u
where h.slug = 'agui-local-hr' and u.email = 'agui-dev@example.com'
order by b.id limit 1;
grant select on enrollment_test to anon, authenticated;

set local role authenticated;
do $$
declare f enrollment_test%rowtype;
begin
  select * into strict f from enrollment_test;
  perform set_config('request.jwt.claim.sub', f.outsider_id::text, true);
  begin
    perform public.hr_rotate_staff_enrollment_link(f.house_id, repeat('a',64));
    raise exception 'Outsider generated link';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.hr_pending_staff_enrollments(f.house_id);
    raise exception 'Outsider listed enrollments';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', f.owner_id::text, true);
  perform public.hr_rotate_staff_enrollment_link(f.house_id, encode(sha256(convert_to(f.old_token, 'UTF8')), 'hex'));
  perform public.hr_rotate_staff_enrollment_link(f.house_id, encode(sha256(convert_to(f.current_token, 'UTF8')), 'hex'));
end;
$$;
reset role;

set local role anon;
do $$
declare f enrollment_test%rowtype;
begin
  select * into strict f from enrollment_test;
  perform set_config('request.jwt.claim.sub', '', true);
  if public.hr_staff_enrollment_business(f.old_token) is not null
     or public.hr_staff_enrollment_business(f.current_token) is null then
    raise exception 'Rotation did not invalidate the old link';
  end if;
  begin
    perform public.hr_submit_staff_enrollment(f.old_token, 'Old Link', f.contact, null);
    raise exception 'Old link accepted a submission';
  exception when sqlstate 'HEN01' then null;
  end;
  begin
    perform public.hr_submit_staff_enrollment(f.current_token, 'Missing Contact', null, null);
    raise exception 'Application without contact accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.hr_submit_staff_enrollment(f.current_token, 'Enrollment   Tester', upper(f.contact), null);
  perform public.hr_submit_staff_enrollment(f.current_token, 'enrollment tester', f.contact, null);
  perform public.hr_submit_staff_enrollment(f.current_token, 'Other Contact Owner', f.contact, null);
  begin
    perform public.hr_pending_staff_enrollments(f.house_id);
    raise exception 'Anonymous user listed enrollments';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
declare f enrollment_test%rowtype;
begin
  select * into strict f from enrollment_test;
  if exists (select 1 from auth.users where email = f.contact)
     or exists (select 1 from public.entity_identifiers where identifier_value = f.contact) then
    raise exception 'Submitting created an account or Entity identifier';
  end if;
end;
$$;
insert into public.entities (id, display_name)
select employee_entity, 'Enrollment Tester' from enrollment_test;
update public.employee_code_counters c
set next_value = greatest(c.next_value, (select coalesce(max(substring(code from 4)::integer), 0)
  from public.employees where code ~ '^EI-[0-9]{1,3}$'))
from enrollment_test f where c.house_id = f.house_id;

set local role authenticated;
do $$
declare
  f enrollment_test%rowtype;
  v_submission uuid;
  v_retry_submission uuid;
  v_payload jsonb;
  v_created jsonb;
  v_other_house uuid;
  v_other_branch uuid;
begin
  select * into strict f from enrollment_test;
  perform set_config('request.jwt.claim.sub', f.owner_id::text, true);
  if (select count(*) from public.hr_pending_staff_enrollments(f.house_id) where email = f.contact) <> 2 then
    raise exception 'Exact duplicate was kept or a different person with shared contact was lost';
  end if;
  select id into strict v_submission from public.hr_pending_staff_enrollments(f.house_id)
    where email = f.contact and full_name = 'Enrollment Tester';

  select h.house_id into v_other_house from public.house_roles h
  where h.entity_id = f.owner_id and h.role = 'house_owner' and h.house_id <> f.house_id limit 1;
  if v_other_house is not null and exists (select from public.hr_pending_staff_enrollments(v_other_house, v_submission)) then
    raise exception 'Another House could read the submission by ID';
  end if;
  select id into v_other_branch from public.branches where house_id = v_other_house limit 1;
  if v_other_branch is not null then
    begin
      insert into public.employees(house_id, branch_id, code, full_name, rate_per_day, status, staff_enrollment_id)
      values(v_other_house, v_other_branch, 'OTHER-'||f.employee_id, 'Wrong House', 500, 'active', v_submission);
      raise exception 'Another House could consume the submission';
    exception when sqlstate 'HEN02' then null;
    end;
  end if;
  begin
    insert into public.employees(id, house_id, branch_id, code, entity_id, full_name, rate_per_day, status, staff_enrollment_id)
    values(f.employee_id, f.house_id, f.branch_id, 'ENR-'||f.employee_id, f.employee_entity,
      'Enrollment Tester', 500, 'active', v_submission);
    raise sqlstate 'HTST1';
  exception when sqlstate 'HTST1' then null;
  end;
  if not exists (select from public.hr_pending_staff_enrollments(f.house_id, v_submission)) then
    raise exception 'A rolled-back employee insert consumed the enrollment';
  end if;
  insert into public.employees(id, house_id, branch_id, code, entity_id, full_name, rate_per_day, status, staff_enrollment_id)
  values(f.employee_id, f.house_id, f.branch_id, 'ENR-'||f.employee_id, f.employee_entity,
    'Enrollment Tester', 500, 'active', v_submission);
  if exists (select from public.hr_pending_staff_enrollments(f.house_id, v_submission)) then
    raise exception 'Successful employee insert did not complete enrollment';
  end if;
  begin
    insert into public.employees(house_id, branch_id, code, full_name, rate_per_day, status, staff_enrollment_id)
    values(f.house_id, f.branch_id, 'ENR2-'||f.employee_id, 'Duplicate Enrollment', 500, 'active', v_submission);
    raise exception 'Employee insert reused the completed enrollment';
  exception when sqlstate 'HEN02' then null;
  end;
  begin
    update public.employees set staff_enrollment_id = null where id = f.employee_id;
    raise exception 'Enrollment could be detached from employee';
  exception when insufficient_privilege then null;
  end;
  select id into strict v_retry_submission from public.hr_pending_staff_enrollments(f.house_id)
    where email = f.contact and full_name = 'Other Contact Owner';
  v_payload := jsonb_build_object('id', f.employee_id, 'staff_enrollment_id', v_retry_submission,
    'full_name', 'Other Contact Owner', 'branch_id', f.branch_id, 'rate_per_day', 500, 'status', 'active');
  begin
    perform public.hr_insert_employee_with_identity(f.house_id, v_payload, f.contact, null);
    raise exception 'Expected employee write to fail after the new identity was resolved';
  exception when unique_violation then null;
  end;
  if not exists (select from public.hr_pending_staff_enrollments(f.house_id, v_retry_submission)) then
    raise exception 'Failed save consumed the pending enrollment';
  end if;
  -- The retry would fail the House identity guard if the first attempt left an orphaned Entity.
  v_created := public.hr_insert_employee_with_identity(f.house_id,
    v_payload || jsonb_build_object('id', gen_random_uuid()), f.contact, null);
  if v_created->>'entity_id' is null or
     exists (select from public.hr_pending_staff_enrollments(f.house_id, v_retry_submission)) then
    raise exception 'The pending enrollment could not be retried after an employee write failure';
  end if;
  perform public.hr_revoke_staff_enrollment_link(f.house_id);
  if public.hr_staff_enrollment_business(f.current_token) is not null then
    raise exception 'Revocation did not disable link';
  end if;
end;
$$;
reset role;

select 'PASS: public submission, House isolation, atomic identity and employee retry, rotation and revocation';
rollback;
