// Disposable PostgreSQL. Cron/Auth are stubs, never production.
import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {dirname,resolve} from 'node:path';import {fileURLToPath} from 'node:url';import {PGlite} from '@electric-sql/pglite';
async function expand(file){const out=[];for(const l of (await readFile(file,'utf8')).split(/\r?\n/))out.push(l.startsWith('\\ir ')?await expand(resolve(dirname(file),l.slice(4))):l);return out.join('\n');}
const db=new PGlite(),uid=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
async function role(n='service_role'){await db.exec('reset role;set role '+n);}
async function group(n,action,args={}){await role();return (await db.query('select public.mlp_family_action($1,$2,$3,$4,$5,$6,$7,$8) r',[uid(n),action,args.gid||null,args.target||null,args.title||null,args.nick||null,args.token||null,args.key||null])).rows[0].r;}
async function cal(n,act,gid,payload={},eid=null,version=null){await role();return (await db.query('select public.mlp_family_calendar($1,$2,$3,$4,$5,$6) r',[uid(n),act,gid,eid,version,payload])).rows[0].r;}
async function backup(n,act,gid,bid=null,payload=null,state=null){await role();return (await db.query('select public.mlp_group_backup($1,$2,$3,$4,$5,$6) r',[uid(n),act,gid,bid,payload,state])).rows[0].r;}
async function snapshot(){await db.exec('reset role');const s={};for(const t of ['goals','tasks','events','diary_entries','habits','habit_logs'])s[t]=(await db.query(`select to_jsonb(t) r from public.${t} t order by id`)).rows;return s;}
try{
 await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
 for(const name of ['202612220001_private_google_owner','20261223015555_public_google_signup'])await db.exec(await readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8'));
 await db.exec('create role service_role bypassrls;grant usage on schema mlp_private,auth to service_role;grant select on auth.users,auth.identities,mlp_private.allowed_users to service_role;');
 for(const n of [7,8,9,10]){await role('supabase_auth_admin');await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),'{\"provider\":\"google\"}')",[uid(n),`group-backup${n}@example.test`]);await db.query("insert into auth.identities(id,user_id,provider,identity_data) values($1,$1,'google',$2)",[uid(n),JSON.stringify({email:`group-backup${n}@example.test`,email_verified:n!==10})]);}
 const before=await snapshot();
 await db.exec("create schema cron;create table cron.job(jobname text primary key,schedule text,command text);create function cron.schedule(text,text,text) returns bigint language sql as $$ insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule returning 1::bigint $$;insert into cron.job values('personal-backup','0 18 * * *','personal unchanged'),('todo','0,5,10 23 * * *','push unchanged');");
 for(const name of ['20261223082403_family_group_invites','20261223084649_family_shared_calendar','20261224010734_group_calendar_backups','20261224012937_group_backup_status_isolation'])await db.exec(await readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8'));
 const gid=(await group(7,'create',{title:'family',nick:'owner',key:uid(101)})).group_id,other=(await group(9,'create',{title:'other',nick:'owner',key:uid(102)})).group_id;
 const invite=await group(7,'invite',{gid});await group(8,'accept',{token:invite.token,nick:'member'});
 const entry={title:'original',notes:'shared only',event_date:'2027-01-15',event_time:'08:00',request_key:uid(201)},e1=await cal(8,'create',gid,entry);
 const e2=await cal(7,'create',gid,{...entry,title:'keep newer',request_key:uid(202)});
 for(const n of [8,9,10])for(const act of ['list','create','download','preview','restore','file_preview','file_restore'])await assert.rejects(()=>backup(n,act,gid),e=>e.code==='42501');
 const bid=(await backup(7,'create',gid)).backup_id;const doc=await backup(7,'download',gid,bid);assert.equal(doc.events.length,2);assert.equal(doc.events.find(e=>e.id===e1.id).author_id,uid(8));assert.ok(!JSON.stringify(doc).includes('@example.test'));
 await assert.rejects(()=>backup(7,'create',gid),e=>e.code==='PT429');await assert.rejects(()=>backup(9,'download',other,bid),e=>e.code==='42501');
 const changed={title:'latest deleted text',notes:'newer than backup',event_date:'2027-01-16',event_time:''};await cal(8,'update',gid,changed,e1.id,1);await cal(8,'delete',gid,{},e1.id,2);await cal(7,'update',gid,{...changed,title:'active newer'},e2.id,1);
 let preview=await backup(7,'preview',gid,bid);assert.equal(preview.revived,1);assert.equal(preview.skipped,1);assert.equal(preview.conflicts,0);
 const extra=await cal(7,'create',gid,{...entry,request_key:uid(203)});await assert.rejects(()=>backup(7,'restore',gid,bid,null,preview.state),e=>e.code==='PT409');
 preview=await backup(7,'preview',gid,bid);await backup(7,'restore',gid,bid,null,preview.state);
 let events=(await cal(7,'list',gid,{from:'2027-01-01',to:'2027-01-31'})).events;assert.equal(events.length,3);assert.equal(events.find(e=>e.id===e1.id).title,'latest deleted text');assert.equal(events.find(e=>e.id===e1.id).version,4);assert.equal(events.find(e=>e.id===e2.id).title,'active newer');
 preview=await backup(7,'preview',gid,bid);assert.equal(preview.revived+preview.added,0);await backup(7,'restore',gid,bid,null,preview.state);assert.equal((await cal(7,'list',gid,{from:'2027-01-01',to:'2027-01-31'})).events.length,3);
 const forged=structuredClone(doc);forged.events[0].author_id=uid(9);await assert.rejects(()=>backup(7,'file_preview',gid,null,forged),e=>e.code==='PT422');
 await group(7,'remove',{gid,target:uid(8)});await assert.rejects(()=>backup(8,'download',gid,bid),e=>e.code==='42501');
 // Payload retention keeps seven; authentic downloaded files remain usable.
 await role();for(let i=0;i<9;i++){await db.query("update mlp_private.group_calendar_backups set created_at=now()-interval '2 minutes' where group_id=$1",[gid]);await backup(7,'create',gid);}
 await db.query("update mlp_private.group_calendar_backups set created_at=now()-interval '2 minutes' where group_id=$1",[gid]);await assert.rejects(()=>backup(7,'create',gid),e=>e.code==='PT429');
 assert.equal((await backup(7,'list',gid)).backups.length,7);await assert.rejects(()=>backup(7,'download',gid,bid),e=>e.code==='PT422');
 await cal(7,'delete',gid,{},e1.id,4);preview=await backup(7,'file_preview',gid,null,doc);assert.equal(preview.revived,1);await backup(7,'file_restore',gid,null,doc,preview.state);
 // The group does not grant membership to a departed author on restoration.
 await role();assert.equal((await db.query('select active from mlp_private.family_members where group_id=$1 and user_id=$2',[gid,uid(8)])).rows[0].active,false);
 // Physical loss reconstructs content with a fresh ID and stable source key.
 await db.query('delete from mlp_private.family_events where id=$1',[e2.id]);preview=await backup(7,'file_preview',gid,null,doc);assert.equal(preview.added,1);await backup(7,'file_restore',gid,null,doc,preview.state);preview=await backup(7,'file_preview',gid,null,doc);assert.equal(preview.added,0);
 const mapped=(await cal(7,'list',gid,{from:'2027-01-01',to:'2027-01-31'})).events.find(e=>e.title==='keep newer');assert.notEqual(mapped.id,e2.id);await cal(7,'delete',gid,{},mapped.id,mapped.version);preview=await backup(7,'file_preview',gid,null,doc);assert.equal(preview.revived,1);await backup(7,'file_restore',gid,null,doc,preview.state);
 const cap=await cal(9,'create',other,{...entry,request_key:uid(301)}),capBackup=(await backup(9,'create',other)).backup_id;await cal(9,'delete',other,{},cap.id,1);await role();await db.query("insert into mlp_private.family_events(group_id,author_id,request_key,title,event_date) select $1,$2,gen_random_uuid(),'capacity',date '2027-01-02' from generate_series(1,200)",[other,uid(9)]);
 const capPreview=await backup(9,'preview',other,capBackup);assert.equal(capPreview.conflicts,1);await assert.rejects(()=>backup(9,'restore',other,capBackup,null,capPreview.state),e=>e.code==='PT422');await role();assert.ok((await db.query('select deleted_at from mlp_private.family_events where id=$1',[cap.id])).rows[0].deleted_at);
 await db.exec('reset role');const cronBefore=(await db.query("select * from cron.job where jobname in ('personal-backup','todo') order by jobname")).rows;
 await db.query('select mlp_private.daily_group_backups()');const dailyCount=(await db.query("select count(*) n from mlp_private.group_calendar_backups where kind='daily'")).rows[0].n;await db.query('select mlp_private.daily_group_backups()');assert.equal((await db.query("select count(*) n from mlp_private.group_calendar_backups where kind='daily'")).rows[0].n,dailyCount);
 assert.deepEqual((await db.query("select * from cron.job where jobname in ('personal-backup','todo') order by jobname")).rows,cronBefore);assert.equal((await db.query("select schedule from cron.job where jobname='mlp-group-calendar-backups'")).rows[0].schedule,'15,20,25 18 * * *');
 assert.equal((await backup(7,'list',gid)).automatic.last_result,'success');
 await db.exec(`reset role;alter function mlp_private.take_group_backup(uuid,text) rename to take_group_backup_real;
 create function mlp_private.take_group_backup(gid uuid,backup_kind text) returns uuid language plpgsql security invoker set search_path='' as $$ begin
 if gid='${other}'::uuid and backup_kind='daily' then raise exception using errcode='PT413',message='Synthetic oversized group';end if;
 return mlp_private.take_group_backup_real(gid,backup_kind);end$$;
 revoke all on function mlp_private.take_group_backup(uuid,text) from public,anon,authenticated;grant execute on function mlp_private.take_group_backup(uuid,text) to service_role;`);
 assert.equal((await db.query('select mlp_private.daily_group_backups() n')).rows[0].n,1,'one group failure must not block other backups');
 assert.equal((await backup(7,'list',gid)).automatic.last_result,'success');const failed=(await backup(9,'list',other)).automatic;assert.equal(failed.last_result,'failed');assert.equal(failed.reason,'size_limit');assert.ok(failed.last_success_at,'previous successful backup is retained');
 for(const r of ['anon','authenticated']){await role(r);await assert.rejects(()=>db.exec('select * from mlp_private.group_calendar_backups'),e=>e.code==='42501');await assert.rejects(()=>db.exec('select * from mlp_private.group_backup_status'),e=>e.code==='42501');await assert.rejects(()=>db.query("select public.mlp_group_backup($1,'list',$2)",[uid(7),gid]),e=>e.code==='42501');}
 assert.deepEqual(await snapshot(),before);console.log('PASS: owner-only group snapshots/download/preview/restore/file import, immutable digest, cross-group/member/revoked denial, latest tombstone recovery, active preservation, stale previews, repeat/physical loss, retention 7, daily idempotence/cron isolation, unchanged personal records');
}catch(e){console.error(e.message,e.code||'',e.internalQuery||'');process.exitCode=1;}finally{await db.close();}
