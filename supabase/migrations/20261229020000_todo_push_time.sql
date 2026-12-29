-- Per-device KST time, default 08:00. This migration does not change any cron job.
begin;
alter table mlp_private.push_devices add column daily_minute smallint not null default 480 check(daily_minute between 0 and 1439);
alter table mlp_private.push_configuration add column custom_schedule_enabled boolean not null default false;

alter function public.mlp_push_user(uuid,uuid,text,jsonb) rename to push_user_without_time;
alter function public.push_user_without_time(uuid,uuid,text,jsonb) set schema mlp_private;
revoke all on function mlp_private.push_user_without_time(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function mlp_private.push_user_without_time(uuid,uuid,text,jsonb) to service_role;

create function public.mlp_push_user(owner_id uuid,device uuid,action text,sub jsonb default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;minute integer;ready boolean;begin
 result:=mlp_private.push_user_without_time(owner_id,device,action,sub);
 select daily_minute into minute from mlp_private.push_devices where id=device and user_id=owner_id;
 select custom_schedule_enabled into ready from mlp_private.push_configuration where singleton;
 return result||jsonb_build_object('daily_minute',coalesce(minute,480),'schedule_supported',coalesce(ready,false));
end$$;

create function public.mlp_push_schedule(owner_id uuid,device uuid,minute integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 if not mlp_private.push_allowed(owner_id) then raise exception using errcode='42501',message='Verified account required';end if;
 if minute is null or minute not between 0 and 1439 then raise exception using errcode='22023',message='Invalid push time';end if;
 if not coalesce((select custom_schedule_enabled from mlp_private.push_configuration where singleton),false) then
  raise exception 'Custom schedule not activated';
 end if;
 update mlp_private.push_devices set daily_minute=minute,updated_at=now() where id=device and user_id=owner_id;
 if not found then raise exception using errcode='42501',message='Device unavailable';end if;
 return public.mlp_push_user(owner_id,device,'status');
end$$;

-- A bounded same-day retry window; midnight never replays yesterday's alert.
create function mlp_private.todo_push_due(minute integer,at_time timestamptz) returns boolean
language sql immutable security invoker set search_path='' as $$
 select minute between 0 and 1439 and
  (extract(hour from at_time at time zone 'Asia/Seoul')::integer*60+extract(minute from at_time at time zone 'Asia/Seoul')::integer)
  between minute and minute+10;
$$;

create or replace function mlp_private.enqueue_todo_push() returns integer
language plpgsql security invoker set search_path='' as $$
declare d record;n integer:=0;begin
 update mlp_private.push_jobs set status=case when status='queued' then 'failed' else 'unknown' end
 where status in ('queued','processing') and expires_at<=now();
 for d in select id from mlp_private.push_devices s where enabled and mlp_private.push_allowed(user_id)
  and mlp_private.todo_push_due(daily_minute,now())
  and exists(select 1 from public.tasks where user_id=s.user_id and status='open' and due_date<=(now() at time zone 'Asia/Seoul')::date)
  and not exists(select 1 from mlp_private.push_jobs j where j.device_id=s.id and j.kind='daily'
   and j.job_day=(now() at time zone 'Asia/Seoul')::date and (j.status<>'failed' or j.attempts>=3))
 loop perform mlp_private.queue_todo_push(d.id,'daily');n:=n+1;end loop;
 -- Preserve existing retention and once-per-device/day rules.
 delete from mlp_private.push_jobs where created_at<now()-interval '30 days';
 return n;
end$$;

revoke all on function public.mlp_push_user(uuid,uuid,text,jsonb),public.mlp_push_schedule(uuid,uuid,integer),mlp_private.todo_push_due(integer,timestamptz) from public,anon,authenticated;
grant execute on function public.mlp_push_user(uuid,uuid,text,jsonb),public.mlp_push_schedule(uuid,uuid,integer),mlp_private.todo_push_due(integer,timestamptz) to service_role;
commit;
