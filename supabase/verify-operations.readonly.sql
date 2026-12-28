-- Only aggregates; no keys, tokens, emails, UUIDs or personal records.
begin read only;
select 'monitor' as section,enabled,start_day,last_checked_at from mlp_private.ops_configuration;
select 'checks' as section,kind,check_day,state,summary,checked_at from mlp_private.ops_checks order by check_day desc,kind limit 6;
select 'delivery' as section,a.kind,a.check_day,j.status,count(*) as devices
from mlp_private.ops_alert_jobs j join mlp_private.ops_alerts a on a.id=j.alert_id
group by a.kind,a.check_day,j.status order by a.check_day desc limit 20;
select 'admin_devices' as section,count(*) as enabled_devices from mlp_private.push_devices where enabled and mlp_private.is_ops_admin(user_id);
select 'permissions' as section,p.proname,pg_get_userbyid(p.proowner) as owner,p.prosecdef,
has_function_privilege('anon',p.oid,'execute') as anon_execute,
has_function_privilege('authenticated',p.oid,'execute') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='public' and (p.proname like 'mlp_ops_%' or p.proname='mlp_push_receipt'))
or (n.nspname='mlp_private' and p.proname in ('check_operations','record_ops_check','queue_ops_alerts','is_ops_admin','todo_push_receipt'));
select 'schedule' as section,jobname,schedule,active from cron.job where jobname='mlp-operations-monitor';
rollback;
