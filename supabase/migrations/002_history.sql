-- The next edit's before-image is the after-image of this edit.
create or replace function public.df_read() returns jsonb language sql stable security definer set search_path='' as $$
with mine as (select * from public.df_changes where owner=auth.uid()),
versions as (
 select c.id,e.n,e.item->'before' as prior,
 lead(e.item->'before',1,r.data) over(partition by r.id order by c.id,e.n) as next
 from mine c cross join lateral jsonb_array_elements(c.edits) with ordinality e(item,n)
 join public.df_records r on r.id=(e.item->>'id')::uuid and r.owner=auth.uid()
), summaries as (
 select id,jsonb_agg(jsonb_build_object(
 'action',case when prior is null or prior='null' then 'created' when next is null or next='null' then 'archived' else 'edited' end,
 'kind',coalesce(next->>'kind',prior->>'kind'),
 'title',coalesce(next->>'title',prior->>'title'),
 'fields',array(select key from jsonb_object_keys(coalesce(nullif(prior,'null'),'{}') || coalesce(nullif(next,'null'),'{}')) key where prior->key is distinct from next->key order by key)
 ) order by n) as items from versions group by id
)
select jsonb_build_object('records',coalesce((select jsonb_agg(to_jsonb(r)-'owner') from public.df_records r where owner=auth.uid()),'[]'),
'history',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'at',created_at,'reverses',reverses,'count',jsonb_array_length(edits),'items',items,'undone',exists(select 1 from mine u where u.reverses=c.id)) order by c.id desc) from mine c join summaries using(id)),'[]'))
$$;
