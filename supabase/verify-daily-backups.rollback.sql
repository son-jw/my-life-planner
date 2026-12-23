-- Management connection only. No file content or user identifiers are returned.
begin;
do $$declare a uuid; b uuid;begin
  select user_id into a from public.mlp_backups where status='complete' order by exists(select 1 from mlp_private.site_owner o where o.user_id=mlp_backups.user_id) desc,user_id limit 1;
  select user_id into b from public.mlp_backups where status='complete' and user_id<>a limit 1;
  if a is null or b is null then raise exception 'Two completed user backups required';end if;
  perform set_config('mlp.daily_a',a::text,true);perform set_config('mlp.daily_b',b::text,true);
  perform set_config('request.jwt.claim.sub',a::text,true);
end$$;
set local role authenticated;
do $$declare n integer;begin
  if not exists(select 1 from public.mlp_backups where user_id=auth.uid() and status='complete') or exists(select 1 from public.mlp_backups where user_id<>auth.uid()) then raise exception 'First metadata isolation failed';end if;
  if not exists(select 1 from storage.objects where bucket_id='mlp-daily-backups' and split_part(name,'/',1)=auth.uid()::text) or exists(select 1 from storage.objects where bucket_id='mlp-daily-backups' and split_part(name,'/',1)<>auth.uid()::text) then raise exception 'First Storage isolation failed';end if;
  begin update public.mlp_backups set status='failed';raise exception 'Client metadata write accepted';exception when insufficient_privilege then null;end;
  begin
    delete from storage.objects where bucket_id='mlp-daily-backups';get diagnostics n=row_count;if n<>0 then raise exception 'Client backup deletion accepted';end if;
  exception when insufficient_privilege then null; -- Hosted Storage also forbids direct SQL deletes.
  end;
  if has_function_privilege('authenticated','public.mlp_backup_claim(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.mlp_backup_finish(uuid,uuid,text)','EXECUTE') or has_function_privilege('authenticated','mlp_private.enqueue_daily_backups(text)','EXECUTE') then raise exception 'Client worker access accepted';end if;
end$$;
reset role;
do $$begin perform set_config('request.jwt.claim.sub',current_setting('mlp.daily_b'),true);end$$;
set local role authenticated;
do $$begin
  if not exists(select 1 from public.mlp_backups where user_id=auth.uid() and status='complete') or exists(select 1 from public.mlp_backups where user_id<>auth.uid()) then raise exception 'Second metadata isolation failed';end if;
  if not exists(select 1 from storage.objects where bucket_id='mlp-daily-backups' and split_part(name,'/',1)=auth.uid()::text) or exists(select 1 from storage.objects where bucket_id='mlp-daily-backups' and split_part(name,'/',1)<>auth.uid()::text) then raise exception 'Second Storage isolation failed';end if;
end$$;
reset role;
set local role anon;
do $$begin
  begin perform 1 from public.mlp_backups;raise exception 'Anonymous metadata accepted';exception when insufficient_privilege then null;end;
  if exists(select 1 from storage.objects where bucket_id='mlp-daily-backups') then raise exception 'Anonymous file accepted';end if;
  if has_function_privilege('anon','public.mlp_backup_claim(uuid,uuid)','EXECUTE') then raise exception 'Anonymous worker access accepted';end if;
end$$;
reset role;
select true as two_user_metadata_and_storage_isolation,true as client_write_and_worker_denied,true as anonymous_denied;
rollback;
