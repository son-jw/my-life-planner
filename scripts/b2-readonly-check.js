// Runner only. No backup/restore module imports and no user-selected operations.
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,stat,realpath,rm} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=resolve(fileURLToPath(new URL('../',import.meta.url)));
const TAG='dayweave-offsite',MAX_OUTPUT=8*1024*1024;
const CODES=new Set(['configuration_invalid','confirmation_required','automatic_schedule_not_off','tool_failed','tool_unavailable','tool_timeout','tool_output_limit','access_denied','password_rejected','tls_failed','response_invalid','concurrent_writer','repository_changed','unexpected_repository','workspace_invalid','cleanup_failed']);
export class ReadOnlyError extends Error {constructor(code){super(CODES.has(code)?code:'tool_failed');this.code=this.message;}}
const requireThat=(ok,code)=>{if(!ok)throw new ReadOnlyError(code);};
const inside=(base,path)=>{const r=relative(base,path);return r===''||(!r.startsWith('..')&&!isAbsolute(r));};
const parse=raw=>{try{return JSON.parse(raw);}catch{throw new ReadOnlyError('response_invalid');}};
export function configuration(env){
 requireThat(env.B2_READONLY_CONFIRM_NO_WRITERS==='true','confirmation_required');
 requireThat(!env.EXTERNAL_BACKUPS_ENABLED||env.EXTERNAL_BACKUPS_ENABLED==='false','automatic_schedule_not_off');
 const m=/^s3:(https:\/\/s3\.([a-z0-9-]+)\.backblazeb2\.com)\/([a-z0-9][a-z0-9-]{2,62})$/.exec(env.RESTIC_REPOSITORY||'');
 requireThat(m&&env.AWS_DEFAULT_REGION===m[2],'configuration_invalid');
 requireThat(/^[A-Za-z0-9]{12,128}$/.test(env.AWS_ACCESS_KEY_ID||'')&&/^[A-Za-z0-9/+_=-]{16,256}$/.test(env.AWS_SECRET_ACCESS_KEY||''),'configuration_invalid');
 requireThat(typeof env.RESTIC_PASSWORD==='string'&&env.RESTIC_PASSWORD.length>=20&&env.RESTIC_PASSWORD.length<=4096&&!/[\r\n\0]/.test(env.RESTIC_PASSWORD),'configuration_invalid');
 requireThat(isAbsolute(env.RUNNER_TEMP||'')&&isAbsolute(env.RESTIC_BIN||'')&&isAbsolute(env.AWS_CLI_BIN||''),'configuration_invalid');
 return {endpoint:m[1],bucket:m[3],region:m[2],repository:env.RESTIC_REPOSITORY,password:env.RESTIC_PASSWORD,keyId:env.AWS_ACCESS_KEY_ID,key:env.AWS_SECRET_ACCESS_KEY,restic:env.RESTIC_BIN,aws:env.AWS_CLI_BIN,temp:env.RUNNER_TEMP};
}
export function toolEnvironment(source,c,work,kind){
 const env=Object.fromEntries(Object.entries(source).filter(([k])=>['PATH','Path','SystemRoot','WINDIR','LANG','LC_ALL','TZ'].includes(k)));
 Object.assign(env,{TMPDIR:work,TEMP:work,TMP:work,AWS_ACCESS_KEY_ID:c.keyId,AWS_SECRET_ACCESS_KEY:c.key,AWS_DEFAULT_REGION:c.region,AWS_REGION:c.region,AWS_CONFIG_FILE:join(work,'aws-config'),AWS_SHARED_CREDENTIALS_FILE:join(work,'aws-credentials'),AWS_EC2_METADATA_DISABLED:'true',AWS_MAX_ATTEMPTS:'2',AWS_RETRY_MODE:'standard',AWS_PAGER:'',AWS_CLI_AUTO_PROMPT:'off'});
 if(kind==='aws')env.AWS_ENDPOINT_URL_S3=c.endpoint;
 else Object.assign(env,{RESTIC_REPOSITORY:c.repository,RESTIC_PASSWORD:c.password});
 return env;
}
export function runTool(bin,args,{env,timeout=120000}={}){
 return new Promise((ok,no)=>{
  const p=spawn(bin,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false});let out='',diagnostic='',failure;
  const stop=code=>{failure||=code;p.kill();};
  p.stdout.on('data',b=>{if(Buffer.byteLength(out)+b.length>MAX_OUTPUT)stop('tool_output_limit');else out+=b.toString();});
  p.stderr.on('data',b=>{if(diagnostic.length<32768)diagnostic+=b.toString();});
  const timer=setTimeout(()=>stop('tool_timeout'),timeout);timer.unref();
  p.once('error',()=>{clearTimeout(timer);no(new ReadOnlyError('tool_unavailable'));});
  p.once('close',code=>{clearTimeout(timer);if(code===0&&!failure)return ok(out);
   const category=failure||(/AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch|403 Forbidden/i.test(diagnostic)?'access_denied':/wrong password|no key found/i.test(diagnostic)?'password_rejected':/x509:|certificate.*(?:invalid|expired)|tls.*handshake/i.test(diagnostic)?'tls_failed':'tool_failed');
   no(new ReadOnlyError(category));
  });
 });
}
function snapshots(raw){
 const rows=parse(raw);requireThat(Array.isArray(rows)&&rows.length>0,'unexpected_repository');
 for(const s of rows)requireThat(/^[a-f0-9]{64}$/.test(s.id||'')&&Array.isArray(s.tags)&&s.tags.includes(TAG)&&typeof s.time==='string'&&Number.isFinite(Date.parse(s.time)),'response_invalid');
 return rows.map(s=>({id:s.id,time:new Date(s.time).toISOString()})).sort((a,b)=>a.id.localeCompare(b.id));
}
export async function verifyReadOnly({env=process.env,run=runTool,report=()=>{}}={}){
 let work,parent,stage='configuration';
 try{
  const c=configuration(env);parent=await realpath(c.temp);requireThat(!inside(ROOT,parent),'workspace_invalid');
  work=await mkdtemp(join(parent,'dayweave-b2-readonly-'));
  await writeFile(join(work,'aws-config'),'[default]\ns3 =\n    addressing_style = path\n',{mode:0o600});
  await writeFile(join(work,'aws-credentials'),'[default]\n',{mode:0o600});
  const awsEnv=toolEnvironment(env,c,work,'aws'),resticEnv=toolEnvironment(env,c,work,'restic');
  async function api(operation,input,output){
   // Only these fixed S3 read verbs are reachable; targets stay out of argv.
   requireThat(['list-objects-v2','head-object','get-object'].includes(operation),'configuration_invalid');
   const file=join(work,operation+'.json');await writeFile(file,JSON.stringify(input),{mode:0o600});
   const args=['s3api',operation,'--cli-input-json','file://'+file,'--no-paginate','--output','json','--cli-connect-timeout','10','--cli-read-timeout','30',...(output?[output]:[])];
   return parse(await run(c.aws,args,{env:awsEnv,timeout:60000}));
  }
  async function noLocks(){const r=await api('list-objects-v2',{Bucket:c.bucket,Prefix:'locks/',MaxKeys:1});requireThat(Number.isInteger(r.KeyCount)&&r.KeyCount>=0,'response_invalid');requireThat(r.KeyCount===0&&(!r.Contents||r.Contents.length===0),'concurrent_writer');}
  stage='api_read';await noLocks();
  const info=await api('head-object',{Bucket:c.bucket,Key:'config'});requireThat(Number.isInteger(info.ContentLength)&&info.ContentLength>0&&info.ContentLength<=65536,'response_invalid');
  const target=join(work,'encrypted-config');await api('get-object',{Bucket:c.bucket,Key:'config',Range:'bytes=0-'+(info.ContentLength-1)},target);
  requireThat((await stat(target)).size===info.ContentLength,'response_invalid');report({stage,status:'passed'});
  stage='metadata_authentication';
  const config=parse(await run(c.restic,['--no-lock','--no-cache','cat','config'],{env:resticEnv}));
  requireThat([1,2].includes(config.version)&&/^[a-f0-9]{64}$/.test(config.id||''),'unexpected_repository');
  const args=['--no-lock','--no-cache','snapshots','--json','--tag',TAG];
  const before=snapshots(await run(c.restic,args,{env:resticEnv}));report({stage,status:'passed',snapshotCount:before.length,latestSnapshotTimeUtc:before.map(s=>s.time).sort().at(-1)});
  stage='structure';await run(c.restic,['--no-lock','--no-cache','check'],{env:resticEnv,timeout:10*60*1000});
  stage='stability';const after=snapshots(await run(c.restic,args,{env:resticEnv}));await noLocks();
  requireThat(JSON.stringify(before)===JSON.stringify(after),'repository_changed');
  report({stage:'structure',status:'passed'});
  return {status:'readonly_structure_verified',apiRead:true,metadataAuthentication:true,structure:true,dataIntegrity:'not_checked',backup:'not_run',restore:'not_run'};
 }catch(error){const safe=new ReadOnlyError(error instanceof ReadOnlyError?error.code:'tool_failed');safe.stage=stage;throw safe;}
 finally{
  if(work){try{const actual=await realpath(work);requireThat(actual===work&&dirname(actual)===parent&&inside(parent,actual)&&actual!==parent,'workspace_invalid');await rm(actual,{recursive:true,force:true});}catch{throw new ReadOnlyError('cleanup_failed');}}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{requireThat(process.argv.length===2,'configuration_invalid');const result=await verifyReadOnly({report:item=>console.log(JSON.stringify(item))});console.log(JSON.stringify(result));}
 catch(error){console.error(JSON.stringify({status:'failed',stage:error instanceof ReadOnlyError?error.stage||(error.code==='cleanup_failed'?'cleanup':'configuration'):'configuration',code:error instanceof ReadOnlyError?error.code:'tool_failed'}));process.exitCode=1;}
}
