// Actual restored LOCAL PostgreSQL only. Every migration/test mutation rolls back.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Client} from 'pg';
import {loadLab} from '../scripts/local-recovery-config.js';
import {localDb} from '../scripts/local-recovery-restore.js';
let db,checks=0;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
try{
 const lab=await loadLab();assert.ok(lab.restored);
 db=new Client(localDb(lab));await db.connect();
 assert.equal((await db.query('select id from dayweave_recovery_guard.instance')).rows[0]?.id,lab.id);
 const snapshot=async()=>hash((await db.query("select (select jsonb_agg(to_jsonb(d) order by id) from mlp_private.push_devices d) devices,(select jsonb_agg(to_jsonb(c)) from mlp_private.push_configuration c) config")).rows);
 const before=await snapshot();await db.query('begin');
 const migration=await readFile(new URL('../supabase/migrations/20261229020000_todo_push_time.sql',import.meta.url),'utf8');
 await db.query(migration.replace(/^begin;\s*$/m,'').replace(/^commit;\s*$/m,''));
 const device=(await db.query('select id,user_id from mlp_private.push_devices where id=any($1::uuid[])',[Object.values(lab.localPushDevices||{})])).rows[0];assert.ok(device);
 const rpc=async(name,args)=>(await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args)).rows[0].result;
 const denied=async fn=>{await db.query('savepoint denied');let rejected=false;try{await fn();}catch{rejected=true;await db.query('rollback to savepoint denied');}await db.query('release savepoint denied');assert.ok(rejected);checks++;};
 await db.query('set local role service_role');
 const state=await rpc('mlp_push_user',[device.user_id,device.id,'status']);assert.equal(state.daily_minute,480);assert.equal(state.schedule_supported,false);checks++;
 await denied(()=>rpc('mlp_push_schedule',[device.user_id,device.id,300]));
 await db.query('reset role');await db.query('update mlp_private.push_configuration set custom_schedule_enabled=true');await db.query('set local role service_role');
 for(const minute of [300,480,275]){assert.equal((await rpc('mlp_push_schedule',[device.user_id,device.id,minute])).daily_minute,minute);checks++;}
 for(const minute of [-1,1440,null])await denied(()=>rpc('mlp_push_schedule',[device.user_id,device.id,minute]));
 const foreign=lab.originalUserIds.find(id=>id!==device.user_id);assert.ok(foreign);
 await denied(()=>rpc('mlp_push_schedule',[foreign,device.id,300]));
 assert.equal((await rpc('mlp_push_user',[device.user_id,device.id,'status'])).daily_minute,275);checks++;
 for(const role of ['anon','authenticated']){
  await db.query('set local role '+role);
  await denied(()=>rpc('mlp_push_schedule',[device.user_id,device.id,300]));
  await denied(()=>db.query('select daily_minute from mlp_private.push_devices'));
 }
 await db.query('rollback');assert.equal(await snapshot(),before);checks++;
 console.log(`PASS: ${checks} actual local PostgreSQL migration/owner/ACL/time checks; all changes rolled back, original push data/config unchanged; no cron or push send.`);
}catch{console.error('FAIL: local push time verification; private diagnostics withheld.');process.exitCode=1;}
finally{if(db){await db.query('rollback').catch(()=>{});await db.end();}}
