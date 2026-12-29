// Server/runner only. Never import this module from the PWA or an Edge endpoint.
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,mkdtemp,readFile,writeFile,stat,realpath,rm,readdir} from 'node:fs/promises';
import {resolve,relative,isAbsolute,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {Client,types} from 'pg';

const ROOT=resolve(fileURLToPath(new URL('../',import.meta.url)));
export const FORMAT='dayweave/offsite-v1';
export const SCHEMAS=['public','mlp_private','auth','storage','supabase_migrations'];
const qi=s=>'"'+s.replaceAll('"','""')+'"';
export class BackupError extends Error {constructor(code){super(code);this.code=code;}}
export function toolFailureCode(diagnostic=''){
 // Classify known failures without returning stderr, endpoints or credentials.
 const patterns=[
  ['repository_already_exists',/repository already exists|config file already exists/i],
  ['s3_signature_mismatch',/SignatureDoesNotMatch|signature.*does not match/i],
  ['s3_access_key_invalid',/InvalidAccessKeyId|invalid.*access.?key/i],
  ['s3_access_denied',/AccessDenied|access denied|unauthorized|403 Forbidden/i],
  ['s3_bucket_not_found',/NoSuchBucket|bucket.*does not exist|bucket.*not found/i],
  ['s3_endpoint_invalid',/Endpoint.*(?:invalid|fully qualified|path)|invalid.*endpoint|unsupported.*protocol|invalid.*URL|unable to parse|invalid.*hostname|invalid.*port/i],
  ['s3_region_invalid',/invalid.*region|AuthorizationHeaderMalformed/i],
  ['repository_password_incorrect',/wrong password|incorrect password|no key found/i],
  ['network_dns_failed',/no such host|ENOTFOUND|name.*not known/i],
  ['network_tls_failed',/x509:|certificate.*(?:invalid|unknown|expired)|tls.*handshake/i],
  ['network_connection_failed',/connection refused|timeout|network is unreachable/i]
 ];
 return patterns.find(([,p])=>p.test(diagnostic))?.[0]||'tool_failed';
}
const fail=code=>{throw new BackupError(code);};
const within=(root,path)=>{const r=relative(root,path);return r===''||(!r.startsWith('..')&&!isAbsolute(r));};

// Never print subprocess stderr: pg_dump/restic errors can contain credentials,
// table values, repository URLs or private Storage paths.
export async function command(bin,args,{env=process.env,cwd,timeout=30*60*1000,capture=true}={}){
 return new Promise((ok,no)=>{
  const p=spawn(bin,args,{env,cwd,windowsHide:true,stdio:capture?['ignore','pipe','pipe']:'ignore'});
  let output='',overflow=false,diagnostic='';
  p.stdout?.on('data',b=>{if(output.length+b.length>8*1024*1024){overflow=true;p.kill();}else output+=b.toString();});
  p.stderr?.on('data',b=>{if(diagnostic.length<32768)diagnostic+=b.toString();});
  const timer=setTimeout(()=>p.kill(),timeout);timer.unref();
  p.once('error',()=>{clearTimeout(timer);no(new BackupError('tool_unavailable'));});
  p.once('close',code=>{clearTimeout(timer);if(code===0&&!overflow)ok(output);else{const e=new BackupError(toolFailureCode(diagnostic));e.tool=bin.split(/[\\/]/).pop();e.diagnostic=diagnostic;no(e);}});
 });
}
export function connection(url,{fixture=false,projectRef}={}){
 let u;try{u=new URL(url);}catch{fail('invalid_database_connection');}
 if(!['postgres:','postgresql:'].includes(u.protocol)||!u.password||!u.username)fail('invalid_database_connection');
 const local=['127.0.0.1','localhost'].includes(u.hostname);
 if(fixture&&!local)fail('fixture_must_be_loopback');
 if(!fixture){
  if(!/^[a-z0-9]{20}$/.test(projectRef||''))fail('invalid_project_ref');
  const direct=u.hostname===`db.${projectRef}.supabase.co`&&decodeURIComponent(u.username)==='postgres';
  const pool=/^[a-z0-9.-]+\.pooler\.supabase\.com$/.test(u.hostname)&&decodeURIComponent(u.username)===`postgres.${projectRef}`;
  if(!(direct||pool)||(u.port&&u.port!=='5432')||u.pathname!=='/postgres')fail('use_intended_project_session_connection');
 }
 const sslmode=u.searchParams.get('sslmode');
 if(!fixture&&sslmode&&sslmode!=='verify-full')fail('tls_verification_required');
 return {host:u.hostname,port:Number(u.port||5432),user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),database:decodeURIComponent(u.pathname.slice(1))||'postgres',ssl:fixture?false:{rejectUnauthorized:true},connectionTimeoutMillis:30000,application_name:'dayweave-offsite-readonly'};
}
export function pgEnvironment(c){
 // Keep source credentials out of argv and strip inherited connection overrides.
 const e=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PG')));
 return {...e,PGHOST:c.host,PGPORT:String(c.port),PGUSER:c.user,PGPASSWORD:c.password,PGDATABASE:c.database,PGSSLMODE:c.ssl?'verify-full':'disable',...(c.caFile?{PGSSLROOTCERT:c.caFile}:{})};
}
export async function privateWorkspace(base,{fixture=false}={}){
 if(!base||!isAbsolute(base))fail('absolute_private_work_directory_required');
 await mkdir(base,{recursive:true,mode:0o700});
 const parent=await realpath(base);
 if(!fixture&&within(await realpath(ROOT),parent))fail('plaintext_work_directory_must_be_outside_repository');
 const path=await mkdtemp(join(parent,'dayweave-offsite-'));
 return {path,async cleanup(){
  const actual=await realpath(path).catch(()=>null);
  async function running(dir){for(const e of await readdir(dir,{withFileTypes:true})){if(e.name==='RUNNING')return true;if(e.isDirectory()&&await running(join(dir,e.name)))return true;}return false;}
  if(actual&&await running(actual))fail('temporary_database_still_running_keep_private_directory');
  if(actual&&within(parent,actual)&&dirname(actual)===parent&&actual!==parent&&actual.includes('dayweave-offsite-'))await rm(actual,{recursive:true,force:true});
 }};
}
export async function sha256(path){const h=createHash('sha256');for await(const b of createReadStream(path))h.update(b);return h.digest('hex');}
export async function inventory(db,schemas=SCHEMAS){
 await db.query("set timezone='UTC';set datestyle='ISO, MDY';set extra_float_digits=3;set bytea_output='hex'");
 const tables=(await db.query(`select n.nspname as schema,c.relname as name,c.relrowsecurity as rls,c.relforcerowsecurity as force_rls
 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and c.relkind='r' order by 1,2`,[schemas])).rows;
 for(const t of tables){
  // Consistency fingerprint, not an encryption primitive. Fixed-length row digests
  // bound the aggregation; duplicate rows remain part of the multiset.
  Object.assign(t,(await db.query(`select count(*)::text as rows,md5(coalesce(string_agg(d,'' order by d),'')) as fingerprint from (select md5(to_jsonb(t)::text) d from ${qi(t.schema)}.${qi(t.name)} t) r`)).rows[0]);
 }
 return tables;
}
export async function catalog(db,details=false){
 const result={};
 // NULL ACL means the PostgreSQL default, not "no permissions". pg_dump may
 // omit an explicit owner-only ACL equal to that default. Compare effective,
 // sorted grants rather than physical array order or NULL representation.
 const acl=(value,type,owner)=>`(select jsonb_agg(a order by a::text) from (select jsonb_build_array(pg_get_userbyid(grantor),case when grantee=0 then 'PUBLIC' else pg_get_userbyid(grantee) end,privilege_type,is_grantable) a from aclexplode(coalesce(${value},acldefault(${type},${owner})))) grants)`;
 result.schemas=(await db.query(`select nspname,pg_get_userbyid(nspowner) owner,${acl('nspacl',"'n'",'nspowner')} acl from pg_namespace where nspname=any($1) order by 1`,[SCHEMAS])).rows;
 result.relations=(await db.query(`select n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) as owner,${acl('c.relacl',"case when c.relkind='S' then 's'::\"char\" else 'r'::\"char\" end",'c.relowner')} acl
 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and c.relkind in ('r','p','v','m','S') order by 1,2`,[SCHEMAS])).rows;
 result.functions=(await db.query(`select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args,pg_get_userbyid(p.proowner) owner,p.prosecdef,p.proconfig,${acl('p.proacl',"'f'",'p.proowner')} acl,pg_get_functiondef(p.oid) definition
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=any($1) and p.prokind in ('f','p') order by 1,2,3`,[SCHEMAS])).rows;
 result.policies=(await db.query(`select n.nspname,c.relname,p.polname,p.polpermissive,p.polcmd,
 (select array_agg(case when r=0 then 'PUBLIC' else pg_get_userbyid(r) end order by case when r=0 then 'PUBLIC' else pg_get_userbyid(r) end) from unnest(p.polroles) r) roles,
 pg_get_expr(p.polqual,p.polrelid,true) qual,pg_get_expr(p.polwithcheck,p.polrelid,true) with_check
 from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) order by 1,2,3`,[SCHEMAS])).rows;
 // PostgreSQL's pretty deparser removes redundant AND parentheses which can
 // change physical expression-tree nesting after a dump/reparse round trip.
 result.constraints=(await db.query(`select n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid,true) definition from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) order by 1,2,3`,[SCHEMAS])).rows;
 result.triggers=(await db.query(`select n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and not t.tgisinternal order by 1,2,3`,[SCHEMAS])).rows;
 result.columns=(await db.query(`select n.nspname,c.relname,a.attname,a.attacl::text from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and a.attacl is not null and not a.attisdropped order by 1,2,3`,[SCHEMAS])).rows;
 result.defaults=(await db.query(`select pg_get_userbyid(d.defaclrole) owner,n.nspname,d.defaclobjtype,d.defaclacl::text from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace where n.nspname=any($1) order by 1,2,3`,[SCHEMAS])).rows;
 return details?result:createHash('sha256').update(JSON.stringify(result)).digest('hex');
}
export function normalizedCatalog(value){
 const copy=structuredClone(value);
 // SQL text sorting follows each server's collation (e.g. PUBLIC can sort
 // before or after lowercase role names). ACLs are sets; use one binary order
 // in JavaScript without removing grantors, grantees or grant options.
 for(const section of ['schemas','relations','functions'])for(const row of copy[section]||[])if(Array.isArray(row.acl))row.acl.sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0);
 for(const row of copy.policies||[])if(Array.isArray(row.roles))row.roles.sort();
 // pg_dump may reorder pg_default_acl's physical array without changing any
 // grantor, grantee, grant option or privilege. Parse with PostgreSQL's existing
 // text-array parser and sort whole ACL entries, preserving their contents.
 for(const d of copy.defaults||[])if(typeof d.defaclacl==='string')d.defaclacl=types.getTypeParser(1009,'text')(d.defaclacl).sort();
 return copy;
}
export function storageURL(base,bucket,name){
 if(!/^[a-zA-Z0-9_-]+$/.test(bucket)||typeof name!=='string'||name.split('/').some(p=>!p||p==='.'||p==='..'||p.includes('\\')))fail('unsafe_storage_path');
 return `${base}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${name.split('/').map(encodeURIComponent).join('/')}`;
}
export function storageHeaders(key){
 if(typeof key!=='string'||key!==key.trim()||!/^sb_secret_[A-Za-z0-9_-]+$/.test(key))fail('supabase_secret_key_required');
 // Secret API keys are not JWTs. The gateway authenticates the server key
 // through apikey; do not send it as a user Authorization bearer token.
 return {apikey:key};
}
export async function downloadObject({base,key,object,destination,maxBytes=512*1024*1024,fetcher=fetch}){
 const headers=storageHeaders(key);
 const expected=Number(object.metadata?.size);
 if(!Number.isSafeInteger(expected)||expected<0||expected>maxBytes)fail('invalid_or_excessive_storage_size');
 const response=await fetcher(storageURL(base,object.bucket_id,object.name),{headers:{...headers,...(object.metadata?.eTag?{'If-Match':object.metadata.eTag}:{})},redirect:'error',signal:AbortSignal.timeout(120000)});
 if(!response.ok||!response.body)fail('storage_download_failed');
 let size=0;const hash=createHash('sha256');
 const limit=new Transform({transform(chunk,encoding,cb){size+=chunk.length;if(size>expected)return cb(new BackupError('storage_size_mismatch'));hash.update(chunk);cb(null,chunk);}});
 await pipeline(response.body,limit,createWriteStream(destination,{flags:'wx',mode:0o600}));
 if(size!==expected)fail('storage_size_mismatch');
 return {size,sha256:hash.digest('hex')};
}
export async function exportSnapshot({config,base,key,directory,pgDump='pg_dump',fetcher=fetch,onStage=()=>{}}){
 onStage('database_connect');
 const db=new Client(config);await db.connect();
 try{
  onStage('database_readonly_inventory');
  await db.query('begin isolation level repeatable read read only');
  const snapshot=(await db.query('select pg_export_snapshot() s')).rows[0].s;
  const manifest={format:FORMAT,id:randomUUID(),createdAt:new Date().toISOString(),source:base,schemas:SCHEMAS,
   serverVersion:(await db.query('show server_version')).rows[0].server_version,
   publicSchemaOwner:(await db.query("select pg_get_userbyid(nspowner) owner from pg_namespace where nspname='public'")).rows[0].owner,
   tables:await inventory(db),catalog:await catalog(db),securityCatalog:await catalog(db,true),
   roles:(await db.query("select rolname,rolbypassrls,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication from pg_roles where rolname !~ '^pg_' order by rolname")).rows,
   memberships:(await db.query("select pg_get_userbyid(roleid) role,pg_get_userbyid(member) member,admin_option,inherit_option,set_option from pg_auth_members where pg_get_userbyid(member) !~ '^pg_' order by 1,2")).rows,
   extensions:(await db.query('select e.extname,e.extversion,n.nspname as schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace order by extname')).rows,
   schedules:(await db.query("select to_regclass('cron.job') is not null present")).rows[0].present?(await db.query('select jobname,schedule,command,active from cron.job order by jobname')).rows:[],
   files:[],objects:[]};
  if(!manifest.tables.some(t=>t.schema==='auth'&&t.name==='users')||!manifest.tables.some(t=>t.schema==='mlp_private'&&t.name==='group_calendar_backups'))fail('required_application_tables_missing');
  await mkdir(join(directory,'storage'),{recursive:true,mode:0o700});
  const dump=join(directory,'database.dump');
  // Retain ACLs and original function owners. A recovery target must supply the
  // matching managed roles; do not grant generic clients elevated privileges.
  onStage('database_dump');
  await command(pgDump,['--format=custom','--file='+dump,'--snapshot='+snapshot,'--strict-names',...SCHEMAS.flatMap(s=>['--schema='+s]),'--lock-wait-timeout=30000'],{env:pgEnvironment(config)});
  manifest.files.push({path:'database.dump',size:(await stat(dump)).size,sha256:await sha256(dump)});
  onStage('storage_files');
  const objects=(await db.query('select bucket_id,name,metadata from storage.objects order by bucket_id,name')).rows;
  const total=objects.reduce((n,o)=>n+Number(o.metadata?.size),0);
  if(!Number.isSafeInteger(total)||total>2*1024*1024*1024)fail('storage_total_limit_exceeded');
  for(const [i,object] of objects.entries()){
   const path=`storage/${String(i).padStart(8,'0')}.bin`;
   const result=await downloadObject({base,key,object,destination:join(directory,path),fetcher});
   manifest.files.push({path,...result});manifest.objects.push({bucket:object.bucket_id,name:object.name,path,...result});
  }
  // Storage is a separate service: it has no cross-service MVCC transaction.
  // Re-read its metadata outside the exported snapshot; race => fail, no upload.
  onStage('storage_consistency');
  const fresh=new Client(config);await fresh.connect();
  try{const current=(await fresh.query('select bucket_id,name,metadata from storage.objects order by bucket_id,name')).rows;if(JSON.stringify(current)!==JSON.stringify(objects))fail('storage_changed_during_backup');}
  finally{await fresh.end();}
  await db.query('commit');
  await writeFile(join(directory,'manifest.json'),JSON.stringify(manifest),{flag:'wx',mode:0o600});
  return manifest;
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
export async function verifyFiles(directory){
 const manifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
 if(manifest.format!==FORMAT||!Array.isArray(manifest.files)||!manifest.files.length)fail('invalid_manifest');
 const seen=new Set();
 for(const f of manifest.files){
  if(typeof f.path!=='string'||!(/^(?:database\.dump|storage\/[0-9]{8}\.bin)$/).test(f.path)||seen.has(f.path))fail('invalid_manifest_path');
  seen.add(f.path);
  const path=join(directory,f.path),actual=await realpath(path);
  if(!within(await realpath(directory),actual)||(await stat(path)).size!==f.size||await sha256(path)!==f.sha256)fail('backup_integrity_failed');
 }
 if(!seen.has('database.dump')||manifest.objects.some(o=>!seen.has(o.path)))fail('incomplete_manifest');
 return manifest;
}
export function resticOptions(env=process.env,{fixture=false}={}){
 const repo=env.RESTIC_REPOSITORY,password=env.RESTIC_PASSWORD;
 if(!repo||!password||password.length<20)fail('encrypted_repository_configuration_required');
 if(/\.backblazeb2\.com(?:\/|$)/.test(repo)&&!/^\S+$/.test(env.AWS_DEFAULT_REGION||''))fail('b2_bucket_region_required');
 if(!fixture&&!(/^s3:https:\/\//.test(repo)||/^sftp:/.test(repo)||(isAbsolute(repo)&&!within(ROOT,resolve(repo)))))fail('private_repository_required');
 return {bin:env.RESTIC_BIN||'restic',env:{...env,RESTIC_REPOSITORY:repo,RESTIC_PASSWORD:password}};
}
export async function uploadAndVerify(directory,options){
 const {bin,env}=options;
 const runCommand=options.run||command;
 // No auto-init, forget, prune, delete, public URLs or plaintext CI artifacts.
 await runCommand(bin,['cat','config'],{env});
 const run=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8')).id;
 const raw=await runCommand(bin,['backup',directory,'--json','--host','dayweave-backup','--tag','dayweave-offsite','--tag','run:'+run],{env});
 const summary=raw.trim().split(/\r?\n/).map(s=>JSON.parse(s)).find(s=>s.message_type==='summary');
 if(!summary?.snapshot_id)fail('repository_snapshot_not_confirmed');
 // Daily structural/index check only. Reading every historical pack on every
 // run multiplies egress; latest-snapshot content verification is separate.
 await runCommand(bin,['check'],{env});
 return summary.snapshot_id;
}
export function fullVerificationDue(mode='auto',now=new Date()){
 if(!['auto','true','false'].includes(mode))fail('invalid_full_verification_mode');
 if(!Number.isFinite(now.getTime()))fail('invalid_verification_date');
 return mode==='true'||(mode==='auto'&&new Date(now.getTime()+9*60*60*1000).getUTCDate()===1);
}
export async function verifyUploadedSnapshot(snapshot,directory,options,expectedId,full){
 if(!full)return 'metadata_checked';
 const recovered=await restoreFiles(snapshot,directory,options);
 if(recovered.id!==expectedId)fail('restored_snapshot_mismatch');
 return 'latest_snapshot_download_verified';
}
export async function restoreFiles(snapshot,target,options){
 if(!/^[a-f0-9]{8,64}$/.test(snapshot))fail('explicit_snapshot_id_required');
 const {bin,env}=options;
 const flags=options.readOnly?['--no-lock']:[];
 const snapshots=JSON.parse(await command(bin,[...flags,'snapshots',snapshot,'--json'],{env}));
 if(snapshots.length!==1||!snapshots[0].tags?.includes('dayweave-offsite')||snapshots[0].paths?.length!==1)fail('unexpected_repository_snapshot');
 await mkdir(target,{recursive:false,mode:0o700});
 // Restic stores Windows drive roots as /C/... inside the snapshot tree.
 const treePath=snapshots[0].paths[0].replaceAll('\\','/').replace(/^([A-Za-z]):/,'/$1');
 await command(bin,[...flags,'restore',`${snapshot}:${treePath}`,'--target',target,'--verify'],{env});
 return verifyFiles(target);
}

let operationStage='configuration';
const stage=name=>{operationStage=name;console.log('STEP: '+name);};
async function main(){
 const action=process.argv[2];
 if(!['init','backup','verify','drill'].includes(action))fail('usage_offsite_init_backup_verify_drill');
 const options=resticOptions();
 if(action==='init'){stage('repository_init');await command(options.bin,['init'],{env:options.env});console.log('PASS: encrypted repository initialized');return;}
 const work=await privateWorkspace(process.env.OFFSITE_WORK_DIR);
 try{
  if(action==='backup'){
   const projectRef=process.env.OFFSITE_PROJECT_REF;
   const base=`https://${projectRef}.supabase.co`;
   const config=connection(process.env.OFFSITE_DATABASE_URL,{projectRef});
   if(process.env.OFFSITE_CA_FILE){config.caFile=process.env.OFFSITE_CA_FILE;config.ssl.ca=await readFile(config.caFile,'utf8');}
   storageHeaders(process.env.OFFSITE_STORAGE_KEY);
   const directory=join(work.path,'snapshot');await mkdir(directory,{mode:0o700});
   const manifest=await exportSnapshot({config,base,key:process.env.OFFSITE_STORAGE_KEY,directory,pgDump:process.env.PG_DUMP_BIN||'pg_dump',onStage:stage});
   stage('local_integrity');
   await verifyFiles(directory);
   stage('encrypted_upload');
   const snapshot=await uploadAndVerify(directory,options);
   stage('download_verification');
   const verification=await verifyUploadedSnapshot(snapshot,join(work.path,'verified'),options,manifest.id,fullVerificationDue(process.env.OFFSITE_FULL_VERIFY||'auto'));
   console.log(JSON.stringify({status:'external_copy_saved',verification,snapshot,tables:manifest.tables.length,objects:manifest.objects.length,databaseRestore:'not_run'}));
  }else{
   stage('snapshot_download');
   const directory=join(work.path,'restored');
   const manifest=await restoreFiles(process.env.OFFSITE_SNAPSHOT_ID,directory,options);
   if(action==='drill'){
    let expectedCatalog=manifest.securityCatalog;
    if(!expectedCatalog&&process.env.OFFSITE_DATABASE_URL){
     stage('readonly_catalog_reference');
     const config=connection(process.env.OFFSITE_DATABASE_URL,{projectRef:process.env.OFFSITE_PROJECT_REF});
     if(process.env.OFFSITE_CA_FILE){config.caFile=process.env.OFFSITE_CA_FILE;config.ssl.ca=await readFile(config.caFile,'utf8');}
     const reference=new Client(config);await reference.connect();
     try{await reference.query('begin read only');if(await catalog(reference)===manifest.catalog)expectedCatalog=await catalog(reference,true);await reference.query('rollback');}finally{await reference.end();}
    }
    stage('isolated_database_restore');
    const {restoreDrill}=await import('./offsite-drill.js');
    await restoreDrill(directory,join(work.path,'cluster'),{expectedCatalog,onReport:r=>console.log(JSON.stringify(r))});
   }
   console.log(JSON.stringify({status:action==='drill'?'isolated_database_restore_verified':'files_verified',tables:manifest.tables.length,objects:manifest.objects.length}));
  }
 }finally{await work.cleanup();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{const code=typeof e.code==='string'&&/^[A-Z0-9_]{3,64}$/.test(e.code)?e.code:'offsite_operation_failed';console.error('FAIL: '+(e instanceof BackupError?e.code:code)+'; stage='+operationStage+'; no private values logged');process.exitCode=1;});
