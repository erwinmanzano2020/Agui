-- Local integration test using the Agui Game Master and workspace owner fixtures.
begin;

create temp table business_request_test as
select g.id as gm, o.id as owner, gen_random_uuid() as applicant, gen_random_uuid() as other_user,
       replace(gen_random_uuid()::text, '-', '') || repeat('1', 32) as failed_token,
       replace(gen_random_uuid()::text, '-', '') || repeat('2', 32) as valid_token
from auth.users g cross join auth.users o
where g.email = 'agui-gm@example.com' and o.email = 'agui-dev@example.com';
grant select on business_request_test to anon, authenticated;

set local role anon;
do $$
declare f business_request_test%rowtype;
begin
  select * into strict f from business_request_test;
  perform public.request_business_access('Sample Business', upper(f.applicant || '@example.com'));
  perform public.request_business_access('Repeated submission', f.applicant || '@example.com');
  begin
    perform public.list_business_access_requests();
    raise exception 'Anonymous users can list requests';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
declare f business_request_test%rowtype;
begin
  select * into strict f from business_request_test;
  if exists (select 1 from auth.users where email = f.applicant || '@example.com')
     or exists (select 1 from public.entity_identifiers where identifier_value = f.applicant || '@example.com')
     or (select count(*) from workspace_internal.business_access_requests where email = f.applicant || '@example.com') <> 1 then
    raise exception 'An anonymous request created an account or Entity, or was duplicated';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  f business_request_test%rowtype;
  request_id uuid;
  failed_hash text;
  valid_hash text;
begin
  select * into strict f from business_request_test;
  failed_hash := encode(sha256(convert_to(f.failed_token, 'UTF8')), 'hex');
  valid_hash := encode(sha256(convert_to(f.valid_token, 'UTF8')), 'hex');
  perform set_config('request.jwt.claim.sub', f.gm::text, true);
  select id into strict request_id from public.list_business_access_requests()
    where email = f.applicant || '@example.com' and business_name = 'Sample Business';

  perform set_config('request.jwt.claim.sub', f.owner::text, true);
  begin
    perform public.list_business_access_requests();
    raise exception 'A workspace owner can read platform requests';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.start_business_access_invite(request_id, valid_hash);
    raise exception 'A workspace owner can approve platform requests';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', f.gm::text, true);
  if public.start_business_access_invite(request_id, failed_hash) <> f.applicant || '@example.com' then
    raise exception 'Invite is not addressed to the request email';
  end if;
  begin
    perform public.start_business_access_invite(request_id, valid_hash);
    raise exception 'A second invite was issued while delivery was in progress';
  exception when sqlstate 'PBR01' then null;
  end;
  perform public.finish_business_access_invite(request_id, failed_hash, false);
  perform public.start_business_access_invite(request_id, valid_hash);
  perform public.finish_business_access_invite(request_id, valid_hash, true);
  if exists (select 1 from public.list_business_access_requests() where id = request_id) then
    raise exception 'A sent invite was still listed as pending';
  end if;
end;
$$;
reset role;

insert into auth.users(id, email, email_confirmed_at)
select applicant, applicant || '@example.com', now() from business_request_test
union all select other_user, other_user || '@example.com', now() from business_request_test;

set local role authenticated;
do $$
declare f business_request_test%rowtype;
begin
  select * into strict f from business_request_test;
  perform set_config('request.jwt.claim.sub', f.other_user::text, true);
  begin
    perform public.accept_access_invite(f.valid_token);
    raise exception 'An account with a different email accepted the invitation';
  exception when sqlstate 'PIV01' then null;
  end;
  perform set_config('request.jwt.claim.sub', f.applicant::text, true);
  begin
    perform public.accept_access_invite(f.failed_token);
    raise exception 'An invitation from a failed delivery remained valid';
  exception when sqlstate 'PIV01' then null;
  end;
  if public.accept_access_invite(f.valid_token)->>'nextPath' <> '/company/new' then
    raise exception 'The applicant did not reach business creation';
  end if;
end;
$$;
reset role;

do $$
declare f business_request_test%rowtype;
begin
  select * into strict f from business_request_test;
  if (select count(*) from public.entity_policies e join public.policies p on p.id = e.policy_id
      where e.entity_id = f.applicant and p.key = 'houses:create') <> 1
     or exists (select 1 from public.house_roles where entity_id = f.applicant)
     or exists (select 1 from public.platform_roles where entity_id = f.applicant) then
    raise exception 'The applicant did not get just the Create business permission';
  end if;
end;
$$;

select 'PASS: request, deduplication, GM-only approval, delivery retry, verified invite, and scoped permission';
rollback;
