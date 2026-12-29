// Restore only to the marked, locally created Docker database. No source DB URL.
import {Client} from 'pg';
import {readFile,access,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import webpush from 'web-push';
import {PORTS,API,assertLocalLab,saveLab,dockerLab,localBackupSource} from './local-recovery-config.js';
import {command,restoreFiles,resticOptions,verifyFiles,inventory,catalog,normalizedCatalog,SCHEMAS,BackupError} from './offsite-backup.js';
import {restoreRecordedAcls} from './offsite-drill.js';
import {verifyRestoredAccess} from './offsite-access-check.js';
const qi=s=>'"'+s.replaceAll('"','""')+'"';
const literal=s=>"'"+s.replaceAll("'","''")+"'";
const digest=o=>createHash('sha256').update(JSON.stringify(normalizedCatalog(o))).digest('hex');
export function localDb(lab,user=lab.restoreAdmin||'supabase_admin'){return {host:'127.0.0.1',port:PORTS.db,database:'postgres',user,password:lab.env.POSTGRES_PASSWORD,ssl:false,connectionTimeoutMillis:15000};}
export async function markEmptyLab(lab){
 const db=new Client(localDb(lab));await db.connect();
 try{
  const exists=(await db.query("select to_regclass('dayweave_recovery_guard.instance') is not null present")).rows[0].present;
  if(exists){if((await db.query('select id from dayweave_recovery_guard.instance')).rows[0]?.id!==lab.id)throw new BackupError('local_marker_mismatch');return;}
  if(Number((await db.query('select count(*) n from auth.users')).rows[0].n)!==0||(await db.query("select to_regclass('mlp_private.allowed_users') is not null present")).rows[0].present)throw new BackupError('local_target_not_empty');
  await db.query('create schema dayweave_recovery_guard;revoke all on schema dayweave_recovery_guard from public;create table dayweave_recovery_guard.instance(id text primary key);');
  await db.query('insert into dayweave_recovery_guard.instance values($1)',[lab.id]);
 }finally{await db.end();}
}
export async function waitApi(lab){
 for(let i=0;i<60;i++){
  try{const r=await fetch(API+'/auth/v1/health',{headers:{apikey:lab.env.SUPABASE_PUBLISHABLE_KEY},signal:AbortSignal.timeout(1500)});if(r.ok)return;}catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 throw new BackupError('local_auth_not_ready');
}
export async function restoreLocal(lab,credentials,onStage=()=>{}){
 assertLocalLab(lab);
 const target=join(lab.dir,'download');
 if(lab.restored){
  if(lab.storageChecks===lab.importedObjects)throw new BackupError('local_data_already_restored');
  return restoreStorage(lab,await verifyFiles(target),target,onStage);
 }
 const bundled=resolve('private-backups/tools/restic_0.20.0_windows_amd64.exe');
 const {repository,snapshot}=localBackupSource(credentials);
 const restic=process.env.RESTIC_BIN||await access(bundled).then(()=>bundled,()=> 'restic');
 const options=resticOptions({...process.env,RESTIC_BIN:restic,RESTIC_REPOSITORY:repository,RESTIC_PASSWORD:credentials.resticPassword,AWS_ACCESS_KEY_ID:credentials.keyId,AWS_SECRET_ACCESS_KEY:credentials.applicationKey,AWS_DEFAULT_REGION:new URL(repository.slice(3)).hostname.split('.')[1],RESTIC_CACHE_DIR:join(lab.dir,'restic-cache')});
 options.readOnly=true;
 await onStage('백업 다운로드·무결성 확인');
 let manifest;
 try{await access(join(target,'manifest.json'));manifest=await verifyFiles(target);}catch(e){if(e.code!=='ENOENT')throw e;await rm(target,{recursive:true,force:true});manifest=await restoreFiles(snapshot,target,options);}
 if(!manifest.securityCatalog||!manifest.roles.some(r=>r.rolname==='postgres'&&typeof r.rolsuper==='boolean'))throw new BackupError('complete_snapshot_required');
 await onStage('로컬 서비스 일시 정지');
 await dockerLab(lab,['stop','api-gw','auth','rest','storage','functions']);
 await markEmptyLab(lab);
 let db=new Client(localDb(lab));await db.connect();
 const admin='dayweave_recovery_'+lab.id;
 try{
  const marker=(await db.query('select id from dayweave_recovery_guard.instance')).rows[0]?.id;
  if(marker!==lab.id)throw new BackupError('local_marker_mismatch');
  if(!(await db.query('select 1 from pg_roles where rolname=$1',[admin])).rowCount)await db.query(`create role ${qi(admin)} login superuser password ${literal(lab.env.POSTGRES_PASSWORD)}`);
  lab.restoreAdmin=admin;await saveLab(lab);
 }finally{await db.end();}
 const cfg=localDb(lab,admin);db=new Client(cfg);await db.connect();
 try{
  await onStage('로컬 DB 복원');
  for(const s of [...SCHEMAS].reverse())await db.query(`drop schema if exists ${qi(s)} cascade`);
  for(const r of manifest.roles){
   const exists=(await db.query('select 1 from pg_roles where rolname=$1',[r.rolname])).rowCount;
   await db.query(`${exists?'alter':'create'} role ${qi(r.rolname)} nologin ${r.rolsuper?'superuser':'nosuperuser'} ${r.rolcreatedb?'createdb':'nocreatedb'} ${r.rolcreaterole?'createrole':'nocreaterole'} ${r.rolreplication?'replication':'noreplication'} ${r.rolbypassrls?'bypassrls':'nobypassrls'} ${r.rolinherit?'inherit':'noinherit'}`);
  }
  for(const r of manifest.memberships)await db.query(`grant ${qi(r.role)} to ${qi(r.member)} with admin ${r.admin_option?'true':'false'}, inherit ${r.inherit_option?'true':'false'}, set ${r.set_option?'true':'false'}`);
  await db.query('alter database postgres owner to postgres');
  const container=lab.project+'-db',dump='/tmp/dayweave-recovery.dump';
  await command('docker',['cp',join(target,'database.dump'),container+':'+dump]);
  try{await command('docker',['exec','--user','postgres','--env','PGPASSWORD',container,'pg_restore','--host=127.0.0.1','--port=5432','--exit-on-error','--username='+admin,'--dbname=postgres',dump],{env:{...process.env,PGPASSWORD:cfg.password}});}
  finally{await command('docker',['exec',container,'rm','-f',dump]);}
  if(JSON.stringify(await inventory(db))!==JSON.stringify(manifest.tables))throw new BackupError('local_restore_data_mismatch');
  if(digest(await catalog(db,true))!==digest(manifest.securityCatalog))await restoreRecordedAcls(db,manifest.securityCatalog);
  if(digest(await catalog(db,true))!==digest(manifest.securityCatalog))throw new BackupError('local_restore_acl_mismatch');
  const result=await verifyRestoredAccess(db);
  lab.databaseChecks=result.checks;lab.importedObjects=manifest.objects.length;
  lab.originalUserIds=(await db.query('select id from auth.users')).rows.map(u=>u.id);
  await onStage('복사된 예약·운영 푸시 차단');
  if((await db.query("select to_regclass('cron.job') is not null present")).rows[0].present)await db.query('update cron.job set active=false');
  await db.query('update mlp_private.push_devices set enabled=false;update mlp_private.push_configuration set endpoint=null;delete from mlp_private.backup_configuration;');
  if((await db.query("select to_regclass('mlp_private.ops_configuration') is not null present")).rows[0].present)await db.query('update mlp_private.ops_configuration set enabled=false');
  lab.vapid=webpush.generateVAPIDKeys();
  await db.query('update mlp_private.push_configuration set public_key=$1,private_key=$2',[lab.vapid.publicKey,lab.vapid.privateKey]);
  // Passwords are new local-only values. Source passwords are not reused.
  for(const role of ['postgres','supabase_admin','supabase_auth_admin','supabase_storage_admin','supabase_functions_admin','authenticator'])await db.query(`alter role ${qi(role)} login password ${literal(lab.env.POSTGRES_PASSWORD)}`);
  lab.restoreAdmin=admin;lab.restored=true;lab.status='DB 복원 완료, Storage 재적재 대기';await saveLab(lab);
 }finally{await db.end();}
 return restoreStorage(lab,manifest,target,onStage);
}
async function restoreStorage(lab,manifest,target,onStage){
 await dockerLab(lab,['up','-d','db','auth','rest','storage','api-gw','functions']);await waitApi(lab);
 await onStage('Storage API 재적재');
 const storageDb=new Client(localDb(lab,lab.restoreAdmin));await storageDb.connect();
 try{
  // Only the marked local copy is rebuilt through Storage's API, which assigns
  // its own blob version/metadata. Original B2 and source Storage are untouched.
  if((await storageDb.query('select id from dayweave_recovery_guard.instance')).rows[0]?.id!==lab.id)throw new BackupError('local_marker_mismatch');
  lab.storageOwners??=(await storageDb.query('select bucket_id,name,owner,owner_id from storage.objects')).rows;
  await saveLab(lab);
  await storageDb.query("begin;set local storage.allow_delete_query='true';delete from storage.objects;commit;");
  let checked=0;
  for(const obj of manifest.objects){
   const path=encodeURIComponent(obj.bucket)+'/'+obj.name.split('/').map(encodeURIComponent).join('/');
   const bytes=await readFile(join(target,obj.path));
   const r=await fetch(API+'/storage/v1/object/'+path,{method:'POST',headers:{apikey:lab.env.SUPABASE_SECRET_KEY,'Content-Type':'application/json','x-upsert':'true'},body:bytes,signal:AbortSignal.timeout(30000)});
   if(!r.ok){const e=new BackupError('local_storage_upload_failed');e.diagnostic=await r.text();e.httpStatus=r.status;throw e;}
   const owner=lab.storageOwners.find(o=>o.bucket_id===obj.bucket&&o.name===obj.name);
   if(owner)await storageDb.query('update storage.objects set owner=$1,owner_id=$2 where bucket_id=$3 and name=$4',[owner.owner,owner.owner_id,obj.bucket,obj.name]);
   const out=await fetch(API+'/storage/v1/object/authenticated/'+path,{headers:{apikey:lab.env.SUPABASE_SECRET_KEY},signal:AbortSignal.timeout(30000)});
   if(!out.ok||createHash('sha256').update(Buffer.from(await out.arrayBuffer())).digest('hex')!==obj.sha256)throw new BackupError('local_storage_download_mismatch');checked++;
  }
  lab.storageChecks=checked;lab.status='실제 백업 DB·Storage API 복원 완료';await saveLab(lab);
 }finally{await storageDb.end();}
 return {databaseChecks:lab.databaseChecks,storageChecks:lab.storageChecks};
}
