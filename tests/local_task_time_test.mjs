// Real LOCAL restored PostgreSQL. All schema/data/claim changes roll back.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {loadLab} from '../scripts/local-recovery-config.js';
import {localDb} from '../scripts/local-recovery-restore.js';
let db,checks=0;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
try{
 const lab=await loadLab();assert.ok(lab.restored);db=new Client(localDb(lab));await db.connect();
 assert.equal((await db.query('select id from dayweave_recovery_guard.instance')).rows[0]?.id,lab.id);
 const snapshot=async()=>hash((await db.query("select(select jsonb_agg(to_jsonb(t) order by id) from public.tasks t) tasks,(select jsonb_agg(to_jsonb(d) order by id) from mlp_private.push_devices d) devices,(select jsonb_agg(to_jsonb(c)) from mlp_private.push_configuration c) config,(select jsonb_agg(to_jsonb(j) order by id) from mlp_private.push_jobs j) jobs")).rows);
 const before=await snapshot();await db.query('begin');
 for(const name of ['20261229020000_todo_push_time','20261229024139_task_reminder_times']){
  const sql=await readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
  await db.query(sql.replace(/^begin;\s*$/m,'').replace(/^commit;\s*$/m,''));
 }
 const device=(await db.query('select id,user_id from mlp_private.push_devices where id=any($1::uuid[])',[Object.values(lab.localPushDevices||{})])).rows[0];assert.ok(device);
 const denied=async fn=>{await db.query('savepoint denied');let rejected=false;try{await fn();}catch{rejected=true;await db.query('rollback to savepoint denied');}await db.query('release savepoint denied');assert.ok(rejected);checks++;};
 await db.query('set local role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,true)",[device.user_id]);
 const task=(await db.query("insert into public.tasks(title,due_date,reminder_minute,push_preview) values('fixture local task reminder',(now() at time zone 'Asia/Seoul')::date,300,true) returning id,reminder_minute")).rows[0];assert.equal(task.reminder_minute,300);checks++;
 await denied(()=>db.query('update public.tasks set reminder_minute=1440 where id=$1',[task.id]));
 await denied(()=>db.query("insert into public.tasks(title,reminder_minute) values('fixture invalid date',300)"));
 const today=(await db.query("select (now() at time zone 'Asia/Seoul')::date::text d")).rows[0].d;
 const payload={format:'my-life-planner/v1',exported_at:new Date().toISOString(),data:{goals:[],tasks:[{id:randomUUID(),title:'fixture timed backup',due_date:today,reminder_minute:305}],events:[],diary_entries:[],habits:[],habit_logs:[]}};
 await db.query('select public.mlp_restore_backup($1)',[payload]);assert.equal((await db.query("select reminder_minute from public.tasks where title='fixture timed backup'")).rows[0].reminder_minute,305);checks++;
 await denied(()=>db.query("select mlp_private.queue_todo_push_slot(null,'daily',300)"));
 await db.query('reset role');
 const job=(await db.query("insert into mlp_private.push_jobs(device_id,kind,schedule_minute) values($1,'daily',300) returning id,token",[device.id])).rows[0];
 await denied(()=>db.query("insert into mlp_private.push_jobs(device_id,kind,schedule_minute) values($1,'daily',300)",[device.id]));
 await db.query('set local role service_role');const claim=(await db.query('select public.mlp_push_claim($1,$2) result',[job.id,job.token])).rows[0].result;
 assert.equal(claim.schedule_minute,300);assert.ok(claim.preview_body.includes('fixture local task reminder'));assert.ok(!claim.preview_body.includes('fixture timed backup'));checks++;
 await db.query('rollback');assert.equal(await snapshot(),before);checks++;
 console.log(`PASS: ${checks} actual local PostgreSQL task-time/backup/ACL/slot checks; all schema/data changes rolled back, original task/subscription/key/job data unchanged; no queue HTTP, cron or push send.`);
}catch{console.error('FAIL: local task-time verification; private diagnostics withheld.');process.exitCode=1;}
finally{if(db){await db.query('rollback').catch(()=>{});await db.end();}}
