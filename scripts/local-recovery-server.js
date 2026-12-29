// Interactive, loopback-only setup. Never prints request bodies or credentials.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {prepareLab,protectLocalDirectory,saveLab,writeLabCompose,dockerLab,localBackupSource,PORTS,ORIGIN,API,CALLBACK} from './local-recovery-config.js';
import {localAsset} from './local-recovery-assets.js';
import {localPushTest,localPushReceipt} from './local-recovery-push.js';
import {restoreLocal,waitApi} from './local-recovery-restore.js';
import {BackupError} from './offsite-backup.js';

const lab=await prepareLab(),csrf=randomBytes(32).toString('hex');await protectLocalDirectory(lab.dir);let busy=false;
await writeLabCompose(lab);
await dockerLab(lab,['up','-d','db','auth','rest','storage','api-gw','functions']);await waitApi(lab);
const root=resolve('site');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
async function body(req){let data='';for await(const part of req){data+=part;if(data.length>16384)throw new BackupError('request_too_large');}return JSON.parse(data);}
const safeStatus=()=>({status:lab.status,busy,restored:lab.restored,storageChecks:lab.storageChecks||0,databaseChecks:lab.databaseChecks||0,googleConfigured:lab.env.GOOGLE_ENABLED==='true',googleVerified:lab.googleVerified===true,userStorageChecks:lab.userStorageChecks||0,pushSent:lab.pushSent?.filter(j=>j.accepted).length||0,pushDisplayed:lab.pushSent?.filter(j=>j.displayed).length||0,pushClicked:lab.pushSent?.filter(j=>j.clicked).length||0,lastError:lab.lastError||null,callback:CALLBACK,app:ORIGIN+'/app/'});
async function localActor(req){
 const token=req.headers.authorization;
 if(!token?.startsWith('Bearer '))throw new BackupError('local_login_required');
 const headers={apikey:lab.env.SUPABASE_PUBLISHABLE_KEY,Authorization:token};
 const r=await fetch(API+'/auth/v1/user',{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)throw new BackupError('local_login_required');const user=await r.json();
 const gate=await fetch(API+'/rest/v1/rpc/mlp_check_access',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(10000)});
 if(!gate.ok||await gate.json()!==true)throw new BackupError('local_access_denied');return user.id;
}
async function run(task){
 if(busy)throw new BackupError('local_task_busy');busy=true;lab.lastError=null;
 task().catch(async e=>{lab.lastError=e instanceof BackupError?e.code:'local_operation_failed';lab.failedStage=lab.status;lab.status='작업 확인 필요';await saveLab(lab);}).finally(()=>{busy=false;});
}
const server=createServer(async(req,res)=>{
 const reply=(code,value,type='application/json')=>{res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}).end(type==='application/json'?JSON.stringify(value):value);};
 try{
  if(![`127.0.0.1:${PORTS.web}`,`localhost:${PORTS.web}`].includes(req.headers.host))return reply(403,{error:'local_host_required'});
  const url=new URL(req.url,ORIGIN);
  if(req.method==='POST'){
   if(req.headers.origin!==ORIGIN||!equal(req.headers['x-recovery-csrf'],csrf))return reply(403,{error:'local_origin_required'});
   if(req.headers['content-type']!=='application/json')return reply(415,{error:'json_required'});
  }
  if(url.pathname==='/setup/'&&req.method==='GET'){
   const html=(await readFile(new URL('./local-recovery-ui.html',import.meta.url),'utf8')).replaceAll('__CSRF__',csrf).replaceAll('__CALLBACK__',CALLBACK);
   res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; worker-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
   return reply(200,html,'text/html; charset=utf-8');
  }
  if(url.pathname==='/setup/ui.js')return reply(200,await readFile(new URL('./local-recovery-ui.js',import.meta.url),'utf8'),'text/javascript');
  if(url.pathname==='/setup/push-sw.js')return reply(200,await readFile(new URL('./local-recovery-sw.js',import.meta.url),'utf8'),'text/javascript');
  if(url.pathname==='/setup/status'&&req.method==='GET')return reply(200,safeStatus());
  if(url.pathname==='/setup/backup'&&req.method==='POST'){
   const b=await body(req);
   if(!/^[A-Za-z0-9]{10,128}$/.test(b.keyId||'')||typeof b.applicationKey!=='string'||b.applicationKey.length<16||/[\r\n\0]/.test(b.applicationKey)||typeof b.resticPassword!=='string'||b.resticPassword.length<32)throw new BackupError('backup_credentials_invalid');
   if(busy)throw new BackupError('local_task_busy');
   const credentials={...localBackupSource(b),keyId:b.keyId,applicationKey:b.applicationKey,resticPassword:b.resticPassword};
   await run(()=>restoreLocal(lab,credentials,async stage=>{lab.status=stage;await saveLab(lab);}));return reply(202,{accepted:true});
  }
  if(url.pathname==='/setup/google'&&req.method==='POST'){
   const b=await body(req);
   if(!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(b.clientId||'')||!/^GOCSPX-[A-Za-z0-9_-]+$/.test(b.clientSecret||''))throw new BackupError('google_credentials_invalid');
   if(!lab.restored||!lab.storageChecks)throw new BackupError('restore_backup_first');
   await run(async()=>{Object.assign(lab.env,{GOOGLE_ENABLED:'true',GOOGLE_CLIENT_ID:b.clientId,GOOGLE_SECRET:b.clientSecret});await saveLab(lab);await dockerLab(lab,['up','-d','--force-recreate','auth']);await waitApi(lab);lab.status='Google 설정 완료: 로컬 앱에서 로그인해 주세요';await saveLab(lab);});return reply(202,{accepted:true});
  }
  if(url.pathname==='/setup/auth-check'&&req.method==='POST'){
   const actor=await localActor(req),b=await body(req);
   if(!lab.originalUserIds?.includes(actor))throw new BackupError('use_existing_snapshot_account');
   if(typeof b.refreshToken!=='string'||!b.refreshToken)throw new BackupError('local_login_required');
   const refreshed=await fetch(API+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:lab.env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:b.refreshToken}),signal:AbortSignal.timeout(15000)});
   if(!refreshed.ok)throw new BackupError('local_session_refresh_failed');
   const session=await refreshed.json();
   if(session.user?.id!==actor||!session.user.identities?.some(i=>i.provider==='google'))throw new BackupError('local_google_uuid_mismatch');
   const headers={apikey:lab.env.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+session.access_token};
   for(const table of ['goals','tasks','events','diary_entries','habits','habit_logs','mlp_backups']){
    const r=await fetch(API+'/rest/v1/'+table+'?select=user_id',{headers,signal:AbortSignal.timeout(10000)});
    if(!r.ok||!(await r.json()).every(row=>row.user_id===actor))throw new BackupError('local_http_rls_failed');
   }
   const manifest=JSON.parse(await readFile(resolve(lab.dir,'download','manifest.json'),'utf8'));let checked=0;
   for(const obj of manifest.objects.filter(o=>o.bucket==='mlp-daily-backups')){
    const path=encodeURIComponent(obj.bucket)+'/'+obj.name.split('/').map(encodeURIComponent).join('/');
    const r=await fetch(API+'/storage/v1/object/authenticated/'+path,{headers,signal:AbortSignal.timeout(10000)});
    if(obj.name.split('/')[0]===actor){
     if(!r.ok||createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex')!==obj.sha256)throw new BackupError('local_own_storage_failed');
    }else if(![400,401,403,404].includes(r.status))throw new BackupError('local_foreign_storage_not_denied');
    checked++;
   }
   lab.googleVerified=true;lab.userStorageChecks=checked;await saveLab(lab);
   const {provider_token,provider_refresh_token,...clean}=session;
   return reply(200,{verified:true,session:clean,storageChecks:checked});
  }
  if(url.pathname==='/setup/push-key'&&req.method==='POST'){await localActor(req);return reply(200,{publicKey:lab.vapid.publicKey});}
  if(url.pathname==='/setup/push-test'&&req.method==='POST'){
   const actor=await localActor(req),b=await body(req),u=new URL(b.subscription?.endpoint);
   if(u.protocol!=='https:'||u.username||u.password||!(/^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/i).test(u.hostname))throw new BackupError('push_endpoint_denied');
   if(!/^[A-Za-z0-9_-]{87}$/.test(b.subscription?.keys?.p256dh||'')||!/^[A-Za-z0-9_-]{22}$/.test(b.subscription?.keys?.auth||''))throw new BackupError('push_keys_invalid');
   lab.pushSent??=[];if(lab.pushSent.length>=5)throw new BackupError('local_push_test_limit');
   return reply(200,await localPushTest(lab,actor,b.subscription));
  }
  if(url.pathname==='/setup/push/receipt'&&req.method==='POST'){
   const b=await body(req),j=lab.pushSent?.find(x=>x.id===b.id);
   if(!j||!equal(b.token,j.token)||!['displayed','clicked'].includes(b.kind))return reply(401,{error:'receipt_denied'});
   return reply(200,await localPushReceipt(lab,j,b.kind));
  }
  if(url.pathname==='/app/src/config.js')return reply(200,`export const config=Object.freeze(${JSON.stringify({supabaseUrl:API,supabaseKey:lab.env.SUPABASE_PUBLISHABLE_KEY,localRecovery:true,googleOnly:true,privateGoogleOnly:false,authProviders:['google'],accountLinkingEnabled:false,accountDeletionEnabled:false})});`,'text/javascript');
  if(url.pathname.startsWith('/app/')&&req.method==='GET'){
   if(!lab.restored||lab.storageChecks!==lab.importedObjects)return reply(503,'백업을 먼저 복원해 주세요.','text/plain; charset=utf-8');
   const relative=decodeURIComponent(url.pathname.slice(4));
   const path=resolve(root,'.'+(relative==='/'?'/index.html':relative));
   if(!path.startsWith(root+sep))return reply(403,{error:'path_denied'});
   let bytes=await readFile(path);
   if(path.endsWith('.html')||path.endsWith('.js'))bytes=Buffer.from(localAsset(path,bytes.toString()));
   return reply(200,bytes,mime[extname(path)]||'application/octet-stream');
  }
  return reply(404,{error:'not_found'});
 }catch(e){return reply(e.code==='local_push_receipt_failed'?503:e.code==='local_push_receipt_denied'?401:400,{error:e instanceof BackupError?e.code:'local_request_failed'});}
});
server.on('error',()=>{console.error('Local recovery server could not bind its loopback port.');process.exitCode=1;});
server.listen(PORTS.web,'127.0.0.1',()=>console.log('Local recovery setup: '+ORIGIN+'/setup/'));
