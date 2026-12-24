-- Run AFTER the foundation migration in the intended project. Read-only.
-- No user identifiers, emails, credentials or data payloads are returned.
begin read only;

select '1_providers' as section,provider,enabled from mlp_private.oauth_providers order by provider;

select '2_registry_acl' as section,r as role,
 has_table_privilege(r,'mlp_private.oauth_providers','SELECT') as can_read,
 has_table_privilege(r,'mlp_private.oauth_providers','INSERT,UPDATE,DELETE') as can_write
from unnest(array['anon','authenticated','service_role','supabase_auth_admin']) r;

select '3_common_gate' as section,p.oid::regprocedure as function,
 position('oauth_account_allowed' in pg_get_functiondef(p.oid))>0 as uses_common_gate
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname,p.proname) in (
 ('mlp_private','is_allowed'),('mlp_private','push_allowed'),
 ('mlp_private','group_backup_owner'),('mlp_private','enqueue_daily_backups'),
 ('public','mlp_backup_claim'),('public','mlp_family_action'),('public','mlp_family_calendar'))
order by p.oid::regprocedure::text;

select '4_gate_security' as section,p.oid::regprocedure as function,p.prosecdef,p.proconfig,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as client_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='mlp_private' and p.proname in
 ('has_verified_oauth_identity','oauth_account_allowed','guard_google_signup','enroll_google_user');

select '5_enrollment' as section,count(*) filter(where mlp_private.has_verified_oauth_identity(u.id)) as eligible,
 count(*) filter(where mlp_private.has_verified_oauth_identity(u.id) and a.user_id is null) as eligible_missing_allowlist
from auth.users u left join mlp_private.allowed_users a on a.user_id=u.id;

select '6_rls' as section,c.relname,c.relrowsecurity,p.policyname,p.roles,p.cmd,p.qual,p.with_check
from pg_class c join pg_namespace n on n.oid=c.relnamespace
left join pg_policies p on p.schemaname=n.nspname and p.tablename=c.relname
where n.nspname='public' and c.relname=any(array['goals','tasks','events','diary_entries','habits','habit_logs'])
order by c.relname,p.policyname;

rollback;
