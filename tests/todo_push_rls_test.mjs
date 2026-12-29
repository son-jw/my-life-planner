import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import webpush from 'web-push';
import {backupFixture} from './backup-fixture.js';
async function expand(file){const out=[];for(const l of (await readFile(file,'utf8')).split(/\r?\n/))out.push(l.startsWith('\\ir ')?await expand(resolve(dirname(file),l.slice(4))):l);return out.join('\n');}
const db=new PGlite(),uid=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const q=async(s,a=[])=>(await db.query(s,a)).rows;
const rpc=async(name,args)=>(await q(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args))[0].r;
async function role(r){await db.exec('reset role;set role '+r);}
const sub=n=>({endpoint:'https://fcm.googleapis.com/fcm/send/fixture-'+n,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}});
try{
 await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
 await db.exec(`create role service_role nologin bypassrls;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to service_role,authenticated,anon;grant all on storage.objects to service_role,authenticated,anon;
 create schema net;create table net.requests(id bigserial,url text,body jsonb);create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into net.requests(url,body) values(url,body) returning id$$;grant insert,select on net.requests to service_role;grant usage on sequence net.requests_id_seq to service_role;
 create schema cron;create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;`);
 for(const f of ['202612220001_private_google_owner.sql','20261223015555_public_google_signup.sql','20261223052315_daily_server_backups.sql','20261223072632_pwa_todo_push.sql','20261223081255_todo_push_preview.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
 for(const n of [7,8,9]){await q("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),'{\"provider\":\"google\"}')",[uid(n),`push${n}@example.test`]);await q("insert into auth.identities(id,user_id,provider,identity_data) values(gen_random_uuid(),$1,'google',$2::jsonb)",[uid(n),JSON.stringify({email:`push${n}@example.test`,email_verified:n!==9})]);}
 await q("insert into public.tasks(user_id,title,due_date,status) values($1,'Due fixture',(now() at time zone 'Asia/Seoul')::date,'open'),($2,'Future fixture',current_date+10,'open'),($2,'Done fixture',current_date,'done'),($2,'No date fixture',null,'open')",[uid(7),uid(8)]);
 await q("update public.tasks set push_preview=true where user_id=$1",[uid(7)]);await q("insert into public.tasks(user_id,title,notes,due_date) values($1,'HIDDEN_SECRET','HIDDEN_NOTES',current_date)",[uid(7)]);
 const before=await q('select to_jsonb(t) r from public.tasks t order by id');
 await q("update mlp_private.push_configuration set endpoint='https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/todo-push'");
 await role('service_role');const keys=webpush.generateVAPIDKeys();assert.deepEqual(await rpc('mlp_push_keys',[keys.publicKey,keys.privateKey]),keys);const other=webpush.generateVAPIDKeys();assert.deepEqual(await rpc('mlp_push_keys',[other.publicKey,other.privateKey]),keys,'keys are stable');
 assert.equal((await rpc('mlp_push_user',[uid(7),uid(77),'status'])).enabled,false);
 for(const n of [7,8])assert.equal((await rpc('mlp_push_user',[uid(n),uid(n*10),'register',JSON.stringify(sub(n))])).enabled,true);
 assert.equal((await rpc('mlp_push_user',[uid(8),uid(70),'status'])).enabled,false,'cannot see another owner device');
 await assert.rejects(()=>rpc('mlp_push_user',[uid(9),uid(90),'register',JSON.stringify(sub(9))]));
 for(const ep of ['http://127.0.0.1/a','https://fcm.googleapis.com.evil.test/a','https://fcm.googleapis.com:443/a','https://fcm.googleapis.com@evil.test/a'])await assert.rejects(()=>rpc('mlp_push_user',[uid(7),uid(71),'register',JSON.stringify({...sub(7),endpoint:ep})]));
 for(const r of ['authenticated','anon']){await role(r);for(const sql of ['select * from mlp_private.push_configuration','select * from mlp_private.push_devices','select * from mlp_private.push_jobs','select public.mlp_push_keys()','select public.mlp_push_user(null,null,\'status\')','select public.mlp_push_claim(null,null)','select public.mlp_push_receipt(null,null)','select mlp_private.enqueue_todo_push()'])await assert.rejects(()=>q(sql));}
 await role('postgres');assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,1);assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,0);
 const job=(await q("select * from mlp_private.push_jobs where kind='daily'"))[0];assert.equal(job.device_id,uid(70));
 await role('service_role');assert.equal(await rpc('mlp_push_claim',[job.id,uid(99)]),null);const claimed=await rpc('mlp_push_claim',[job.id,job.token]);assert.equal(claimed.subscription.endpoint,sub(7).endpoint);assert.ok(claimed.preview_body.includes('Due fixture'));assert.ok(!claimed.preview_body.includes('HIDDEN'));assert.ok(!claimed.preview_body.includes('Future fixture'));assert.equal(await rpc('mlp_push_claim',[job.id,job.token]),null);
 assert.equal(await rpc('mlp_push_receipt',[job.id,uid(99)]),false);assert.equal(await rpc('mlp_push_finish',[job.id,job.token,'accepted']),true);assert.equal(await rpc('mlp_push_receipt',[job.id,job.receipt_token]),true);assert.equal((await rpc('mlp_push_user',[uid(7),uid(70),'status'])).last_result,'displayed');
 const test=await rpc('mlp_push_user',[uid(7),uid(70),'test']);assert.ok(test.job_id);await assert.rejects(()=>rpc('mlp_push_user',[uid(7),uid(70),'test']));
 await rpc('mlp_push_user',[uid(7),uid(70),'disable']);await role('postgres');const pending=(await q('select * from mlp_private.push_jobs where id=$1',[test.job_id]))[0];await role('service_role');assert.deepEqual(await rpc('mlp_push_claim',[pending.id,pending.token]),{skip:true});
 await rpc('mlp_push_user',[uid(7),uid(70),'register',JSON.stringify(sub(7))]);await role('postgres');await q("update mlp_private.push_jobs set status='failed' where id=$1",[job.id]);assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,1);const retry=(await q('select * from mlp_private.push_jobs where id=$1',[job.id]))[0];assert.equal(retry.attempts,2);assert.notEqual(retry.token,job.token);
 await q("update mlp_private.push_jobs set status='processing',expires_at=now()-interval '1 second' where id=$1",[job.id]);assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,0);assert.equal((await q('select status from mlp_private.push_jobs where id=$1',[job.id]))[0].status,'unknown');
 assert.deepEqual(await q('select to_jsonb(t) r from public.tasks t order by id'),before);
 await db.exec('begin;set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[uid(7)]);const fixture=backupFixture();fixture.data.tasks[0].push_preview=true;await rpc('mlp_restore_backup',[JSON.stringify(fixture)]);assert.equal((await q("select push_preview from public.tasks where title=$1",[fixture.data.tasks[0].title]))[0].push_preview,true);await db.exec('rollback');
 await db.exec(await readFile(new URL('../supabase/migrations/20261229020000_todo_push_time.sql',import.meta.url),'utf8'));
 await role('service_role');
 let state=await rpc('mlp_push_user',[uid(7),uid(70),'status']);assert.equal(state.daily_minute,480);assert.equal(state.schedule_supported,false);
 await assert.rejects(()=>rpc('mlp_push_schedule',[uid(7),uid(70),300]),/not activated/);
 await role('postgres');await q('update mlp_private.push_configuration set custom_schedule_enabled=true');await role('service_role');
 state=await rpc('mlp_push_schedule',[uid(7),uid(70),300]);assert.equal(state.daily_minute,300);assert.equal(state.schedule_supported,true);
 await rpc('mlp_push_user',[uid(7),uid(70),'register',JSON.stringify(sub(7))]);assert.equal((await rpc('mlp_push_user',[uid(7),uid(70),'status'])).daily_minute,300,'reconnect preserves chosen time');
 for(const minute of [-1,1440,null])await assert.rejects(()=>rpc('mlp_push_schedule',[uid(7),uid(70),minute]));
 await assert.rejects(()=>rpc('mlp_push_schedule',[uid(8),uid(70),480]));
 await assert.rejects(()=>rpc('mlp_push_schedule',[uid(9),uid(70),480]));
 assert.equal((await rpc('mlp_push_user',[uid(7),uid(70),'status'])).daily_minute,300,'other users and invalid inputs cannot alter time');
 assert.equal((await rpc('mlp_push_user',[uid(8),uid(70),'status'])).daily_minute,480,'foreign device time is not disclosed');
 for(const r of ['authenticated','anon']){await role(r);for(const sql of ['select public.mlp_push_schedule(null,null,300)','select mlp_private.push_user_without_time(null,null,\'status\')','select daily_minute from mlp_private.push_devices'])await assert.rejects(()=>q(sql));}
 await role('postgres');
 for(const [minute,at,expected] of [[300,'04:59',false],[300,'05:00',true],[300,'05:10',true],[300,'05:11',false],[300,'08:00',false],[480,'08:00',true],[0,'00:00',true],[1439,'23:59',true],[1439,'00:00',false]]){
  assert.equal((await q('select mlp_private.todo_push_due($1,$2::timestamptz) due',[minute,'2026-12-29T'+at+':00+09:00']))[0].due,expected);
 }
 const current=(await q("select extract(hour from now() at time zone 'Asia/Seoul')::int*60+extract(minute from now() at time zone 'Asia/Seoul')::int as current_minute"))[0].current_minute;
 await role('service_role');await rpc('mlp_push_user',[uid(7),uid(177),'register',JSON.stringify(sub(177))]);
 await rpc('mlp_push_schedule',[uid(7),uid(177),current>=11?current-11:current+11]);await role('postgres');
 assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,0,'out-of-window device is not queued');
 await role('service_role');await rpc('mlp_push_schedule',[uid(7),uid(177),current]);await role('postgres');
 assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,1);assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,0,'once/day survives per-minute calls');
 await q("update mlp_private.push_jobs set status='failed',attempts=3 where device_id=$1 and kind='daily'",[uid(177)]);
 assert.equal((await q('select mlp_private.enqueue_todo_push() n'))[0].n,0,'failed retry limit is preserved');
 await q("insert into mlp_private.push_jobs(id,device_id,kind,job_day,status,created_at) values($1,$2,'test',current_date-40,'displayed',now()-interval '40 days')",[uid(178),uid(177)]);
 await q('select mlp_private.enqueue_todo_push()');assert.equal((await q('select count(*)::int n from mlp_private.push_jobs where id=$1',[uid(178)]))[0].n,1,'dispatcher retains old delivery history');
 await db.exec(await readFile(new URL('../supabase/migrations/20261229024139_task_reminder_times.sql',import.meta.url),'utf8'));
 await q("create or replace function mlp_private.todo_push_due(minute integer,at_time timestamptz) returns boolean language sql immutable security invoker set search_path='' as $$select minute between 480 and 485$$");
 await role('service_role');await rpc('mlp_push_user',[uid(7),uid(777),'register',JSON.stringify(sub(777))]);await role('postgres');
 await q("insert into public.tasks(id,user_id,title,due_date,reminder_minute,push_preview) values($1,$2,'ONLY_SLOT_485',current_date,485,true),($3,$4,'FOREIGN_SLOT_485',current_date,485,true)",[uid(801),uid(7),uid(802),uid(8)]);
 await assert.rejects(()=>q("insert into public.tasks(user_id,title,reminder_minute) values($1,'Invalid undated',300)",[uid(7)]));
 await assert.rejects(()=>q("update public.tasks set reminder_minute=1440 where id=$1",[uid(801)]));
 await q('select mlp_private.enqueue_todo_push()');
 const slots=await q("select * from mlp_private.push_jobs where device_id=$1 and kind='daily' order by schedule_minute",[uid(777)]);
 assert.deepEqual(slots.map(j=>j.schedule_minute),[480,485],'default and explicit-time batches are separate');
 const countBefore=(await q('select count(*)::int n from mlp_private.push_jobs'))[0].n;await q('select mlp_private.enqueue_todo_push()');assert.equal((await q('select count(*)::int n from mlp_private.push_jobs'))[0].n,countBefore,'repeated scheduler calls cannot duplicate slots');
 await role('service_role');
 const at480=await rpc('mlp_push_claim',[slots[0].id,slots[0].token]);assert.ok(!at480.preview_body.includes('ONLY_SLOT_485'));assert.ok(!at480.preview_body.includes('FOREIGN'));
 const at485=await rpc('mlp_push_claim',[slots[1].id,slots[1].token]);assert.ok(at485.preview_body.includes('ONLY_SLOT_485'));assert.ok(!at485.preview_body.includes('Due fixture'));assert.ok(!at485.preview_body.includes('FOREIGN'));
 await role('postgres');await q("update public.tasks set status='done' where id=$1",[uid(801)]);
 await role('service_role');await rpc('mlp_push_user',[uid(7),uid(778),'register',JSON.stringify(sub(778))]);await role('postgres');
 const changed=(await q("insert into mlp_private.push_jobs(device_id,kind,schedule_minute) values($1,'daily',485) returning *",[uid(778)]))[0];
 await role('service_role');assert.deepEqual(await rpc('mlp_push_claim',[changed.id,changed.token]),{skip:true},'completed timed tasks are checked again before delivery');
 await role('authenticated');await q("select set_config('request.jwt.claim.sub',$1,false)",[uid(7)]);
 assert.equal((await q('update public.tasks set reminder_minute=300 where id=$1 returning id',[uid(802)])).length,0,'RLS blocks other-owner time edits');
 const timedBackup=backupFixture();timedBackup.data.tasks[0]={...timedBackup.data.tasks[0],id:uid(803),title:'Timed backup fixture',reminder_minute:300};
 await rpc('mlp_restore_backup',[JSON.stringify(timedBackup)]);assert.equal((await q("select reminder_minute from public.tasks where title='Timed backup fixture'"))[0].reminder_minute,300);
 timedBackup.data.tasks[0].reminder_minute=1440;await assert.rejects(()=>rpc('mlp_restore_backup',[JSON.stringify(timedBackup)]));
 await role('postgres');assert.equal((await q('select count(*)::int n from mlp_private.push_jobs where id=$1',[uid(178)]))[0].n,1);
 for(const denied of ['anon','authenticated']){await role(denied);await assert.rejects(()=>q("select mlp_private.queue_todo_push_slot(null,'daily',300)"));}
 console.log('PASS: task-specific/default slots, isolated previews, repeated-call dedupe, date/range/RLS validation, timed backup restore and retained history; Auth/net/cron and clock are synthetic');
}finally{await db.close();}
