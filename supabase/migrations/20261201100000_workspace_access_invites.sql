do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'policies' and column_name = 'action') then
    execute $sql$insert into public.policies(key, action, resource, description)
      values ('houses:create', 'houses:create', 'houses', 'Create a business workspace') on conflict (key) do nothing$sql$;
  else
    insert into public.policies(key, description)
    values ('houses:create', 'Create a business workspace') on conflict (key) do nothing;
  end if;
end;
$$;

-- Some local fixtures have no House-role RLS. Role writes in that setup use trusted commands.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.house_roles'::regclass) then
    revoke insert, update, delete, truncate on public.house_roles from public, anon, authenticated;
  end if;
end;
$$;

create table workspace_internal.access_invites (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  email text not null,
  kind text not null check (kind in ('business_creator', 'workspace_admin')),
  house_id uuid references public.houses(id) on delete cascade,
  issuer_entity uuid not null references public.entities(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '24 hours',
  accepted_by uuid references auth.users(id) on delete cascade,
  accepted_at timestamptz,
  check ((kind = 'workspace_admin') = (house_id is not null))
);
revoke all on workspace_internal.access_invites from public, anon, authenticated, service_role;

create function workspace_internal.can_issue_access_invite(p_entity uuid, p_kind text, p_house uuid)
returns boolean language sql stable set search_path = ''
as $$
  select case
    when p_kind = 'business_creator' and p_house is null then exists (
      select 1 from public.platform_roles where entity_id = p_entity and 'game_master' = any(roles)
    )
    when p_kind = 'workspace_admin' and p_house is not null then exists (
      select 1 from public.house_roles where house_id = p_house and entity_id = p_entity
        and lower(role) in ('house_owner', 'business_owner', 'owner')
    )
    else false
  end;
$$;

create function workspace_internal.issue_access_invite(p_kind text, p_email text, p_hash text, p_house uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := public.current_entity_id();
  v_email text := lower(trim(p_email));
begin
  if auth.uid() is null or not workspace_internal.can_issue_access_invite(v_actor, p_kind, p_house) then
    raise sqlstate '42501' using message = 'You do not have permission to send this invite';
  end if;
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise sqlstate '22023' using message = 'Enter a valid email address';
  end if;
  insert into workspace_internal.access_invites(token_hash, kind, email, house_id, issuer_entity)
  values (p_hash, p_kind, v_email, p_house, v_actor);
end;
$$;

create function public.issue_access_invite(p_kind text, p_email text, p_hash text, p_house uuid default null)
returns void language sql security invoker set search_path = ''
as $$ select workspace_internal.issue_access_invite(p_kind, p_email, p_hash, p_house); $$;

create function workspace_internal.accept_access_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_account uuid := auth.uid();
  v_email text;
  v_actor uuid;
  v_invite workspace_internal.access_invites;
  v_policy uuid;
  v_slug text;
begin
  if v_account is null then raise sqlstate '42501' using message = 'Sign in to accept this invite'; end if;
  select lower(email) into v_email from auth.users
  where id = v_account and email_confirmed_at is not null;
  if v_email is null then raise sqlstate '42501' using message = 'Use a verified email to accept this invite'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise sqlstate 'PIV01' using message = 'Invite unavailable'; end if;

  select * into v_invite from workspace_internal.access_invites
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;
  if not found or v_invite.email <> v_email
    or (v_invite.accepted_by is not null and v_invite.accepted_by <> v_account) then
    raise sqlstate 'PIV01' using message = 'Invite unavailable';
  end if;
  if v_invite.accepted_by is null then
    if v_invite.expires_at <= now()
       or not workspace_internal.can_issue_access_invite(v_invite.issuer_entity, v_invite.kind, v_invite.house_id) then
      raise sqlstate 'PIV01' using message = 'Invite unavailable';
    end if;

    v_actor := coalesce(public.current_entity_id(), v_account);
    -- Link the verified mailbox only to this authenticated account's entity.
    -- A contact already associated with another entity requires separate identity review.
    insert into public.entities(id, display_name) values (v_actor, v_email) on conflict (id) do nothing;
    if exists (select 1 from public.entity_identifiers
      where lower(identifier_type::text) = 'email' and lower(identifier_value) = v_email and entity_id <> v_actor) then
      raise sqlstate 'PIV02' using message = 'Account identity needs review';
    end if;
    if not exists (select 1 from public.entity_identifiers
      where entity_id = v_actor and identifier_type = 'EMAIL' and identifier_value = v_email) then
      insert into public.entity_identifiers(entity_id, identifier_type, identifier_value)
      values (v_actor, 'EMAIL', v_email) on conflict (identifier_type, identifier_value) do nothing;
    end if;
    if not exists (select 1 from public.entity_identifiers
      where entity_id = v_actor and identifier_type = 'EMAIL' and identifier_value = v_email) then
      raise sqlstate 'PIV02' using message = 'Account identity needs review';
    end if;

    if v_invite.kind = 'business_creator' then
      select id into strict v_policy from public.policies where key = 'houses:create';
      if to_regclass('public.entity_policy_grants') is not null then
        execute 'insert into public.entity_policy_grants(entity_id, policy_id, granted_via)
          values ($1, $2, ''invitation'') on conflict do nothing' using v_actor, v_policy;
      else
        insert into public.entity_policies(entity_id, policy_id) values (v_actor, v_policy) on conflict do nothing;
      end if;
    else
      insert into public.house_roles(house_id, entity_id, role)
      values (v_invite.house_id, v_actor, 'house_manager') on conflict do nothing;
    end if;
    update workspace_internal.access_invites set accepted_by = v_account, accepted_at = now()
    where token_hash = v_invite.token_hash;
  end if;

  if v_invite.house_id is not null then select slug into v_slug from public.houses where id = v_invite.house_id; end if;
  return jsonb_build_object('nextPath', case when v_invite.kind = 'business_creator' then '/company/new'
    when v_slug is not null then '/company/' || v_slug else '/me' end);
end;
$$;

create function public.accept_access_invite(p_token text)
returns jsonb language sql security invoker set search_path = ''
as $$ select workspace_internal.accept_access_invite(p_token); $$;

revoke all on function workspace_internal.can_issue_access_invite(uuid,text,uuid),
  workspace_internal.issue_access_invite(text,text,text,uuid), public.issue_access_invite(text,text,text,uuid),
  workspace_internal.accept_access_invite(text), public.accept_access_invite(text) from public, anon, authenticated, service_role;
grant execute on function workspace_internal.issue_access_invite(text,text,text,uuid), public.issue_access_invite(text,text,text,uuid),
  workspace_internal.accept_access_invite(text), public.accept_access_invite(text) to authenticated;

notify pgrst, 'reload schema';
