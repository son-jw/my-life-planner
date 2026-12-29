// Disposable PostgreSQL; Auth, cron, net and Storage are explicit local fixtures.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {dirname,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite(),id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
async function expand(file){const out=[];for(const l of(await readFile(file,'utf8')).split(/\r?\n/))out.push(l.startsWith('\\ir ')?await expand(resolve(dirname(file),l.slice(4))):l);return out.join('\n');}
const q=async(s,a=[])=>(await db.query(s,a)).rows;
async function role(r='postgres'){await db.exec('reset role;set role '+r);}
const rpc=async(name,a=[])=>(await q(`select public.${name}(${a.map((_,i)=>'$'+(i+1)).join(',')}) r`,a))[0].r;
async function snapshot(){const out={};for(const t of ['auth.users','auth.identities','mlp_private.site_owner','mlp_private.allowed_users',...['goals','tasks','events','diary_entries','habits','habit_logs'].map(t=>'public.'+t),'mlp_private.push_devices','mlp_private.push_configuration','mlp_private.push_jobs'])out[t]=await q(`select to_jsonb(t) r from ${t} t order by to_jsonb(t)::text`);return out;}
try{
 await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
 await db.exec(`create role service_role nologin bypassrls;grant usage on schema auth,mlp_private to service_role;grant select on auth.users,auth.identities,mlp_private.allowed_users to service_role;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));alter table storage.objects enable row level security;grant usage on schema storage to service_role,authenticated,anon;grant all on storage.objects to service_role,authenticated,anon;
 create schema net;create table net.requests(id bigserial,url text,body jsonb);create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into net.requests(url,body) values(url,body) returning id$$;grant usage on schema net to service_role;grant insert,select on net.requests to service_role;grant usage on sequence net.requests_id_seq to service_role;
 create schema cron;create table cron.job(jobid bigint generated always as identity,jobname text unique,schedule text,command text,active boolean default true);create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job(jobname,schedule,command) values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule returning jobid$$;
 create table cron.job_run_details(jobid bigint,status text,start_time timestamptz,end_time timestamptz);`);
 for(const n of ['202612220001_private_google_owner','20261223015555_public_google_signup','20261223041632_atomic_backup_restore','20261223052315_daily_server_backups','20261223072632_pwa_todo_push','20261223081255_todo_push_preview','20261223082403_family_group_invites','20261223084649_family_shared_calendar','20261224010734_group_calendar_backups','20261224012937_group_backup_status_isolation','20261224020000_oauth_provider_foundation'])await db.exec(await readFile(new URL('../supabase/migrations/'+n+'.sql',import.meta.url),'utf8'));
 const day=(await q("select (now() at time zone 'Asia/Seoul')::date::text d"))[0].d,at=day+'T09:00:00+09:00';
 for(const n of [7,8]){await q("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,$3,'{\"provider\":\"google\"}')",[id(n),`ops${n}@example.test`,day+'T00:00:00+09:00']);await q("insert into auth.identities(id,user_id,provider,identity_data) values(gen_random_uuid(),$1,'google',$2)",[id(n),{email:`ops${n}@example.test`,email_verified:true}]);}
 await q("insert into mlp_private.site_owner(singleton,google_email,user_id) values(true,'ops7@example.test',$1)",[id(7)]);
 await db.exec("update mlp_private.push_configuration set public_key='fixture-public',private_key='fixture-private',endpoint='https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/todo-push'");
 for(const n of [7,8])await q('insert into mlp_private.push_devices(id,user_id,subscription,endpoint) values($1,$2,$3,$4)',[id(n*10),id(n),{endpoint:`https://fcm.googleapis.com/fcm/send/ops-${n}`,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}},`https://fcm.googleapis.com/fcm/send/ops-${n}`]);
 await db.exec("select cron.schedule('mlp-daily-backups','0,15,30,45 18 * * *','existing personal backup command')");
 const oldCron=await q('select * from cron.job order by jobname'),before=await snapshot();
 await db.exec(await readFile(new URL('../supabase/migrations/20261228003627_operations_monitor.sql',import.meta.url),'utf8'));
 assert.deepEqual(await snapshot(),before,'migration does not change existing data, keys, subscriptions, jobs or users');
 assert.deepEqual(await q("select * from cron.job where jobname<>'mlp-operations-monitor' order by jobname"),oldCron);
 const preCompatibility=await snapshot();await db.exec(await readFile(new URL('../supabase/migrations/20261228014012_ops_receipt_compatibility.sql',import.meta.url),'utf8'));assert.deepEqual(await snapshot(),preCompatibility,'receipt compatibility only changes functions');
 await q("insert into cron.job_run_details select jobid,'succeeded',$1::timestamptz,$1::timestamptz+interval '1 minute' from cron.job where jobname='mlp-daily-backups'",[day+'T03:00:00+09:00']);
 await q("insert into cron.job_run_details select jobid,'succeeded',$1::timestamptz,$1::timestamptz+interval '1 minute' from cron.job where jobname='mlp-group-calendar-backups'",[day+'T03:15:00+09:00']);
 await q("insert into cron.job_run_details select jobid,'succeeded',$1::timestamptz,$1::timestamptz+interval '1 minute' from cron.job where jobname='mlp-morning-todo-push'",[day+'T08:00:00+09:00']);
 // No checks or alert before grace periods; backup omissions are detected afterwards.
 assert.equal((await q('select mlp_private.check_operations($1) n',[day+'T03:59:00+09:00']))[0].n,0);
 await q('select mlp_private.check_operations($1)',[at]);
 assert.equal((await q("select state from mlp_private.ops_checks where kind='personal_backup'"))[0].state,'failed');
 assert.equal((await q("select state from mlp_private.ops_checks where kind='morning_push'"))[0].state,'ok','no due dispatch is normal');
 let jobs=await q('select * from mlp_private.ops_alert_jobs');assert.equal(jobs.length,1);assert.equal(jobs[0].device_id,id(70),'only protected owner device');
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q('select * from net.requests')).length,1,'same incident does not spam');
 // Completed manifests require the corresponding private object; unknown/future users do not count.
 for(const n of [7,8]){await q("insert into public.mlp_backups(user_id,backup_day,status,object_path) values($1,$2,'complete',$3)",[id(n),day,`fixture/${n}.json`]);await q("insert into storage.objects(bucket_id,name) values('mlp-daily-backups',$1)",[`fixture/${n}.json`]);}
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='personal_backup'"))[0].state,'ok');
 await role('service_role');assert.deepEqual(await rpc('mlp_ops_claim',[jobs[0].id,jobs[0].token]),{skip:true},'resolved incidents are not sent');
 await assert.rejects(()=>rpc('mlp_ops_user',[id(8),'status']),e=>e.code==='42501');
 const admin=await rpc('mlp_ops_user',[id(7),'status']);assert.equal(admin.admin_devices,1);assert.ok(!JSON.stringify(admin).includes('subscription'));assert.ok(!JSON.stringify(admin).includes('fixture-private'));
 for(const r of ['anon','authenticated','supabase_auth_admin']){await role(r);for(const sql of ['select * from mlp_private.ops_checks','update mlp_private.ops_configuration set enabled=false','select public.mlp_ops_user(null,\'status\')','select public.mlp_ops_claim(null,null)','select public.mlp_ops_finish(null,null,\'accepted\')','select public.mlp_ops_receipt(null,null)','select mlp_private.check_operations()','select mlp_private.queue_ops_alerts()','select mlp_private.is_ops_admin(null)'])await assert.rejects(()=>q(sql),e=>e.code==='42501');}
 await role('service_role');await assert.rejects(()=>q('select mlp_private.check_operations()'),e=>e.code==='42501');
 // Isolated test transport; independent from normal TODO test quota/state.
 assert.equal((await rpc('mlp_ops_user',[id(7),'test'])).queued,1);await assert.rejects(()=>rpc('mlp_ops_user',[id(7),'test']),e=>e.code==='PT429');
 await role();const originalAlerts=await q('select to_jsonb(a) r from mlp_private.ops_alerts a order by id');
 await db.exec(await readFile(new URL('../supabase/migrations/20261228015829_operations_test_quota.sql',import.meta.url),'utf8'));
 assert.deepEqual(await q("select to_jsonb(a)-'test_sequence' r from mlp_private.ops_alerts a order by id"),originalAlerts,'quota upgrade preserves existing alerts and their timestamps');
 await role('service_role');const quotaStatus=await rpc('mlp_ops_user',[id(7),'status']);assert.equal(quotaStatus.test_used_today,1);assert.equal(quotaStatus.test_limit,5);assert.equal(quotaStatus.test_interval_seconds,60);
 await assert.rejects(()=>rpc('mlp_ops_user',[id(7),'test']),e=>e.code==='PT429'&&e.message.includes('minute'),'cooldown still enforced after upgrade');
 await role();let j=(await q("select j.* from mlp_private.ops_alert_jobs j join mlp_private.ops_alerts a on a.id=j.alert_id where a.kind='test'"))[0];
 await role('service_role');assert.equal(await rpc('mlp_ops_claim',[j.id,id(999)]),null);const claim=await rpc('mlp_ops_claim',[j.id,j.token]);assert.equal(claim.kind,'test');assert.equal(await rpc('mlp_ops_claim',[j.id,j.token]),null);
 assert.equal(await rpc('mlp_ops_receipt',[j.id,id(999)]),false);assert.equal(await rpc('mlp_ops_receipt',[j.id,j.receipt_token]),true);await rpc('mlp_ops_finish',[j.id,j.token,'accepted']);
 await role();assert.equal((await q('select status from mlp_private.ops_alert_jobs where id=$1',[j.id]))[0].status,'displayed','late finish cannot regress receipt');
 // Failure, accepted without receipt, late receipt recovery, scheduler omission and stuck jobs.
 await q("insert into mlp_private.push_jobs(id,device_id,kind,job_day,status) values($1,$2,'daily',$3,'accepted')",[id(900),id(70),day]);
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='morning_push'"))[0].state,'warning');
 await q("update mlp_private.push_jobs set status='displayed' where id=$1",[id(900)]);await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='morning_push'"))[0].state,'ok');
 await db.exec('begin');await db.exec("update cron.job set active=false where jobname='mlp-morning-todo-push'");await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='morning_push'"))[0].state,'failed');await db.exec('rollback');
 for(const status of ['failed','expired','queued','processing','unknown']){await db.exec('begin');await q('update mlp_private.push_jobs set status=$1 where id=$2',[status,id(900)]);await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='morning_push'"))[0].state,status==='unknown'?'warning':'failed');await db.exec('rollback');}
 await db.exec('begin');await db.exec("delete from storage.objects where name='fixture/7.json'");await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='personal_backup'"))[0].state,'failed');await db.exec('rollback');
 // Group backup omission, actual failed attempt and deliberate retention are distinct.
 await db.exec('begin');
 const gid=(await rpc('mlp_family_action',[id(7),'create',null,null,'monitor fixture','owner',null,id(930)])).group_id;
 await q('update mlp_private.family_groups set created_at=$1 where id=$2',[day+'T00:00:00+09:00',gid]);
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='group_backup'"))[0].state,'failed');
 await q("select mlp_private.take_group_backup($1,'daily')",[gid]);
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='group_backup'"))[0].state,'ok');
 await q('update mlp_private.group_calendar_backups set payload=null where group_id=$1',[gid]);
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='group_backup'"))[0].state,'ok','normal retention is not a failure');
 await q("insert into mlp_private.group_backup_status(group_id,last_attempt_at,last_result) values($1,$2,'failed')",[gid,day+'T03:25:00+09:00']);
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='group_backup'"))[0].state,'failed');await db.exec('rollback');
 // A verified user joining after the backup window is not a missing backup.
 await db.exec('begin');await q('update auth.users set email_confirmed_at=$1 where id=$2',[day+'T05:00:00+09:00',id(8)]);
 await q('delete from public.mlp_backups where user_id=$1',[id(8)]);await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select state from mlp_private.ops_checks where kind='personal_backup'"))[0].state,'ok');await db.exec('rollback');
 // Explicit transport failures retry at most three times; ambiguous delivery never retries.
 await q("update mlp_private.ops_alert_jobs set status='failed' where id=$1",[j.id]);await q('select mlp_private.queue_ops_alerts()');let retry=(await q('select * from mlp_private.ops_alert_jobs where id=$1',[j.id]))[0];assert.equal(retry.attempts,2);assert.notEqual(retry.token,j.token);
 await q("update mlp_private.ops_alert_jobs set status='processing',expires_at=now()-interval '1 second' where id=$1",[j.id]);await q('select mlp_private.queue_ops_alerts()');assert.equal((await q('select status from mlp_private.ops_alert_jobs where id=$1',[j.id]))[0].status,'unknown');
 await q("update mlp_private.ops_alert_jobs set status='failed',attempts=3 where id=$1",[j.id]);await q('select mlp_private.queue_ops_alerts()');assert.equal((await q('select attempts from mlp_private.ops_alert_jobs where id=$1',[j.id]))[0].attempts,3);
 const preserved=await snapshot();await q('select mlp_private.check_operations($1)',[at]);assert.deepEqual(await snapshot(),preserved,'scanning and alert queue do not modify existing user data or TODO delivery state');
 // Legacy /todo-push reaches the original RPC name for both delivery namespaces.
 const devicesBefore=await q('select to_jsonb(d) r from mlp_private.push_devices d order by id');
 await q("update mlp_private.ops_alert_jobs set status='accepted',expires_at=now()+interval '4 minutes' where id=$1",[j.id]);
 j=(await q('select * from mlp_private.ops_alert_jobs where id=$1',[j.id]))[0];
 await role('service_role');assert.equal(await rpc('mlp_push_receipt',[j.id,id(999)]),false);assert.equal(await rpc('mlp_push_receipt',[j.id,j.receipt_token]),true);
 await role();assert.equal((await q('select status from mlp_private.ops_alert_jobs where id=$1',[j.id]))[0].status,'displayed');assert.deepEqual(await q('select to_jsonb(d) r from mlp_private.push_devices d order by id'),devicesBefore,'operations ack never changes TODO device status');
 const todo=(await q('select * from mlp_private.push_jobs where id=$1',[id(900)]))[0];await role('service_role');assert.equal(await rpc('mlp_push_receipt',[todo.id,j.receipt_token]),false);assert.equal(await rpc('mlp_push_receipt',[todo.id,todo.receipt_token]),true,'original TODO ack preserved');
 await role();await q("update mlp_private.ops_alert_jobs set status='accepted',expires_at=now()-interval '31 minutes' where id=$1",[j.id]);await role('service_role');assert.equal(await rpc('mlp_push_receipt',[j.id,j.receipt_token]),false,'expiry remains enforced');
 for(const r of ['anon','authenticated','supabase_auth_admin']){await role(r);for(const sql of ['select public.mlp_push_receipt(null,null)','select mlp_private.todo_push_receipt(null,null)'])await assert.rejects(()=>q(sql),e=>e.code==='42501');}
 // The existing first test counts; only slots 1..4 remain, each with a new job.
 for(let used=2;used<=5;used++){
  await role();await db.exec("update mlp_private.ops_alerts set created_at=now()-interval '2 minutes' where kind='test'");
  await role('service_role');const sent=await rpc('mlp_ops_user',[id(7),'test']);assert.equal(sent.test_used_today,used);assert.equal(sent.test_limit,5);
  assert.equal((await rpc('mlp_ops_user',[id(7),'status'])).test_used_today,used);
  await assert.rejects(()=>rpc('mlp_ops_user',[id(7),'test']),e=>e.code==='PT429');
 }
 await role();await db.exec("update mlp_private.ops_alerts set created_at=now()-interval '2 minutes' where kind='test'");await role('service_role');
 await assert.rejects(()=>rpc('mlp_ops_user',[id(7),'test']),e=>e.code==='PT429'&&e.message.includes('Five'),'sixth test denied after cooldown');
 await role();assert.equal((await q("select count(*)::int n from mlp_private.ops_alerts where kind='test'"))[0].n,5);assert.equal((await q("select count(distinct a.test_sequence)::int n from mlp_private.ops_alerts a where kind='test'"))[0].n,5);
 const beforeRepeat=(await q("select count(*)::int n from mlp_private.ops_alerts where kind='personal_backup'"))[0].n;await q("select mlp_private.record_ops_check('personal_backup',$1,'{\"scheduler_ok\":false}')",[day]);await q("select mlp_private.record_ops_check('personal_backup',$1,'{\"scheduler_ok\":false}')",[day]);assert.equal((await q("select count(*)::int n from mlp_private.ops_alerts where kind='personal_backup'"))[0].n,beforeRepeat,'real incidents remain once/day');
 const existingCron=await q('select * from cron.job order by jobname');
 for(const name of ['20261229020000_todo_push_time','20261229020500_ops_custom_push_time','20261229020636_ops_push_schedule_transition','20261229024139_task_reminder_times'])await db.exec(await readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8'));
 assert.deepEqual(await q('select * from cron.job order by jobname'),existingCron,'time migrations never change schedules');
 await q('select mlp_private.check_operations($1)',[at]);assert.equal((await q("select summary->>'scheduler_ok' ok from mlp_private.ops_checks where kind='morning_push'"))[0].ok,'true','old 08:00 monitoring remains valid before activation');
 await db.exec(await readFile(new URL('../supabase/configure-todo-push-time.sql',import.meta.url),'utf8'));
 await q('update mlp_private.push_configuration set custom_schedule_started_at=$1',[day+'T08:30:00+09:00']);
 assert.deepEqual(await q("select * from cron.job where jobname<>'mlp-morning-todo-push' order by jobname"),existingCron.filter(c=>c.jobname!=='mlp-morning-todo-push'),'activation only updates TODO scheduler');
 await q("insert into cron.job_run_details select jobid,'succeeded',$1::timestamptz,$1::timestamptz+interval '1 second' from cron.job where jobname='mlp-morning-todo-push'",[day+'T08:55:00+09:00']);
 await q("update mlp_private.push_jobs set status='displayed',created_at=$1 where id=$2",[day+'T05:00:00+09:00',id(900)]);
 await q("insert into mlp_private.push_jobs(device_id,kind,job_day,status,created_at) values($1,'daily',$2,'queued',$3)",[id(80),day,day+'T08:50:00+09:00']);
 await q('select mlp_private.check_operations($1)',[at]);
 let timed=(await q("select state,summary from mlp_private.ops_checks where kind='morning_push'"))[0];assert.equal(timed.state,'ok');assert.equal(timed.summary.pending,0,'new custom-time job gets its full grace period');
 await q('select mlp_private.check_operations($1)',[day+'T09:30:00+09:00']);timed=(await q("select state,summary from mlp_private.ops_checks where kind='morning_push'"))[0];assert.equal(timed.state,'failed');assert.equal(timed.summary.scheduler_ok,false,'stopped custom scheduler is detected');assert.equal(timed.summary.pending,1,'mature stuck dispatch is detected');
 await q("insert into mlp_private.ops_checks(kind,check_day,state,summary) values('morning_push','2000-01-01','ok','{}')");
 await q("insert into mlp_private.ops_alerts(kind,check_day,resolved_at) values('morning_push','2000-01-01',now())");
 await q('select mlp_private.check_operations($1)',[at]);
 for(const table of ['ops_checks','ops_alerts'])assert.equal((await q('select count(*)::int n from mlp_private.'+table+" where check_day='2000-01-01'"))[0].n,1,'monitor retains historical '+table);
 const yesterday=(await q('select ($1::date-1)::text d',[day]))[0].d;
 await q('update mlp_private.ops_configuration set start_day=$1',[yesterday]);
 await q("insert into cron.job_run_details select jobid,'succeeded',$1::timestamptz,$1::timestamptz+interval '1 second' from cron.job where jobname='mlp-morning-todo-push'",[yesterday+'T08:00:00+09:00']);
 await q('select mlp_private.check_operations($1)',[at]);
 assert.equal((await q("select state from mlp_private.ops_checks where kind='morning_push' and check_day=$1",[yesterday]))[0].state,'ok','legacy day remains healthy after cron changes to every minute');
 await q('update mlp_private.push_configuration set custom_schedule_started_at=$1',[day+'T08:59:00+09:00']);
 assert.equal((await q('select mlp_private.check_operations($1) n',[at]))[0].n,5,'initial activation waits two minutes before judging the new scheduler');
 console.log('PASS: operations isolation, backup/cron preservation, legacy-day transition evidence, activation grace, custom-time outage/grace and retained history; local stubs');
}finally{await db.close();}
