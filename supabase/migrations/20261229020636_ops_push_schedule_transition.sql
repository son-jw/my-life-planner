-- Keep legacy-day cron evidence valid across the custom-time rollout.
begin;
alter table mlp_private.push_configuration add column custom_schedule_started_at timestamptz;
-- An already active scheduler can seed its transition from recent successful runs.
update mlp_private.push_configuration set custom_schedule_started_at=coalesce((
 select min(r.start_time) from cron.job_run_details r join cron.job j on j.jobid=r.jobid
 where j.jobname='mlp-morning-todo-push' and r.status='succeeded'
 and r.start_time>=now()-interval '5 minutes' and r.start_time<=now()),now())
 where singleton and custom_schedule_enabled;
create or replace function mlp_private.check_operations(at_time timestamptz default now()) returns integer
language plpgsql security invoker set search_path='' as $$
declare day_value date;first_day date;start_at timestamptz;deadline timestamptz;
 k text;job_name text;expected_schedule text;scheduler_ok boolean;details jsonb;n integer:=0;custom_times boolean;custom_since timestamptz;use_custom boolean;
begin
 select start_day into first_day from mlp_private.ops_configuration where singleton and enabled;
 if first_day is null then return 0;end if;
 select custom_schedule_enabled,custom_schedule_started_at into custom_times,custom_since from mlp_private.push_configuration where singleton;
 custom_times:=coalesce(custom_times,false);
 perform pg_advisory_xact_lock(71432,21);
 for day_value in select d::date from generate_series(greatest(first_day,(at_time at time zone 'Asia/Seoul')::date-1),
  (at_time at time zone 'Asia/Seoul')::date,interval '1 day') d loop
  use_custom:=custom_times and custom_since is not null and day_value>=(custom_since at time zone 'Asia/Seoul')::date;
  foreach k in array array['personal_backup','group_backup','morning_push'] loop
   start_at:=(day_value+case k when 'personal_backup' then time '03:00' when 'group_backup' then time '03:15' else time '08:00' end) at time zone 'Asia/Seoul';
   deadline:=(day_value+case when k='morning_push' then time '08:25' else time '04:00' end) at time zone 'Asia/Seoul';
   if k='morning_push' and use_custom then
    start_at:=day_value::timestamp at time zone 'Asia/Seoul';
    deadline:=(day_value+1)::timestamp at time zone 'Asia/Seoul';
    if at_time<greatest(start_at+interval '25 minutes',custom_since+interval '2 minutes') then continue;end if;
   elsif at_time<deadline then continue;end if;
   job_name:=case k when 'personal_backup' then 'mlp-daily-backups' when 'group_backup' then 'mlp-group-calendar-backups' else 'mlp-morning-todo-push' end;
   expected_schedule:=case k when 'personal_backup' then '0,15,30,45 18 * * *' when 'group_backup' then '15,20,25 18 * * *' else case when use_custom then '* * * * *' else '0,5,10 23 * * *' end end;
   select exists(select 1 from cron.job c where c.jobname=job_name and c.active and (c.schedule=expected_schedule or(k='morning_push' and custom_times and not use_custom and c.schedule='* * * * *'))
    and exists(select 1 from cron.job_run_details r where r.jobid=c.jobid and r.status='succeeded' and r.start_time>=case when k='morning_push' and use_custom then greatest(start_at,least(at_time,deadline)-interval '15 minutes') else start_at end and r.start_time<least(at_time,deadline) and r.end_time is not null)) into scheduler_ok;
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
    into details from mlp_private.push_jobs where kind='daily' and job_day=day_value and (not use_custom or created_at<=at_time-interval '25 minutes');
   end if;
   perform mlp_private.record_ops_check(k,day_value,details||jsonb_build_object('scheduler_ok',scheduler_ok));n:=n+1;
  end loop;
 end loop;
 update mlp_private.ops_configuration set last_checked_at=now() where singleton;
 perform mlp_private.queue_ops_alerts();
 -- Retain monitoring history; this release does not delete existing records.
 return n;
end$$;
revoke all on function mlp_private.check_operations(timestamptz) from public,anon,authenticated,service_role,supabase_auth_admin;

commit;
