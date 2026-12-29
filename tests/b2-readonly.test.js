import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,readdir,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {parse} from 'yaml';
import {configuration,verifyReadOnly,runTool,ReadOnlyError} from '../scripts/b2-readonly-check.js';

const repo='s3:https://s3.us-east-005.backblazeb2.com/fixture-bucket';
const privateMessage='fixture-private-value-must-not-be-logged';
function environment(temp){return {RUNNER_TEMP:temp,RESTIC_BIN:process.execPath,AWS_CLI_BIN:process.execPath,RESTIC_REPOSITORY:repo,RESTIC_PASSWORD:'fixture-password-not-a-secret',AWS_ACCESS_KEY_ID:'fixtureKeyIdentifier123',AWS_SECRET_ACCESS_KEY:'fixtureSecretValue123456789',AWS_DEFAULT_REGION:'us-east-005',B2_READONLY_CONFIRM_NO_WRITERS:'true',EXTERNAL_BACKUPS_ENABLED:'false',RESTIC_PASSWORD_COMMAND:'malicious-command',RESTIC_HOST:'foreign-host',AWS_PROFILE:'foreign',AWS_ENDPOINT_URL:'https://evil.test',HTTP_PROXY:'https://evil.test',NODE_OPTIONS:'--require=evil.js',OFFSITE_DATABASE_URL:privateMessage,SUPABASE_SECRET_KEY:privateMessage,PATH:process.env.PATH};}
async function fixture(fn,options={}){
 const temp=await realpath(await mkdtemp(join(tmpdir(),'b2-readonly-test-'))),calls=[],reports=[];let snapshotCalls=0,lockCalls=0;
 try{
  await writeFile(join(temp,'keep'),'fixture');
  const env=environment(temp);
  const run=async(bin,args,opts)=>{
   const call={bin,args,env:opts.env};calls.push(call);
   if(options.failAt===calls.length)throw new Error(privateMessage);
   if(args[0]==='s3api'){
    const op=args[1];assert.ok(['list-objects-v2','head-object','get-object'].includes(op));
    const file=args[args.indexOf('--cli-input-json')+1].slice('file://'.length),input=JSON.parse(await readFile(file,'utf8'));
    call.input=input;assert.equal(input.Bucket,'fixture-bucket');assert.equal(args.join(' ').includes('fixture-bucket'),false);assert.equal(args.join(' ').includes('backblazeb2'),false);
    assert.equal(opts.env.RESTIC_PASSWORD,undefined);assert.equal(opts.env.AWS_ENDPOINT_URL_S3,'https://s3.us-east-005.backblazeb2.com');
    if(op==='list-objects-v2'){lockCalls++;const locked=options.lock||(options.lockAfter&&lockCalls>1);return JSON.stringify({KeyCount:locked?1:0,Contents:locked?[{Key:privateMessage}]:[]});}
    if(op==='head-object')return JSON.stringify({ContentLength:options.tooLarge?70000:4});
    assert.equal(input.Key,'config');assert.equal(input.Range,'bytes=0-3');await writeFile(args.at(-1),'fake');return '{}';
   }
   assert.equal(opts.env.AWS_ENDPOINT_URL,undefined);assert.equal(opts.env.AWS_ENDPOINT_URL_S3,undefined);
   assert.deepEqual(args.slice(0,2),['--no-lock','--no-cache']);
   if(args[2]==='cat'){assert.deepEqual(args.slice(2),['cat','config']);return JSON.stringify({version:2,id:'a'.repeat(64)});}
   if(args[2]==='snapshots'){
    snapshotCalls++;return JSON.stringify([{id:(options.change&&snapshotCalls>1?'b':'a').repeat(64),time:'2026-12-28T07:58:00Z',tags:options.wrongTag?['other']:['dayweave-offsite'],hostname:privateMessage,paths:[privateMessage]}]);
   }
   assert.deepEqual(args,['--no-lock','--no-cache','check']);return privateMessage;
  };
  await fn({env,calls,reports,run,temp,execute:()=>verifyReadOnly({env,run,report:item=>reports.push(item)})});
  assert.deepEqual(await readdir(temp),['keep'],'only the new private workspace is removed');
 }finally{await rm(temp,{recursive:true,force:true});}
}

test('read-only verifier rejects missing confirmation, enabled scheduling and untrusted targets before tools run',async()=>{
 const base=environment(tmpdir());
 for(const change of [
  {B2_READONLY_CONFIRM_NO_WRITERS:'false'},{EXTERNAL_BACKUPS_ENABLED:'true'},
  {RESTIC_REPOSITORY:'s3:http://s3.us-east-005.backblazeb2.com/fixture-bucket'},
  {RESTIC_REPOSITORY:'s3:https://s3.us-east-005.backblazeb2.com.evil.test/fixture-bucket'},
  {RESTIC_REPOSITORY:repo+'?debug=1'},{RESTIC_REPOSITORY:repo+'/../other'},
  {AWS_DEFAULT_REGION:'other'},{AWS_ACCESS_KEY_ID:'bad\nkey'},{RESTIC_PASSWORD:'short'}
 ]){
  let called=false;await assert.rejects(verifyReadOnly({env:{...base,...change},run:async()=>{called=true;}}),ReadOnlyError);assert.equal(called,false);
 }
 assert.equal(configuration(base).bucket,'fixture-bucket');
});

test('successful synthetic run permits only API reads and fixed metadata/structure commands, with private outputs suppressed',async()=>{
 await fixture(async f=>{
  const result=await f.execute();assert.equal(result.status,'readonly_structure_verified');assert.equal(result.dataIntegrity,'not_checked');
  assert.deepEqual(f.calls.filter(c=>c.args[0]==='s3api').map(c=>c.args[1]),['list-objects-v2','head-object','get-object','list-objects-v2']);
  assert.deepEqual(f.calls.filter(c=>c.args[0]!=='s3api').map(c=>c.args[2]),['cat','snapshots','check','snapshots']);
  for(const call of f.calls){
   for(const forbidden of ['backup','restore','init','unlock','forget','prune','repair','--read-data','--read-data-subset','--insecure-tls'])assert.equal(call.args.includes(forbidden),false);
   for(const name of ['RESTIC_PASSWORD_COMMAND','RESTIC_HOST','AWS_PROFILE','HTTP_PROXY','NODE_OPTIONS','OFFSITE_DATABASE_URL','SUPABASE_SECRET_KEY'])assert.equal(call.env[name],undefined);
   assert.ok(call.env.AWS_CONFIG_FILE.startsWith(f.temp));assert.ok(call.env.AWS_SHARED_CREDENTIALS_FILE.startsWith(f.temp));
   assert.equal(call.args.join(' ').includes(f.env.RESTIC_PASSWORD),false);assert.equal(call.args.join(' ').includes(f.env.AWS_SECRET_ACCESS_KEY),false);
  }
  assert.deepEqual(f.reports.map(r=>r.stage),['api_read','metadata_authentication','structure']);
  assert.equal(f.reports[1].latestSnapshotTimeUtc,'2026-12-28T07:58:00.000Z');
  assert.equal(JSON.stringify({result,reports:f.reports}).includes(privateMessage),false);
 });
});

test('existing locks stop before config reads/restic and oversized config stops before GET',async()=>{
 await fixture(async f=>{await assert.rejects(f.execute(),{code:'concurrent_writer'});assert.equal(f.calls.length,1);assert.deepEqual(f.reports,[]);},{lock:true});
 await fixture(async f=>{await assert.rejects(f.execute(),{code:'response_invalid'});assert.equal(f.calls.length,2);assert.deepEqual(f.reports,[]);},{tooLarge:true});
});

test('snapshot changes and unexpected ownership tags cannot produce structural success',async()=>{
 await fixture(async f=>{await assert.rejects(f.execute(),{code:'repository_changed'});assert.equal(f.reports.some(r=>r.stage==='structure'),false);},{change:true});
 await fixture(async f=>{await assert.rejects(f.execute(),{code:'response_invalid'});assert.equal(f.calls.some(c=>c.args[2]==='check'),false);},{wrongTag:true});
 await fixture(async f=>{await assert.rejects(f.execute(),{code:'concurrent_writer'});assert.equal(f.reports.some(r=>r.stage==='structure'),false);},{lockAfter:true});
});

test('each tool failure preserves only a safe stage/code and removes its private workspace',async()=>{
 for(let failAt=1;failAt<=8;failAt++)await fixture(async f=>{
  await assert.rejects(f.execute(),error=>{assert.ok(error instanceof ReadOnlyError);assert.equal(error.code,'tool_failed');assert.equal(String(error).includes(privateMessage),false);assert.equal(JSON.stringify(error).includes(privateMessage),false);return true;});
 },{failAt});
});

test('real child-process wrapper never exposes raw diagnostic values, times out and bounds captured stdout',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'b2-tool-test-'));
 try{
  const file=join(temp,'fake-tool.mjs');await writeFile(file,`console.error('AccessDenied ${privateMessage}');process.exit(1);`);
  await assert.rejects(runTool(process.execPath,[file],{env:{},timeout:5000}),e=>e.code==='access_denied'&&!String(e).includes(privateMessage)&&!('diagnostic' in e));
  await writeFile(file,'setInterval(()=>{},1000);');await assert.rejects(runTool(process.execPath,[file],{env:{},timeout:100}),{code:'tool_timeout'});
  await writeFile(file,"process.stdout.write('x'.repeat(9*1024*1024));");await assert.rejects(runTool(process.execPath,[file],{env:{},timeout:5000}),{code:'tool_output_limit'});
 }finally{await rm(temp,{recursive:true,force:true});}
});

test('CLI rejects extra commands or flags before reading credentials or contacting a repository',()=>{
 for(const operation of ['backup','restore','--read-data','--repo=https://evil.test']){
  const r=spawnSync(process.execPath,['scripts/b2-readonly-check.js',operation],{encoding:'utf8',windowsHide:true,env:{}});
  assert.equal(r.status,1);assert.equal(r.stdout,'');assert.deepEqual(JSON.parse(r.stderr),{status:'failed',stage:'configuration',code:'configuration_invalid'});
 }
});

test('workflow is manual main-only, shares writer serialization and injects only four existing secrets into the last step',async()=>{
 const workflow=parse(await readFile('.github/workflows/b2-readonly-check.yml','utf8'));
 assert.deepEqual(Object.keys(workflow.on),['workflow_dispatch']);assert.equal(workflow.on.workflow_dispatch.inputs.no_other_writers.default,false);
 assert.deepEqual(workflow.permissions,{contents:'read'});assert.deepEqual(workflow.concurrency,{group:'external-backup','cancel-in-progress':false});
 const job=workflow.jobs.readonly;assert.equal(job.environment,'external-backup');assert.match(job.if,/workflow_dispatch/);assert.match(job.if,/refs\/heads\/main/);assert.match(job.if,/no_other_writers == true/);
 const secretSteps=job.steps.filter(s=>JSON.stringify(s).includes('secrets.'));assert.equal(secretSteps.length,1);assert.equal(secretSteps[0],job.steps.at(-1));
 assert.deepEqual(Object.values(secretSteps[0].env).filter(v=>String(v).includes('secrets.')).sort(),['${{ secrets.AWS_ACCESS_KEY_ID }}','${{ secrets.AWS_SECRET_ACCESS_KEY }}','${{ secrets.RESTIC_PASSWORD }}','${{ secrets.RESTIC_REPOSITORY }}'].sort());
 assert.equal(secretSteps[0].run,'node scripts/b2-readonly-check.js');
 const source=JSON.stringify(workflow);for(const forbidden of ['upload-artifact','actions/cache','test:offsite','offsite-backup.js','docker','OFFSITE_DATABASE_URL','OFFSITE_STORAGE_KEY'])assert.equal(source.includes(forbidden),false);
 const original=parse(await readFile('.github/workflows/offsite-backup.yml','utf8'));assert.equal(original.concurrency.group,workflow.concurrency.group);
});
