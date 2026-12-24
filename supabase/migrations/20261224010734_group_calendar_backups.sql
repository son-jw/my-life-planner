begin;
-- Separate from personal JSON, Storage and daily-backup jobs. Only trusted RPCs
-- can create immutable manifests. Old payloads are pruned; file digests remain.
create table mlp_private.group_calendar_backups(
 id uuid primary key default gen_random_uuid(),seq bigint generated always as identity,
 group_id uuid not null references mlp_private.family_groups(id),kind text not null check(kind in ('manual','daily')),
 backup_day date not null default (now() at time zone 'Asia/Seoul')::date,
 created_at timestamptz not null default clock_timestamp(),event_count integer not null check(event_count between 0 and 2000),
 digest bytea not null,payload jsonb
);
create index group_calendar_backups_recent on mlp_private.group_calendar_backups(group_id,seq desc);
create unique index group_calendar_backup_daily on mlp_private.group_calendar_backups(group_id,backup_day) where kind='daily';
alter table mlp_private.group_calendar_backups enable row level security;
revoke all on mlp_private.group_calendar_backups from public,anon,authenticated;
grant all on mlp_private.group_calendar_backups to service_role;
grant usage on sequence mlp_private.group_calendar_backups_seq_seq to service_role;

create function mlp_private.group_backup_owner(actor uuid,gid uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from mlp_private.family_groups g join mlp_private.family_members m on m.group_id=g.id
 join mlp_private.allowed_users a on a.user_id=m.user_id join auth.users u on u.id=a.user_id join auth.identities i on i.user_id=u.id
 where g.id=gid and g.owner_id=actor and m.user_id=actor and m.active and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and i.provider='google' and i.identity_data->>'email_verified'='true' and lower(i.identity_data->>'email')=lower(u.email));
$$;

create function mlp_private.take_group_backup(gid uuid,backup_kind text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare g mlp_private.family_groups;b mlp_private.group_calendar_backups;doc jsonb;rows jsonb;
begin
 select * into g from mlp_private.family_groups where id=gid for update;
 if g.id is null or not mlp_private.group_backup_owner(g.owner_id,gid) then raise exception using errcode='42501',message='Group unavailable';end if;
 if backup_kind not in ('manual','daily') or backup_kind is null then raise exception 'Invalid backup kind';end if;
 if backup_kind='daily' then
  select * into b from mlp_private.group_calendar_backups where group_id=gid and kind='daily' and backup_day=(now() at time zone 'Asia/Seoul')::date;
  if b.id is not null then return b.id;end if;
 else
  if exists(select 1 from mlp_private.group_calendar_backups where group_id=gid and kind='manual' and created_at>now()-interval '1 minute')
   or (select count(*) from mlp_private.group_calendar_backups where group_id=gid and kind='manual' and backup_day=(now() at time zone 'Asia/Seoul')::date)>=10 then
   raise exception using errcode='PT429',message='Backup rate limit';end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'author_id',author_id,'request_key',request_key,'title',title,'notes',notes,
  'event_date',event_date,'event_time',to_char(event_time,'HH24:MI'),'version',version) order by id),'[]'::jsonb) into rows
 from mlp_private.family_events where group_id=gid and deleted_at is null;
 b.id:=gen_random_uuid();b.created_at:=clock_timestamp();
 doc:=jsonb_build_object('format','dayweave/group-calendar-v1','backup_id',b.id,'group_id',gid,'group_name',g.name,'created_at',b.created_at,'events',rows);
 if octet_length(doc::text)>20971520 then raise exception using errcode='PT413',message='Backup size limit';end if;
 insert into mlp_private.group_calendar_backups(id,group_id,kind,created_at,event_count,digest,payload)
 values(b.id,gid,backup_kind,b.created_at,jsonb_array_length(rows),sha256(convert_to(doc::text,'UTF8')),doc);
 update mlp_private.group_calendar_backups set payload=null where group_id=gid and payload is not null and id not in
  (select id from mlp_private.group_calendar_backups where group_id=gid order by seq desc limit 7);
 return b.id;
end$$;

create function public.mlp_group_backup(actor uuid,action text,gid uuid,bid uuid default null,payload jsonb default null,expected_state text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare g mlp_private.family_groups;b mlp_private.group_calendar_backups;doc jsonb;r jsonb;e mlp_private.family_events;
 added int:=0;revived int:=0;skipped int:=0;conflicts int:=0;state_hash text;proposed jsonb:='[]';active_count int;
begin
 perform pg_advisory_xact_lock(hashtextextended('family:'||actor::text,0));
 select * into g from mlp_private.family_groups where id=gid for update;
 if g.id is null or not mlp_private.group_backup_owner(actor,gid) then raise exception using errcode='42501',message='Group owner required';end if;
 if action='list' then return jsonb_build_object('backups',coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'created_at',created_at,'event_count',event_count) order by seq desc)
  from (select * from mlp_private.group_calendar_backups q where q.group_id=gid and q.payload is not null order by q.seq desc limit 7) s),'[]'::jsonb));end if;
 if action='create' then return jsonb_build_object('backup_id',mlp_private.take_group_backup(gid,'manual'));end if;
 if action not in ('download','preview','restore','file_preview','file_restore') or action is null then raise exception 'Invalid action';end if;
 if action in ('file_preview','file_restore') then
  if jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>20971520 then raise exception using errcode='PT422',message='Invalid backup';end if;
  begin bid:=(payload->>'backup_id')::uuid;exception when others then raise exception using errcode='PT422',message='Invalid backup';end;
 end if;
 select * into b from mlp_private.group_calendar_backups where id=bid and group_id=gid;
 if b.id is null then raise exception using errcode='42501',message='Backup unavailable';end if;
 doc:=case when action in ('file_preview','file_restore') then payload else b.payload end;
 if doc is null then raise exception using errcode='PT422',message='Use downloaded file';end if;
 if sha256(convert_to(doc::text,'UTF8'))<>b.digest or doc->>'format'<>'dayweave/group-calendar-v1' or (doc->>'group_id')::uuid<>gid then
  raise exception using errcode='PT422',message='Changed or foreign backup';end if;
 if action='download' then return doc;end if;
 select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(v) order by v.id)::text,'[]'),'UTF8')),'hex') into state_hash from mlp_private.family_events v where group_id=gid;
 if action in ('restore','file_restore') and expected_state is distinct from state_hash then raise exception using errcode='PT409',message='Backup preview is stale';end if;
 -- Every event is from a DB-sealed snapshot. Never trust uploaded authors/roles.
 for r in select value from jsonb_array_elements(doc->'events') loop
  select * into e from mlp_private.family_events where id=(r->>'id')::uuid;
  if e.id is null then select * into e from mlp_private.family_events where group_id=gid and author_id=(r->>'author_id')::uuid and request_key=(r->>'request_key')::uuid;end if;
  if e.id is not null and e.group_id<>gid then conflicts:=conflicts+1;
  elsif e.id is not null and e.deleted_at is null then skipped:=skipped+1;
  elsif not exists(select 1 from mlp_private.family_members where group_id=gid and user_id=(r->>'author_id')::uuid) then conflicts:=conflicts+1;
  elsif e.id is not null then
   -- Recover the latest deleted contents, including edits newer than the backup.
   revived:=revived+1;proposed:=proposed||jsonb_build_array(jsonb_build_object('id',e.id,'date',e.event_date,'revive',true));
  elsif exists(select 1 from mlp_private.family_events where group_id=gid and author_id=(r->>'author_id')::uuid and request_key=(r->>'request_key')::uuid) then skipped:=skipped+1;
  else added:=added+1;proposed:=proposed||jsonb_build_array(jsonb_build_object('id',r->>'id','date',r->>'event_date','revive',false));end if;
 end loop;
 select count(*) into active_count from mlp_private.family_events where group_id=gid and deleted_at is null;
 if active_count+added+revived>2000 or exists(
  select 1 from (select date_trunc('month',event_date)::date as month from mlp_private.family_events where group_id=gid and deleted_at is null
   union all select date_trunc('month',(x->>'date')::date)::date from jsonb_array_elements(proposed) x) dates group by month having count(*)>200) then
  conflicts:=conflicts+1;
 end if;
 if action in ('preview','file_preview') then return jsonb_build_object('added',added,'revived',revived,'skipped',skipped,'conflicts',conflicts,'state',state_hash,'backup_id',bid);end if;
 if conflicts>0 then raise exception using errcode='PT422',message='Restore conflict or calendar capacity';end if;
 for r in select value from jsonb_array_elements(proposed) loop
  if (r->>'revive')::boolean then
   update mlp_private.family_events set deleted_at=null,version=version+1,updated_at=now() where id=(r->>'id')::uuid and group_id=gid;
  else
   select value into doc from jsonb_array_elements(case when action='file_restore' then payload->'events' else b.payload->'events' end) where value->>'id'=r->>'id';
   -- Fresh UUID after a physical removal prevents an old client version matching
   -- a reconstructed row. Stable author/request_key prevents repeat duplicates.
   insert into mlp_private.family_events(group_id,author_id,request_key,title,notes,event_date,event_time,version)
   values(gid,(doc->>'author_id')::uuid,(doc->>'request_key')::uuid,doc->>'title',doc->>'notes',(doc->>'event_date')::date,nullif(doc->>'event_time','')::time,(doc->>'version')::int+1);
  end if;
 end loop;
 return jsonb_build_object('added',added,'revived',revived,'skipped',skipped);
end$$;

create function mlp_private.daily_group_backups() returns integer language plpgsql security invoker set search_path='' as $$
declare g record;n integer:=0;begin
 for g in select id,owner_id from mlp_private.family_groups order by id loop
  if mlp_private.group_backup_owner(g.owner_id,g.id) then perform mlp_private.take_group_backup(g.id,'daily');n:=n+1;end if;
 end loop;return n;
end$$;
revoke all on function mlp_private.group_backup_owner(uuid,uuid),mlp_private.take_group_backup(uuid,text),mlp_private.daily_group_backups(),public.mlp_group_backup(uuid,text,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function mlp_private.group_backup_owner(uuid,uuid),mlp_private.take_group_backup(uuid,text),mlp_private.daily_group_backups(),public.mlp_group_backup(uuid,text,uuid,uuid,jsonb,text) to service_role;
-- 03:15 KST, with two same-day idempotent retries. Existing personal backup and
-- 08:00 TODO schedules are untouched.
select cron.schedule('mlp-group-calendar-backups','15,20,25 18 * * *','select mlp_private.daily_group_backups();');
commit;
