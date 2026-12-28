// Destructive restore is deliberately limited to a NEW localhost-only cluster.
// There is no --database-url target and no production recovery shortcut.
import {randomBytes,createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Client} from 'pg';
import {BackupError,command,pgEnvironment,inventory,catalog,normalizedCatalog,verifyFiles,SCHEMAS} from './offsite-backup.js';

const qi=s=>'"'+s.replaceAll('"','""')+'"';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const same=(a,b)=>hash(normalizedCatalog(a))===hash(normalizedCatalog(b));
async function restoreRecordedAcls(db,expected,onReport){
 const actual=normalizedCatalog(await catalog(db,true)),changes=[];
 expected=normalizedCatalog(expected);
 for(const section of Object.keys(expected)){
  if(actual[section].length!==expected[section].length)throw new BackupError('restore_catalog_shape_mismatch');
  for(let i=0;i<expected[section].length;i++){
   const a=actual[section][i],e=expected[section][i];
   if(JSON.stringify(a)===JSON.stringify(e))continue;
   if(!['schemas','relations','functions'].includes(section)||JSON.stringify({...a,acl:null})!==JSON.stringify({...e,acl:null}))throw new BackupError('restore_non_acl_difference');
   const object=section==='schemas'?`SCHEMA ${qi(e.nspname)}`:section==='relations'?`${e.relkind==='S'?'SEQUENCE':'TABLE'} ${qi(e.nspname)}.${qi(e.relname)}`:`${e.definition.startsWith('CREATE OR REPLACE PROCEDURE')?'PROCEDURE':'FUNCTION'} ${qi(e.nspname)}.${qi(e.proname)}(${e.args})`;
   changes.push({a,e,object});
  }
 }
 await db.query('begin');
 try{
  for(const {a,e,object} of changes){
   const roles=new Set([...(a.acl||[]),...(e.acl||[])].map(x=>x[1]));
   for(const role of roles)await db.query(`revoke all privileges on ${object} from ${role==='PUBLIC'?'PUBLIC':qi(role)} cascade`);
   // Replay original grantor and grant options. Object owners grant first, so
   // dependent grant chains have their authority before they are replayed.
   const entries=[...(e.acl||[])].sort((x,y)=>Number(y[0]===e.owner)-Number(x[0]===e.owner)||Number(y[3])-Number(x[3]));
   for(const [grantor,grantee,privilege,option] of entries){
    if(!/^[A-Z ]+$/.test(privilege))throw new BackupError('invalid_recorded_privilege');
    await db.query(`set local role ${qi(grantor)}`);
    await db.query(`grant ${privilege} on ${object} to ${grantee==='PUBLIC'?'PUBLIC':qi(grantee)}${option?' with grant option':''}`);
    await db.query('reset role');
   }
  }
  if(!same(await catalog(db,true),expected)){
   const after=await catalog(db,true);
   onReport({restoreComparison:'acl_replay_difference',objects:changes.map(({e,a},i)=>({section:e.proname?'functions':e.relname?'relations':'schemas',expectedGrants:e.acl,actualGrants:(e.proname?after.functions: e.relname?after.relations:after.schemas).find(r=>r.nspname===e.nspname&&r.proname===e.proname&&r.relname===e.relname&&r.args===e.args)?.acl}))});
   throw new BackupError('restored_acl_replay_mismatch');
  }
  await db.query('commit');
 }catch(e){await db.query('rollback');throw e;}
 return changes.length;
}
async function freePort(){const server=createServer();await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});const port=server.address().port;await new Promise(ok=>server.close(ok));return port;}
export async function temporaryPostgres(directory,{adminName='postgres'}={}){
 // Non-recursive mkdir refuses any pre-existing database or directory.
 await mkdir(directory,{mode:0o700});
 const data=join(directory,'data'),password=randomBytes(32).toString('base64url'),pw=join(directory,'password');
 await writeFile(pw,password,{mode:0o600,flag:'wx'});
 const initdb=process.env.INITDB_BIN||'initdb',pgCtl=process.env.PG_CTL_BIN||'pg_ctl';
 await command(initdb,['-D',data,'-U',adminName,'--pwfile='+pw,'--auth=scram-sha-256','--encoding=UTF8','--locale=C'],{timeout:60000});
 const port=await freePort();
 const running=join(directory,'RUNNING');await writeFile(running,'Do not remove this directory before stopping its PostgreSQL process.');
 // PostgreSQL descendants can inherit pg_ctl's pipe handles on Windows. Ignore
 // both streams for this daemon launcher so process completion remains bounded.
 // Distribution builds may default Unix sockets to /var/run/postgresql, which
 // the unprivileged runner cannot write. All drill clients use loopback TCP.
 await command(pgCtl,['-D',data,'-l',join(directory,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port} -c unix_socket_directories= -c max_connections=12 -c shared_buffers=32MB`,'-w','-t','60','start'],{timeout:70000,capture:false});
 return {config:{host:'127.0.0.1',port,user:adminName,password,database:'postgres',ssl:false,connectionTimeoutMillis:30000},
  async stop(){await command(pgCtl,['-D',data,'-w','-t','60','-m','immediate','stop'],{timeout:70000});const {unlink}=await import('node:fs/promises');await unlink(running);}};
}
export async function restoreDrill(directory,clusterDirectory,{validate,inspect,expectedCatalog,onReport=()=>{}}={}){
 const manifest=await verifyFiles(directory);
 if(expectedCatalog&&hash(expectedCatalog)!==manifest.catalog)throw new BackupError('untrusted_catalog_reference');
 if(!manifest.roles.some(r=>r.rolname==='postgres'&&typeof r.rolsuper==='boolean'))throw new BackupError('snapshot_requires_complete_role_metadata');
 const cluster=await temporaryPostgres(clusterDirectory,{adminName:'drill_admin_'+randomBytes(6).toString('hex')});
 const db=new Client(cluster.config);
 try{
  await db.connect();
  // Preserve source authority, including a non-superuser source postgres role.
  // A separate random sandbox administrator performs recovery. All imported
  // roles remain NOLOGIN and have no source passwords; no cron/net worker runs.
  for(const r of manifest.roles)await db.query(`create role ${qi(r.rolname)} nologin ${r.rolsuper?'superuser':'nosuperuser'} ${r.rolcreatedb?'createdb':'nocreatedb'} ${r.rolcreaterole?'createrole':'nocreaterole'} ${r.rolreplication?'replication':'noreplication'} ${r.rolbypassrls?'bypassrls':'nobypassrls'} ${r.rolinherit?'inherit':'noinherit'}`);
  for(const r of manifest.memberships)await db.query(`grant ${qi(r.role)} to ${qi(r.member)} with admin ${r.admin_option?'true':'false'}, inherit ${r.inherit_option?'true':'false'}, set ${r.set_option?'true':'false'}`);
  await db.query('alter database postgres owner to postgres');
  // Keep initdb's public schema and default ACLs: pg_dump can omit grants that
  // match those defaults. Drop/recreate would silently lose PUBLIC USAGE.
  await db.query(`alter schema public owner to ${qi(manifest.publicSchemaOwner)}`);
  await db.end();
  // A missing managed extension/dependency is a FAILED drill, not a partial pass.
  // No pg_cron worker or outbound pg_net service is installed in this cluster.
  const restore=process.env.PG_RESTORE_BIN||'pg_restore',dump=join(directory,'database.dump');
  const toc=await command(restore,['--list',dump]);
  const lines=toc.split(/\r?\n/),schemaEntry=/^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\s/;
  if(lines.filter(l=>schemaEntry.test(l)).length!==1)throw new BackupError('unexpected_public_schema_archive');
  const list=join(clusterDirectory,'restore.list');
  await writeFile(list,lines.filter(l=>!schemaEntry.test(l)).join('\n'),{mode:0o600});
  await command(restore,['--exit-on-error','--use-list='+list,'--dbname=postgres',dump],{env:pgEnvironment(cluster.config)});
  const restored=new Client(cluster.config);await restored.connect();
  try{
   const actual=await inventory(restored,SCHEMAS);
   if(JSON.stringify(actual)!==JSON.stringify(manifest.tables))throw new BackupError('restored_database_mismatch');
   if(inspect)await inspect(restored);
   if(await catalog(restored)!==manifest.catalog&&!(expectedCatalog&&same(await catalog(restored,true),expectedCatalog))){
    if(expectedCatalog){
     const actualCatalog=await catalog(restored,true),differences=[];
     for(const section of Object.keys(expectedCatalog)){
      const expected=expectedCatalog[section],actual=actualCatalog[section];
      for(let i=0;i<Math.max(expected.length,actual.length);i++){
       if(JSON.stringify(expected[i])!==JSON.stringify(actual[i]))differences.push({section,row:i,fields:!expected[i]||!actual[i]?['row_presence']:Object.keys(expected[i]).filter(k=>JSON.stringify(expected[i][k])!==JSON.stringify(actual[i][k]))});
      }
     }
     onReport({restoreComparison:'mismatch',differences});
     const count=await restoreRecordedAcls(restored,expectedCatalog,onReport);
     onReport({restoreComparison:'recorded_acls_replayed',objects:count});
    }
    if(await catalog(restored)!==manifest.catalog&&!(expectedCatalog&&same(await catalog(restored,true),expectedCatalog)))throw new BackupError('restored_permissions_mismatch');
   }
   if(validate)await validate(restored,manifest);
   const {verifyRestoredAccess}=await import('./offsite-access-check.js');
   const access=await verifyRestoredAccess(restored);
   if(JSON.stringify(await inventory(restored,SCHEMAS))!==JSON.stringify(manifest.tables)||(await catalog(restored)!==manifest.catalog&&!(expectedCatalog&&same(await catalog(restored,true),expectedCatalog))))throw new BackupError('restore_check_changed_data');
   onReport({restoreAccess:'verified',...access});
  }finally{await restored.end();}
  return {tables:manifest.tables.length,objects:manifest.objects.length};
 }finally{await db.end().catch(()=>{});await cluster.stop();}
}
