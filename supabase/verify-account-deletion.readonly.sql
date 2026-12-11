-- My Life Planner: account-deletion catalog preflight (PostgreSQL 15+).
-- Run in Supabase SQL Editor as an administrator. No user identifiers needed.
-- This is NOT a migration or a deletion test. It reads catalog metadata only.
-- Review every result set; a PASS below is not approval to enable deletion.
-- If the editor shows only the last result, run each numbered SELECT inside
-- its own BEGIN READ ONLY; ... ROLLBACK; block.
begin read only;
set local statement_timeout = '10s';

-- 1. Expected ownership: exactly seven validated, single-column CASCADE FKs.
-- Missing tables/FKs and unexpected duplicate matching FKs are NO_GO.
with expected(table_name) as (
  values ('public.goals'), ('public.tasks'), ('public.events'),
         ('public.diary_entries'), ('public.habits'), ('public.habit_logs'),
         ('mlp_private.allowed_users')
), ownership as (
  select e.table_name, to_regclass(e.table_name) as table_oid,
         k.oid as constraint_oid, k.confdeltype, k.convalidated,
         exists (
           select 1 from pg_trigger t
           where t.tgconstraint = k.oid and t.tgrelid = k.confrelid
             and (t.tgtype::integer & 8) <> 0 and t.tgenabled in ('O', 'A')
         ) as delete_trigger_enabled,
         pg_get_constraintdef(k.oid, true) as definition
  from expected e
  left join pg_constraint k
    on k.contype = 'f' and k.conrelid = to_regclass(e.table_name)
   and k.confrelid = to_regclass('auth.users')
   and array(
     select a.attname::text from unnest(k.conkey) with ordinality x(attnum, n)
     join pg_attribute a on a.attrelid = k.conrelid and a.attnum = x.attnum
     order by x.n
   ) = array['user_id']::text[]
   and array(
     select a.attname::text from unnest(k.confkey) with ordinality x(attnum, n)
     join pg_attribute a on a.attrelid = k.confrelid and a.attnum = x.attnum
     order by x.n
   ) = array['id']::text[]
)
select '1_ownership' as check_name, table_name,
       table_oid is not null as table_exists,
       count(constraint_oid) as matching_fk_count,
       case when count(constraint_oid) = 1
                  and coalesce(bool_and(confdeltype = 'c' and convalidated
                                        and delete_trigger_enabled), false)
            then 'PASS' else 'NO_GO' end as ownership_check,
       bool_and(delete_trigger_enabled) as delete_trigger_enabled,
       string_agg(definition, E'\n' order by definition) as definitions
from ownership group by table_name, table_oid order by table_name;

-- 2. All incoming FK paths starting at auth.users, including non-app tables.
-- Non-CASCADE edges can block deletion or preserve/reset references; inspect
-- their actual meaning. Auth internal relations can legitimately differ.
-- Cycles and the depth cap require manual review; this is a conservative graph,
-- not proof that every listed table is deleted (e.g. SET NULL stops a cascade).
with recursive dependencies as (
  select k.oid, k.conrelid, k.confrelid, k.confdeltype, k.convalidated,
         1 as depth, array[k.confrelid, k.conrelid]::oid[] as path,
         k.conrelid = k.confrelid as cycle
  from pg_constraint k
  where k.contype = 'f' and k.confrelid = to_regclass('auth.users')
  union all
  select k.oid, k.conrelid, k.confrelid, k.confdeltype, k.convalidated,
         d.depth + 1, d.path || k.conrelid,
         k.conrelid = any(d.path)
  from dependencies d join pg_constraint k
    on k.contype = 'f' and k.confrelid = d.conrelid
  where not d.cycle and d.depth < 12
)
select distinct '2_dependency_graph' as check_name, depth,
       confrelid::regclass::text as referenced_table,
       conrelid::regclass::text as referencing_table,
       case confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL'
         when 'd' then 'SET DEFAULT' when 'r' then 'RESTRICT'
         when 'a' then 'NO ACTION' else confdeltype::text end as delete_action,
       convalidated, cycle,
       depth = 12 as depth_limit_reached,
       pg_get_constraintdef(oid, true) as definition
from dependencies order by depth, referenced_table, referencing_table, definition;

-- 3. Non-internal triggers across the same dependency graph, plus auth.users.
-- Unexpected DELETE/statement triggers can add side effects or block deletion.
-- Inspect enabled state and function definitions separately; names alone do not
-- prove safety. Missing rows mean no custom triggers found, not no FK actions.
with recursive affected(relation_oid) as (
  select to_regclass('auth.users')::oid
  union
  select k.conrelid from affected a join pg_constraint k
    on k.contype = 'f' and k.confrelid = a.relation_oid
)
select '3_custom_triggers' as check_name, t.tgrelid::regclass::text as table_name,
       t.tgname as trigger_name, t.tgenabled as enabled_state,
       t.tgfoid::regprocedure::text as function_name,
       pg_get_triggerdef(t.oid, true) as definition
from affected a join pg_trigger t on t.tgrelid = a.relation_oid
where not t.tgisinternal order by table_name, trigger_name;

-- 4. Storage schema presence only. This does NOT determine whether any user
-- owns files. Check Storage via the dashboard without exporting names/owners.
select '4_storage_metadata' as check_name,
       to_regclass('storage.objects') is not null as storage_objects_exists,
       array(
         select a.attname::text from pg_attribute a
         where a.attrelid = to_regclass('storage.objects')
           and a.attnum > 0 and not a.attisdropped
           and a.attname in ('owner', 'owner_id') order by a.attname
       ) as ownership_columns;

rollback;
