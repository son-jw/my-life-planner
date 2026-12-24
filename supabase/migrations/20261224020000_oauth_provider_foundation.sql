-- Prepared locally; apply separately after reviewing the rollout guide.
-- Google remains enabled. Other providers require an explicit admin decision.
-- No Auth UUID, identity, business row, membership, backup or device is changed.
begin;

create table mlp_private.oauth_providers(
 provider text primary key check(provider in ('google','kakao','custom:naver')),
 enabled boolean not null default false,
 check(provider<>'google' or enabled)
);
insert into mlp_private.oauth_providers(provider,enabled) values
 ('google',true),('kakao',false),('custom:naver',false);
alter table mlp_private.oauth_providers enable row level security;
revoke all on mlp_private.oauth_providers from public,anon,authenticated,service_role,supabase_auth_admin;

-- User-editable metadata, client flags and provider names alone cannot verify
-- ownership. Unverified/missing email fails closed, including custom providers.
create function mlp_private.has_verified_oauth_identity(candidate uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join auth.identities i on i.user_id=u.id
 join mlp_private.oauth_providers p on p.provider=i.provider and p.enabled
 where u.id=candidate and u.email is not null and btrim(u.email)<>''
 and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and i.identity_data->>'email_verified'='true'
 and lower(coalesce(i.identity_data->>'email',''))=lower(u.email));
$$;
revoke all on function mlp_private.has_verified_oauth_identity(uuid) from public,anon,authenticated,supabase_auth_admin;

create function mlp_private.oauth_account_allowed(candidate uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from mlp_private.allowed_users a where a.user_id=candidate)
 and mlp_private.has_verified_oauth_identity(candidate);
$$;
revoke all on function mlp_private.oauth_account_allowed(uuid) from public,anon,authenticated,supabase_auth_admin;
grant execute on function mlp_private.oauth_account_allowed(uuid) to service_role;

-- Keep established trigger names; only the trusted admission predicate changes.
create or replace function mlp_private.guard_google_signup()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.email is null or btrim(new.email)='' or coalesce(new.is_anonymous,false)
 or not exists(select 1 from mlp_private.oauth_providers p
 where p.provider=new.raw_app_meta_data->>'provider' and p.enabled) then
  raise exception using errcode='42501',message='Enabled OAuth account required';
 end if;
 return new;
end;
$$;
revoke all on function mlp_private.guard_google_signup() from public,anon,authenticated,supabase_auth_admin;

create or replace function mlp_private.enroll_google_user(candidate uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if mlp_private.has_verified_oauth_identity(candidate) then
  insert into mlp_private.allowed_users(user_id) values(candidate) on conflict(user_id) do nothing;
 end if;
end;
$$;
revoke all on function mlp_private.enroll_google_user(uuid) from public,anon,authenticated,supabase_auth_admin;

create or replace function mlp_private.is_allowed()
returns boolean language sql stable security definer set search_path='' as $$
 select mlp_private.oauth_account_allowed((select auth.uid()));
$$;
revoke all on function mlp_private.is_allowed() from public,anon;
grant execute on function mlp_private.is_allowed() to authenticated;

create or replace function mlp_private.push_allowed(owner_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select mlp_private.oauth_account_allowed(owner_id);
$$;
revoke all on function mlp_private.push_allowed(uuid) from public,anon,authenticated,supabase_auth_admin;
grant execute on function mlp_private.push_allowed(uuid) to service_role;

-- The group RPC definitions below retain their ownership, membership, quotas,
-- concurrency controls and grants; their admission checks use the same helper.

create or replace function public.mlp_family_action(actor uuid,action text,gid uuid default null,target uuid default null,
 title text default null,nick text default null,token text default null,request_key uuid default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare g mlp_private.family_groups; inv mlp_private.family_invites; raw_token text; mine boolean; result jsonb;
begin
 if not mlp_private.oauth_account_allowed(actor) then
 raise exception using errcode='42501',message='Verified account required';end if;
 if action='list' then
 return jsonb_build_object('groups',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'is_owner',f.owner_id=actor) order by f.created_at,f.id)
 from mlp_private.family_groups f join mlp_private.family_members m on m.group_id=f.id where m.user_id=actor and m.active),'[]'::jsonb));end if;
 perform pg_advisory_xact_lock(hashtextextended('family:'||actor::text,0));
 if action='create' then
  if request_key is null or title is null or char_length(btrim(title)) not between 1 and 60 then raise exception 'Invalid group';end if;
  select * into g from mlp_private.family_groups where owner_id=actor and creation_key=request_key;
  if g.id is null then
   if (select count(*) from mlp_private.family_members where user_id=actor and active)>=20 or (select count(*) from mlp_private.family_groups where owner_id=actor)>=10 then raise exception 'Group limit';end if;
   if nick is null or char_length(btrim(nick)) not between 1 and 30 then raise exception 'Invalid nickname';end if;
   insert into mlp_private.family_groups(owner_id,name,creation_key) values(actor,btrim(title),request_key) returning * into g;
   insert into mlp_private.family_members(group_id,user_id,nickname) values(g.id,actor,btrim(nick));
  end if;
  return jsonb_build_object('group_id',g.id);
 end if;
 if action in ('preview','accept') then
  if token is null or token !~ '^[0-9a-f]{64}$' then raise exception 'Invite unavailable';end if;
  select * into inv from mlp_private.family_invites where token_hash=sha256(convert_to(token,'UTF8'));
  if inv.id is null then raise exception 'Invite unavailable';end if;
  gid:=inv.group_id;
 end if;
 select * into g from mlp_private.family_groups where id=gid for update;
 if g.id is null then raise exception 'Group unavailable';end if;
 mine:=exists(select 1 from mlp_private.family_members where group_id=gid and user_id=actor and active);
 if action in ('preview','accept') then
  select * into inv from mlp_private.family_invites where id=inv.id for update;
  if inv.revoked or inv.expires_at<=now() or (inv.accepted_by is not null and (inv.accepted_by<>actor or not mine)) then raise exception 'Invite unavailable';end if;
  if action='preview' then return jsonb_build_object('group_id',gid,'name',g.name,'expires_at',inv.expires_at,'already_member',mine);end if;
  if not mine then
   if nick is null or char_length(btrim(nick)) not between 1 and 30 then raise exception 'Invalid nickname';end if;
   if (select count(*) from mlp_private.family_members where group_id=gid and active)>=20 or (select count(*) from mlp_private.family_members where user_id=actor and active)>=20 then raise exception 'Member limit';end if;
   insert into mlp_private.family_members(group_id,user_id,nickname) values(gid,actor,btrim(nick)) on conflict(group_id,user_id)
    do update set active=true,nickname=excluded.nickname,joined_at=now();
   update mlp_private.family_invites set accepted_by=actor where id=inv.id;
  end if;
  return jsonb_build_object('group_id',gid,'joined',true);
 end if;
 if not mine then raise exception using errcode='42501',message='Group unavailable';end if;
 if action='detail' then
  select jsonb_build_object('id',g.id,'name',g.name,'is_owner',g.owner_id=actor,'members',
   coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'nickname',m.nickname,'is_owner',user_id=g.owner_id,'is_me',user_id=actor) order by m.joined_at,user_id) from mlp_private.family_members m where group_id=gid and active),'[]'::jsonb),
   'invites',case when g.owner_id=actor then coalesce((select jsonb_agg(jsonb_build_object('id',id,'expires_at',expires_at,'revoked',revoked,'used',accepted_by is not null) order by created_at desc) from
     (select * from mlp_private.family_invites where group_id=gid order by created_at desc limit 20) i),'[]'::jsonb) else '[]'::jsonb end) into result;
  return result;
 elsif action='nickname' then
  if nick is null or char_length(btrim(nick)) not between 1 and 30 then raise exception 'Invalid nickname';end if;
  update mlp_private.family_members set nickname=btrim(nick) where group_id=gid and user_id=actor;
 elsif action='leave' then
  if g.owner_id=actor then raise exception 'Owner cannot leave';end if;
  update mlp_private.family_members set active=false where group_id=gid and user_id=actor;
 elsif action in ('invite','revoke','remove') then
  if g.owner_id<>actor then raise exception using errcode='42501',message='Owner required';end if;
  if action='invite' then
   if (select count(*) from mlp_private.family_invites where group_id=gid and created_at>now()-interval '24 hours')>=20 then raise exception 'Invite limit';end if;
   raw_token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
   insert into mlp_private.family_invites(group_id,token_hash) values(gid,sha256(convert_to(raw_token,'UTF8'))) returning * into inv;
   return jsonb_build_object('token',raw_token,'id',inv.id,'expires_at',inv.expires_at);
  elsif action='revoke' then
   update mlp_private.family_invites set revoked=true where id=target and group_id=gid;
  else
   if target=g.owner_id then raise exception 'Owner cannot be removed';end if;
   update mlp_private.family_members set active=false where group_id=gid and user_id=target;
  end if;
 else raise exception 'Unknown action';end if;
 return '{"ok":true}'::jsonb;
end$$;


create or replace function public.mlp_family_calendar(actor uuid,action text,gid uuid,eid uuid default null,
 expected_version integer default null,payload jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare g mlp_private.family_groups;e mlp_private.family_events;day_value date;time_value time;
 start_day date;end_day date;key_value uuid;result jsonb;
begin
 if not mlp_private.oauth_account_allowed(actor) then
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


create or replace function mlp_private.group_backup_owner(actor uuid,gid uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select mlp_private.oauth_account_allowed(actor) and exists(
 select 1 from mlp_private.family_groups g join mlp_private.family_members m on m.group_id=g.id
 where g.id=gid and g.owner_id=actor and m.user_id=actor and m.active);
$$;
revoke all on function mlp_private.group_backup_owner(uuid,uuid) from public,anon,authenticated,supabase_auth_admin;
grant execute on function mlp_private.group_backup_owner(uuid,uuid) to service_role;

-- No backfill is needed: enabled Google accounts already use the same predicate.
-- Existing RLS policies and all owner/member checks are preserved.

-- Personal daily backup scheduling and claims use the same live access gate.
create or replace function mlp_private.enqueue_daily_backups(endpoint text) returns integer
language plpgsql security invoker set search_path='' as $$
declare u uuid; bid uuid; secret uuid; path text; sent integer:=0; day date:=(now() at time zone 'Asia/Seoul')::date;
begin
  if endpoint is null then return 0;end if;
  if endpoint !~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/daily-backup$' then raise exception 'Invalid backup endpoint';end if;
  perform pg_advisory_xact_lock(71432,1);
  update public.mlp_backups set status='failed',error_code='timeout' where status in ('queued','processing') and created_at<=now()-interval '10 minutes';
  for u in select a.user_id from mlp_private.allowed_users a where mlp_private.oauth_account_allowed(a.user_id)
  loop
    select id into bid from public.mlp_backups where user_id=u and backup_day=day;
    if bid is not null and exists(select 1 from public.mlp_backups where id=bid and
      (status='complete' or (status in ('queued','processing') and created_at>now()-interval '10 minutes'))) then continue;end if;
    bid:=coalesce(bid,gen_random_uuid());secret:=gen_random_uuid();
    path:=u::text||'/'||day::text||'/'||bid::text||'.json';
    insert into public.mlp_backups(id,user_id,backup_day,object_path) values(bid,u,day,path)
      on conflict(user_id,backup_day) do update set status='queued',created_at=now(),completed_at=null,error_code=null,counts=null,byte_size=null;
    insert into mlp_private.backup_jobs(id,token,expires_at) values(bid,secret,now()+interval '10 minutes')
      on conflict(id) do update set token=excluded.token,expires_at=excluded.expires_at,claimed=false;
    perform net.http_post(url:=endpoint,headers:='{"Content-Type":"application/json"}'::jsonb,
      body:=jsonb_build_object('job_id',bid,'token',secret),timeout_milliseconds:=60000);
    sent:=sent+1;
  end loop;
  return sent;
end$$;

create or replace function public.mlp_backup_claim(job_id uuid,job_token uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare b public.mlp_backups; doc jsonb; sizes jsonb; n integer;
begin
  perform 1 from mlp_private.backup_jobs where id=job_id and token=job_token and expires_at>now() and not claimed for update;
  if not found then return null;end if;
  select * into b from public.mlp_backups where id=job_id and status='queued' for update;
  if not found then return null;end if;
  if not mlp_private.oauth_account_allowed(b.user_id) then
    raise exception 'Backup account unavailable';
  end if;
  -- One SQL statement provides a consistent snapshot across all six tables.
  select jsonb_build_object('format','my-life-planner/v1','exported_at',now(),'data',jsonb_build_object(
    'goals',coalesce((select jsonb_agg(to_jsonb(r)-'user_id' order by r.id) from public.goals r where r.user_id=b.user_id),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(to_jsonb(r)-'user_id' order by r.id) from public.tasks r where r.user_id=b.user_id),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(to_jsonb(r)-'user_id' order by r.id) from public.events r where r.user_id=b.user_id),'[]'::jsonb),
    'diary_entries',coalesce((select jsonb_agg(to_jsonb(r)-'user_id' order by r.id) from public.diary_entries r where r.user_id=b.user_id),'[]'::jsonb),
    'habits',coalesce((select jsonb_agg(to_jsonb(r)-'user_id' order by r.id) from public.habits r where r.user_id=b.user_id),'[]'::jsonb),
    'habit_logs',coalesce((select jsonb_agg(to_jsonb(r)-'user_id' order by r.id) from public.habit_logs r where r.user_id=b.user_id),'[]'::jsonb))) into doc;
  select jsonb_object_agg(k,jsonb_array_length(v)),sum(jsonb_array_length(v)) into sizes,n from jsonb_each(doc->'data') e(k,v);
  if octet_length(doc::text)>10485760 or n>10000 then raise exception 'Backup limit exceeded';end if;
  update mlp_private.backup_jobs set claimed=true where id=job_id;
  update public.mlp_backups set status='processing',counts=sizes,byte_size=octet_length(doc::text) where id=job_id;
  return jsonb_build_object('user_id',b.user_id,'object_path',b.object_path,'payload',doc);
end$$;

commit;
