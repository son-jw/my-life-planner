begin;
create table mlp_private.group_backup_status(
 group_id uuid primary key references mlp_private.family_groups(id),last_attempt_at timestamptz not null,
 last_success_at timestamptz,last_result text not null check(last_result in ('success','failed')),failure_code text
);
alter table mlp_private.group_backup_status enable row level security;
revoke all on mlp_private.group_backup_status from public,anon,authenticated;
grant all on mlp_private.group_backup_status to service_role;

-- Keep the sealed restore implementation private, with the same permissions.
alter function public.mlp_group_backup(uuid,text,uuid,uuid,jsonb,text) set schema mlp_private;
create function public.mlp_group_backup(actor uuid,action text,gid uuid,bid uuid default null,payload jsonb default null,expected_state text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;status jsonb;begin
 result:=mlp_private.mlp_group_backup(actor,action,gid,bid,payload,expected_state);
 if action='list' then
  select jsonb_build_object('last_attempt_at',last_attempt_at,'last_success_at',last_success_at,'last_result',last_result,
   'reason',case when failure_code='PT413' then 'size_limit' else null end) into status from mlp_private.group_backup_status where group_id=gid;
  result:=result||jsonb_build_object('automatic',status);
 end if;return result;
end$$;
revoke all on function public.mlp_group_backup(uuid,text,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.mlp_group_backup(uuid,text,uuid,uuid,jsonb,text) to service_role;

create or replace function mlp_private.daily_group_backups() returns integer language plpgsql security invoker set search_path='' as $$
declare g record;n integer:=0;bid uuid;success_time timestamptz;begin
 for g in select id,owner_id from mlp_private.family_groups order by id loop
  if mlp_private.group_backup_owner(g.owner_id,g.id) then
   begin
    bid:=mlp_private.take_group_backup(g.id,'daily');
    select created_at into success_time from mlp_private.group_calendar_backups where id=bid;
    insert into mlp_private.group_backup_status(group_id,last_attempt_at,last_success_at,last_result)
    values(g.id,clock_timestamp(),success_time,'success') on conflict(group_id) do update set last_attempt_at=excluded.last_attempt_at,
     last_success_at=excluded.last_success_at,last_result='success',failure_code=null;
    n:=n+1;
   exception when others then
    insert into mlp_private.group_backup_status(group_id,last_attempt_at,last_result,failure_code)
    values(g.id,clock_timestamp(),'failed',SQLSTATE) on conflict(group_id) do update set last_attempt_at=excluded.last_attempt_at,
     last_result='failed',failure_code=excluded.failure_code;
   end;
  end if;
 end loop;return n;
end$$;
commit;
