-- Optional integration check. Run as SQL Editor admin AFTER schema.sql and allow-owner.sql.
-- Replace UUIDs with two existing Auth user IDs: first allowlisted, second NOT allowlisted.
-- Everything runs inside a rollback transaction. Never run on live data without reviewing.
begin;
select set_config('mlp.test_owner','REPLACE_OWNER_UUID',true);
select set_config('mlp.test_other','REPLACE_OTHER_UUID',true);
-- Requires actual users because of FK constraints.
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('mlp.test_owner'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('mlp.test_owner'),'role','authenticated')::text,true);
do $$ begin if not public.mlp_check_access() then raise exception 'Owner not allowed'; end if; end $$;
insert into public.tasks(title) values ('__MLP_RLS_TEST__');
do $$ begin if not exists(select 1 from public.tasks where title='__MLP_RLS_TEST__') then raise exception 'Owner row not readable'; end if; end $$;
select set_config('request.jwt.claim.sub',current_setting('mlp.test_other'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('mlp.test_other'),'role','authenticated')::text,true);
do $$ begin
 if public.mlp_check_access() then raise exception 'Unexpected allowlisted second user'; end if;
 if exists(select 1 from public.tasks where title='__MLP_RLS_TEST__') then raise exception 'RLS data leak'; end if;
 begin insert into public.tasks(title) values ('__MLP_RLS_TEST_DENIED__'); raise exception 'Unexpected insert success'; exception when insufficient_privilege then null; end;
end $$;
rollback;
