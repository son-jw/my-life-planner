import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankData,TABLES} from '../site/src/core.js';
import {parseBackup,validateBackup,makeBackup,planRestore,restoreId,MAX_BACKUP_BYTES} from '../site/src/backup.js';
import {DemoStore,CloudStore} from '../site/src/store.js';
import {backupFixture,fixtureId} from './backup-fixture.js';
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const clone=x=>JSON.parse(JSON.stringify(x));

test('v1 round-trip keeps content and references, strips ownership and accepts old timestamps',()=>{
  const backup=backupFixture(),data=clone(backup.data);
  for(const rows of Object.values(data))for(const r of rows)Object.assign(r,{user_id:'not-exported',access_token:'not-exported',created_at:'2026-12-22T00:00:00Z'});
  const exported=makeBackup(data);
  assert.ok(!JSON.stringify(exported).includes('not-exported'));
  assert.deepEqual(parseBackup('\uFEFF'+JSON.stringify(exported)).data,backup.data);
});
test('task reminder times survive backup roundtrip and old backups stay valid',()=>{
 const backup=backupFixture();backup.data.tasks[0].reminder_minute=300;
 assert.equal(parseBackup(JSON.stringify(makeBackup(backup.data))).data.tasks[0].reminder_minute,300);
 for(const value of [-1,1440,300.5,'300']){const bad=backupFixture();bad.data.tasks[0].reminder_minute=value;assert.throws(()=>validateBackup(bad));}
 const missing=backupFixture();missing.data.tasks[0].reminder_minute=300;missing.data.tasks[0].due_date=null;assert.throws(()=>validateBackup(missing));
 assert.equal(validateBackup(backupFixture()).data.tasks[0].reminder_minute,undefined);
});

test('invalid format, types, owner/auth fields, duplicate IDs/dates and dangling links are rejected',()=>{
  const mutations=[
    b=>b.format='other/v1',b=>delete b.data.events,b=>b.data.extra=[],b=>b.data.tasks[0].user_id=fixtureId(99),
    b=>b.access_token='never-read',b=>b.data.goals[0].title={},b=>b.data.goals[0].progress=1.5,
    b=>b.data.tasks[0].priority_order=1000,b=>b.data.tasks[0].goal_id=fixtureId(99),b=>b.data.habit_logs[0].habit_id=fixtureId(99),
    b=>b.data.events[0].event_date='2026-02-30',b=>b.data.events[0].event_time='27:00',b=>b.data.habits[0].active='false',
    b=>b.data.diary_entries[0].mood='foreign',b=>b.data.tasks.push(clone(b.data.tasks[0])),
    b=>b.data.diary_entries.push({...b.data.diary_entries[0],id:fixtureId(55)}),b=>b.data.habit_logs.push({...b.data.habit_logs[0],id:fixtureId(56)}),
    b=>b.exported_at='bad',b=>b.data.goals[0].target_date='2020-01-01'
  ];
  for(const mutate of mutations){const b=backupFixture();mutate(b);assert.throws(()=>validateBackup(b),{code:'backup_invalid'});}
  assert.throws(()=>parseBackup('{bad'),{code:'backup_invalid'});
  assert.throws(()=>parseBackup(JSON.stringify(backupFixture()).replace('"title":','"__proto__":{},"title":')),{code:'backup_invalid'});
});
test('file and row limits reject before restore, while empty backups remain valid',()=>{
  assert.throws(()=>parseBackup(' '.repeat(MAX_BACKUP_BYTES+1)),{code:'backup_invalid'});
  const b=backupFixture();b.data.events=Array(10001).fill(b.data.events[0]);assert.throws(()=>validateBackup(b),{code:'backup_invalid'});
  assert.deepEqual(validateBackup({...backupFixture(),data:blankData()}).data,blankData());
});
test('merge preview preserves existing IDs/date conflicts and maps dependent rows to retained parents',async()=>{
  const backup=backupFixture(),current=blankData();
  current.goals=[{...backup.data.goals[0],title:'현재 목표 유지'}];
  current.diary_entries=[{...backup.data.diary_entries[0],id:fixtureId(80),body:'현재 일기 유지'}];
  const before=clone(current),plan=await planRestore(backup,current,'demo');
  assert.equal(plan.added,4);assert.equal(plan.skipped,2);assert.equal(plan.rows.tasks[0].goal_id,current.goals[0].id);
  assert.equal(plan.rows.habit_logs[0].habit_id,plan.rows.habits[0].id);assert.deepEqual(current,before);
});
test('restoring twice after edits is idempotent and IDs differ between users',async()=>{
  const backup=backupFixture(),first=await planRestore(backup,blankData(),'user-a');
  first.rows.goals[0].title='복원 이후 편집';
  const again=await planRestore(backup,first.rows,'user-a');assert.equal(again.added,0);assert.equal(again.skipped,6);
  assert.notEqual(await restoreId('user-a','goals',fixtureId(1)),await restoreId('user-b','goals',fixtureId(1)));
});
test('demo restore commits all six tables once, preserves old data, and quota failure leaves it unchanged',async()=>{
  const mem=memory(),demo=new DemoStore(mem);await demo.load();const before=await demo.load();
  const result=await demo.restoreBackup(backupFixture());assert.equal(Object.values(result.counts).reduce((n,c)=>n+c.added,0),6);
  const restored=await demo.load();for(const t of TABLES)assert.equal(restored[t].length,before[t].length+1);
  assert.equal(Object.values((await demo.restoreBackup(backupFixture())).counts).reduce((n,c)=>n+c.added,0),0);
  const frozen=clone(await demo.load());mem.setItem=()=>{throw Object.assign(Error('quota'),{name:'QuotaExceededError'});};
  const next=backupFixture();next.data.events[0].id=fixtureId(77);
  await assert.rejects(()=>demo.restoreBackup(next),{name:'QuotaExceededError'});assert.deepEqual(await demo.load(),frozen);
});
test('cloud restore uses a single owner-free RPC, validates first, and sanitizes failure',async()=>{
  const calls=[],cloud=new CloudStore({supabaseUrl:'https://backup-test.supabase.co',supabaseKey:'sb_publishable_test'},memory(),async(url,opts)=>{
    calls.push([url,opts]);return Response.json({counts:Object.fromEntries(TABLES.map(t=>[t,{added:1,skipped:0}]))});
  });
  cloud.remember({user:{id:fixtureId(90)},access_token:'fixture-token',refresh_token:'fixture-refresh',expires_at:9999999999});
  const b=backupFixture(),invalid=clone(b);invalid.data.tasks[0].user_id='forged';
  await assert.rejects(()=>cloud.restoreBackup(invalid),{code:'backup_invalid'});assert.equal(calls.length,0);
  await cloud.restoreBackup(b);assert.equal(calls.length,1);assert.equal(calls[0][0],cloud.url+'/rest/v1/rpc/mlp_restore_backup');
  assert.deepEqual(Object.keys(JSON.parse(calls[0][1].body)),['payload']);assert.equal(calls[0][1].headers.Authorization,'Bearer fixture-token');
  cloud.fetcher=async()=>Response.json({message:'private record body must not escape'},{status:500});
  await assert.rejects(()=>cloud.restoreBackup(b),e=>e.code==='backup_restore_failed'&&!e.message.includes('private record'));
});

test('demo detects a concurrent change while preparing restore instead of losing it',async()=>{
  const mem=memory(),demo=new DemoStore(mem);await demo.load();const get=mem.getItem.bind(mem);let reads=0;
  mem.getItem=key=>{if(key==='mlp.demo.v1'&&++reads===3){const current=JSON.parse(get(key));current.goals.push({id:fixtureId(555),title:'다른 탭의 새 기록'});mem.setItem(key,JSON.stringify(current));}return get(key);};
  await assert.rejects(()=>demo.restoreBackup(backupFixture()),/기록이 변경/);
  assert.ok((await demo.load()).goals.some(r=>r.id===fixtureId(555)));assert.equal((await demo.load()).events.length,1);
});

test('TODO preview flag survives export/validation and invalid privacy values are rejected',()=>{const b=backupFixture();b.data.tasks[0].push_preview=true;assert.equal(validateBackup(b).data.tasks[0].push_preview,true);assert.equal(makeBackup(b.data).data.tasks[0].push_preview,true);b.data.tasks[0].push_preview='true';assert.throws(()=>validateBackup(b));});
