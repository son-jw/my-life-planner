-- Authorized management connection only. Existing users/records are preserved.
-- Uses two eligible Google UUIDs internally without returning them. All test
-- writes, including fictional rows and edits, are rolled back at the end.
begin;
do $$declare a uuid; b uuid; g uuid:=gen_random_uuid(); h uuid:=gen_random_uuid(); doc jsonb;begin
  select u.id into a from auth.users u join auth.identities i on i.user_id=u.id
    where u.email_confirmed_at is not null and not u.is_anonymous and i.provider='google'
      and i.identity_data->>'email_verified'='true' and lower(i.identity_data->>'email')=lower(u.email)
    order by exists(select 1 from mlp_private.site_owner o where o.user_id=u.id) desc,u.id limit 1;
  select u.id into b from auth.users u join auth.identities i on i.user_id=u.id
    where u.id<>a and u.email_confirmed_at is not null and not u.is_anonymous and i.provider='google'
      and i.identity_data->>'email_verified'='true' and lower(i.identity_data->>'email')=lower(u.email)
    order by u.id limit 1;
  if a is null or b is null then raise exception 'Two verified Google accounts required for this check';end if;
  perform set_config('mlp.backup_a',a::text,true);perform set_config('mlp.backup_b',b::text,true);
  doc:=jsonb_build_object('format','my-life-planner/v1','exported_at','2026-12-23T00:00:00Z','data',jsonb_build_object(
    'goals',jsonb_build_array(jsonb_build_object('id',g,'title','MLP backup rollback check','description','SQL_TRANSACTION_ONLY')),
    'tasks',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','MLP backup rollback check','goal_id',g)),
    'events',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','MLP backup rollback check','event_date','2099-12-31')),
    'diary_entries',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'entry_date','2099-12-31','body','SQL_TRANSACTION_ONLY')),
    'habits',jsonb_build_array(jsonb_build_object('id',h,'title','MLP backup rollback check','start_date','2099-12-01')),
    'habit_logs',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'habit_id',h,'log_date','2099-12-31'))));
  perform set_config('mlp.backup_payload',doc::text,true);
  perform set_config('request.jwt.claim.sub',a::text,true);
end$$;
set local role authenticated;
do $$declare doc jsonb:=current_setting('mlp.backup_payload')::jsonb; result jsonb; g uuid;begin
  result:=public.mlp_restore_backup(doc);
  if (select sum((v->>'added')::int) from jsonb_each(result->'counts') e(k,v))<>6 then raise exception 'First restore did not add all six fixtures (check reserved test date)';end if;
  g:=substr(encode(sha256(convert_to('my-life-planner/restore/v1:'||auth.uid()::text||':goals:'||(doc#>>'{data,goals,0,id}'),'UTF8')),'hex'),1,32)::uuid;
  perform set_config('mlp.backup_goal_a',g::text,true);
  if not exists(select 1 from public.tasks t where t.goal_id=g and t.title='MLP backup rollback check') then raise exception 'Goal mapping failed';end if;
  if not exists(select 1 from public.habit_logs l join public.habits h on h.id=l.habit_id and h.user_id=l.user_id where h.title='MLP backup rollback check' and l.log_date='2099-12-31') then raise exception 'Habit mapping failed';end if;
  update public.goals set title='Edited fictional restore goal' where id=g;
  result:=public.mlp_restore_backup(doc);
  if (select sum((v->>'added')::int) from jsonb_each(result->'counts') e(k,v))<>0
     or not exists(select 1 from public.goals where id=g and title='Edited fictional restore goal') then raise exception 'Idempotence or edit preservation failed';end if;
  begin
    perform public.mlp_restore_backup(jsonb_set(doc,'{data,tasks,0,user_id}',to_jsonb(current_setting('mlp.backup_b')),true));
    raise exception 'File ownership accepted';
  exception when invalid_parameter_value then null;end;
end$$;
reset role;
do $$begin perform set_config('request.jwt.claim.sub',current_setting('mlp.backup_b'),true);end$$;
set local role authenticated;
do $$declare result jsonb; n integer;begin
  result:=public.mlp_restore_backup(current_setting('mlp.backup_payload')::jsonb);
  if (select sum((v->>'added')::int) from jsonb_each(result->'counts') e(k,v))<>6 then raise exception 'Second user restore failed';end if;
  if exists(select 1 from public.goals where id=current_setting('mlp.backup_goal_a')::uuid) then raise exception 'Other user restore visible';end if;
  update public.goals set title=title where id=current_setting('mlp.backup_goal_a')::uuid;get diagnostics n=row_count;
  if n<>0 then raise exception 'Other user restored goal mutable';end if;
  delete from public.goals where id=current_setting('mlp.backup_goal_a')::uuid;get diagnostics n=row_count;
  if n<>0 then raise exception 'Other user restored goal deletable';end if;
end$$;
reset role;
set local role anon;
do $$begin
  begin perform public.mlp_restore_backup(current_setting('mlp.backup_payload')::jsonb);raise exception 'Anonymous restore accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
select true as six_table_restore_and_relations,true as repeat_and_edited_record_preservation,true as owner_field_rejected,true as two_real_user_roles_isolated,true as anonymous_denied,'ROLLBACK: no fixture rows retained' as scope;
rollback;
