-- Optional hosted access requests. No workspace records or client-side grants.
begin;
create table if not exists public.df_access_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  note text not null,
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','sending','approved'))
);
create table if not exists public.df_access_attempts (
  source text not null,
  attempted_at timestamptz not null default now()
);
alter table public.df_access_requests enable row level security;
alter table public.df_access_attempts enable row level security;
revoke all on public.df_access_requests, public.df_access_attempts
  from public, anon, authenticated, service_role;

create or replace function public.df_access_queue()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'requests', coalesce(jsonb_agg(to_jsonb(r) - 'status' order by created_at)
      filter (where status = 'pending'), '[]'),
    'used', count(*) filter (where status <> 'pending')
  ) from public.df_access_requests r
$$;

create or replace function public.df_request_access(
  p_email text, p_note text, p_source text, p_limit integer
) returns text language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize these low-volume writes, including the quota check and reservation.
  perform pg_advisory_xact_lock(761198, 3);
  delete from public.df_access_attempts where attempted_at <= now() - interval '1 hour';
  if (select count(*) from public.df_access_attempts where source = p_source) >= 5 then
    return 'rate';
  end if;
  insert into public.df_access_attempts(source) values (p_source);
  if (select count(*) from public.df_access_requests where status <> 'pending') >= p_limit
     or (select count(*) from public.df_access_requests where status = 'pending') >= 50 then
    return 'limit';
  end if;
  insert into public.df_access_requests(email, note) values (p_email, p_note)
    on conflict (email) do nothing;
  return 'ok';
end
$$;

create or replace function public.df_review_access(
  p_id uuid, p_action text, p_limit integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  recipient text;
begin
  perform pg_advisory_xact_lock(761198, 3);
  if p_action = 'approve' then
    select email into recipient from public.df_access_requests
      where id = p_id and status = 'pending';
    if not found then return 'missing'; end if;
    if (select count(*) from public.df_access_requests where status <> 'pending') >= p_limit then
      return 'limit';
    end if;
    update public.df_access_requests set status = 'sending' where id = p_id;
    return recipient;
  elsif p_action = 'reject' then
    delete from public.df_access_requests where id = p_id and status = 'pending';
  elsif p_action = 'sent' then
    update public.df_access_requests set status = 'approved', note = ''
      where id = p_id and status = 'sending';
  elsif p_action = 'failed' then
    update public.df_access_requests set status = 'pending'
      where id = p_id and status = 'sending';
  else
    return 'missing';
  end if;
  return case when found then 'ok' else 'missing' end;
end
$$;

revoke all on function public.df_access_queue(), public.df_request_access(text,text,text,integer),
  public.df_review_access(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.df_access_queue(), public.df_request_access(text,text,text,integer),
  public.df_review_access(uuid,text,integer) to service_role;
commit;
