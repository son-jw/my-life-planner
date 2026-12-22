-- Runs only inside the disposable PGlite database, after signup_rls.sql.
-- Auth identity linking itself is Supabase's responsibility; this simulates
-- trusted Auth fields and proves our trigger/RLS remain provider independent.
create temporary table oauth_before as
select 'goals' as name, to_jsonb(g) as row from public.goals g
union all select 'tasks', to_jsonb(t) from public.tasks t
union all select 'events', to_jsonb(e) from public.events e
union all select 'diary_entries', to_jsonb(d) from public.diary_entries d
union all select 'habits', to_jsonb(h) from public.habits h
union all select 'habit_logs', to_jsonb(l) from public.habit_logs l;

set role supabase_auth_admin;
-- Both automatic and manual linking keep the existing auth.users UUID.
update auth.users set raw_app_meta_data='{"provider":"google","providers":["email","google"]}',
raw_user_meta_data='{"email":"different-google@example.com"}'
where id='00000000-0000-0000-0000-000000000001';
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
('00000000-0000-0000-0000-000000000005','google-new@example.com',now(),'{"provider":"google","providers":["google"]}'),
('00000000-0000-0000-0000-000000000006','google-pending@example.com',null,'{"provider":"google"}');
reset role;
do $$ begin
  if not exists(select 1 from mlp_private.allowed_users where user_id='00000000-0000-0000-0000-000000000005') then raise exception 'New verified Google user not enrolled'; end if;
  if exists(select 1 from mlp_private.allowed_users where user_id='00000000-0000-0000-0000-000000000006') then raise exception 'Unverified Google user enrolled'; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);
do $$ declare t text; n integer; begin
  if not public.mlp_check_access() then raise exception 'New Google account denied'; end if;
  foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
    execute format('select count(*) from public.%I',t) into n;
    if n<>0 then raise exception 'New Google account sees old records in %',t; end if;
  end loop;
end $$;
insert into public.goals(id,title) values('10000000-0000-0000-0000-000000000005','Google goal');
insert into public.tasks(title) values('Google task');
insert into public.events(title,event_date) values('Google event',current_date);
insert into public.diary_entries(entry_date,body) values(current_date,'Google diary');
insert into public.habits(id,title) values('50000000-0000-0000-0000-000000000005','Google habit');
insert into public.habit_logs(habit_id,log_date) values('50000000-0000-0000-0000-000000000005',current_date);
do $$ declare t text; col text; n integer; begin
  foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
    col:=case when t='habit_logs' then 'log_date' when t='diary_entries' then 'body' else 'title' end;
    execute format('select count(*) from public.%I',t) into n;
    if n<>1 then raise exception 'Google user CRUD fixture failed in %',t; end if;
    execute format('update public.%I set %I=%I where user_id=auth.uid()',t,col,col);
    get diagnostics n=row_count;
    if n<>1 then raise exception 'Google own update denied in %',t; end if;
    execute format('update public.%I set %I=%I where user_id<>auth.uid()',t,col,col);
    get diagnostics n=row_count;
    if n<>0 then raise exception 'Google cross-user update in %',t; end if;
    execute format('delete from public.%I where user_id<>auth.uid()',t);
    get diagnostics n=row_count;
    if n<>0 then raise exception 'Google cross-user deletion in %',t; end if;
    begin
      execute format('update public.%I set user_id=%L',t,'00000000-0000-0000-0000-000000000001');
      raise exception 'Google account can change ownership in %',t;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
do $$ declare t text; n integer; begin
  foreach t in array array['habit_logs','habits','diary_entries','events','tasks','goals'] loop
    execute format('delete from public.%I where user_id=auth.uid()',t);
    get diagnostics n=row_count;
    if n<>1 then raise exception 'Google own delete denied in %',t; end if;
  end loop;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',false);
do $$ begin if public.mlp_check_access() then raise exception 'Unverified Google access admitted'; end if; end $$;
reset role;

do $$ declare t text; n integer; begin
  foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
    execute format('select count(*) from ((select row from oauth_before where name=%L) except (select to_jsonb(r) from public.%I r)) missing',t,t) into n;
    if n<>0 then raise exception 'OAuth changed existing data in %',t; end if;
  end loop;
  if not exists(select 1 from auth.users where id='00000000-0000-0000-0000-000000000001' and email='first@example.com') then raise exception 'Existing UUID or primary email changed'; end if;
end $$;
