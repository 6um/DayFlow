begin;

create schema if not exists dayflow_plugin;
revoke all on schema dayflow_plugin from public;

do $$
begin
  if not exists (select from pg_roles where rolname = 'dayflow_mcp') then
    create role dayflow_mcp nologin noinherit;
  end if;
end
$$;

create table if not exists dayflow_plugin.oauth_clients (
  client_id text primary key,
  resource text not null check (resource ~ '^https://[^/]+/mcp$')
);
alter table dayflow_plugin.oauth_clients enable row level security;
revoke all on dayflow_plugin.oauth_clients from public, anon, authenticated, dayflow_mcp;
do $$
begin
  if not exists (
    select from pg_policies
    where schemaname = 'dayflow_plugin' and tablename = 'oauth_clients'
      and policyname = 'oauth_client_hook_read'
  ) then
    create policy oauth_client_hook_read on dayflow_plugin.oauth_clients
      for select to supabase_auth_admin using (true);
  end if;
end
$$;
grant usage on schema public, dayflow_plugin to supabase_auth_admin;
grant select on dayflow_plugin.oauth_clients to supabase_auth_admin;

create or replace function public.df_plugin_access_token_hook(event jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(
    (select jsonb_set(event, '{claims,aud}', to_jsonb(resource))
       from dayflow_plugin.oauth_clients
      where client_id = event->'claims'->>'client_id'),
    event
  )
$$;
revoke all on function public.df_plugin_access_token_hook(jsonb)
  from public, anon, authenticated, dayflow_mcp;
grant execute on function public.df_plugin_access_token_hook(jsonb) to supabase_auth_admin;

create or replace function dayflow_plugin.require_session()
returns void language plpgsql stable security definer set search_path = '' as $$
declare claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if not exists (
    select 1 from auth.sessions s
    join auth.users u on u.id = s.user_id
    where s.id = (claims->>'session_id')::uuid and s.user_id = auth.uid()
      and (s.not_after is null or s.not_after > now())
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
  ) or not exists (
    select 1 from dayflow_plugin.oauth_clients c
    where c.client_id = claims->>'client_id' and c.resource = claims->>'aud'
  ) then
    raise exception 'auth_required';
  end if;
end
$$;
revoke all on function dayflow_plugin.require_session() from public;

create or replace function dayflow_plugin.read_records()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform dayflow_plugin.require_session();
  return public.df_read()->'records';
end
$$;

create or replace function dayflow_plugin.write_records(ops jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  perform dayflow_plugin.require_session();
  return public.df_write(ops);
end
$$;

revoke all on function dayflow_plugin.read_records(), dayflow_plugin.write_records(jsonb) from public;
grant usage on schema dayflow_plugin to dayflow_mcp;
grant execute on function dayflow_plugin.read_records(), dayflow_plugin.write_records(jsonb) to dayflow_mcp;

commit;
