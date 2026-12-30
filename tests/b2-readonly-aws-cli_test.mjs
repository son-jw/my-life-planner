// Explicit CI compatibility test: synthetic credentials, loopback API, no B2 access.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,realpath,writeFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyReadOnly,runTool,toolEnvironment,configuration,failureReport} from '../scripts/b2-readonly-check.js';

const aws=process.env.AWS_CLI_BIN;
assert.ok(aws,'AWS_CLI_BIN must identify the real CLI for this explicit compatibility test');
const temp=await realpath(await mkdtemp(join(tmpdir(),'b2-aws-compat-')));
const requests=[];
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(req.method==='GET'&&url.pathname==='/fixture-bucket'&&url.searchParams.get('list-type')==='2'&&url.searchParams.get('prefix')==='locks/'&&url.searchParams.get('max-keys')==='1'){
  requests.push('list');res.setHeader('Content-Type','application/xml');res.end('<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>fixture-bucket</Name><Prefix>locks/</Prefix><MaxKeys>1</MaxKeys><KeyCount>0</KeyCount><IsTruncated>false</IsTruncated></ListBucketResult>');
 }else if(req.method==='HEAD'&&url.pathname==='/fixture-bucket/config'){
  requests.push('head');res.setHeader('Content-Length','4');res.end();
 }else if(req.method==='GET'&&url.pathname==='/fixture-bucket/config'&&req.headers.range==='bytes=0-3'){
  requests.push('get');res.writeHead(206,{'Content-Length':'4','Content-Range':'bytes 0-3/4'});res.end('fake');
 }else {requests.push('unexpected');res.writeHead(400);res.end();}
});
try{
 await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
 const endpoint='http://127.0.0.1:'+server.address().port;
 const env={RUNNER_TEMP:temp,RESTIC_BIN:process.execPath,AWS_CLI_BIN:aws,RESTIC_REPOSITORY:'s3:https://s3.us-east-005.backblazeb2.com/fixture-bucket',RESTIC_PASSWORD:'fixture-password-not-a-secret',AWS_ACCESS_KEY_ID:'fixtureKeyIdentifier123',AWS_SECRET_ACCESS_KEY:'fixtureSecretValue123456789',AWS_DEFAULT_REGION:'us-east-005',B2_READONLY_CONFIRM_NO_WRITERS:'true',EXTERNAL_BACKUPS_ENABLED:'false',PATH:process.env.PATH};
 // Prove the previous JSON form fails before any request, rather than mocking its parser.
 const oldInput=join(temp,'old-input.json');await writeFile(oldInput,JSON.stringify({Bucket:'fixture-bucket',Key:'config',Range:'bytes=0-3'}));
 await writeFile(join(temp,'aws-config'),'[default]\ns3 =\n    addressing_style = path\n');await writeFile(join(temp,'aws-credentials'),'[default]\n');
 const cliEnv={...toolEnvironment(env,configuration(env),temp,'aws'),AWS_ENDPOINT_URL_S3:endpoint};
 await assert.rejects(runTool(aws,['s3api','get-object','--cli-input-json','file://'+oldInput,join(temp,'old-output')],{env:cliEnv,tool:'aws'}),error=>{const safe=failureReport(error);return safe.code==='cli_usage_error'&&safe.exitCode===252;});
 assert.equal(requests.length,0,'the old syntax must fail before API access');
 let resticCalls=0;
 const result=await verifyReadOnly({env,run:async(bin,args,options)=>{
  if(options.tool==='aws')return runTool(bin,args,{...options,env:{...options.env,AWS_ENDPOINT_URL_S3:endpoint}});
  resticCalls++;
  if(args[2]==='cat')return JSON.stringify({version:2,id:'a'.repeat(64)});
  if(args[2]==='snapshots')return JSON.stringify([{id:'a'.repeat(64),time:'2026-12-28T07:58:00Z',tags:['dayweave-offsite']}]);
  assert.deepEqual(args,['--no-lock','--no-cache','check']);return '';
 }});
 assert.equal(result.status,'readonly_structure_verified');assert.equal(resticCalls,4);
 assert.deepEqual(requests,['list','head','get','list']);
 assert.equal((await readdir(temp)).some(name=>name.startsWith('dayweave-b2-readonly-')),false);
 console.log(JSON.stringify({status:'passed',test:'aws_cli_loopback_compatibility',oldSyntaxRejected:true,apiReads:4,realB2Access:false}));
}finally{
 await new Promise(ok=>{server.close(ok);server.closeAllConnections();});
 await rm(temp,{recursive:true,force:true});
}
