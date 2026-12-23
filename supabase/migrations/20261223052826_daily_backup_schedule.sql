begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create table mlp_private.backup_configuration (
  singleton boolean primary key default true check(singleton),
  endpoint text not null check(endpoint ~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/daily-backup$')
);
alter table mlp_private.backup_configuration enable row level security;
revoke all on mlp_private.backup_configuration from public,anon,authenticated,service_role;
-- Set endpoint once through an authorized management connection after Edge deployment.
-- UTC 18:00 is 03:00 Asia/Seoul on the next date; later calls retry incomplete jobs only.
select cron.schedule('mlp-daily-backups','0,15,30,45 18 * * *',
  'select mlp_private.enqueue_daily_backups((select endpoint from mlp_private.backup_configuration where singleton));');
commit;
