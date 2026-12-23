-- Daily JSON files live in a private Storage bucket. Client access is read-only.
begin;
create table public.mlp_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  backup_day date not null,
  status text not null default 'queued' check(status in ('queued','processing','complete','failed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  object_path text not null unique,
  counts jsonb,
  byte_size integer,
  error_code text check(error_code in ('snapshot_failed','upload_failed','finalize_failed','timeout')),
  unique(user_id,backup_day)
);
alter table public.mlp_backups enable row level security;
revoke all on public.mlp_backups from public,anon,authenticated;
grant select on public.mlp_backups to authenticated;
grant all on public.mlp_backups to service_role;
create policy own_backup_read on public.mlp_backups for select to authenticated
  using(user_id=(select auth.uid()) and (select mlp_private.is_allowed()));

create table mlp_private.backup_jobs (
  id uuid primary key references public.mlp_backups(id) on delete cascade,
  token uuid not null,
  expires_at timestamptz not null,
  claimed boolean not null default false
);
alter table mlp_private.backup_jobs enable row level security;
revoke all on mlp_private.backup_jobs from public,anon,authenticated;
grant usage on schema mlp_private to service_role;
grant all on mlp_private.backup_jobs to service_role;
grant select on mlp_private.allowed_users to service_role;
grant usage on schema auth to service_role;
grant select on auth.users,auth.identities,public.goals,public.tasks,public.events,public.diary_entries,public.habits,public.habit_logs to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('mlp-daily-backups','mlp-daily-backups',false,10485760,array['application/json']);
create policy own_daily_backup_read on storage.objects for select to authenticated
  using(bucket_id='mlp-daily-backups' and split_part(name,'/',1)=(select auth.uid())::text
    and (select mlp_private.is_allowed()));
-- Restrictive policies also protect this bucket if another bucket later has a broad policy.
create policy daily_backup_scope on storage.objects as restrictive for select to authenticated
  using(bucket_id<>'mlp-daily-backups' or (split_part(name,'/',1)=(select auth.uid())::text and (select mlp_private.is_allowed())));
create policy daily_backup_no_insert on storage.objects as restrictive for insert to anon,authenticated with check(bucket_id<>'mlp-daily-backups');
create policy daily_backup_no_update on storage.objects as restrictive for update to anon,authenticated using(bucket_id<>'mlp-daily-backups') with check(bucket_id<>'mlp-daily-backups');
create policy daily_backup_no_delete on storage.objects as restrictive for delete to anon,authenticated using(bucket_id<>'mlp-daily-backups');

-- Called only by the trusted database scheduler. One completed snapshot per KST day.
-- A short-lived, one-use job token authenticates the Edge call; no service key in cron.
create function mlp_private.enqueue_daily_backups(endpoint text) returns integer
language plpgsql security invoker set search_path='' as $$
declare u uuid; bid uuid; secret uuid; path text; sent integer:=0; day date:=(now() at time zone 'Asia/Seoul')::date;
begin
  if endpoint is null then return 0;end if;
  if endpoint !~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/daily-backup$' then raise exception 'Invalid backup endpoint';end if;
  perform pg_advisory_xact_lock(71432,1);
  update public.mlp_backups set status='failed',error_code='timeout' where status in ('queued','processing') and created_at<=now()-interval '10 minutes';
  for u in select distinct a.user_id from mlp_private.allowed_users a join auth.users au on au.id=a.user_id
    join auth.identities i on i.user_id=au.id
    where au.email is not null and au.email_confirmed_at is not null and not coalesce(au.is_anonymous,false)
      and i.provider='google' and i.identity_data->>'email_verified'='true'
      and lower(coalesce(i.identity_data->>'email',''))=lower(au.email)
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
revoke all on function mlp_private.enqueue_daily_backups(text) from public,anon,authenticated,service_role;

-- Service-only RPCs remain invokers. They never grant a browser administrative access.
create function public.mlp_backup_claim(job_id uuid,job_token uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare b public.mlp_backups; doc jsonb; sizes jsonb; n integer;
begin
  perform 1 from mlp_private.backup_jobs where id=job_id and token=job_token and expires_at>now() and not claimed for update;
  if not found then return null;end if;
  select * into b from public.mlp_backups where id=job_id and status='queued' for update;
  if not found then return null;end if;
  if not exists(select 1 from mlp_private.allowed_users a join auth.users u on u.id=a.user_id join auth.identities i on i.user_id=u.id
    where u.id=b.user_id and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      and i.provider='google' and i.identity_data->>'email_verified'='true' and lower(i.identity_data->>'email')=lower(u.email)) then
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

create function public.mlp_backup_finish(job_id uuid,job_token uuid,failure text default null) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from mlp_private.backup_jobs where id=job_id and token=job_token and expires_at>now() for update;
  if not found then return false;end if;
  if failure is null and not exists(select 1 from public.mlp_backups b join storage.objects o
    on o.bucket_id='mlp-daily-backups' and o.name=b.object_path where b.id=job_id and b.status='processing') then return false;end if;
  update public.mlp_backups set status=case when failure is null then 'complete' else 'failed' end,
    completed_at=case when failure is null then now() else null end,error_code=failure
    where id=job_id and status in ('queued','processing');
  return found;
end$$;

-- Return obsolete file names, then acknowledge only successfully deleted files.
create function public.mlp_backup_retention(job_id uuid,job_token uuid,removed uuid[] default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare owner_id uuid; stale uuid[];
begin
  select b.user_id into owner_id from public.mlp_backups b join mlp_private.backup_jobs j on j.id=b.id
    where b.id=job_id and j.token=job_token and j.expires_at>now() and b.status='complete';
  if owner_id is null then raise exception 'Invalid backup job';end if;
  select array_agg(id) into stale from (select id from public.mlp_backups where user_id=owner_id and status='complete'
    order by backup_day desc,id offset 7) s;
  delete from public.mlp_backups where id=any(coalesce(stale,'{}')) and id=any(removed);
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'object_path',object_path)) from public.mlp_backups
    where id=any(coalesce(stale,'{}'))),'[]'::jsonb);
end$$;

revoke all on function public.mlp_backup_claim(uuid,uuid),public.mlp_backup_finish(uuid,uuid,text),public.mlp_backup_retention(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.mlp_backup_claim(uuid,uuid),public.mlp_backup_finish(uuid,uuid,text),public.mlp_backup_retention(uuid,uuid,uuid[]) to service_role;
commit;
