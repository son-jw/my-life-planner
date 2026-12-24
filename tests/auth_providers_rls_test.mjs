// Disposable PostgreSQL/Auth/cron/net/storage stubs. No production access.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite(),uid=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const tables=['goals','tasks','events','diary_entries','habits','habit_logs'];
async function expand(file){const out=[];for(const line of (await readFile(file,'utf8')).split(/\r?\n/))out.push(line.startsWith('\\ir ')?await expand(resolve(dirname(file),line.slice(4))):line);return out.join('\n');}
async function role(name='service_role'){await db.exec('reset role;set role '+name);}
async function asUser(n){await role('authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid(n)]);}
async function rpc(name,args=[]){return (await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args)).rows[0].r;}
async function access(n){await asUser(n);return rpc('mlp_check_access');}
async function signup(n,provider='google',confirmed=true){await role('supabase_auth_admin');await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3,jsonb_build_object('provider',$4::text),'{\"email_verified\":true,\"is_admin\":true}')",[uid(n),`provider${n}@example.test`,confirmed?'2026-12-24T00:00:00Z':null,provider]);}
async function identity(n,provider='google',verified=true,email=`provider${n}@example.test`){await role('supabase_auth_admin');await db.query('insert into auth.identities(id,user_id,provider,identity_data) values(gen_random_uuid(),$1,$2,$3)',[uid(n),provider,{email,email_verified:verified}]);}
async function insertData(n){await asUser(n);await db.query('insert into public.goals(id,title) values($1,$2)',[uid(100+n),'preserved goal']);await db.query('insert into public.tasks(title,goal_id) values($1,$2)',['preserved todo',uid(100+n)]);await db.exec("insert into public.events(title,event_date) values('preserved event',current_date);insert into public.diary_entries(entry_date,body) values(current_date,'preserved diary');insert into public.habits(id,title) values(gen_random_uuid(),'preserved habit');insert into public.habit_logs(habit_id,log_date) select id,current_date from public.habits");}
async function group(n,action,gid=null,target=null,title=null,nick=null,token=null,key=null){await role();return rpc('mlp_family_action',[uid(n),action,gid,target,title,nick,token,key]);}
async function calendar(n,action,gid,payload={},eid=null,version=null){await role();return rpc('mlp_family_calendar',[uid(n),action,gid,eid,version,payload]);}
async function backup(n,action,gid,bid=null,payload=null,state=null){await role();return rpc('mlp_group_backup',[uid(n),action,gid,bid,payload,state]);}
async function snapshot(){await role('postgres');const result={};for(const t of [...tables.map(t=>'public.'+t),'auth.users','auth.identities','mlp_private.allowed_users','mlp_private.family_groups','mlp_private.family_members','mlp_private.family_events','mlp_private.group_calendar_backups','mlp_private.push_devices','mlp_private.push_configuration','cron.job'])result[t]=(await db.query(`select to_jsonb(t) r from ${t} t order by to_jsonb(t)::text`)).rows;return result;}
async function denied(fn){await assert.rejects(fn,e=>e.code==='42501');}
try{
 await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
 await db.exec(`create role service_role nologin bypassrls;grant usage on schema auth,mlp_private to service_role;grant select on auth.users,auth.identities,mlp_private.allowed_users to service_role;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to service_role,authenticated,anon;grant all on storage.objects to service_role,authenticated,anon;
 create schema net;create table net.requests(id bigserial,url text,body jsonb);create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into net.requests(url,body) values(url,body) returning id$$;grant insert,select on net.requests to service_role;grant usage on sequence net.requests_id_seq to service_role;
 create schema cron;create table cron.job(jobname text primary key,schedule text,command text);create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule returning 1::bigint$$;`);
 for(const name of ['202612220001_private_google_owner','20261223015555_public_google_signup','20261223041632_atomic_backup_restore','20261223052315_daily_server_backups','20261223072632_pwa_todo_push','20261223081255_todo_push_preview','20261223082403_family_group_invites','20261223084649_family_shared_calendar','20261224010734_group_calendar_backups','20261224012937_group_backup_status_isolation'])await db.exec(await readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8'));
 for(const n of [7,8,9]){await signup(n);await identity(n,'google',n!==9);}await insertData(7);await insertData(8);
 const gid=(await group(7,'create',null,null,'original group','owner',null,uid(301))).group_id;
 const invite=await group(7,'invite',gid);await group(8,'accept',null,null,null,'member',invite.token);
 const event=await calendar(8,'create',gid,{title:'shared preserved',event_date:'2027-01-15',request_key:uid(302)});
 const bid=(await backup(7,'create',gid)).backup_id;
 await role('postgres');await db.exec("update mlp_private.push_configuration set public_key='fixture-public',private_key='fixture-private',endpoint='https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/todo-push'");
 const sub={endpoint:'https://fcm.googleapis.com/fcm/send/provider-fixture',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};
 await role();await rpc('mlp_push_user',[uid(7),uid(401),'register',sub]);
 const before=await snapshot(),policies=(await db.query("select * from pg_policies where schemaname='public' order by tablename,policyname")).rows;
 await db.exec(await readFile(new URL('../supabase/migrations/20261224020000_oauth_provider_foundation.sql',import.meta.url),'utf8'));
 assert.deepEqual(await snapshot(),before,'foundation preserves all UUIDs, identities, six tables, groups, backups, push and schedules');
 assert.deepEqual((await db.query("select * from pg_policies where schemaname='public' order by tablename,policyname")).rows,policies);
 for(const [n,expected] of [[1,false],[7,true],[8,true],[9,false]])assert.equal(await access(n),expected);
 for(const provider of ['kakao','custom:naver','email','unknown'])await denied(()=>signup(20,provider));
 // Adding another identity cannot remove or replace the existing Google owner.
 await identity(7,'kakao',false,'different@example.test');assert.equal(await access(7),true);
 await role();assert.equal((await rpc('mlp_push_user',[uid(7),uid(401),'status'])).enabled,true);
 assert.equal((await backup(7,'download',gid,bid)).events[0].id,event.id);
 await denied(()=>backup(8,'download',gid,bid));

 // Locally simulate future provider approval. Never run these updates remotely.
 for(const [provider,n] of [['kakao',10],['custom:naver',11]]){
  await role('postgres');await db.query('update mlp_private.oauth_providers set enabled=true where provider=$1',[provider]);
  await signup(n,provider,false);await identity(n,provider,false);
  assert.equal(await access(n),false,'client metadata cannot enroll a user');
  await role('supabase_auth_admin');await db.query('update auth.users set email_confirmed_at=now() where id=$1',[uid(n)]);
  assert.equal(await access(n),false,'unverified provider email denied');
  await role('supabase_auth_admin');await db.query("update auth.identities set identity_data=jsonb_build_object('email','foreign@example.test','email_verified',true) where user_id=$1",[uid(n)]);
  assert.equal(await access(n),false,'wrong-email identity denied');
  await role('supabase_auth_admin');await db.query('update auth.identities set identity_data=$2 where user_id=$1',[uid(n),{email:`provider${n}@example.test`,email_verified:true}]);
  assert.equal(await access(n),true);await insertData(n);
  await role('postgres');await db.query('select mlp_private.enqueue_daily_backups($1)',['https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/daily-backup']);
  const job=(await db.query('select j.id,j.token from mlp_private.backup_jobs j join public.mlp_backups b on b.id=j.id where b.user_id=$1',[uid(n)])).rows[0];
  assert.ok(job,'new provider participates in daily personal backups');await role();
  const claim=await rpc('mlp_backup_claim',[job.id,job.token]);assert.equal(claim.user_id,uid(n));
  for(const t of tables){assert.equal(claim.payload.data[t].length,1);assert.ok(claim.payload.data[t].every(row=>!Object.hasOwn(row,'user_id')));}
  await asUser(n);
  for(const t of tables){
   assert.equal((await db.query(`select count(*)::int n from public.${t}`)).rows[0].n,1);
   assert.equal((await db.query(`delete from public.${t} where user_id=$1 returning id`,[uid(7)])).rows.length,0);
   const col=t==='habit_logs'?'log_date':t==='diary_entries'?'body':'title';
   assert.equal((await db.query(`update public.${t} set ${col}=${col} where user_id=$1 returning id`,[uid(7)])).rows.length,0);
   await denied(()=>db.query(`update public.${t} set user_id=$1`,[uid(7)]));
  }
  await assert.rejects(()=>db.query("insert into public.tasks(title,goal_id) values('foreign',$1)",[uid(107)]),e=>e.code==='23503');
  const own=(await group(n,'create',null,null,'provider group','owner',null,uid(310+n))).group_id;
  const fresh=await calendar(n,'create',own,{title:'provider event',event_date:'2027-01-15',request_key:uid(320+n)});
  const ownBid=(await backup(n,'create',own)).backup_id;assert.equal((await backup(n,'download',own,ownBid)).events[0].id,fresh.id);
  await denied(()=>calendar(n,'list',gid,{from:'2027-01-01',to:'2027-01-31'}));await denied(()=>backup(n,'download',gid,bid));
  await role();assert.equal((await rpc('mlp_push_user',[uid(n),uid(401),'status'])).enabled,false,'foreign device invisible');
  await role('postgres');await db.query('update mlp_private.oauth_providers set enabled=false where provider=$1',[provider]);
  assert.equal(await access(n),false,'disabling provider revokes existing sessions at data gate');
  await role('postgres');await db.query("update public.mlp_backups set status='queued' where id=$1",[job.id]);await db.query('update mlp_private.backup_jobs set claimed=false where id=$1',[job.id]);
  await role();await assert.rejects(()=>rpc('mlp_backup_claim',[job.id,job.token]));
  await denied(()=>group(n,'list'));await denied(()=>calendar(n,'list',own,{from:'2027-01-01',to:'2027-01-31'}));await denied(()=>backup(n,'download',own,ownBid));
  await role();await denied(()=>rpc('mlp_push_user',[uid(n),uid(500+n),'status']));
 }
 for(const r of ['anon','authenticated','service_role','supabase_auth_admin']){
  await role(r);await denied(()=>db.exec('update mlp_private.oauth_providers set enabled=true'));await denied(()=>db.exec('select * from mlp_private.oauth_providers'));
 }
 await asUser(7);for(const t of tables)assert.equal((await db.query(`select count(*)::int n from public.${t}`)).rows[0].n,1);
 assert.equal(await access(7),true);
 await role('postgres');await db.exec(await readFile(new URL('../supabase/verify-oauth-providers.readonly.sql',import.meta.url),'utf8'));
 console.log('PASS: disabled-by-default providers; unchanged Auth/data/policies/groups/backups/devices/cron; trusted verified enrollment; six-table isolation; owner/member/device gates; provider revocation; registry inaccessible to clients and service role. Auth/provider claims are stubs.');
}catch(e){console.error(e.message,e.code||'',e.internalQuery||'');process.exitCode=1;}finally{await db.close();}
