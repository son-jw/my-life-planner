-- Copy to verify-rls.sql (ignored by Git), then replace both Auth user UUIDs.
-- Run as SQL Editor admin after schema.sql and verified_signup migration.
-- Both users must have confirmed emails. All test writes are rolled back.
begin;
select set_config('mlp.test_owner','REPLACE_OWNER_UUID',true);
select set_config('mlp.test_other','REPLACE_OTHER_UUID',true);
select set_config('mlp.test_task',gen_random_uuid()::text,true);
do $$ begin
  if current_setting('mlp.test_owner')=current_setting('mlp.test_other') then
    raise exception 'Use two different confirmed accounts';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('mlp.test_owner'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('mlp.test_owner'),'role','authenticated')::text,true);
do $$ begin if not public.mlp_check_access() then raise exception 'First email account not verified/enrolled'; end if; end $$;
insert into public.tasks(id,title) values (current_setting('mlp.test_task')::uuid,'__MLP_SIGNUP_RLS_TEST__');
do $$ begin
  if not exists(select 1 from public.tasks where id=current_setting('mlp.test_task')::uuid) then
    raise exception 'Own row is not readable';
  end if;
end $$;

select set_config('request.jwt.claim.sub',current_setting('mlp.test_other'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('mlp.test_other'),'role','authenticated')::text,true);
do $$ declare changed integer; begin
  if not public.mlp_check_access() then raise exception 'Second email account not verified/enrolled'; end if;
  if exists(select 1 from public.tasks where id=current_setting('mlp.test_task')::uuid) then raise exception 'Cross-user read leak'; end if;
  update public.tasks set title='FORBIDDEN' where id=current_setting('mlp.test_task')::uuid;
  get diagnostics changed=row_count;
  if changed<>0 then raise exception 'Cross-user update leak'; end if;
  delete from public.tasks where id=current_setting('mlp.test_task')::uuid;
  get diagnostics changed=row_count;
  if changed<>0 then raise exception 'Cross-user delete leak'; end if;
end $$;
insert into public.tasks(title) values ('__MLP_OWN_SIGNUP_TEST__');
rollback;
