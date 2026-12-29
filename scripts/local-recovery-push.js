// Exercise the production handler/DB RPCs with a NEW local browser device only.
// The scheduler is deliberately not replayed and no copied device is enabled.
import {Client} from 'pg';
import {randomUUID} from 'node:crypto';
import webpush from 'web-push';
import {createTodoPushHandler} from '../supabase/functions/todo-push/handler.js';
import {API,saveLab,assertLocalLab} from './local-recovery-config.js';
import {localDb} from './local-recovery-restore.js';
import {BackupError} from './offsite-backup.js';
const handler=lab=>createTodoPushHandler({url:API,publicKey:lab.env.ANON_KEY,serviceKey:lab.env.SERVICE_ROLE_KEY,push:webpush});
export async function localPushTest(lab,actor,subscription){
 assertLocalLab(lab);
 const db=new Client(localDb(lab));await db.connect();let job;
 try{
  if((await db.query('select id from dayweave_recovery_guard.instance')).rows[0]?.id!==lab.id)throw new BackupError('local_marker_mismatch');
  lab.localPushDevices??={};
  const device=lab.localPushDevices[actor]||randomUUID();
  await db.query('select public.mlp_push_user($1,$2,$3,$4)',[actor,device,'register',subscription]);
  lab.localPushDevices[actor]=device;
  // Only this explicit test job is created. No endpoint validation, cron, RLS
  // or production SQL is relaxed to support loopback delivery.
  job=(await db.query("insert into mlp_private.push_jobs(device_id,kind) values($1,'test') returning id,token,receipt_token",[device])).rows[0];
 }finally{await db.end();}
 const entry={id:job.id,token:job.receipt_token,actor,at:new Date().toISOString(),displayed:false,clicked:false};
 lab.pushSent.push(entry);await saveLab(lab);
 const r=await handler(lab)(new Request(API+'/functions/v1/todo-push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({job_id:job.id,token:job.token})}));
 const b=await r.json();entry.accepted=r.ok&&b.result==='accepted';entry.failed=!entry.accepted;await saveLab(lab);
 if(!entry.accepted)throw new BackupError('local_push_send_failed');
 return {sent:true};
}
export async function localPushReceipt(lab,entry,kind){
 const r=await handler(lab)(new Request(API+'/functions/v1/todo-push',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'receipt',job_id:entry.id,receipt_token:entry.token})}));
 if(r.status===401)throw new BackupError('local_push_receipt_denied');
 if(!r.ok||(await r.json()).recorded!==true)throw new BackupError('local_push_receipt_failed');
 entry[kind]=true;await saveLab(lab);
 return {recorded:true};
}
