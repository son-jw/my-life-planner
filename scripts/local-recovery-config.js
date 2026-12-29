// Local-only Supabase laboratory. Never load production credentials here.
import {randomBytes,randomUUID,generateKeyPairSync,createHmac,sign} from 'node:crypto';
import {readFile,writeFile,mkdir,cp,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {parse,stringify} from 'yaml';
import {command,BackupError} from './offsite-backup.js';

export const PORTS=Object.freeze({web:54350,api:54351,db:54363});
export const ORIGIN=`http://127.0.0.1:${PORTS.web}`;
export const API=`http://127.0.0.1:${PORTS.api}`;
export const CALLBACK=API+'/auth/v1/callback';
export function localBackupSource({repository,snapshot}){
 if(typeof repository!=='string'||!/^s3:https:\/\/s3\.[a-z0-9-]+\.backblazeb2\.com\/[a-z0-9][a-z0-9-]{2,62}$/.test(repository)||typeof snapshot!=='string'||!/^[a-f0-9]{8,64}$/.test(snapshot))throw new BackupError('backup_source_invalid');
 return {repository,snapshot};
}
const pointer=resolve('private-backups/local-recovery-state.local');
const upstream=resolve('private-backups/docker-upstream/docker');
const upstreamCommit='53ae7970b4d509c6530cd593f7211a2c494d619e';
const secret=()=>randomBytes(32).toString('hex');
const b64=s=>Buffer.from(typeof s==='string'?s:JSON.stringify(s)).toString('base64url');
function jwt(role,key,ec=false,kid){const h=b64({alg:ec?'ES256':'HS256',typ:'JWT',...(kid?{kid}:{})}),p=b64({role,iss:'supabase',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+86400*90}),data=h+'.'+p;return data+'.'+(ec?sign('sha256',Buffer.from(data),{key,dsaEncoding:'ieee-p1363'}):createHmac('sha256',key).update(data).digest()).toString('base64url');}

export function assertLocalLab(lab){
 if(!/^dayweave-recovery-[a-f0-9]{12}$/.test(lab.project)||lab.dir!==join(tmpdir(),lab.project)||lab.id!==lab.project.slice(-12))throw new BackupError('invalid_local_lab_state');
}
export async function protectLocalDirectory(dir){
 if(process.platform==='win32'){
  const user=process.env.USERDOMAIN+'\\'+process.env.USERNAME;
  await command('icacls',[dir,'/inheritance:r','/grant:r',user+':(OI)(CI)F','SYSTEM:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F']);
 }
}

export function laboratoryCompose(source,project){
 if(!/^dayweave-recovery-[a-f0-9]{12}$/.test(project))throw new BackupError('invalid_local_project');
 const input=parse(source),keep=['db','auth','rest','storage','imgproxy','api-gw','functions'];
 const output={name:project,services:{},volumes:input.volumes||{}};
 for(const name of keep){const s=structuredClone(input.services[name]);if(!s)throw new BackupError('upstream_service_missing');s.container_name=project+'-'+name;s.restart='no';delete s.ports;output.services[name]=s;}
 output.services['api-gw'].ports=[`127.0.0.1:${PORTS.api}:8000`];
 output.services.db.ports=[`127.0.0.1:${PORTS.db}:5432`];
 Object.assign(output.services.auth.environment,{
  GOTRUE_JWT_KEYS:'${JWT_KEYS}',
  GOTRUE_EXTERNAL_GOOGLE_ENABLED:'${GOOGLE_ENABLED}',GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID:'${GOOGLE_CLIENT_ID}',GOTRUE_EXTERNAL_GOOGLE_SECRET:'${GOOGLE_SECRET}',GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI:CALLBACK,
 });
 output.services.storage.environment.JWT_JWKS='${JWT_JWKS}';
 output.services.functions.environment.SUPABASE_JWKS='${JWT_JWKS}';
 for(const s of Object.values(output.services))if(s.depends_on)for(const dep of Object.keys(s.depends_on))if(!keep.includes(dep))throw new BackupError('unexpected_upstream_dependency');
 return output;
}
export async function loadLab(){
 const {dir}=JSON.parse(await readFile(pointer,'utf8'));
 const config=JSON.parse(await readFile(join(dir,'lab.json'),'utf8'));
 if(config.dir!==dir)throw new BackupError('invalid_local_lab_state');
 assertLocalLab(config);
 return config;
}
export async function prepareLab(){
 try{return await loadLab();}catch(e){if(e.code!=='ENOENT')throw e;}
 try{await access(upstream);}catch(e){
  if(e.code!=='ENOENT')throw e;
  await mkdir(resolve('private-backups'),{recursive:true});
  const checkout=resolve(upstream,'..');
  await command('git',['clone','--filter=blob:none','--no-checkout','https://github.com/supabase/supabase.git',checkout]);
  await command('git',['-C',checkout,'sparse-checkout','set','docker']);
  await command('git',['-C',checkout,'checkout',upstreamCommit]);
 }
 const actual=(await command('git',['-c','safe.directory='+resolve(upstream,'..').replaceAll('\\','/'),'-C',resolve(upstream,'..'),'rev-parse','HEAD'])).trim();
 if(actual!==upstreamCommit)throw new BackupError('upstream_revision_changed');
 const id=randomBytes(6).toString('hex'),project='dayweave-recovery-'+id,dir=join(tmpdir(),project);
 await mkdir(dir,{mode:0o700});await protectLocalDirectory(dir);await cp(upstream,dir,{recursive:true});
 const env={};for(const line of(await readFile(join(dir,'.env.example'),'utf8')).split(/\r?\n/)){const m=line.match(/^([A-Z][A-Z0-9_]+)=(.*)$/);if(m)env[m[1]]=m[2];}
 const hs=secret(),kid=randomUUID(),{privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const jwk={...privateKey.export({format:'jwk'}),kid,alg:'ES256',use:'sig',key_ops:['sign','verify'],ext:true},pub={...publicKey.export({format:'jwk'}),kid,alg:'ES256',use:'sig',key_ops:['verify'],ext:true};
 Object.assign(env,{
  COMPOSE_FILE:'lab-compose.yml',POSTGRES_PASSWORD:secret(),JWT_SECRET:hs,
  ANON_KEY:jwt('anon',hs),SERVICE_ROLE_KEY:jwt('service_role',hs),ANON_KEY_ASYMMETRIC:jwt('anon',privateKey,true,kid),SERVICE_ROLE_KEY_ASYMMETRIC:jwt('service_role',privateKey,true,kid),
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_'+secret(),SUPABASE_SECRET_KEY:'sb_secret_'+secret(),
  JWT_KEYS:JSON.stringify([jwk,{kty:'oct',k:Buffer.from(hs).toString('base64url'),kid:randomUUID(),alg:'HS256',use:'sig'}]),JWT_JWKS:JSON.stringify({keys:[pub,{kty:'oct',k:Buffer.from(hs).toString('base64url'),alg:'HS256',use:'sig'}]}),
  DASHBOARD_USERNAME:'local_recovery',DASHBOARD_PASSWORD:secret(),SECRET_KEY_BASE:randomBytes(48).toString('hex'),REALTIME_DB_ENC_KEY:randomBytes(8).toString('hex'),VAULT_ENC_KEY:randomBytes(16).toString('hex'),PG_META_CRYPTO_KEY:secret(),
  LOGFLARE_PUBLIC_ACCESS_TOKEN:secret(),LOGFLARE_PRIVATE_ACCESS_TOKEN:secret(),S3_PROTOCOL_ACCESS_KEY_ID:secret(),S3_PROTOCOL_ACCESS_KEY_SECRET:secret(),MINIO_ROOT_PASSWORD:secret(),
  POSTGRES_HOST:'db',POSTGRES_PORT:'5432',POSTGRES_DB:'postgres',SUPABASE_PUBLIC_URL:API,API_EXTERNAL_URL:API+'/auth/v1',SITE_URL:ORIGIN+'/app/',ADDITIONAL_REDIRECT_URLS:ORIGIN+'/app/',
  DISABLE_SIGNUP:'false',ENABLE_EMAIL_SIGNUP:'false',ENABLE_PHONE_SIGNUP:'false',ENABLE_ANONYMOUS_USERS:'false',ENABLE_EMAIL_AUTOCONFIRM:'false',GOOGLE_ENABLED:'false',GOOGLE_CLIENT_ID:'',GOOGLE_SECRET:'',
  SMTP_HOST:'127.0.0.1',SMTP_USER:'',SMTP_PASS:'',FUNCTIONS_VERIFY_JWT:'false',GOOGLE_PROJECT_ID:'',GOOGLE_PROJECT_NUMBER:'',OPENAI_API_KEY:'',REGION:'local',STORAGE_TENANT_ID:'dayweave-local',GLOBAL_S3_BUCKET:'dayweave-local',PGRST_DB_SCHEMAS:'public',
 });
 const compose=laboratoryCompose(await readFile(join(dir,'docker-compose.yml'),'utf8'),project);
 const lab={id,project,dir,upstreamCommit,env,restored:false,status:'prepared'};
 await writeFile(join(dir,'lab-compose.yml'),stringify(compose),{mode:0o600});
 await saveLab(lab);await mkdir(resolve('private-backups'),{recursive:true});await writeFile(pointer,JSON.stringify({dir}),{mode:0o600});
 return lab;
}
export async function saveLab(lab){
 assertLocalLab(lab);
 await writeFile(join(lab.dir,'lab.json'),JSON.stringify(lab),{mode:0o600});
 // Compose dotenv single-quoted values retain JSON quotes and suppress $ expansion.
 await writeFile(join(lab.dir,'.env'),Object.entries(lab.env).map(([k,v])=>`${k}='${String(v).replaceAll("'","\\'")}'`).join('\n')+'\n',{mode:0o600});
}
export async function writeLabCompose(lab){
 assertLocalLab(lab);
 // GoTrue selects its signer by key_ops; verification-only keys never sign.
 lab.env.JWT_KEYS=JSON.stringify(JSON.parse(lab.env.JWT_KEYS).map(k=>({...k,key_ops:k.kty==='EC'?['sign','verify']:['verify'],ext:true})));
 lab.env.JWT_JWKS=JSON.stringify({keys:JSON.parse(lab.env.JWT_JWKS).keys.map(k=>({...k,key_ops:['verify'],ext:true}))});
 await saveLab(lab);
 for(const name of ['family-groups','group-backups'])await cp(resolve('supabase/functions',name),join(lab.dir,'volumes/functions',name),{recursive:true});
 await writeFile(join(lab.dir,'lab-compose.yml'),stringify(laboratoryCompose(await readFile(join(lab.dir,'docker-compose.yml'),'utf8'),lab.project)),{mode:0o600});
}
export const composeArgs=lab=>['compose','--project-name',lab.project,'--project-directory',lab.dir,'--env-file',join(lab.dir,'.env'),'-f',join(lab.dir,'lab-compose.yml')];
export async function dockerLab(lab,args){assertLocalLab(lab);return command('docker',[...composeArgs(lab),...args],{timeout:30*60*1000});}
