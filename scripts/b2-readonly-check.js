// Runner only. No backup/restore module imports and no user-selected operations.
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,stat,realpath,rm} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=resolve(fileURLToPath(new URL('../',import.meta.url)));
const TAG='dayweave-offsite',MAX_OUTPUT=8*1024*1024;
const CODES=new Set(['configuration_invalid','confirmation_required','automatic_schedule_not_off','tool_failed','tool_unavailable','tool_timeout','tool_output_limit','access_denied','password_rejected','tls_failed','response_invalid','concurrent_writer','repository_changed','unexpected_repository','workspace_invalid','cleanup_failed','cli_usage_error','cli_input_invalid','cli_configuration_error','credentials_missing','credentials_partial','credentials_expired','credentials_rejected','access_key_invalid','signature_mismatch','bucket_not_found','object_not_found','resource_not_found','region_mismatch','endpoint_invalid','clock_skew','network_dns_failed','network_connection_failed','network_timeout','service_request_failed','service_unavailable','service_throttled','tool_runtime_error','tool_cancelled','repository_not_found','repository_locked','repository_integrity_failed','local_io_failed']);
const STAGES=new Set(['configuration','api_read','metadata_authentication','structure','stability','cleanup']);
const OPERATIONS=new Set(['workspace_prepare','workspace_cleanup','api_lock_list_before','api_config_head','api_config_get','restic_config','restic_snapshots_before','restic_check','restic_snapshots_after','api_lock_list_after']);
const SERVICE_CODES=new Set(['AccessDenied','InvalidAccessKeyId','SignatureDoesNotMatch','ExpiredToken','InvalidToken','NoSuchBucket','NoSuchKey','AuthorizationHeaderMalformed','InvalidRegion','RequestTimeTooSkewed','RequestExpired','PermanentRedirect','InvalidArgument','InvalidRequest','InvalidRange','NotImplemented','SlowDown','ServiceUnavailable','InternalError']);
export function diagnosticFields(value={}){
 value=value&&typeof value==='object'?value:{};
 const safe={};
 if(['aws','restic','local'].includes(value.tool))safe.tool=value.tool;
 if(OPERATIONS.has(value.operation))safe.operation=value.operation;
 if(value.exitCode===null||(Number.isInteger(value.exitCode)&&value.exitCode>=0&&value.exitCode<=255))safe.exitCode=value.exitCode;
 if(['SIGTERM','SIGKILL','SIGINT'].includes(value.signal))safe.signal=value.signal;
 if(['diagnostic_pattern','exit_code','supervisor','validation','unknown'].includes(value.failureSource))safe.failureSource=value.failureSource;
 if(SERVICE_CODES.has(value.serviceCode))safe.serviceCode=value.serviceCode;
 if(Number.isInteger(value.httpStatus)&&value.httpStatus>=400&&value.httpStatus<=599)safe.httpStatus=value.httpStatus;
 return safe;
}
export class ReadOnlyError extends Error {constructor(code,details={failureSource:'validation'}){super(CODES.has(code)?code:'tool_failed');this.code=this.message;this.details=diagnosticFields(details);}}
export function failureReport(error){
 const known=error instanceof ReadOnlyError;
 return {status:'failed',stage:known&&STAGES.has(error.stage)?error.stage:known&&error.code==='cleanup_failed'?'cleanup':'configuration',code:known&&CODES.has(error.code)?error.code:'tool_failed',...diagnosticFields(known?error.details:{failureSource:'unknown'})};
}
export function classifyToolFailure({tool,exitCode,signal,diagnostic='',supervisor}={}){
 const details=diagnosticFields({tool,exitCode,signal});
 if(['tool_timeout','tool_output_limit','tool_unavailable'].includes(supervisor))return {code:supervisor,...details,failureSource:'supervisor'};
 const text=typeof diagnostic==='string'?diagnostic.slice(0,32768):'';
 const service=text.match(/An error occurred \(([A-Za-z][A-Za-z0-9]{0,63})\)/)?.[1];
 if(SERVICE_CODES.has(service))details.serviceCode=service;
 const http=Number(text.match(/An error occurred \(([45]\d{2})\)/)?.[1]);
 if(http>=400&&http<=599)details.httpStatus=http;
 const patterns=[
  ['cli_input_invalid',/Error parsing parameter|Invalid JSON|Parameter validation failed|Unknown parameter in input|Invalid type for parameter|Missing required parameter/i],
  ['cli_usage_error',/Unknown options:|invalid choice:|aws: error:|the following arguments are required/i],
  ['credentials_missing',/Unable to locate credentials|NoCredentialProviders|no credentials found/i],
  ['credentials_partial',/Partial credentials found|PartialCredentialsError/i],
  ['cli_configuration_error',/Unable to parse config file|config profile .* could not be found/i],
  ['access_key_invalid',/InvalidAccessKeyId/],['credentials_expired',/ExpiredToken/],['credentials_rejected',/InvalidToken/],
  ['signature_mismatch',/SignatureDoesNotMatch/],
  ['access_denied',/AccessDenied|403 Forbidden/],
  ['bucket_not_found',/NoSuchBucket/],['object_not_found',/NoSuchKey/],
  ['clock_skew',/RequestTimeTooSkewed|RequestExpired/],
  ['region_mismatch',/AuthorizationHeaderMalformed|InvalidRegion/],
  ['endpoint_invalid',/Invalid endpoint|Invalid endpoint URL|PermanentRedirect/i],
  ['tls_failed',/SSL validation failed|CERTIFICATE_VERIFY_FAILED|x509:|certificate.*(?:invalid|expired|verify failed)|tls.*handshake/i],
  ['network_dns_failed',/Could not resolve host|Name or service not known|no such host|ENOTFOUND|NameResolutionError/i],
  ['network_timeout',/Read timeout|Connect timeout|timed out|ETIMEDOUT/i],
  ['network_connection_failed',/Could not connect to the endpoint|connection refused|network is unreachable|ECONNREFUSED/i],
  ['password_rejected',/wrong password|no key found|incorrect password/i],
  ['repository_integrity_failed',/ciphertext verification failed|checksum.*mismatch|pack.*hash.*mismatch|repository.*damaged/i],
  ['service_throttled',/SlowDown|Throttling/],['service_unavailable',/ServiceUnavailable|InternalError/],
  ['tool_runtime_error',/Traceback \(most recent call last\)|runtime error:|panic:/]
 ];
 const match=patterns.find(([,pattern])=>pattern.test(text));
 if(match)return {code:match[0],...details,failureSource:'diagnostic_pattern'};
 if(details.httpStatus)return {code:[401,403].includes(http)?'access_denied':http===404?'resource_not_found':http===429?'service_throttled':http>=500?'service_unavailable':'service_request_failed',...details,failureSource:'diagnostic_pattern'};
 if(/An error occurred \(/.test(text))return {code:'service_request_failed',...details,failureSource:'diagnostic_pattern'};
 const fallback=tool==='aws'?({2:'cli_usage_error',252:'cli_usage_error',253:'cli_configuration_error',254:'service_request_failed',130:'tool_cancelled'})[exitCode]:tool==='restic'?({2:'tool_runtime_error',10:'repository_not_found',11:'repository_locked',12:'password_rejected',130:'tool_cancelled'})[exitCode]:undefined;
 return {code:fallback||'tool_failed',...details,failureSource:fallback?'exit_code':'unknown'};
}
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
export function runTool(bin,args,{env,timeout=120000,tool}={}){
 return new Promise((ok,no)=>{
  const p=spawn(bin,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false});let out='',diagnostic='',failure;
  const stop=code=>{failure||=code;p.kill();};
  p.stdout.on('data',b=>{if(Buffer.byteLength(out)+b.length>MAX_OUTPUT)stop('tool_output_limit');else out+=b.toString();});
  p.stderr.on('data',b=>{if(diagnostic.length<32768)diagnostic+=b.toString();});
  const timer=setTimeout(()=>stop('tool_timeout'),timeout);timer.unref();
  p.once('error',()=>{clearTimeout(timer);no(new ReadOnlyError('tool_unavailable',{tool,failureSource:'supervisor'}));});
  p.once('close',(code,signal)=>{clearTimeout(timer);if(code===0&&!failure)return ok(out);
   const result=classifyToolFailure({tool,exitCode:code,signal,diagnostic,supervisor:failure});
   no(new ReadOnlyError(result.code,result));
  });
 });
}
function snapshots(raw){
 const rows=parse(raw);requireThat(Array.isArray(rows)&&rows.length>0,'unexpected_repository');
 for(const s of rows)requireThat(/^[a-f0-9]{64}$/.test(s.id||'')&&Array.isArray(s.tags)&&s.tags.includes(TAG)&&typeof s.time==='string'&&Number.isFinite(Date.parse(s.time)),'response_invalid');
 return rows.map(s=>({id:s.id,time:new Date(s.time).toISOString()})).sort((a,b)=>a.id.localeCompare(b.id));
}
export async function verifyReadOnly({env=process.env,run=runTool,report=()=>{}}={}){
 let work,parent,stage='configuration',context={};
 try{
  const c=configuration(env);context={tool:'local',operation:'workspace_prepare'};parent=await realpath(c.temp);requireThat(!inside(ROOT,parent),'workspace_invalid');
  work=await mkdtemp(join(parent,'dayweave-b2-readonly-'));
  await writeFile(join(work,'aws-config'),'[default]\ns3 =\n    addressing_style = path\n',{mode:0o600});
  await writeFile(join(work,'aws-credentials'),'[default]\n',{mode:0o600});
  const awsEnv=toolEnvironment(env,c,work,'aws'),resticEnv=toolEnvironment(env,c,work,'restic');
  async function invoke(tool,operation,args,options){
   context={tool,operation};report({stage,...context,status:'started'});
   const result=await run(tool==='aws'?c.aws:c.restic,args,{...options,tool});context={...context,exitCode:0};return result;
  }
  async function api(operation,input,output,identifier){
   // Only these fixed S3 read verbs are reachable; targets stay out of argv.
   requireThat(['list-objects-v2','head-object','get-object'].includes(operation),'configuration_invalid');
   context={tool:'local',operation:identifier};
   let parameters;
   if(operation==='get-object'){
    // Streaming-output commands do not support --cli-input-json in AWS CLI v2.
    // Read the validated bucket from a private parameter file instead of argv.
    requireThat(input.Bucket===c.bucket&&input.Key==='config'&&/^bytes=0-\d{1,5}$/.test(input.Range)&&output===join(work,'encrypted-config'),'configuration_invalid');
    const file=join(work,'get-object-bucket');await writeFile(file,c.bucket,{mode:0o600});
    parameters=['--bucket','file://'+file,'--key','config','--range',input.Range];
   }else{
    const file=join(work,operation+'.json');await writeFile(file,JSON.stringify(input),{mode:0o600});
    parameters=['--cli-input-json','file://'+file];
   }
   const args=['s3api',operation,...parameters,'--no-paginate','--output','json','--cli-connect-timeout','10','--cli-read-timeout','30',...(output?[output]:[])];
   return parse(await invoke('aws',identifier,args,{env:awsEnv,timeout:60000}));
  }
  async function noLocks(identifier){const r=await api('list-objects-v2',{Bucket:c.bucket,Prefix:'locks/',MaxKeys:1},undefined,identifier);requireThat(Number.isInteger(r.KeyCount)&&r.KeyCount>=0,'response_invalid');requireThat(r.KeyCount===0&&(!r.Contents||r.Contents.length===0),'concurrent_writer');}
  stage='api_read';await noLocks('api_lock_list_before');
  const info=await api('head-object',{Bucket:c.bucket,Key:'config'},undefined,'api_config_head');requireThat(Number.isInteger(info.ContentLength)&&info.ContentLength>0&&info.ContentLength<=65536,'response_invalid');
  const target=join(work,'encrypted-config');await api('get-object',{Bucket:c.bucket,Key:'config',Range:'bytes=0-'+(info.ContentLength-1)},target,'api_config_get');
  requireThat((await stat(target)).size===info.ContentLength,'response_invalid');report({stage,status:'passed'});
  stage='metadata_authentication';
  const config=parse(await invoke('restic','restic_config',['--no-lock','--no-cache','cat','config'],{env:resticEnv}));
  requireThat([1,2].includes(config.version)&&/^[a-f0-9]{64}$/.test(config.id||''),'unexpected_repository');
  const args=['--no-lock','--no-cache','snapshots','--json','--tag',TAG];
  const before=snapshots(await invoke('restic','restic_snapshots_before',args,{env:resticEnv}));report({stage,status:'passed',snapshotCount:before.length,latestSnapshotTimeUtc:before.map(s=>s.time).sort().at(-1)});
  stage='structure';await invoke('restic','restic_check',['--no-lock','--no-cache','check'],{env:resticEnv,timeout:10*60*1000});
  stage='stability';const after=snapshots(await invoke('restic','restic_snapshots_after',args,{env:resticEnv}));await noLocks('api_lock_list_after');
  requireThat(JSON.stringify(before)===JSON.stringify(after),'repository_changed');
  report({stage:'structure',status:'passed'});
  return {status:'readonly_structure_verified',apiRead:true,metadataAuthentication:true,structure:true,dataIntegrity:'not_checked',backup:'not_run',restore:'not_run'};
 }catch(error){const code=error instanceof ReadOnlyError?error.code:['ENOENT','EACCES','EPERM','ENOSPC','EIO'].includes(error?.code)?'local_io_failed':'tool_failed';const safe=new ReadOnlyError(code,{...(error instanceof ReadOnlyError?error.details:{failureSource:'unknown'}),...context});safe.stage=stage;throw safe;}
 finally{
  if(work){try{const actual=await realpath(work);requireThat(actual===work&&dirname(actual)===parent&&inside(parent,actual)&&actual!==parent,'workspace_invalid');await rm(actual,{recursive:true,force:true});}catch{throw new ReadOnlyError('cleanup_failed',{tool:'local',operation:'workspace_cleanup',failureSource:'validation'});}}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{requireThat(process.argv.length===2,'configuration_invalid');const result=await verifyReadOnly({report:item=>console.log(JSON.stringify(item))});console.log(JSON.stringify(result));}
 catch(error){console.error(JSON.stringify(failureReport(error)));process.exitCode=1;}
}
