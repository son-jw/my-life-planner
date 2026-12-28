-- Preserve the existing test as slot zero; expand only the approved admin quota.
begin;
select pg_advisory_xact_lock(71432,21);
select pg_advisory_xact_lock(71432,22);
alter table mlp_private.ops_alerts add column test_sequence smallint not null default 0
 check(test_sequence between 0 and 4 and (kind='test' or test_sequence=0));
alter table mlp_private.ops_alerts drop constraint ops_alerts_kind_check_day_key;
alter table mlp_private.ops_alerts add constraint ops_alerts_kind_day_sequence_key unique(kind,check_day,test_sequence);

create or replace function mlp_private.record_ops_check(check_kind text,day_value date,details jsonb) returns void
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
   on conflict(kind,check_day,test_sequence) do update set resolved_at=null;
 end if;
end$$;
revoke all on function mlp_private.record_ops_check(text,date,jsonb) from public,anon,authenticated,service_role,supabase_auth_admin;

create or replace function public.mlp_ops_user(actor uuid,action text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare aid uuid;queued integer;used integer;day_value date:=(now() at time zone 'Asia/Seoul')::date;
begin
 if not mlp_private.is_ops_admin(actor) then raise exception using errcode='42501',message='Administrator required';end if;
 if action='test' then
  perform pg_advisory_xact_lock(71432,22);
  select count(*) into used from mlp_private.ops_alerts where kind='test' and check_day=day_value;
  if used>=5 then raise exception using errcode='PT429',message='Five operations tests per day';end if;
  if exists(select 1 from mlp_private.ops_alerts where kind='test' and created_at>now()-interval '1 minute') then
   raise exception using errcode='PT429',message='One minute between operations tests';end if;
  if not exists(select 1 from mlp_private.push_devices where user_id=actor and enabled) then raise exception using errcode='PT409',message='No administrator device';end if;
  insert into mlp_private.ops_alerts(kind,check_day,test_sequence) values('test',day_value,used) returning id into aid;
  queued:=mlp_private.queue_ops_alerts();
  return jsonb_build_object('queued',queued,'test_used_today',used+1,'test_limit',5);
 elsif action<>'status' or action is null then raise exception using errcode='22023',message='Invalid action';end if;
 return jsonb_build_object('enabled',(select enabled from mlp_private.ops_configuration where singleton),
  'last_checked_at',(select last_checked_at from mlp_private.ops_configuration where singleton),
  'admin_devices',(select count(*) from mlp_private.push_devices where enabled and user_id=actor),
  'test_used_today',(select count(*) from mlp_private.ops_alerts where kind='test' and check_day=day_value),
  'test_limit',5,'test_interval_seconds',60,
  'checks',coalesce((select jsonb_agg(to_jsonb(c) order by check_day desc,kind) from
    (select kind,check_day,state,summary,checked_at from mlp_private.ops_checks order by check_day desc,kind limit 6)c),'[]'::jsonb),
  'deliveries',coalesce((select jsonb_agg(to_jsonb(j) order by created_at desc) from
    (select a.kind,a.check_day,j.status,j.attempts,j.created_at,j.updated_at from mlp_private.ops_alert_jobs j
     join mlp_private.ops_alerts a on a.id=j.alert_id join mlp_private.push_devices d on d.id=j.device_id
     where d.user_id=actor order by j.created_at desc limit 12)j),'[]'::jsonb));
end$$;
revoke all on function public.mlp_ops_user(uuid,text) from public,anon,authenticated,supabase_auth_admin;
grant execute on function public.mlp_ops_user(uuid,text) to service_role;
commit;
