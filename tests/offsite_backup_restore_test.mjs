// Real native PostgreSQL + real encrypted restic repository; ALL DATA IS SYNTHETIC.
// Storage HTTP is a local fixture. No source Supabase credentials are accepted.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {Client} from 'pg';
import {privateWorkspace,inventory,catalog,exportSnapshot,verifyFiles,uploadAndVerify,restoreFiles,verifyUploadedSnapshot,resticOptions,command} from '../scripts/offsite-backup.js';
import {temporaryPostgres,restoreDrill} from '../scripts/offsite-drill.js';

async function expand(file){const out=[];for(const line of(await readFile(file,'utf8')).split(/\r?\n/))out.push(line.startsWith('\\ir ')?await expand(resolve(dirname(file),line.slice(4))):line);return out.join('\n');}
const work=await privateWorkspace(tmpdir(),{fixture:true});
let source,db,server;
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const storageKey='sb_'+'secret_fixture-offsite-key';
try{
 source=await temporaryPostgres(join(work.path,'source'));db=new Client(source.config);await db.connect();
 await db.query(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
 await db.query(`create role service_role nologin bypassrls;grant usage on schema auth,mlp_private to service_role;grant select on auth.users,auth.identities,mlp_private.allowed_users to service_role;
 create schema supabase_migrations;create table supabase_migrations.schema_migrations(version text primary key);
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));alter table storage.objects enable row level security;grant usage on schema storage to service_role,authenticated,anon;grant all on storage.objects to service_role,authenticated,anon;
 create schema net;create table net.requests(id bigserial,url text,body jsonb);create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into net.requests(url,body) values(url,body) returning id$$;grant usage on schema net to service_role;grant insert,select on net.requests to service_role;grant usage on sequence net.requests_id_seq to service_role;
 create schema cron;create table cron.job(jobid bigint generated always as identity,jobname text unique,schedule text,command text,active boolean default true);create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job(jobname,schedule,command) values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule returning jobid$$;
 create table cron.job_run_details(jobid bigint,status text,start_time timestamptz,end_time timestamptz);`);
 const migrations=['202612220001_private_google_owner','20261223015555_public_google_signup','20261223041632_atomic_backup_restore','20261223052315_daily_server_backups','20261223072632_pwa_todo_push','20261223081255_todo_push_preview','20261223082403_family_group_invites','20261223084649_family_shared_calendar','20261224010734_group_calendar_backups','20261224012937_group_backup_status_isolation','20261224020000_oauth_provider_foundation','20261228003627_operations_monitor','20261228014012_ops_receipt_compatibility','20261228015829_operations_test_quota','20261229020000_todo_push_time','20261229020500_ops_custom_push_time','20261229020636_ops_push_schedule_transition','20261229024139_task_reminder_times'];
 for(const n of migrations){await db.query(await readFile(new URL('../supabase/migrations/'+n+'.sql',import.meta.url),'utf8'));await db.query('insert into supabase_migrations.schema_migrations values($1)',[n]);}
 for(const n of [7,8,9]){
  await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),'{\"provider\":\"google\"}')",[id(n),`offsite${n}@example.test`]);
  await db.query("insert into auth.identities(id,user_id,provider,identity_data) values($1,$1,'google',$2)",[id(n),{email:`offsite${n}@example.test`,email_verified:true}]);
  await db.query("set role authenticated");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);
  await db.query("insert into public.tasks(title,due_date,reminder_minute) values('synthetic private task',current_date,$1)",[n===7?300:n===8?1020:null]);await db.query("insert into public.diary_entries(entry_date,body) values(current_date,'synthetic private diary')");await db.query('reset role');
 }
 await db.query("insert into mlp_private.site_owner(singleton,google_email,user_id) values(true,'offsite7@example.test',$1)",[id(7)]);
 await db.query('set role service_role');
 const gid=(await db.query("select public.mlp_family_action($1,'create',null,null,'synthetic family','owner',null,$2) r",[id(7),id(100)])).rows[0].r.group_id;
 const token=(await db.query("select public.mlp_family_action($1,'invite',$2) r",[id(7),gid])).rows[0].r.token;
 await db.query("select public.mlp_family_action($1,'accept',null,null,null,'member',$2)",[id(8),token]);
 await db.query("select public.mlp_family_calendar($1,'create',$2,null,null,$3)",[id(8),gid,{title:'synthetic group event',event_date:'2027-01-15',event_time:'08:00',notes:'fixture',request_key:id(200)}]);
 const bid=(await db.query("select public.mlp_group_backup($1,'create',$2) r",[id(7),gid])).rows[0].r.backup_id;
 await db.query('reset role');
 const payload=Buffer.from(JSON.stringify({format:'my-life-planner/v1',fixture:true})),path=id(7)+'/2026-12-28/fixture.json';
 await db.query("insert into storage.objects(bucket_id,name,metadata) values('mlp-daily-backups',$1,$2)",[path,{size:payload.length,eTag:'fixture-etag'}]);
 await db.query("insert into public.mlp_backups(user_id,backup_day,status,object_path,byte_size) values($1,current_date,'complete',$2,$3)",[id(7),path,payload.length]);
 await db.query("insert into mlp_private.push_devices(id,user_id,subscription,endpoint) values($1,$2,$3,'https://fcm.googleapis.com/fcm/send/fixture-offsite')",[id(70),id(7),{endpoint:'https://fcm.googleapis.com/fcm/send/fixture-offsite',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}]);
 // Store distinct daily slots plus the legacy default without invoking any queue or sender.
 for(const minute of [300,1020])await db.query("insert into mlp_private.push_jobs(device_id,kind,schedule_minute) values($1,'daily',$2)",[id(70),minute]);
 await db.query("insert into mlp_private.push_jobs(device_id,kind) values($1,'daily')",[id(70)]);
 const before=await inventory(db),permissions=await catalog(db),catalogData=await catalog(db,true);
 let missing=false;
 server=createServer((req,res)=>{
  if(req.headers.apikey!==storageKey||req.headers.authorization!==undefined){res.writeHead(401).end();return;}
  if(missing||req.url!==`/storage/v1/object/authenticated/mlp-daily-backups/${path}`){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Length':payload.length,ETag:'fixture-etag'});res.end(payload);
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base=`http://127.0.0.1:${server.address().port}`;
 const options=resticOptions({...process.env,RESTIC_REPOSITORY:join(work.path,'encrypted-repository'),RESTIC_PASSWORD:randomBytes(32).toString('base64url')},{fixture:true});
 await command(options.bin,['init'],{env:options.env});
 const directory=join(work.path,'snapshot');await mkdir(directory);
 const manifest=await exportSnapshot({config:source.config,base,key:storageKey,directory});await verifyFiles(directory);
 const snapshot=await uploadAndVerify(directory,options);
 const restored=join(work.path,'restored');assert.equal(await verifyUploadedSnapshot(snapshot,restored,options,manifest.id,true),'latest_snapshot_download_verified');
 assert.deepEqual(await readFile(join(restored,manifest.objects[0].path)),payload,'actual Storage bytes restored');
 let checks=0;
 const readonly=await restoreFiles(snapshot,join(work.path,'readonly-restored'),{...options,readOnly:true});assert.equal(readonly.id,manifest.id);checks++;
 await restoreDrill(restored,join(work.path,'recovered'),{inspect:async recovered=>{
  const actual=await catalog(recovered,true);
  for(const key of Object.keys(catalogData))for(let i=0;i<Math.max(actual[key].length,catalogData[key].length);i++){
   if(JSON.stringify(actual[key][i])!==JSON.stringify(catalogData[key][i])){
    const e=Error('synthetic_catalog_difference');e.diagnostic=JSON.stringify({section:key,expected:catalogData[key][i],actual:actual[key][i]});throw e;
   }
  }
 },validate:async recovered=>{
  assert.deepEqual((await recovered.query('select id from auth.users order by id')).rows,(await db.query('select id from auth.users order by id')).rows);checks++;
  for(const n of [7,8,9]){
   await recovered.query('set role authenticated');await recovered.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);
   for(const t of ['tasks','diary_entries'])assert.equal((await recovered.query(`select count(*)::int n from public.${t}`)).rows[0].n,1);
   assert.equal((await recovered.query('select count(*)::int n from public.mlp_backups')).rows[0].n,n===7?1:0);
   await assert.rejects(recovered.query('select * from mlp_private.group_calendar_backups'),e=>e.code==='42501');
   await recovered.query('reset role');checks++;
  }
  await recovered.query('set role service_role');
  assert.equal((await recovered.query("select public.mlp_group_backup($1,'download',$2,$3) r",[id(7),gid,bid])).rows[0].r.events.length,1);checks++;
  for(const n of [8,9])await assert.rejects(recovered.query("select public.mlp_group_backup($1,'download',$2,$3)",[id(n),gid,bid]),e=>e.code==='42501');checks++;
  assert.equal((await recovered.query("select public.mlp_family_calendar($1,'list',$2,null,null,$3) r",[id(8),gid,{from:'2027-01-01',to:'2027-01-31'}])).rows[0].r.events.length,1);
  await assert.rejects(recovered.query("select public.mlp_family_calendar($1,'list',$2,null,null,$3)",[id(9),gid,{from:'2027-01-01',to:'2027-01-31'}]),e=>e.code==='42501');checks++;
  await recovered.query('reset role');assert.equal((await recovered.query('select count(*)::int n from mlp_private.push_devices')).rows[0].n,1);checks++;
  assert.deepEqual((await recovered.query('select user_id,due_date::text,reminder_minute from public.tasks order by user_id')).rows,(await db.query('select user_id,due_date::text,reminder_minute from public.tasks order by user_id')).rows);checks++;
  assert.deepEqual((await recovered.query('select schedule_minute from mlp_private.push_jobs order by schedule_minute')).rows,[{schedule_minute:300},{schedule_minute:480},{schedule_minute:1020}]);checks++;
  await assert.rejects(recovered.query("insert into mlp_private.push_jobs(device_id,kind,schedule_minute) values($1,'daily',300)",[id(70)]),e=>e.code==='23505'&&e.constraint==='push_daily_slot_once');checks++;
  const safePermissions=await catalog(recovered);
  await recovered.query('begin;grant select on public.diary_entries to anon');
  assert.notEqual(await catalog(recovered),safePermissions,'real new grants are detected despite normalization of equivalent default ACLs');
  await recovered.query('rollback');assert.equal(await catalog(recovered),safePermissions);checks++;
 }});
 // Neither a failed new capture nor a wrong password can erase previous copies.
 missing=true;const failed=join(work.path,'failed');await mkdir(failed);
 await assert.rejects(exportSnapshot({config:source.config,base,key:storageKey,directory:failed}),/storage_download_failed/);
 const snapshots=JSON.parse(await command(options.bin,['snapshots','--json'],{env:options.env}));assert.equal(snapshots.length,1);checks++;
 await assert.rejects(command(options.bin,['cat','config'],{env:{...options.env,RESTIC_PASSWORD:'wrong-fixture-password-not-secret'}}),/repository_password_incorrect/);checks++;
 await writeFile(join(restored,'database.dump'),'tampered');await assert.rejects(verifyFiles(restored),/backup_integrity_failed/);checks++;
 assert.deepEqual(await inventory(db),before,'source data unchanged');assert.equal(await catalog(db),permissions,'source permissions unchanged');checks++;
 console.log(`PASS: native PostgreSQL dump/restore, encrypted restic backup/check/restore, Storage bytes, UUID/RLS/group-owner permissions, task reminder values and daily slots/default/uniqueness; ${checks} recovery checks; ${manifest.tables.length} table fingerprints matched. Synthetic fixtures only.`);
}catch(e){console.error('FAIL: isolated offsite fixture drill: '+(e.code||'assertion_failed')+(e.tool?' ('+e.tool+')':'')+'; private details suppressed');if(process.env.OFFSITE_FIXTURE_DEBUG==='true')console.error(e.diagnostic||e.stack);process.exitCode=1;}
finally{
 if(server)await new Promise(ok=>server.close(ok));if(db)await db.end().catch(()=>{});if(source)await source.stop();await work.cleanup();
}
