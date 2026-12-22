-- Run only in the disposable database created by signup_rls_test.mjs.
-- Minimal Supabase Auth contract; this does not modify a real Supabase project.
create role anon nologin;
create role authenticated nologin;
create role supabase_auth_admin nologin;
create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  is_anonymous boolean not null default false,
  raw_user_meta_data jsonb not null default '{}',
  raw_app_meta_data jsonb not null default '{}'
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
-- Minimal identity/session catalog for read-only reset preview tests.
create table auth.identities(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,provider text not null default 'email',identity_data jsonb not null default '{}');
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id) on delete cascade);
grant usage on schema auth to anon, authenticated;
grant usage on schema auth to supabase_auth_admin;
grant select, insert, update, delete on auth.users to supabase_auth_admin;
grant select, insert, update, delete on auth.identities to supabase_auth_admin;
\ir ../supabase/schema.sql

-- An existing verified account must be enrolled by the migration.
insert into auth.users(id,email,email_confirmed_at) values
('00000000-0000-0000-0000-000000000001','first@example.com',now());
\ir ../supabase/migrations/202612100001_verified_signup.sql
\ir ../supabase/migrations/202612100001_verified_signup.sql

-- New verified users enroll on insert; metadata cannot verify an account.
set role supabase_auth_admin;
insert into auth.users(id,email,email_confirmed_at,is_anonymous,raw_user_meta_data) values
('00000000-0000-0000-0000-000000000002','second@example.com',now(),false,'{}'),
('00000000-0000-0000-0000-000000000003','pending@example.com',null,false,'{"email_verified":true,"is_admin":true}'),
('00000000-0000-0000-0000-000000000004','anonymous@example.com',now(),true,'{}');
reset role;
do $$ begin
  if (select count(*) from mlp_private.allowed_users) <> 2 then
    raise exception 'Verified-user backfill or signup trigger failed';
  end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$ begin if not public.mlp_check_access() then raise exception 'First user denied'; end if; end $$;
insert into public.goals(id,title) values ('10000000-0000-0000-0000-000000000001','First goal');
insert into public.tasks(id,title) values ('20000000-0000-0000-0000-000000000001','First task');
insert into public.events(id,title,event_date) values ('30000000-0000-0000-0000-000000000001','First event',current_date);
insert into public.diary_entries(id,entry_date,body) values ('40000000-0000-0000-0000-000000000001',current_date,'First diary');
insert into public.habits(id,title) values ('50000000-0000-0000-0000-000000000001','First habit');
insert into public.habit_logs(id,habit_id,log_date) values ('60000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001',current_date);

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin if not public.mlp_check_access() then raise exception 'Second user denied'; end if; end $$;
insert into public.goals(id,title) values ('10000000-0000-0000-0000-000000000002','Second goal');
insert into public.tasks(id,title) values ('20000000-0000-0000-0000-000000000002','Second task');
insert into public.events(id,title,event_date) values ('30000000-0000-0000-0000-000000000002','Second event',current_date);
insert into public.diary_entries(id,entry_date,body) values ('40000000-0000-0000-0000-000000000002',current_date,'Second diary');
insert into public.habits(id,title) values ('50000000-0000-0000-0000-000000000002','Second habit');
insert into public.habit_logs(id,habit_id,log_date) values ('60000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000002',current_date);

-- Every table must hide the other account's rows and reject cross-user writes.
do $$ declare t text; col text; n integer; changed integer; begin
  foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
    execute format('select count(*) from public.%I',t) into n;
    if n <> 1 then raise exception 'Cross-user read leak in %',t; end if;
    col := case when t='habit_logs' then 'log_date' when t='diary_entries' then 'body' else 'title' end;
    execute format('update public.%I set %I=%I where user_id=%L',t,col,col,'00000000-0000-0000-0000-000000000001');
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Cross-user update in %',t; end if;
    execute format('delete from public.%I where user_id=%L',t,'00000000-0000-0000-0000-000000000001');
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Cross-user delete in %',t; end if;
  end loop;
end $$;

do $$ begin
  begin
    insert into public.tasks(title,user_id) values ('Forged owner','00000000-0000-0000-0000-000000000001');
    raise exception 'Forged ownership accepted';
  exception when insufficient_privilege then null; end;
  begin
    update public.tasks set user_id='00000000-0000-0000-0000-000000000001';
    raise exception 'Ownership update accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.tasks(title,goal_id) values ('Cross-user goal','10000000-0000-0000-0000-000000000001');
    raise exception 'Cross-user goal link accepted';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.habit_logs(habit_id,log_date) values ('50000000-0000-0000-0000-000000000001',current_date);
    raise exception 'Cross-user habit link accepted';
  exception when foreign_key_violation then null; end;
  begin
    insert into mlp_private.allowed_users(user_id) values ('00000000-0000-0000-0000-000000000003');
    raise exception 'Client can edit allowlist';
  exception when insufficient_privilege then null; end;
  begin
    update auth.users set email_confirmed_at=now() where id='00000000-0000-0000-0000-000000000003';
    raise exception 'Client can confirm its own email';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
-- Even a legacy allowlist entry cannot grant access to an unverified account.
insert into mlp_private.allowed_users(user_id) values ('00000000-0000-0000-0000-000000000003');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
do $$ declare n integer; begin
  if public.mlp_check_access() then raise exception 'Unverified email admitted'; end if;
  select count(*) into n from public.diary_entries;
  if n <> 0 then raise exception 'Unverified account can read diaries'; end if;
  begin
    insert into public.tasks(title) values ('Unverified task');
    raise exception 'Unverified account can write';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
do $$ begin if public.mlp_check_access() then raise exception 'Anonymous account admitted'; end if; end $$;

reset role;
-- Verification after signup enrolls the account without administrator approval.
delete from mlp_private.allowed_users where user_id='00000000-0000-0000-0000-000000000003';
set role supabase_auth_admin;
update auth.users set email_confirmed_at=now() where id='00000000-0000-0000-0000-000000000003';
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
do $$ begin
  if not public.mlp_check_access() then raise exception 'Confirmed signup not enrolled'; end if;
  if exists(select 1 from public.diary_entries) then raise exception 'New account sees existing diaries'; end if;
end $$;
insert into public.tasks(title) values ('Own task after verification');

reset role;
set role supabase_auth_admin;
update auth.users set email_confirmed_at=null where id='00000000-0000-0000-0000-000000000002';
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin
  if public.mlp_check_access() then raise exception 'Revoked email verification still grants access'; end if;
  if exists(select 1 from public.diary_entries) then raise exception 'Revoked account still reads diaries'; end if;
end $$;

reset role;
set role anon;
do $$ begin
  begin
    perform public.mlp_check_access();
    raise exception 'Unauthenticated caller can use access RPC';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.diary_entries;
    raise exception 'Unauthenticated caller can read diaries';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.diary_entries) <> 2 then raise exception 'Existing diaries changed'; end if;
  if (select count(*) from public.habit_logs) <> 2 then raise exception 'Existing habit records changed'; end if;
end $$;
