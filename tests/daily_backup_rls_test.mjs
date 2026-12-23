import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {validateBackup} from '../site/src/backup.js';
async function expand(file){const out=[];for(const l of (await readFile(file,'utf8')).split(/\r?\n/))out.push(l.startsWith('\\ir ')?await expand(resolve(dirname(file),l.slice(4))):l);return out.join('\n');}
const db=new PGlite(),uid=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const query=async(sql,args=[])=>(await db.query(sql,args)).rows;
async function role(r,n){await db.exec('reset role;set role '+r);if(n)await query("select set_config('request.jwt.claim.sub',$1,false)",[uid(n)]);}
try{
  await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
  await db.exec(`create role service_role nologin bypassrls;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated,anon,service_role;grant all on storage.objects to authenticated,anon,service_role;
    create schema net;create table net.requests(id bigserial,url text,body jsonb);
    create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into net.requests(url,body) values(url,body) returning id$$;`);
  for(const file of ['202612220001_private_google_owner.sql','20261223015555_public_google_signup.sql','20261223041632_atomic_backup_restore.sql','20261223052315_daily_server_backups.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  for(const n of [7,8,9]){
    await query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),'{\"provider\":\"google\"}')",[uid(n),`daily${n}@example.test`]);
    await query("insert into auth.identities(id,user_id,provider,identity_data) values(gen_random_uuid(),$1,'google',$2::jsonb)",[uid(n),JSON.stringify({email:`daily${n}@example.test`,email_verified:n!==9})]);
  }
  await role('authenticated',7);await query("insert into public.goals(title) values('Preserved daily fixture')");
  await role('postgres');const before=await query('select to_jsonb(g) row from public.goals g order by id');
  const endpoint='https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/daily-backup';
  assert.equal((await query('select mlp_private.enqueue_daily_backups($1) n',[endpoint]))[0].n,2);
  assert.equal((await query('select mlp_private.enqueue_daily_backups($1) n',[endpoint]))[0].n,0);
  const jobs=await query('select b.*,j.token from public.mlp_backups b join mlp_private.backup_jobs j using(id) order by user_id');
  const a=jobs[0],b=jobs[1];assert.equal(a.user_id,uid(7));assert.equal(jobs.length,2);
  await role('authenticated',7);
  assert.equal((await query('select * from public.mlp_backups')).length,1);
  await assert.rejects(()=>query('select * from mlp_private.backup_jobs'));
  for(const sql of ["update public.mlp_backups set status='complete'",'delete from public.mlp_backups',"select mlp_private.enqueue_daily_backups('bad')",'select public.mlp_backup_claim(null,null)','select public.mlp_backup_finish(null,null,null)','select public.mlp_backup_retention(null,null)'])await assert.rejects(()=>query(sql));
  await role('service_role');
  assert.equal((await query('select public.mlp_backup_claim($1,$2) result',[a.id,uid(55)]))[0].result,null);
  const claimed=(await query('select public.mlp_backup_claim($1,$2) result',[a.id,a.token]))[0].result;
  const normalized=validateBackup(claimed.payload);assert.equal(normalized.data.goals.length,1);assert.equal(normalized.data.goals[0].title,'Preserved daily fixture');assert.ok(!JSON.stringify(claimed.payload).includes('user_id'));
  assert.equal((await query('select public.mlp_backup_claim($1,$2) result',[a.id,a.token]))[0].result,null);
  assert.equal((await query('select public.mlp_backup_finish($1,$2) result',[a.id,a.token]))[0].result,false,'cannot succeed before file exists');
  await query("insert into storage.objects(bucket_id,name) values('mlp-daily-backups',$1),('mlp-daily-backups',$2)",[a.object_path,b.object_path]);
  assert.equal((await query('select public.mlp_backup_finish($1,$2) result',[a.id,a.token]))[0].result,true);
  // Even an accidentally broad future Storage policy cannot expose these files.
  await role('postgres');await db.exec('create policy broad_fixture on storage.objects for all to authenticated using(true) with check(true)');
  await role('authenticated',8);assert.deepEqual((await query('select name from storage.objects')).map(r=>r.name),[b.object_path]);assert.equal((await query('select * from public.mlp_backups where id=$1',[a.id])).length,0);
  await role('authenticated',7);assert.deepEqual((await query('select name from storage.objects')).map(r=>r.name),[a.object_path]);
  assert.equal((await query('delete from storage.objects returning id')).length,0);assert.equal((await query("update storage.objects set name='bad' returning id")).length,0);
  await assert.rejects(()=>query("insert into storage.objects(bucket_id,name) values('mlp-daily-backups','bad')"));
  await role('authenticated',9);assert.equal((await query('select * from public.mlp_backups')).length,0);assert.equal((await query('select * from storage.objects')).length,0);
  await role('anon');await assert.rejects(()=>query('select * from public.mlp_backups'));assert.equal((await query('select * from storage.objects')).length,0);
  await role('service_role');assert.equal((await query("select public.mlp_backup_finish($1,$2,'upload_failed') result",[b.id,b.token]))[0].result,true);
  await role('postgres');assert.equal((await query('select mlp_private.enqueue_daily_backups($1) n',[endpoint]))[0].n,1);const next=(await query('select token from mlp_private.backup_jobs where id=$1',[b.id]))[0].token;assert.notEqual(next,b.token);
  await role('service_role');assert.equal((await query('select public.mlp_backup_claim($1,$2) result',[b.id,b.token]))[0].result,null);
  await role('postgres');await query("update mlp_private.backup_jobs set expires_at=now()-interval '1 second' where id=$1",[b.id]);
  await role('service_role');assert.equal((await query('select public.mlp_backup_claim($1,$2) result',[b.id,next]))[0].result,null);
  await role('postgres');
  for(let i=1;i<=8;i++)await query("insert into public.mlp_backups(user_id,backup_day,status,object_path) values($1,current_date-$2::int,'complete',$3)",[uid(7),i,`${uid(7)}/old-${i}.json`]);
  await role('service_role');const stale=(await query('select public.mlp_backup_retention($1,$2) result',[a.id,a.token]))[0].result;assert.equal(stale.length,2);
  await query('select public.mlp_backup_retention($1,$2,$3) result',[a.id,a.token,[a.id,...stale.map(r=>r.id)]]);
  await role('postgres');assert.equal((await query("select count(*)::int n from public.mlp_backups where user_id=$1 and status='complete'",[uid(7)]))[0].n,7);
  assert.deepEqual(await query('select to_jsonb(g) row from public.goals g order by id'),before);
  console.log('PASS: daily queue/idempotence/retry/expiry, consistent v1 snapshot, service-only RPCs, own-only metadata and private Storage despite broad policies, client writes denied, seven-success retention, existing records preserved; Auth/Storage/net stubs');
}finally{await db.close();}
