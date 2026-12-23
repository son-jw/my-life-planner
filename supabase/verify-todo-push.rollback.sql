-- Management connection only. No subscription endpoints, keys or user IDs returned.
begin;
do $$begin
  if not exists(select 1 from mlp_private.push_configuration where public_key is not null and private_key is not null and endpoint is not null) then raise exception 'Push setup incomplete';end if;
  if not exists(select 1 from cron.job where jobname='mlp-morning-todo-push' and active and schedule='0,5,10 23 * * *') then raise exception 'Daily schedule incomplete';end if;
end$$;
set local role authenticated;
do $$begin
  begin perform 1 from mlp_private.push_configuration;raise exception 'Client key access accepted';exception when insufficient_privilege then null;end;
  begin perform 1 from mlp_private.push_devices;raise exception 'Client device access accepted';exception when insufficient_privilege then null;end;
  begin perform public.mlp_push_keys();raise exception 'Client server RPC accepted';exception when insufficient_privilege then null;end;
  if has_function_privilege('authenticated','public.mlp_push_user(uuid,uuid,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','mlp_private.enqueue_todo_push()','EXECUTE') then raise exception 'Client administrative access';end if;
end$$;
reset role;
set local role anon;
do $$begin
  begin perform public.mlp_push_keys();raise exception 'Anonymous server RPC accepted';exception when insufficient_privilege then null;end;
  begin perform 1 from mlp_private.push_jobs;raise exception 'Anonymous job access accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
select true as configured,true as kst_08_schedule_active,true as client_keys_devices_jobs_and_worker_denied;
rollback;
