-- Account reset PREVIEW ONLY. This file never deletes or creates an account.
-- Confirm the intended project in the dashboard before running.
-- One result set: all sections remain visible in SQL Editor together.
-- Counts/catalog definitions only; no email, UUID, password or token values.
begin read only;
set local statement_timeout = '10s';

with recursive dependencies as (
  select k.oid, k.conrelid, k.confrelid, k.confdeltype, k.convalidated,
         1 as depth, array[k.confrelid,k.conrelid]::oid[] as path,
         k.conrelid=k.confrelid as cycle
  from pg_constraint k
  where k.contype='f' and k.confrelid=to_regclass('auth.users')
  union all
  select k.oid,k.conrelid,k.confrelid,k.confdeltype,k.convalidated,
         d.depth+1,d.path||k.conrelid,k.conrelid=any(d.path)
  from dependencies d join pg_constraint k
    on k.contype='f' and k.confrelid=d.conrelid
  where not d.cycle and d.depth<12
), affected as (
  select to_regclass('auth.users')::oid as relation_oid
  union select conrelid from dependencies
), sections as (
  select 1 as position, 'auth_counts' as section,
    jsonb_build_object('users',(select count(*) from auth.users),
      'identities',(select count(*) from auth.identities),
      'sessions',(select count(*) from auth.sessions)) as details
  union all
  select 2,'app_counts',jsonb_build_object(
    'goals',(select count(*) from public.goals),
    'tasks',(select count(*) from public.tasks),
    'events',(select count(*) from public.events),
    'diary_entries',(select count(*) from public.diary_entries),
    'habits',(select count(*) from public.habits),
    'habit_logs',(select count(*) from public.habit_logs),
    'allowed_users',(select count(*) from mlp_private.allowed_users))
  union all
  select 3,'signup_triggers',coalesce(jsonb_agg(jsonb_build_object(
    'name',t.tgname,'enabled',t.tgenabled,'trigger',pg_get_triggerdef(t.oid),
    'function',pg_get_functiondef(p.oid),'security_definer',p.prosecdef,
    'settings',p.proconfig,'owner',pg_get_userbyid(p.proowner),
    'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),
    'client_execute',has_function_privilege('authenticated',p.oid,'EXECUTE')) order by t.tgname),'[]'::jsonb)
  from pg_trigger t join pg_proc p on p.oid=t.tgfoid
  where t.tgrelid='auth.users'::regclass and not t.tgisinternal
  union all
  select 4,'access_gate',coalesce(jsonb_agg(jsonb_build_object('definition',pg_get_functiondef(oid))),'[]'::jsonb)
  from pg_proc where oid=to_regprocedure('mlp_private.is_allowed()')
  union all
  select 5,'rls',coalesce(jsonb_agg(jsonb_build_object(
    'table',c.relname,'enabled',c.relrowsecurity,'policy',p.policyname,
    'roles',p.roles,'command',p.cmd,'using',p.qual,'check',p.with_check)
    order by c.relname,p.policyname),'[]'::jsonb)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  left join pg_policies p on p.schemaname=n.nspname and p.tablename=c.relname
  where n.nspname='public' and c.relname=any(array['goals','tasks','events','diary_entries','habits','habit_logs'])
  union all
  select 6,'enrollment',jsonb_build_object(
    'eligible_users',count(*) filter(where u.email is not null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)),
    'eligible_missing_allowlist',count(*) filter(where u.email is not null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and a.user_id is null))
  from auth.users u left join mlp_private.allowed_users a on a.user_id=u.id
  union all
  select 7,'owner_permissions',jsonb_agg(jsonb_build_object(
    'table',t,'client_can_change_owner',has_column_privilege('authenticated','public.'||t,'user_id','UPDATE'),
    'anonymous_can_read',has_table_privilege('anon','public.'||t,'SELECT')) order by t)
  from unnest(array['goals','tasks','events','diary_entries','habits','habit_logs']) as t
  union all
  select 8,'delete_dependencies',coalesce(jsonb_agg(jsonb_build_object(
    'parent',confrelid::regclass::text,'child',conrelid::regclass::text,
    'depth',depth,'delete_action',case confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL' when 'd' then 'SET DEFAULT' when 'r' then 'RESTRICT' else 'NO ACTION' end,
    'validated',convalidated,'cycle',cycle,'depth_limit_reached',depth=12,
    'definition',pg_get_constraintdef(oid,true)) order by depth,conrelid::regclass::text),'[]'::jsonb)
  from dependencies
  union all
  select 9,'delete_graph_triggers',coalesce(jsonb_agg(jsonb_build_object(
    'table',t.tgrelid::regclass::text,'name',t.tgname,'enabled',t.tgenabled,
    'trigger',pg_get_triggerdef(t.oid),'function',pg_get_functiondef(t.tgfoid))
    order by t.tgrelid::regclass::text,t.tgname),'[]'::jsonb)
  from affected a join pg_trigger t on t.tgrelid=a.relation_oid
  where not t.tgisinternal
  union all
  select 10,'storage',jsonb_build_object(
    'objects_table_exists',to_regclass('storage.objects') is not null,
    'ownership_columns',coalesce((select jsonb_agg(attname order by attname) from pg_attribute
      where attrelid=to_regclass('storage.objects') and attname in ('owner','owner_id') and not attisdropped),'[]'::jsonb),
    'owned_objects_count','NOT_CHECKED',
    'next_step','Check owned Storage objects separately; never delete storage metadata with SQL')
)
select section,details from sections order by position;

rollback;
