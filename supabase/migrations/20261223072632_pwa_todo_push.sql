-- Personal Web Push. No Auth/business rows or existing policies are changed.
begin;
create table mlp_private.push_configuration(singleton boolean primary key default true check(singleton),endpoint text,
  public_key text,private_key text,check((public_key is null)=(private_key is null)));
insert into mlp_private.push_configuration(singleton) values(true);
create table mlp_private.push_devices(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,
  subscription jsonb not null,endpoint text not null unique,enabled boolean not null default true,
  last_result text not null default 'registered',last_sent_at timestamptz,last_displayed_at timestamptz,
  created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index push_devices_owner on mlp_private.push_devices(user_id);
create table mlp_private.push_jobs(id uuid primary key default gen_random_uuid(),device_id uuid references mlp_private.push_devices(id) on delete cascade,
  kind text not null check(kind in ('setup','daily','test')),job_day date not null default (now() at time zone 'Asia/Seoul')::date,
  token uuid not null default gen_random_uuid(),receipt_token uuid not null default gen_random_uuid(),
  expires_at timestamptz not null default now()+interval '4 minutes',status text not null default 'queued',attempts int not null default 1,
  created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create unique index push_daily_once on mlp_private.push_jobs(device_id,job_day) where kind='daily';
create index push_jobs_recent on mlp_private.push_jobs(device_id,created_at desc);
alter table mlp_private.push_configuration enable row level security;
alter table mlp_private.push_devices enable row level security;
alter table mlp_private.push_jobs enable row level security;
revoke all on mlp_private.push_configuration,mlp_private.push_devices,mlp_private.push_jobs from public,anon,authenticated;
grant all on mlp_private.push_configuration,mlp_private.push_devices,mlp_private.push_jobs to service_role;
grant usage on schema mlp_private,net to service_role;

create function mlp_private.push_allowed(owner_id uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select 1 from mlp_private.allowed_users a join auth.users u on u.id=a.user_id join auth.identities i on i.user_id=u.id
    where u.id=owner_id and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      and i.provider='google' and i.identity_data->>'email_verified'='true' and lower(i.identity_data->>'email')=lower(u.email));
$$;

create function mlp_private.queue_todo_push(device uuid,job_kind text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare j mlp_private.push_jobs; target text;begin
  select endpoint into target from mlp_private.push_configuration where singleton;
  if target is null or target !~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/todo-push$' then raise exception 'Push endpoint not configured';end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(device::text,'push-setup'),0));
  if job_kind='daily' then
    select * into j from mlp_private.push_jobs where device_id=device and kind='daily' and job_day=(now() at time zone 'Asia/Seoul')::date for update;
    if j.id is not null then
      if j.status<>'failed' or j.attempts>=3 then return j.id;end if;
      update mlp_private.push_jobs set status='queued',token=gen_random_uuid(),receipt_token=gen_random_uuid(),attempts=attempts+1,
        expires_at=now()+interval '4 minutes',updated_at=now() where id=j.id returning * into j;
    end if;
  end if;
  if j.id is null then insert into mlp_private.push_jobs(device_id,kind) values(device,job_kind) returning * into j;end if;
  perform net.http_post(url:=target,headers:='{"Content-Type":"application/json"}'::jsonb,
    body:=jsonb_build_object('job_id',j.id,'token',j.token),timeout_milliseconds:=60000);
  return j.id;
end$$;

-- The Edge authenticates the user with Auth + mlp_check_access before selecting owner_id.
-- These RPCs are executable only by service_role, never by browser JWTs.
create function public.mlp_push_user(owner_id uuid,device uuid,action text,sub jsonb default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare d mlp_private.push_devices; pub text; endpoint text; j uuid;begin
  if not mlp_private.push_allowed(owner_id) then raise exception using errcode='42501',message='Verified account required';end if;
  select public_key into pub from mlp_private.push_configuration where singleton;
  if action='register' then
    endpoint:=sub->>'endpoint';
    if device is null or pub is null or endpoint is null or length(endpoint)>2048 or
      endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/[^[:space:]#]+$'
      or coalesce(sub#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(sub#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}$' then
      raise exception using errcode='22023',message='Invalid push subscription';end if;
    if (select count(*) from mlp_private.push_devices where user_id=owner_id)>=10 and not exists(select 1 from mlp_private.push_devices where id=device and user_id=owner_id) then raise exception 'Device limit exceeded';end if;
    insert into mlp_private.push_devices(id,user_id,endpoint,subscription) values(device,owner_id,endpoint,jsonb_build_object('endpoint',endpoint,'keys',sub->'keys'))
      on conflict(id) do update set endpoint=excluded.endpoint,subscription=excluded.subscription,enabled=true,last_result='registered',updated_at=now()
      where mlp_private.push_devices.user_id=owner_id;
    if not found then raise exception 'Device unavailable';end if;
  elsif action='disable' then
    update mlp_private.push_devices set enabled=false,last_result='disabled',updated_at=now() where id=device and user_id=owner_id;
  elsif action='test' then
    if not exists(select 1 from mlp_private.push_devices where id=device and user_id=owner_id and enabled) then raise exception 'Device unavailable';end if;
    if exists(select 1 from mlp_private.push_jobs where device_id=device and kind='test' and created_at>now()-interval '1 minute')
      or (select count(*) from mlp_private.push_jobs where device_id=device and kind='test' and job_day=(now() at time zone 'Asia/Seoul')::date)>=5 then
      raise exception using errcode='P0001',message='Test rate limit';end if;
    j:=mlp_private.queue_todo_push(device,'test');
  elsif action<>'status' then raise exception 'Unknown action';end if;
  select * into d from mlp_private.push_devices where id=device and user_id=owner_id;
  return jsonb_build_object('configured',pub is not null,'public_key',pub,'enabled',coalesce(d.enabled,false),
    'last_result',d.last_result,'last_sent_at',d.last_sent_at,'last_displayed_at',d.last_displayed_at,'job_id',j);
end$$;

create function public.mlp_push_keys(pub text default null,priv text default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
  if pub is not null then
    if pub !~ '^[A-Za-z0-9_-]{87}$' or priv !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Invalid VAPID keys';end if;
    update mlp_private.push_configuration set public_key=pub,private_key=priv where singleton and public_key is null;
  end if;
  return (select jsonb_build_object('publicKey',public_key,'privateKey',private_key) from mlp_private.push_configuration where singleton);
end$$;

create function public.mlp_push_claim(job uuid,secret uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare j mlp_private.push_jobs; d mlp_private.push_devices; n int;begin
  select * into j from mlp_private.push_jobs where id=job and token=secret and status='queued' and expires_at>now() for update;
  if not found then return null;end if;
  if j.kind<>'setup' then
    select * into d from mlp_private.push_devices where id=j.device_id and enabled;
    if not found or not mlp_private.push_allowed(d.user_id) then update mlp_private.push_jobs set status='skipped' where id=job;return '{"skip":true}'::jsonb;end if;
    select count(*) into n from public.tasks where user_id=d.user_id and status='open' and due_date<=j.job_day;
    if j.kind='daily' and n=0 then update mlp_private.push_jobs set status='skipped' where id=job;return '{"skip":true}'::jsonb;end if;
  end if;
  update mlp_private.push_jobs set status='processing',updated_at=now() where id=job;
  return jsonb_build_object('kind',j.kind,'day',j.job_day,'subscription',d.subscription,'receipt_token',j.receipt_token,'keys',public.mlp_push_keys());
end$$;

create function public.mlp_push_finish(job uuid,secret uuid,result text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare target uuid; state text;begin
  if result not in ('accepted','failed','unknown','expired') then raise exception 'Invalid result';end if;
  update mlp_private.push_jobs set status=case when status='displayed' then status else result end,updated_at=now()
    where id=job and token=secret and status in ('processing','displayed') returning device_id,status into target,state;
  if not found then return false;end if;
  if target is not null then update mlp_private.push_devices set last_result=state,
    last_sent_at=case when result='accepted' then now() else last_sent_at end,enabled=case when result='expired' then false else enabled end where id=target;end if;
  return true;
end$$;

create function public.mlp_push_receipt(job uuid,receipt uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare target uuid;begin
  update mlp_private.push_jobs set status='displayed',updated_at=now() where id=job and receipt_token=receipt
    and kind<>'setup' and status in ('processing','accepted','unknown','displayed') and expires_at>now()-interval '30 minutes' returning device_id into target;
  if not found then return false;end if;
  update mlp_private.push_devices set last_displayed_at=now(),last_result='displayed' where id=target and enabled;
  return true;
end$$;

create function mlp_private.enqueue_todo_push() returns integer language plpgsql security invoker set search_path='' as $$
declare d record; n int:=0;begin
  update mlp_private.push_jobs set status=case when status='queued' then 'failed' else 'unknown' end where status in ('queued','processing') and expires_at<=now();
  for d in select id from mlp_private.push_devices s where enabled and mlp_private.push_allowed(user_id)
    and exists(select 1 from public.tasks where user_id=s.user_id and status='open' and due_date<=(now() at time zone 'Asia/Seoul')::date)
    and not exists(select 1 from mlp_private.push_jobs j where j.device_id=s.id and j.kind='daily' and j.job_day=(now() at time zone 'Asia/Seoul')::date and (j.status<>'failed' or j.attempts>=3))
  loop perform mlp_private.queue_todo_push(d.id,'daily');n:=n+1;end loop;
  delete from mlp_private.push_jobs where created_at<now()-interval '30 days';
  return n;
end$$;

revoke all on function mlp_private.push_allowed(uuid),mlp_private.queue_todo_push(uuid,text),mlp_private.enqueue_todo_push() from public,anon,authenticated;
grant execute on function mlp_private.push_allowed(uuid),mlp_private.queue_todo_push(uuid,text) to service_role;
revoke all on function public.mlp_push_user(uuid,uuid,text,jsonb),public.mlp_push_keys(text,text),public.mlp_push_claim(uuid,uuid),public.mlp_push_finish(uuid,uuid,text),public.mlp_push_receipt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mlp_push_user(uuid,uuid,text,jsonb),public.mlp_push_keys(text,text),public.mlp_push_claim(uuid,uuid),public.mlp_push_finish(uuid,uuid,text),public.mlp_push_receipt(uuid,uuid) to service_role;
-- UTC 23:00 = next 08:00 Asia/Seoul. Retry only confirmed failed attempts, not unknown outcomes.
select cron.schedule('mlp-morning-todo-push','0,5,10 23 * * *','select mlp_private.enqueue_todo_push();');
commit;
