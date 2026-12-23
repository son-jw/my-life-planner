import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDailyBackupHandler} from '../supabase/functions/daily-backup/handler.js';
import {CloudStore} from '../site/src/store.js';
import {backupFixture,fixtureId} from './backup-fixture.js';
const owner=fixtureId(7),job=fixtureId(70),token=fixtureId(71),path=`${owner}/2026-12-23/${job}.json`;
const json=(v,status=200)=>Response.json(v,{status});
const request=body=>new Request('https://edge.example.test',{method:'POST',body:JSON.stringify(body)});
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
test('daily handler accepts only bounded job requests and never uses client credentials',async()=>{
  let calls=0;const h=createDailyBackupHandler({url:'https://fixture.supabase.co',serviceKey:'server-fixture',fetcher:async()=>{calls++;return json(null);}});
  assert.equal((await h(new Request('https://edge.example.test'))).status,405);
  for(const b of [{},{job_id:job,token:'bad'},{job_id:job,token,padding:'x'.repeat(1100)}])assert.ok((await h(request(b))).status>=400);
  assert.equal(calls,0);assert.equal((await h(request({job_id:job,token}))).status,401);assert.equal(calls,1);
});
test('daily handler uploads snapshot before completion and deletes only acknowledged obsolete files',async()=>{
  const calls=[],old=fixtureId(69),oldPath=`${owner}/2026-12-01/${old}.json`;
  const h=createDailyBackupHandler({url:'https://fixture.supabase.co',serviceKey:'server-fixture',fetcher:async(url,opt)=>{
    calls.push({url,opt});assert.equal(opt.headers.apikey,'server-fixture');
    if(url.endsWith('/mlp_backup_claim'))return json({user_id:owner,object_path:path,payload:backupFixture()});
    if(url.endsWith('/mlp_backup_finish'))return json(true);
    if(url.endsWith('/mlp_backup_retention'))return json(JSON.parse(opt.body).removed?[]:[{id:old,object_path:oldPath}]);
    if(opt.method==='DELETE'){assert.deepEqual(JSON.parse(opt.body),{prefixes:[oldPath]});return json([{name:oldPath}]);}
    assert.equal(opt.headers['x-upsert'],'true');assert.equal(JSON.parse(opt.body).format,'my-life-planner/v1');return json({Key:path});
  }});
  const r=await h(request({job_id:job,token}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{completed:true,retention_pending:false});
  assert.equal(calls.length,6);assert.ok(calls[1].url.includes('/storage/v1/object/'));assert.ok(calls[2].url.endsWith('/mlp_backup_finish'));
});
test('upload failure is safe, finalize uncertainty is reported and retention failure preserves success',async()=>{
  for(const fail of ['upload','finish','retention']){
    const finishes=[],h=createDailyBackupHandler({url:'https://fixture.supabase.co',serviceKey:'server-fixture',fetcher:async(url,opt)=>{
      if(url.endsWith('/mlp_backup_claim'))return json({user_id:owner,object_path:path,payload:backupFixture()});
      if(url.endsWith('/mlp_backup_finish')){const b=JSON.parse(opt.body);finishes.push(b);return json(fail!=='finish');}
      if(url.endsWith('/mlp_backup_retention'))return json({private:'must-not-leak'},500);
      return json(fail==='upload'?{message:'secret-server-message'}:{Key:path},fail==='upload'?500:200);
    }});
    const response=await h(request({job_id:job,token})),body=await response.text();assert.ok(!body.includes('secret-server-message'));
    assert.equal(response.status,fail==='retention'?200:500);assert.ok(finishes.length>=1);
    if(fail==='upload')assert.equal(finishes[0].failure,'upload_failed');
  }
});
test('cloud backup list/download uses authenticated private Storage and rejects foreign paths, missing/corrupt files',async()=>{
  const calls=[],b=backupFixture();let mode='ok';const s=new CloudStore({supabaseUrl:'https://fixture.supabase.co',supabaseKey:'sb_publishable_fixture'},memory(),async(url,opt)=>{
    calls.push(url);assert.equal(opt.headers.Authorization,'Bearer fixture-jwt');
    if(url.includes('id=eq.'))return json(mode==='missing'?[]:[{id:job,object_path:mode==='foreign'?path.replace(owner,fixtureId(99)):path}]);
    if(url.includes('/mlp_backups?'))return json(url.includes('status=neq.complete')?[{id:fixtureId(72),status:'failed',backup_day:'2026-12-23'}]:[{id:job,status:'complete',backup_day:'2025-01-01'}]);
    assert.ok(url.endsWith('/storage/v1/object/authenticated/mlp-daily-backups/'+path));return json(mode==='corrupt'?{bad:true}:b);
  });
  s.remember({user:{id:owner},access_token:'fixture-jwt',refresh_token:'fixture-refresh',expires_at:9999999999});
  const listed=await s.listServerBackups();assert.equal(listed.length,2);assert.equal(listed[0].status,'failed');assert.equal(listed[1].status,'complete','old successful files stay visible despite newer failures');assert.deepEqual(await s.downloadServerBackup(job),b);
  for(mode of ['missing','foreign','corrupt'])await assert.rejects(()=>s.downloadServerBackup(job),/백업을 내려받지 못했습니다/);
  await assert.rejects(()=>s.downloadServerBackup('not-a-uuid'));assert.ok(calls.every(url=>!url.includes('signed')));
});
