-- Local integration test using the Agui Local HR and Game Master fixtures.
begin;

create temp table invite_test as
select h.id as house, g.id as gm, o.id as owner, gen_random_uuid() as creator,
       gen_random_uuid() as manager, gen_random_uuid() as stranger,
       replace(gen_random_uuid()::text, '-', '') || repeat('1', 32) as creator_token,
       replace(gen_random_uuid()::text, '-', '') || repeat('2', 32) as admin_token,
       replace(gen_random_uuid()::text, '-', '') || repeat('3', 32) as expired_token,
       replace(gen_random_uuid()::text, '-', '') || repeat('4', 32) as conflict_token
from public.houses h cross join auth.users g cross join auth.users o
where h.slug = 'agui-local-hr' and g.email = 'agui-gm@example.com' and o.email = 'agui-dev@example.com';

insert into auth.users(id, email, email_confirmed_at)
select creator, creator || '@example.com', now() from invite_test
union all select manager, manager || '@example.com', now() from invite_test
union all select stranger, stranger || '@example.com', now() from invite_test;
grant select on invite_test to authenticated;

insert into workspace_internal.access_invites(token_hash, email, kind, issuer_entity, expires_at)
select encode(sha256(convert_to(expired_token, 'UTF8')), 'hex'),
       creator || '@example.com', 'business_creator', gm, now() - interval '1 minute'
from invite_test;

insert into public.entity_identifiers(entity_id, identifier_type, identifier_value)
select owner, 'EMAIL', stranger || '@example.com' from invite_test;

set local role authenticated;
do $$
declare f invite_test%rowtype; destination jsonb;
begin
  select * into strict f from invite_test;
  perform set_config('request.jwt.claim.sub', f.owner::text, true);
  begin
    perform public.issue_access_invite('business_creator', f.creator || '@example.com', repeat('0',64));
    raise exception 'House owner issued a platform invitation';
  exception when insufficient_privilege then null;
  end;
  perform public.issue_access_invite('workspace_admin', f.manager || '@example.com',
    encode(sha256(convert_to(f.admin_token, 'UTF8')), 'hex'), f.house);

  perform set_config('request.jwt.claim.sub', f.gm::text, true);
  begin
    perform public.issue_access_invite('workspace_admin', f.manager || '@example.com', repeat('0',64), f.house);
    raise exception 'Game Master issued a workspace administrator invitation without owning the House';
  exception when insufficient_privilege then null;
  end;
  perform public.issue_access_invite('business_creator', f.creator || '@example.com',
    encode(sha256(convert_to(f.creator_token, 'UTF8')), 'hex'));
  perform public.issue_access_invite('business_creator', f.stranger || '@example.com',
    encode(sha256(convert_to(f.conflict_token, 'UTF8')), 'hex'));

  perform set_config('request.jwt.claim.sub', f.stranger::text, true);
  begin
    perform public.accept_access_invite(f.creator_token);
    raise exception 'Account with a different email accepted the invitation';
  exception when sqlstate 'PIV01' then null;
  end;
  begin
    perform public.accept_access_invite(f.conflict_token);
    raise exception 'Invitation accepted by merging a conflicting email identity';
  exception when sqlstate 'PIV02' then null;
  end;

  perform set_config('request.jwt.claim.sub', f.creator::text, true);
  begin
    perform public.accept_access_invite(f.expired_token);
    raise exception 'An expired invitation was accepted';
  exception when sqlstate 'PIV01' then null;
  end;
  destination := public.accept_access_invite(f.creator_token);
  if destination->>'nextPath' <> '/company/new' or public.accept_access_invite(f.creator_token) <> destination then
    raise exception 'Invalid business invite destination or repeated acceptance result';
  end if;

  perform set_config('request.jwt.claim.sub', f.manager::text, true);
  destination := public.accept_access_invite(f.admin_token);
  if destination->>'nextPath' <> '/company/agui-local-hr' then
    raise exception 'Workspace invitation returned the wrong destination';
  end if;
  begin
    perform public.issue_access_invite('workspace_admin', f.stranger || '@example.com', repeat('0',64), f.house);
    raise exception 'Workspace administrator could invite another administrator';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
declare f invite_test%rowtype;
begin
  select * into strict f from invite_test;
  if (select count(*) from public.entity_policies e join public.policies p on p.id = e.policy_id
      where e.entity_id = f.creator and p.key = 'houses:create') <> 1 then
    raise exception 'Create business permission was not granted exactly once';
  end if;
  if exists (select 1 from public.house_roles where entity_id = f.creator) then
    raise exception 'Create business permission granted a workspace role';
  end if;
  if (select count(*) from public.house_roles where entity_id = f.manager) <> 1
    or not exists (select 1 from public.house_roles where entity_id = f.manager and house_id = f.house and role = 'house_manager') then
    raise exception 'Workspace administrator role was not scoped to the target House';
  end if;
  if exists (select 1 from public.entity_policies e join public.policies p on p.id = e.policy_id
    where e.entity_id = f.manager and p.key = 'houses:create') then
    raise exception 'Workspace administrator received Create business permission';
  end if;
end;
$$;

select 'PASS: verified recipient, acceptance retry, separate permissions, and owner-only workspace invitations';
rollback;
