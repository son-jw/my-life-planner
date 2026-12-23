-- Run with an authorized management connection after public_google_signup.
-- Simulates Auth writes and authenticated roles; not a Google OAuth HTTP test.
-- Fictional accounts/data exist only in this transaction. Always ROLLBACK.
begin;
do $$declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); begin
  perform set_config('mlp.qa_a',a::text,true);
  perform set_config('mlp.qa_b',b::text,true);
  insert into auth.users(id,email,raw_app_meta_data)
    values(a,a::text||'@example.invalid','{"provider":"google"}');
  insert into auth.identities(provider_id,user_id,provider,identity_data)
    values('mlp-rls-check-'||a::text,a,'google',jsonb_build_object('sub','mlp-rls-check-'||a::text,'email',a::text||'@example.invalid','email_verified',true));
  if exists(select 1 from mlp_private.allowed_users where user_id=a) then raise exception 'Unconfirmed user enrolled'; end if;
  update auth.users set email_confirmed_at=now() where id=a;
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
    values(b,b::text||'@example.invalid',now(),'{"provider":"google"}');
  insert into auth.identities(provider_id,user_id,provider,identity_data)
    values('mlp-rls-check-'||b::text,b,'google',jsonb_build_object('sub','mlp-rls-check-'||b::text,'email',b::text||'@example.invalid','email_verified',false));
  if exists(select 1 from mlp_private.allowed_users where user_id=b) then raise exception 'Unverified identity enrolled'; end if;
  update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','true') where user_id=b;
  if (select count(*) from mlp_private.allowed_users where user_id in (a,b))<>2 then raise exception 'Verified Google enrollment failed'; end if;
  begin
    insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
      values(gen_random_uuid(),'denied-email@example.invalid','{"provider":"email"}','{"provider":"google","email_verified":true}');
    raise exception 'Password signup unexpectedly admitted';
  exception when insufficient_privilege then
    if sqlerrm<>'Google account required' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',(select user_id::text from mlp_private.site_owner where singleton),true);
end$$;
set local role authenticated;
do $$begin if not public.mlp_check_access() then raise exception 'Existing owner denied'; end if; end$$;
reset role;
do $$begin perform set_config('request.jwt.claim.sub',current_setting('mlp.qa_a'),true); end$$;
set local role authenticated;
do $$declare g uuid; h uuid; begin
  if not public.mlp_check_access() then raise exception 'Google A denied'; end if;
  insert into public.goals(title) values('MLP Google RLS check A') returning id into g;
  insert into public.tasks(title,goal_id) values('MLP Google RLS check A',g);
  insert into public.events(title,event_date) values('MLP Google RLS check A',current_date);
  insert into public.diary_entries(entry_date,body) values(current_date,'MLP Google RLS check A');
  insert into public.habits(title) values('MLP Google RLS check A') returning id into h;
  insert into public.habit_logs(habit_id,log_date) values(h,current_date);
  perform set_config('mlp.qa_goal_a',g::text,true);perform set_config('mlp.qa_habit_a',h::text,true);
end$$;
reset role;
do $$begin perform set_config('request.jwt.claim.sub',current_setting('mlp.qa_b'),true); end$$;
set local role authenticated;
do $$declare g uuid; h uuid; begin
  if not public.mlp_check_access() then raise exception 'Google B denied'; end if;
  insert into public.goals(title) values('MLP Google RLS check B') returning id into g;
  insert into public.tasks(title,goal_id) values('MLP Google RLS check B',g);
  insert into public.events(title,event_date) values('MLP Google RLS check B',current_date);
  insert into public.diary_entries(entry_date,body) values(current_date,'MLP Google RLS check B');
  insert into public.habits(title) values('MLP Google RLS check B') returning id into h;
  insert into public.habit_logs(habit_id,log_date) values(h,current_date);
  perform set_config('mlp.qa_goal_b',g::text,true);perform set_config('mlp.qa_habit_b',h::text,true);
end$$;
-- Both directions, all six tables; execute as the real authenticated DB role.
do $$declare u text; other_uid uuid; t text; col text; n integer; suffix text; begin
  foreach u in array array[current_setting('mlp.qa_a'),current_setting('mlp.qa_b')] loop
    perform set_config('request.jwt.claim.sub',u,true);
    suffix:=case when u=current_setting('mlp.qa_a') then 'b' else 'a' end;
    other_uid:=current_setting('mlp.qa_'||suffix)::uuid;
    foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
      execute format('select count(*) from public.%I',t) into n;
      if n<>1 then raise exception 'Unexpected visible rows in %',t; end if;
      col:=case when t='habit_logs' then 'log_date' when t='diary_entries' then 'body' else 'title' end;
      execute format('update public.%I set %I=%I where user_id=$1',t,col,col) using other_uid;
      get diagnostics n=row_count;if n<>0 then raise exception 'Foreign update allowed in %',t; end if;
      execute format('delete from public.%I where user_id=$1',t) using other_uid;
      get diagnostics n=row_count;if n<>0 then raise exception 'Foreign delete allowed in %',t; end if;
      execute format('update public.%I set %I=%I',t,col,col);
      get diagnostics n=row_count;if n<>1 then raise exception 'Own update failed in %',t; end if;
      begin execute format('update public.%I set user_id=$1',t) using other_uid;
        raise exception 'Owner change accepted';exception when insufficient_privilege then null;end;
    end loop;
    begin insert into public.tasks(user_id,title) values(other_uid,'Forged owner');
      raise exception 'Forged owner accepted';exception when insufficient_privilege then null;end;
    begin insert into public.tasks(title,goal_id) values('Foreign goal',current_setting('mlp.qa_goal_'||suffix)::uuid);
      raise exception 'Foreign goal accepted';exception when foreign_key_violation then null;end;
    begin insert into public.habit_logs(habit_id,log_date) values(current_setting('mlp.qa_habit_'||suffix)::uuid,current_date);
      raise exception 'Foreign habit accepted';exception when foreign_key_violation then null;end;
    begin perform * from mlp_private.site_owner;raise exception 'Private owner visible';exception when insufficient_privilege then null;end;
    begin perform mlp_private.enroll_google_user(auth.uid());raise exception 'Enrollment callable';exception when insufficient_privilege then null;end;
  end loop;
  foreach u in array array[current_setting('mlp.qa_a'),current_setting('mlp.qa_b')] loop
    perform set_config('request.jwt.claim.sub',u,true);
    foreach t in array array['habit_logs','habits','diary_entries','events','tasks','goals'] loop
      execute format('delete from public.%I',t);get diagnostics n=row_count;
      if n<>1 then raise exception 'Own delete failed in %',t;end if;
    end loop;
  end loop;
end$$;
reset role;
update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','false') where user_id=current_setting('mlp.qa_a')::uuid;
do $$begin perform set_config('request.jwt.claim.sub',current_setting('mlp.qa_a'),true);end$$;
set local role authenticated;
do $$begin
  if public.mlp_check_access() then raise exception 'Revoked identity admitted';end if;
  begin insert into public.tasks(title) values('Revoked identity');raise exception 'Revoked write admitted';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role anon;
do $$declare t text;begin
  foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
    begin execute format('select 1 from public.%I',t);raise exception 'Anonymous read admitted';exception when insufficient_privilege then null;end;
  end loop;
end$$;
reset role;
select true as existing_owner_access,true as google_signup_both_auth_orders,true as six_table_crud_and_mutual_isolation,true as ownership_and_foreign_keys_protected,true as revoked_and_anonymous_denied,'ROLLBACK; no fixture accounts or rows retained' as scope;
rollback;
