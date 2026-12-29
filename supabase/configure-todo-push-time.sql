-- Optional activation, after migration + Edge + site deployment and approval.
-- Not run by migrations, builds, tests, or the local recovery server.
-- Updates only the existing TODO job; no backup or operations jobs are changed.
begin;
select cron.schedule('mlp-morning-todo-push','* * * * *','select mlp_private.enqueue_todo_push();');
update mlp_private.push_configuration set custom_schedule_enabled=true,custom_schedule_started_at=coalesce(custom_schedule_started_at,now()) where singleton;
commit;
