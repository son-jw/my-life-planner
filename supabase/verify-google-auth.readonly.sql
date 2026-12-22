-- Inspect every result set in the intended project. Read-only; no credentials
-- or individual user identifiers are returned. No migration is applied here.
begin read only;

-- 1. Expected objects. Missing objects must be reviewed before further queries.
select '1_objects' as section, name, to_regclass(name) is not null as present
from unnest(array['auth.users','mlp_private.allowed_users','public.goals',
'public.tasks','public.events','public.diary_entries','public.habits','public.habit_logs']) as name;

-- 2. Trusted Auth trigger, function body, owner and client execution privileges.
select '2_signup_trigger' as section, t.tgname, t.tgenabled,
pg_get_triggerdef(t.oid) as trigger_definition,
pg_get_functiondef(p.oid) as function_definition,
p.prosecdef as security_definer, p.proconfig as function_settings,
pg_get_userbyid(p.proowner) as function_owner,
has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
has_function_privilege('authenticated',p.oid,'EXECUTE') as client_execute
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where t.tgrelid='auth.users'::regclass and not t.tgisinternal;

-- 3. Access gate definition. Requires verified, non-anonymous Auth fields,
-- plus allowlist membership. User-editable metadata must not grant access.
select '3_access_gate' as section, pg_get_functiondef(oid) as definition
from pg_proc where oid=to_regprocedure('mlp_private.is_allowed()');

-- 4. Six business tables: RLS must be on; check all policy combinations.
select '4_rls' as section, c.relname, c.relrowsecurity, p.policyname,
p.roles, p.cmd, p.qual, p.with_check
from pg_class c join pg_namespace n on n.oid=c.relnamespace
left join pg_policies p on p.schemaname=n.nspname and p.tablename=c.relname
where n.nspname='public' and c.relname=any(array['goals','tasks','events','diary_entries','habits','habit_logs'])
order by c.relname,p.policyname;

-- 5. No per-user rows: zero eligible_missing_allowlist is expected.
select '5_enrollment' as section,
count(*) filter(where u.email is not null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) as eligible_users,
count(*) filter(where u.email is not null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and a.user_id is null) as eligible_missing_allowlist
from auth.users u left join mlp_private.allowed_users a on a.user_id=u.id;

-- 6. Frontend identities must never be able to change the protected owner.
select '6_owner_permissions' as section, t,
has_column_privilege('authenticated','public.'||t,'user_id','UPDATE') as client_can_change_owner,
has_table_privilege('anon','public.'||t,'SELECT') as anonymous_can_read
from unnest(array['goals','tasks','events','diary_entries','habits','habit_logs']) as t;

rollback;
