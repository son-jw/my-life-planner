-- Keep the original TODO receipt implementation and its private ACL intact.
-- Old installed workers only allow /todo-push; route both job namespaces here.
-- No historical delivery status, quota, key, device, account or task is changed.
begin;
alter function public.mlp_push_receipt(uuid,uuid) rename to todo_push_receipt;
alter function public.todo_push_receipt(uuid,uuid) set schema mlp_private;
revoke all on function mlp_private.todo_push_receipt(uuid,uuid) from public,anon,authenticated,supabase_auth_admin;
grant execute on function mlp_private.todo_push_receipt(uuid,uuid) to service_role;
create function public.mlp_push_receipt(job uuid,receipt uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if mlp_private.todo_push_receipt(job,receipt) then return true;end if;
 return public.mlp_ops_receipt(job,receipt);
end$$;
revoke all on function public.mlp_push_receipt(uuid,uuid) from public,anon,authenticated,supabase_auth_admin;
grant execute on function public.mlp_push_receipt(uuid,uuid) to service_role;
commit;
