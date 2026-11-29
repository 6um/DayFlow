create table public.df_records (
 owner uuid not null, id uuid not null, data jsonb, revision bigint not null,
 primary key(owner,id)
);
create table public.df_changes (
 owner uuid not null, id bigint generated always as identity primary key,
 created_at timestamptz default now(), edits jsonb not null, reverses bigint
);
alter table public.df_records enable row level security;
alter table public.df_changes enable row level security;
revoke all on public.df_records,public.df_changes from public,anon,authenticated;

create function public.df_read() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('records',coalesce((select jsonb_agg(to_jsonb(r)-'owner') from public.df_records r where owner=auth.uid()),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',id,'at',created_at,'reverses',reverses,'count',jsonb_array_length(edits)) order by id desc) from public.df_changes where owner=auth.uid()),'[]'::jsonb))
$$;

create function public.df_write(ops jsonb, undo_id bigint default null) returns bigint
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); op jsonb; oldrow public.df_records; cid bigint; changeset jsonb:='[]'; key uuid;
begin
 if u is null then raise exception 'auth_required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 if undo_id is not null then
 select jsonb_agg(jsonb_build_object('id',e->'id','expected',c.id,'data',e->'before')) into ops
 from public.df_changes c cross join lateral jsonb_array_elements(c.edits) e where c.owner=u and c.id=undo_id;
 end if;
 if ops is null or jsonb_typeof(ops)<>'array' or jsonb_array_length(ops)=0 then raise exception 'empty_change'; end if;
 insert into public.df_changes(owner,edits,reverses) values(u,changeset,undo_id) returning id into cid;
 for op in select * from jsonb_array_elements(ops) loop
 key:=(op->>'id')::uuid;
 select * into oldrow from public.df_records where owner=u and id=key;
 if coalesce(oldrow.revision,0) is distinct from (op->>'expected')::bigint then raise exception 'revision_conflict'; end if;
 changeset:=changeset||jsonb_build_array(jsonb_build_object('id',key,'before',oldrow.data));
 insert into public.df_records values(u,key,nullif(op->'data','null'),cid)
 on conflict(owner,id) do update set data=excluded.data,revision=excluded.revision;
 end loop;
 -- Validate references after the whole batch (including undo).
 if exists(select 1 from public.df_records r cross join lateral (values ('project','project'),('parent','task'),('task','task')) as ref(field,kind)
 where r.owner=u and r.data->>ref.field is not null and r.data->>ref.field<>'' and not exists
 (select 1 from public.df_records p where p.owner=u and p.id::text=r.data->>ref.field and p.data->>'kind'=ref.kind)) then raise exception 'linked_record'; end if;
 if exists(select 1 from public.df_records r where r.owner=u and r.data is not null and (
 coalesce(r.data->>'kind','') not in ('task','idea','project','block','pref','view')
 or (r.data->>'kind' in ('task','project','idea','view') and trim(coalesce(r.data->>'title',''))='')
 or (r.data->>'kind' in ('task','project','view') and coalesce(r.data->>'status','') not in ('','todo','doing','done'))
 or (r.data->>'kind' in ('task','view') and coalesce(r.data->>'priority','') not in ('','normal','low','high'))
 or (r.data->>'kind'='block' and (nullif(r.data->>'task','') is null or (r.data->>'start')::timestamptz is null or (r.data->>'end')::timestamptz is null or (r.data->>'start')::timestamptz >= (r.data->>'end')::timestamptz))
 or (r.data->>'kind'='pref' and (r.id <> '00000000-0000-4000-8000-000000000002' or coalesce(r.data->>'lang','') not in ('en','zh') or not exists(select 1 from pg_timezone_names z where z.name=r.data->>'zone')))
 or (r.data->>'kind'='task' and nullif(r.data->>'due','') is not null and (r.data->>'due')::timestamptz is null)
 )) then raise exception 'invalid_data'; end if;
 if exists(select 1 from public.df_records r join public.df_records p on p.owner=u and p.id::text=r.data->>'parent'
 where r.owner=u and coalesce(r.data->>'project','')<>coalesce(p.data->>'project','')) then raise exception 'linked_record'; end if;
 if exists(with recursive ancestry(id,parent,path,cycle) as (
 select id,data->>'parent',array[id],false from public.df_records where owner=u and nullif(data->>'parent','') is not null
 union all select p.id,p.data->>'parent',a.path||p.id,p.id=any(a.path) from ancestry a join public.df_records p on p.owner=u and p.id::text=a.parent where not a.cycle
 ) select 1 from ancestry where cycle) then raise exception 'linked_record'; end if;
 update public.df_changes set edits=changeset where id=cid;
 return cid;
end $$;
revoke all on function public.df_read(),public.df_write(jsonb,bigint) from public;
grant execute on function public.df_read(),public.df_write(jsonb,bigint) to authenticated;
