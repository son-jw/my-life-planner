import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connection,storageURL,storageHeaders,downloadObject,verifyFiles,resticOptions,FORMAT,sha256,fullVerificationDue,uploadAndVerify,verifyUploadedSnapshot,toolFailureCode,normalizedCatalog} from '../scripts/offsite-backup.js';

const ref='a'.repeat(20),pass='fixture-password-not-a-secret';
const key='sb_'+'secret_fixture-not-a-real-key';
test('default ACL comparison ignores array ordering but retains principals, grantors and grant options',()=>{
 const a={defaults:[{defaclacl:'{owner=arwdDxtm/owner,reader=r/owner}'}]},b={defaults:[{defaclacl:'{reader=r/owner,owner=arwdDxtm/owner}'}]};
 assert.deepEqual(normalizedCatalog(a),normalizedCatalog(b));
 assert.equal(typeof a.defaults[0].defaclacl,'string','comparison never mutates the signed manifest reference');
 for(const acl of ['{owner=arwdDxtm/owner,reader=r*/owner}','{owner=arwdDxtm/owner,reader=r/other}','{owner=arwdDxtm/owner,PUBLIC=r/owner}'])assert.notDeepEqual(normalizedCatalog(a),normalizedCatalog({defaults:[{defaclacl:acl}]}));
 const grants=[['owner','PUBLIC','USAGE',false],['owner','anon','USAGE',false]];
 assert.deepEqual(normalizedCatalog({schemas:[{acl:grants}]}),normalizedCatalog({schemas:[{acl:[...grants].reverse()}]}));
 const changed=structuredClone(grants);changed[0][3]=true;
 assert.notDeepEqual(normalizedCatalog({schemas:[{acl:grants}]}),normalizedCatalog({schemas:[{acl:changed}]}));
});
test('repository failure diagnostics expose categories without private stderr',()=>{
 for(const [message,expected] of [['Endpoint url cannot have fully qualified paths.','s3_endpoint_invalid'],['SignatureDoesNotMatch fixture-private-endpoint','s3_signature_mismatch'],['AccessDenied fixture-private-key','s3_access_denied'],['no such host fixture-private-name','network_dns_failed']]){
  const result=toolFailureCode(message);assert.equal(result,expected);assert.ok(!result.includes('fixture-private'));
 }
});
test('offsite Storage accepts a new server secret via apikey only, refusing legacy and public credentials',async()=>{
 assert.deepEqual(storageHeaders(key),{apikey:key});
 for(const value of [undefined,'', 'sb_publishable_fixture','anon','eyJ.fixture.signature',key+'\n'])assert.throws(()=>storageHeaders(value),/supabase_secret_key_required/);
 let requests=0;
 await assert.rejects(downloadObject({base:'https://example.test',key:'sb_publishable_fixture',object:{metadata:{size:0}},destination:'unused',fetcher:async()=>{requests++;}}),/supabase_secret_key_required/);
 assert.equal(requests,0,'invalid keys fail before a request or file write');
 const dir=await mkdtemp(join(tmpdir(),'offsite-key-'));
 try{
  await downloadObject({base:'https://example.test',key,object:{bucket_id:'private',name:'file',metadata:{size:4,eTag:'fixture'}},destination:join(dir,'object'),fetcher:async(url,options)=>{
   const h=new Headers(options.headers);assert.equal(h.get('apikey'),key);assert.equal(h.has('Authorization'),false);assert.equal(h.get('If-Match'),'fixture');assert.equal(options.redirect,'error');return new Response('test');
  }});
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('offsite source is restricted to the intended session connection with verified TLS',()=>{
 const c=connection(`postgres://postgres:${pass}@db.${ref}.supabase.co:5432/postgres?sslmode=verify-full`,{projectRef:ref});
 assert.equal(c.ssl.rejectUnauthorized,true);
 for(const u of [`postgres://postgres:${pass}@127.0.0.1/postgres`,`postgres://postgres:${pass}@db.${'b'.repeat(20)}.supabase.co/postgres`,`postgres://postgres.${ref}:${pass}@aws.pooler.supabase.com:6543/postgres`,`postgres://postgres:${pass}@db.${ref}.supabase.co/postgres?sslmode=require`])assert.throws(()=>connection(u,{projectRef:ref}));
 assert.equal(connection(`postgres://postgres:${pass}@127.0.0.1:5555/postgres`,{fixture:true}).ssl,false);
 assert.throws(()=>connection(`postgres://postgres:${pass}@example.com/postgres`,{fixture:true}));
});
test('Storage paths cannot normalize into another bucket or API route',()=>{
 for(const n of ['../secret','a/../secret','/abs','a//b','a\\b'])assert.throws(()=>storageURL('https://example.test','bucket',n));
 assert.equal(storageURL('https://example.test','bucket','owner/한 글.json'),'https://example.test/storage/v1/object/authenticated/bucket/owner/%ED%95%9C%20%EA%B8%80.json');
});
test('missing objects, redirects and mismatched lengths fail rather than a partial success',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'offsite-unit-'));
 try{
  const object={bucket_id:'bucket',name:'a.json',metadata:{size:4}};
  await assert.rejects(downloadObject({base:'https://example.test',key,object,destination:join(temp,'one'),fetcher:async()=>new Response('',{status:404})}),/storage_download_failed/);
  await assert.rejects(downloadObject({base:'https://example.test',key,object,destination:join(temp,'two'),fetcher:async(u,o)=>{assert.equal(o.redirect,'error');return new Response('abc');}}),/storage_size_mismatch/);
  await assert.rejects(downloadObject({base:'https://example.test',key,object,destination:join(temp,'three'),fetcher:async()=>new Response('abcde')}),/storage_size_mismatch/);
 }finally{await rm(temp,{recursive:true,force:true});}
});
test('recovery rejects corrupt payloads and path traversal before running any SQL',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'offsite-unit-'));
 try{
  await writeFile(join(dir,'database.dump'),'fixture');
  const manifest={format:FORMAT,objects:[],files:[{path:'database.dump',size:7,sha256:await sha256(join(dir,'database.dump'))}]};
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest));await verifyFiles(dir);
  await writeFile(join(dir,'database.dump'),'changed');await assert.rejects(verifyFiles(dir),/backup_integrity_failed/);
  manifest.files[0].path='../database.dump';await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest));await assert.rejects(verifyFiles(dir),/invalid_manifest_path/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('repository encryption is required and HTTP repositories are refused',()=>{
 assert.throws(()=>resticOptions({RESTIC_REPOSITORY:'s3:https://example.test/private',RESTIC_PASSWORD:'short'}));
 assert.throws(()=>resticOptions({RESTIC_REPOSITORY:'s3:http://example.test/private',RESTIC_PASSWORD:pass}));
 assert.equal(resticOptions({RESTIC_REPOSITORY:'s3:https://example.test/private',RESTIC_PASSWORD:pass}).bin,'restic');
 assert.throws(()=>resticOptions({RESTIC_REPOSITORY:'s3:https://s3.us-west-004.backblazeb2.com/private',RESTIC_PASSWORD:pass}),/b2_bucket_region_required/);
});
test('automatic content verification runs on the first KST day, with explicit overrides',()=>{
 assert.equal(fullVerificationDue('auto',new Date('2026-12-31T14:59:59Z')),false);
 assert.equal(fullVerificationDue('auto',new Date('2026-12-31T15:00:00Z')),true);
 assert.equal(fullVerificationDue('auto',new Date('2027-01-01T15:00:00Z')),false);
 assert.equal(fullVerificationDue('true',new Date('2027-01-20T00:00:00Z')),true);
 assert.equal(fullVerificationDue('false',new Date('2027-01-01T00:00:00Z')),false);
 assert.throws(()=>fullVerificationDue('yes'));
});
test('daily uploads check metadata without content downloads, restore calls or pruning',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'offsite-unit-')),calls=[];
 try{
  await writeFile(join(dir,'manifest.json'),JSON.stringify({id:'fixture'}));
  const options={bin:'fixture-restic',env:{},run:async(bin,args)=>{calls.push(args);return args[0]==='backup'?JSON.stringify({message_type:'summary',snapshot_id:'abcd1234'}):'';}};
  const snapshot=await uploadAndVerify(dir,options);
  assert.equal(await verifyUploadedSnapshot(snapshot,join(dir,'unused'),options,'fixture',false),'metadata_checked');
  assert.deepEqual(calls.map(a=>a[0]),['cat','backup','check']);
  assert.ok(!calls.flat().some(a=>['--read-data','restore','forget','prune'].includes(a)));
 }finally{await rm(dir,{recursive:true,force:true});}
});
