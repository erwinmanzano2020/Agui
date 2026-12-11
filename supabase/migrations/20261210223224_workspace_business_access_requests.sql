-- Platform onboarding requests precede account and House creation. Only platform GMs may review them.
create table workspace_internal.business_access_requests (
  id uuid primary key default gen_random_uuid(),
  business_name text not null,
  email text not null unique,
  requested_at timestamptz not null default now(),
  invite_hash text references workspace_internal.access_invites(token_hash),
  sending_at timestamptz,
  invited_at timestamptz
);
alter table workspace_internal.business_access_requests enable row level security;
revoke all on workspace_internal.business_access_requests from public, anon, authenticated, service_role;

create function workspace_internal.require_business_inviter()
returns void language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is null or not workspace_internal.can_issue_access_invite(public.current_entity_id(), 'business_creator', null) then
    raise insufficient_privilege using message = 'Platform admin access required';
  end if;
end;
$$;

create function workspace_internal.request_business_access(p_business text, p_email text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_business text := trim(p_business);
  v_email text := lower(trim(p_email));
begin
  if v_business is null or char_length(v_business) not between 2 and 120
     or v_email is null or char_length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise invalid_parameter_value using message = 'Enter a business name and a valid email address';
  end if;
  insert into workspace_internal.business_access_requests(business_name, email)
  values(v_business, v_email) on conflict (email) do nothing;
end;
$$;

create function workspace_internal.list_business_access_requests()
returns table(id uuid, business_name text, email text, requested_at timestamptz, sending boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform workspace_internal.require_business_inviter();
  return query select r.id, r.business_name, r.email, r.requested_at,
    coalesce(r.sending_at > now() - interval '2 minutes', false)
    from workspace_internal.business_access_requests r
    left join workspace_internal.access_invites i on i.token_hash = r.invite_hash
    where r.invited_at is null and i.accepted_at is null
    order by r.requested_at, r.id;
end;
$$;

create function workspace_internal.start_business_access_invite(p_request uuid, p_hash text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_request workspace_internal.business_access_requests;
begin
  perform workspace_internal.require_business_inviter();
  select * into v_request from workspace_internal.business_access_requests where id = p_request for update;
  if not found or v_request.invited_at is not null
     or v_request.sending_at > now() - interval '2 minutes' then
    raise sqlstate 'PBR01' using message = 'Request is unavailable or already being sent';
  end if;
  if v_request.invite_hash is not null then
    update workspace_internal.access_invites set expires_at = now()
    where token_hash = v_request.invite_hash and accepted_at is null;
    if not found then
      raise sqlstate 'PBR01' using message = 'Request is unavailable or already accepted';
    end if;
  end if;
  perform workspace_internal.issue_access_invite('business_creator', v_request.email, p_hash, null);
  update workspace_internal.business_access_requests set invite_hash = p_hash, sending_at = now() where id = p_request;
  return v_request.email;
end;
$$;

create function workspace_internal.finish_business_access_invite(p_request uuid, p_hash text, p_sent boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform workspace_internal.require_business_inviter();
  perform 1 from workspace_internal.business_access_requests
    where id = p_request and invite_hash = p_hash and sending_at is not null for update;
  if not found then
    raise sqlstate 'PBR01' using message = 'Invitation attempt is no longer current';
  end if;
  if p_sent is true then
    update workspace_internal.business_access_requests set invited_at = now(), sending_at = null where id = p_request;
  else
    update workspace_internal.access_invites set expires_at = now() where token_hash = p_hash and accepted_at is null;
    update workspace_internal.business_access_requests set sending_at = null where id = p_request;
  end if;
end;
$$;

create function public.request_business_access(p_business text, p_email text)
returns void language sql security definer set search_path = ''
as $$ select workspace_internal.request_business_access(p_business, p_email); $$;

create function public.list_business_access_requests()
returns table(id uuid, business_name text, email text, requested_at timestamptz, sending boolean)
language sql stable set search_path = ''
as $$ select * from workspace_internal.list_business_access_requests(); $$;

create function public.start_business_access_invite(p_request uuid, p_hash text)
returns text language sql set search_path = ''
as $$ select workspace_internal.start_business_access_invite(p_request, p_hash); $$;

create function public.finish_business_access_invite(p_request uuid, p_hash text, p_sent boolean)
returns void language sql set search_path = ''
as $$ select workspace_internal.finish_business_access_invite(p_request, p_hash, p_sent); $$;

revoke all on function workspace_internal.require_business_inviter(),
  workspace_internal.request_business_access(text, text), public.request_business_access(text, text),
  workspace_internal.list_business_access_requests(), public.list_business_access_requests(),
  workspace_internal.start_business_access_invite(uuid, text), public.start_business_access_invite(uuid, text),
  workspace_internal.finish_business_access_invite(uuid, text, boolean), public.finish_business_access_invite(uuid, text, boolean)
  from public, anon, authenticated, service_role;

grant execute on function public.request_business_access(text, text) to anon, authenticated;
grant execute on function workspace_internal.list_business_access_requests(), public.list_business_access_requests(),
  workspace_internal.start_business_access_invite(uuid, text), public.start_business_access_invite(uuid, text),
  workspace_internal.finish_business_access_invite(uuid, text, boolean), public.finish_business_access_invite(uuid, text, boolean)
  to authenticated;

notify pgrst, 'reload schema';
