begin;
-- Personal public.events and its policies are deliberately untouched.
create table mlp_private.family_events (
 id uuid primary key default gen_random_uuid(),
 group_id uuid not null references mlp_private.family_groups(id),
 author_id uuid not null,
 request_key uuid not null,
 title text not null check(char_length(btrim(title)) between 1 and 120),
 notes text not null default '' check(char_length(notes)<=2000),
 event_date date not null check(event_date between date '1000-01-01' and date '9999-12-31'),
 event_time time check(event_time < time '24:00' and extract(second from event_time)=0),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),deleted_at timestamptz,
 foreign key(group_id,author_id) references mlp_private.family_members(group_id,user_id),
 unique(group_id,author_id,request_key)
);
create index family_events_calendar on mlp_private.family_events(group_id,event_date,id) where deleted_at is null;
alter table mlp_private.family_events enable row level security;
revoke all on mlp_private.family_events from public,anon,authenticated;
grant all on mlp_private.family_events to service_role;

create function public.mlp_family_calendar(actor uuid,action text,gid uuid,eid uuid default null,
 expected_version integer default null,payload jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare g mlp_private.family_groups;e mlp_private.family_events;day_value date;time_value time;
 start_day date;end_day date;key_value uuid;result jsonb;
begin
 if not exists(select 1 from mlp_private.allowed_users a join auth.users u on u.id=a.user_id join auth.identities i on i.user_id=u.id
 where u.id=actor and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and i.provider='google'
 and i.identity_data->>'email_verified'='true' and lower(i.identity_data->>'email')=lower(u.email)) then
 raise exception using errcode='42501',message='Verified account required';end if;
 -- Same lock order as membership/invite operations: removal and writes serialize.
 perform pg_advisory_xact_lock(hashtextextended('family:'||actor::text,0));
 select * into g from mlp_private.family_groups where id=gid for update;
 if g.id is null or not exists(select 1 from mlp_private.family_members where group_id=gid and user_id=actor and active) then
 raise exception using errcode='42501',message='Group unavailable';end if;
 if jsonb_typeof(payload) is distinct from 'object' then raise exception 'Invalid payload';end if;
 if action='list' then
  if exists(select 1 from jsonb_object_keys(payload) k where k not in ('from','to'))
   or coalesce(payload->>'from','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(payload->>'to','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid range';end if;
  start_day:=(payload->>'from')::date;end_day:=(payload->>'to')::date;
  if start_day<date '1000-01-01' or end_day>date '9999-12-31' or end_day<start_day or end_day-start_day>62 then raise exception 'Invalid range';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'title',v.title,'notes',v.notes,'event_date',v.event_date,
   'event_time',to_char(v.event_time,'HH24:MI'),'version',v.version,'author_nickname',case when m.active then m.nickname else '탈퇴한 멤버' end,
   'is_mine',v.author_id=actor,'can_edit',v.author_id=actor or g.owner_id=actor) order by v.event_date,v.event_time nulls first,v.id),'[]'::jsonb)
   into result from mlp_private.family_events v join mlp_private.family_members m on m.group_id=v.group_id and m.user_id=v.author_id
   where v.group_id=gid and v.deleted_at is null and v.event_date between start_day and end_day;
  return jsonb_build_object('events',result);
 end if;
 if action not in ('create','update','delete') or action is null then raise exception 'Invalid action';end if;
 if action in ('update','delete') then
  select * into e from mlp_private.family_events where id=eid and group_id=gid for update;
  if e.id is null or (e.author_id<>actor and g.owner_id<>actor) then raise exception using errcode='42501',message='Event unavailable';end if;
  if e.deleted_at is not null or expected_version is null or expected_version<>e.version then raise exception using errcode='PT409',message='calendar_conflict';end if;
  if action='delete' then
   if payload<>'{}'::jsonb then raise exception 'Invalid payload';end if;
   update mlp_private.family_events set deleted_at=now(),updated_at=now(),version=version+1 where id=e.id;
   return '{"deleted":true}'::jsonb;
  end if;
 end if;
 if exists(select 1 from jsonb_object_keys(payload) k where k not in ('title','notes','event_date','event_time','request_key'))
  or (action='update' and payload ? 'request_key') or jsonb_typeof(payload->'title') is distinct from 'string'
  or char_length(btrim(payload->>'title')) not between 1 and 120
  or (payload ? 'notes' and jsonb_typeof(payload->'notes') is distinct from 'string') or char_length(coalesce(payload->>'notes',''))>2000
  or coalesce(payload->>'event_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  or (coalesce(payload->>'event_time','')<>'' and (payload->>'event_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then raise exception 'Invalid event';end if;
 day_value:=(payload->>'event_date')::date;time_value:=nullif(payload->>'event_time','')::time;
 if action='create' then
  key_value:=(payload->>'request_key')::uuid;if key_value is null then raise exception 'Request key required';end if;
  select * into e from mlp_private.family_events where group_id=gid and author_id=actor and request_key=key_value;
  if e.id is not null then
   if e.deleted_at is not null then raise exception using errcode='PT409',message='calendar_conflict';end if;
   return jsonb_build_object('id',e.id,'version',e.version);
  end if;
 end if;
 if (select count(*) from mlp_private.family_events v where v.group_id=gid and v.deleted_at is null and (action='create' or v.id<>e.id))>=2000
 or (select count(*) from mlp_private.family_events v where v.group_id=gid and v.deleted_at is null and (action='create' or v.id<>e.id)
 and v.event_date>=date_trunc('month',day_value)::date and v.event_date<(date_trunc('month',day_value)+interval '1 month')::date)>=200 then raise exception 'Calendar capacity reached';end if;
 if action='create' then
  insert into mlp_private.family_events(group_id,author_id,request_key,title,notes,event_date,event_time)
  values(gid,actor,key_value,btrim(payload->>'title'),coalesce(payload->>'notes',''),day_value,time_value) returning * into e;
 else
  update mlp_private.family_events set title=btrim(payload->>'title'),notes=coalesce(payload->>'notes',''),event_date=day_value,event_time=time_value,
   updated_at=now(),version=version+1 where id=e.id returning * into e;
 end if;
 return jsonb_build_object('id',e.id,'version',e.version);
end$$;
revoke all on function public.mlp_family_calendar(uuid,text,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.mlp_family_calendar(uuid,text,uuid,uuid,integer,jsonb) to service_role;
commit;
