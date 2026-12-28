-- Additive monitoring only. Existing jobs, keys, accounts and business rows stay intact.
begin;
create table mlp_private.ops_configuration(
 singleton boolean primary key default true check(singleton),enabled boolean not null default true,
 start_day date not null default (now() at time zone 'Asia/Seoul')::date,
 endpoint text not null check(endpoint ~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/ops-alerts$'),
 last_checked_at timestamptz
);
insert into mlp_private.ops_configuration(singleton,endpoint)
 select true,replace(endpoint,'/todo-push','/ops-alerts') from mlp_private.push_configuration where singleton and endpoint is not null;
create table mlp_private.ops_checks(
 kind text not null check(kind in ('personal_backup','group_backup','morning_push')),check_day date not null,
 state text not null check(state in ('ok','warning','failed')),summary jsonb not null,checked_at timestamptz not null default now(),
 primary key(kind,check_day)
);
create table mlp_private.ops_alerts(
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in ('personal_backup','group_backup','morning_push','test')),
 check_day date not null,created_at timestamptz not null default now(),resolved_at timestamptz,
 unique(kind,check_day)
);
create table mlp_private.ops_alert_jobs(
 id uuid primary key default gen_random_uuid(),alert_id uuid not null references mlp_private.ops_alerts(id) on delete cascade,
 device_id uuid not null references mlp_private.push_devices(id) on delete cascade,
 token uuid not null default gen_random_uuid(),receipt_token uuid not null default gen_random_uuid(),
 expires_at timestamptz not null default now()+interval '4 minutes',attempts integer not null default 1 check(attempts between 1 and 3),
 status text not null default 'queued' check(status in ('queued','processing','accepted','displayed','failed','unknown','expired','skipped')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(alert_id,device_id)
);
alter table mlp_private.ops_configuration enable row level security;
alter table mlp_private.ops_checks enable row level security;
alter table mlp_private.ops_alerts enable row level security;
alter table mlp_private.ops_alert_jobs enable row level security;
revoke all on mlp_private.ops_configuration,mlp_private.ops_checks,mlp_private.ops_alerts,mlp_private.ops_alert_jobs from public,anon,authenticated,supabase_auth_admin;
grant select on mlp_private.ops_configuration to service_role;
grant select on mlp_private.ops_checks to service_role;
grant select,insert,update on mlp_private.ops_alerts,mlp_private.ops_alert_jobs to service_role;

-- Authorization is tied to the existing protected UUID, never editable metadata/email input.
create function mlp_private.is_ops_admin(actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from mlp_private.site_owner where singleton and user_id=actor)
 and mlp_private.oauth_account_allowed(actor);
$$;
revoke all on function mlp_private.is_ops_admin(uuid) from public,anon,authenticated,supabase_auth_admin;
grant execute on function mlp_private.is_ops_admin(uuid) to service_role;

create function mlp_private.queue_ops_alerts() returns integer
language plpgsql security invoker set search_path='' as $$
declare a record;d record;j mlp_private.ops_alert_jobs;target text;n integer:=0;
begin
 select endpoint into target from mlp_private.ops_configuration where singleton and enabled;
 if target is null then return 0;end if;
 perform pg_advisory_xact_lock(71432,20);
 update mlp_private.ops_alert_jobs set status=case when status='queued' then 'failed' else 'unknown' end,updated_at=now()
 where status in ('queued','processing') and expires_at<=now();
 for a in select id from mlp_private.ops_alerts where resolved_at is null and check_day>=(now() at time zone 'Asia/Seoul')::date-1 order by created_at loop
  for d in select id from mlp_private.push_devices where enabled and mlp_private.is_ops_admin(user_id) loop
   select * into j from mlp_private.ops_alert_jobs where alert_id=a.id and device_id=d.id for update;
   if j.id is not null and (j.status<>'failed' or j.attempts>=3) then continue;end if;
   if j.id is null then
    insert into mlp_private.ops_alert_jobs(alert_id,device_id) values(a.id,d.id) returning * into j;
   else
    update mlp_private.ops_alert_jobs set status='queued',attempts=attempts+1,token=gen_random_uuid(),receipt_token=gen_random_uuid(),
     expires_at=now()+interval '4 minutes',updated_at=now() where id=j.id returning * into j;
   end if;
   begin
    perform net.http_post(url:=target,headers:='{"Content-Type":"application/json"}'::jsonb,
     body:=jsonb_build_object('job_id',j.id,'token',j.token),timeout_milliseconds:=60000);
    n:=n+1;
   exception when others then
    update mlp_private.ops_alert_jobs set status='failed',updated_at=now() where id=j.id;
   end;
  end loop;
 end loop;
 return n;
end$$;
revoke all on function mlp_private.queue_ops_alerts() from public,anon,authenticated,supabase_auth_admin;
grant execute on function mlp_private.queue_ops_alerts() to service_role;

create function mlp_private.record_ops_check(check_kind text,day_value date,details jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare outcome text;
begin
 outcome:=case when not coalesce((details->>'scheduler_ok')::boolean,false)
  or coalesce((details->>'failed')::integer,0)+coalesce((details->>'missing')::integer,0)+coalesce((details->>'pending')::integer,0)>0 then 'failed'
  when coalesce((details->>'unconfirmed')::integer,0)>0 then 'warning' else 'ok' end;
 insert into mlp_private.ops_checks(kind,check_day,state,summary) values(check_kind,day_value,outcome,details)
 on conflict(kind,check_day) do update set state=excluded.state,summary=excluded.summary,checked_at=now();
 if outcome='ok' then
  update mlp_private.ops_alerts set resolved_at=coalesce(resolved_at,now()) where kind=check_kind and check_day=day_value;
 else
  insert into mlp_private.ops_alerts(kind,check_day) values(check_kind,day_value)
   on conflict(kind,check_day) do update set resolved_at=null;
 end if;
end$$;
revoke all on function mlp_private.record_ops_check(text,date,jsonb) from public,anon,authenticated,service_role,supabase_auth_admin;

-- UTC cron history and final job results are checked after existing retry windows.
-- Zero eligible users/groups or no due TODO dispatches is healthy when cron ran.
create function mlp_private.check_operations(at_time timestamptz default now()) returns integer
language plpgsql security invoker set search_path='' as $$
declare day_value date;first_day date;start_at timestamptz;deadline timestamptz;
 k text;job_name text;expected_schedule text;scheduler_ok boolean;details jsonb;n integer:=0;
begin
 select start_day into first_day from mlp_private.ops_configuration where singleton and enabled;
 if first_day is null then return 0;end if;
 perform pg_advisory_xact_lock(71432,21);
 for day_value in select d::date from generate_series(greatest(first_day,(at_time at time zone 'Asia/Seoul')::date-1),
  (at_time at time zone 'Asia/Seoul')::date,interval '1 day') d loop
  foreach k in array array['personal_backup','group_backup','morning_push'] loop
   start_at:=(day_value+case k when 'personal_backup' then time '03:00' when 'group_backup' then time '03:15' else time '08:00' end) at time zone 'Asia/Seoul';
   deadline:=(day_value+case when k='morning_push' then time '08:25' else time '04:00' end) at time zone 'Asia/Seoul';
   if at_time<deadline then continue;end if;
   job_name:=case k when 'personal_backup' then 'mlp-daily-backups' when 'group_backup' then 'mlp-group-calendar-backups' else 'mlp-morning-todo-push' end;
   expected_schedule:=case k when 'personal_backup' then '0,15,30,45 18 * * *' when 'group_backup' then '15,20,25 18 * * *' else '0,5,10 23 * * *' end;
   select exists(select 1 from cron.job c where c.jobname=job_name and c.active and c.schedule=expected_schedule
    and exists(select 1 from cron.job_run_details r where r.jobid=c.jobid and r.status='succeeded' and r.start_time>=start_at and r.start_time<deadline and r.end_time is not null)) into scheduler_ok;
   if k='personal_backup' then
    select jsonb_build_object('expected',count(*),'complete',count(*) filter(where b.status='complete' and o.id is not null),
     'missing',count(*) filter(where b.id is null or (b.status='complete' and o.id is null)),
     'failed',count(*) filter(where b.status='failed'),'pending',count(*) filter(where b.status in ('queued','processing')))
    into details from auth.users u left join public.mlp_backups b on b.user_id=u.id and b.backup_day=day_value
    left join storage.objects o on o.bucket_id='mlp-daily-backups' and o.name=b.object_path
    where u.email_confirmed_at<=start_at and mlp_private.oauth_account_allowed(u.id);
   elsif k='group_backup' then
    select jsonb_build_object('expected',count(*),'complete',count(*) filter(where b.id is not null),
     'missing',count(*) filter(where b.id is null),'failed',count(*) filter(where s.last_result='failed' and s.last_attempt_at>=start_at and s.last_attempt_at<deadline),'pending',0)
    into details from mlp_private.family_groups g left join mlp_private.group_calendar_backups b
     on b.group_id=g.id and b.kind='daily' and b.backup_day=day_value
    left join mlp_private.group_backup_status s on s.group_id=g.id
    where g.created_at<=start_at and mlp_private.group_backup_owner(g.owner_id,g.id);
   else
    select jsonb_build_object('expected',count(*),'displayed',count(*) filter(where status='displayed'),
     'accepted',count(*) filter(where status='accepted'),'skipped',count(*) filter(where status='skipped'),
     'failed',count(*) filter(where status in ('failed','expired')),'pending',count(*) filter(where status in ('queued','processing')),
     'unconfirmed',count(*) filter(where status in ('accepted','unknown')),'missing',0)
    into details from mlp_private.push_jobs where kind='daily' and job_day=day_value;
   end if;
   perform mlp_private.record_ops_check(k,day_value,details||jsonb_build_object('scheduler_ok',scheduler_ok));n:=n+1;
  end loop;
 end loop;
 update mlp_private.ops_configuration set last_checked_at=now() where singleton;
 perform mlp_private.queue_ops_alerts();
 -- Only new monitoring records are pruned; business data/old schedules are untouched.
 delete from mlp_private.ops_alerts where check_day<(now() at time zone 'Asia/Seoul')::date-30;
 delete from mlp_private.ops_checks where check_day<(now() at time zone 'Asia/Seoul')::date-30;
 return n;
end$$;
revoke all on function mlp_private.check_operations(timestamptz) from public,anon,authenticated,service_role,supabase_auth_admin;

create function public.mlp_ops_user(actor uuid,action text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare aid uuid;queued integer;
begin
 if not mlp_private.is_ops_admin(actor) then raise exception using errcode='42501',message='Administrator required';end if;
 if action='test' then
  perform pg_advisory_xact_lock(71432,22);
  if exists(select 1 from mlp_private.ops_alerts where kind='test' and check_day=(now() at time zone 'Asia/Seoul')::date) then
   raise exception using errcode='PT429',message='One operations test per day';end if;
  if not exists(select 1 from mlp_private.push_devices where user_id=actor and enabled) then raise exception using errcode='PT409',message='No administrator device';end if;
  insert into mlp_private.ops_alerts(kind,check_day) values('test',(now() at time zone 'Asia/Seoul')::date) returning id into aid;
  queued:=mlp_private.queue_ops_alerts();
  return jsonb_build_object('queued',queued);
 elsif action<>'status' or action is null then raise exception using errcode='22023',message='Invalid action';end if;
 return jsonb_build_object('enabled',(select enabled from mlp_private.ops_configuration where singleton),
  'last_checked_at',(select last_checked_at from mlp_private.ops_configuration where singleton),
  'admin_devices',(select count(*) from mlp_private.push_devices where enabled and user_id=actor),
  'checks',coalesce((select jsonb_agg(to_jsonb(c) order by check_day desc,kind) from
    (select kind,check_day,state,summary,checked_at from mlp_private.ops_checks order by check_day desc,kind limit 6)c),'[]'::jsonb),
  'deliveries',coalesce((select jsonb_agg(to_jsonb(j) order by created_at desc) from
    (select a.kind,a.check_day,j.status,j.attempts,j.created_at,j.updated_at from mlp_private.ops_alert_jobs j
     join mlp_private.ops_alerts a on a.id=j.alert_id join mlp_private.push_devices d on d.id=j.device_id
     where d.user_id=actor order by j.created_at desc limit 12)j),'[]'::jsonb));
end$$;
revoke all on function public.mlp_ops_user(uuid,text) from public,anon,authenticated,supabase_auth_admin;
grant execute on function public.mlp_ops_user(uuid,text) to service_role;

create function public.mlp_ops_claim(job uuid,secret uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare j mlp_private.ops_alert_jobs;d mlp_private.push_devices;a mlp_private.ops_alerts;keys jsonb;
begin
 select * into j from mlp_private.ops_alert_jobs where id=job and token=secret and status='queued' and expires_at>now() for update;
 if not found then return null;end if;
 select * into d from mlp_private.push_devices where id=j.device_id and enabled;
 select * into a from mlp_private.ops_alerts where id=j.alert_id and resolved_at is null;
 if d.id is null or a.id is null or not mlp_private.is_ops_admin(d.user_id) then
  update mlp_private.ops_alert_jobs set status='skipped',updated_at=now() where id=job;return '{"skip":true}'::jsonb;end if;
 select jsonb_build_object('publicKey',public_key,'privateKey',private_key) into keys from mlp_private.push_configuration where singleton;
 update mlp_private.ops_alert_jobs set status='processing',updated_at=now() where id=job;
 return jsonb_build_object('kind',a.kind,'day',a.check_day,'subscription',d.subscription,'keys',keys,'receipt_token',j.receipt_token);
end$$;
create function public.mlp_ops_finish(job uuid,secret uuid,result text) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if result is null or result not in ('accepted','failed','unknown','expired') then raise exception 'Invalid result';end if;
 update mlp_private.ops_alert_jobs set status=case when status='displayed' then status else result end,updated_at=now()
 where id=job and token=secret and status in ('processing','displayed');return found;
end$$;
create function public.mlp_ops_receipt(job uuid,receipt uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 update mlp_private.ops_alert_jobs set status='displayed',updated_at=now() where id=job and receipt_token=receipt
 and status in ('processing','accepted','unknown','displayed') and expires_at>now()-interval '30 minutes';return found;
end$$;
revoke all on function public.mlp_ops_claim(uuid,uuid),public.mlp_ops_finish(uuid,uuid,text),public.mlp_ops_receipt(uuid,uuid) from public,anon,authenticated,supabase_auth_admin;
grant execute on function public.mlp_ops_claim(uuid,uuid),public.mlp_ops_finish(uuid,uuid,text),public.mlp_ops_receipt(uuid,uuid) to service_role;

select cron.schedule('mlp-operations-monitor','*/5 * * * *','select mlp_private.check_operations();');
commit;
