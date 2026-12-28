// Destructive restore is deliberately limited to a NEW localhost-only cluster.
// There is no --database-url target and no production recovery shortcut.
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Client} from 'pg';
import {BackupError,command,pgEnvironment,inventory,catalog,verifyFiles,SCHEMAS} from './offsite-backup.js';

const qi=s=>'"'+s.replaceAll('"','""')+'"';
async function freePort(){const server=createServer();await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});const port=server.address().port;await new Promise(ok=>server.close(ok));return port;}
export async function temporaryPostgres(directory){
 // Non-recursive mkdir refuses any pre-existing database or directory.
 await mkdir(directory,{mode:0o700});
 const data=join(directory,'data'),password=randomBytes(32).toString('base64url'),pw=join(directory,'password');
 await writeFile(pw,password,{mode:0o600,flag:'wx'});
 const initdb=process.env.INITDB_BIN||'initdb',pgCtl=process.env.PG_CTL_BIN||'pg_ctl';
 await command(initdb,['-D',data,'-U','postgres','--pwfile='+pw,'--auth=scram-sha-256','--encoding=UTF8','--locale=C'],{timeout:60000});
 const port=await freePort();
 const running=join(directory,'RUNNING');await writeFile(running,'Do not remove this directory before stopping its PostgreSQL process.');
 // PostgreSQL descendants can inherit pg_ctl's pipe handles on Windows. Ignore
 // both streams for this daemon launcher so process completion remains bounded.
 // Distribution builds may default Unix sockets to /var/run/postgresql, which
 // the unprivileged runner cannot write. All drill clients use loopback TCP.
 await command(pgCtl,['-D',data,'-l',join(directory,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port} -c unix_socket_directories= -c max_connections=12 -c shared_buffers=32MB`,'-w','-t','60','start'],{timeout:70000,capture:false});
 return {config:{host:'127.0.0.1',port,user:'postgres',password,database:'postgres',ssl:false,connectionTimeoutMillis:30000},
  async stop(){await command(pgCtl,['-D',data,'-w','-t','60','-m','immediate','stop'],{timeout:70000});const {unlink}=await import('node:fs/promises');await unlink(running);}};
}
export async function restoreDrill(directory,clusterDirectory,{validate,inspect,expectedCatalog,onReport=()=>{}}={}){
 const manifest=await verifyFiles(directory);
 const cluster=await temporaryPostgres(clusterDirectory);
 const db=new Client(cluster.config);
 try{
  await db.connect();
  // Roles are non-login and non-superuser in this sandbox; original BYPASSRLS is
  // needed to test service-role RPCs. Never import password hashes or login keys.
  for(const r of manifest.roles)await db.query(`create role ${qi(r.rolname)} nologin nosuperuser ${r.rolbypassrls?'bypassrls':'nobypassrls'} ${r.rolinherit?'inherit':'noinherit'}`);
  for(const r of manifest.memberships)await db.query(`grant ${qi(r.role)} to ${qi(r.member)}${r.admin_option?' with admin option':''}`);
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
   if(await catalog(restored)!==manifest.catalog){
    if(expectedCatalog){
     const actualCatalog=await catalog(restored,true),differences=[];
     for(const section of Object.keys(expectedCatalog)){
      const expected=expectedCatalog[section],actual=actualCatalog[section];
      for(let i=0;i<Math.max(expected.length,actual.length);i++){
       if(JSON.stringify(expected[i])!==JSON.stringify(actual[i]))differences.push({section,row:i,fields:!expected[i]||!actual[i]?['row_presence']:Object.keys(expected[i]).filter(k=>JSON.stringify(expected[i][k])!==JSON.stringify(actual[i][k]))});
      }
     }
     onReport({restoreComparison:'mismatch',differences});
    }
    throw new BackupError('restored_permissions_mismatch');
   }
   if(validate)await validate(restored,manifest);
  }finally{await restored.end();}
  return {tables:manifest.tables.length,objects:manifest.objects.length};
 }finally{await db.end().catch(()=>{});await cluster.stop();}
}
