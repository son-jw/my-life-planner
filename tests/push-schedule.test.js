import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pushMinute,pushTime,taskReminderMinute,defaultPushMinute,clockTime,koreanPushTime} from '../site/src/push-schedule.js';
import {createTodoPushHandler} from '../supabase/functions/todo-push/handler.js';
import {savePushTime} from '../site/src/pwa.js';

test('push time roundtrips every minute and rejects malformed/out-of-range input',()=>{
 for(let minute=0;minute<1440;minute++)assert.equal(pushMinute(pushTime(minute)),minute);
 assert.equal(pushMinute('05:00'),300);assert.equal(pushMinute('08:00'),480);
 for(const value of ['5:00','24:00','08:60','08:00:01','<script>',null])assert.throws(()=>pushMinute(value));
 for(const value of [-1,1440,1.5,'300',null])assert.throws(()=>pushTime(value));
});

test('optional task time stays unset and an empty default becomes 08:00',()=>{
 assert.equal(taskReminderMinute(''),null);assert.equal(taskReminderMinute('05:00'),300);
 assert.equal(defaultPushMinute(''),480);assert.equal(defaultPushMinute('05:00'),300);
});

test('explicit Korean morning/afternoon preserves all minutes including midnight and noon',()=>{
 for(let minute=0;minute<1440;minute++){
  const hour=Math.floor(minute/60);
  assert.equal(clockTime(hour<12?'am':'pm',hour%12||12,String(minute%60).padStart(2,'0')),pushTime(minute));
 }
 assert.equal(clockTime('','12','00'),'');
 assert.equal(koreanPushTime(300),'오전 5:00 (05:00)');
 assert.equal(koreanPushTime(1020),'오후 5:00 (17:00)');
 assert.equal(koreanPushTime(0),'오전 12:00 (00:00)');
 assert.equal(koreanPushTime(720),'오후 12:00 (12:00)');
 for(const parts of [['AM','5','00'],['am','0','00'],['pm','13','00'],['am','5','60']])assert.throws(()=>clockTime(...parts));
});

test('default time save verifies the write reply and subsequent server state without changing subscriptions',async t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),values=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}});
 t.after(()=>original?Object.defineProperty(globalThis,'localStorage',original):delete globalThis.localStorage);
 for(const mode of ['ok','wrong-write','wrong-read','empty']){
  const calls=[],expected=mode==='empty'?480:300,cloud={user:{id:'fixture-owner'},pushRequest:async(action,device,body)=>{
   calls.push(action);assert.match(device,/^[a-f0-9-]{36}$/);
   if(action==='schedule'){assert.equal(body.daily_minute,expected);return {daily_minute:mode==='wrong-write'?480:expected};}
   assert.equal(action,'status');return {daily_minute:mode==='wrong-read'?480:expected};
  }};
  if(mode.startsWith('wrong'))await assert.rejects(()=>savePushTime(cloud,'05:00'));
  else assert.equal((await savePushTime(cloud,mode==='empty'?'':'05:00')).daily_minute,expected);
  assert.ok(calls.every(action=>['schedule','status'].includes(action)));
 }
});

test('push schedule Edge binds owner to authenticated account and rejects invalid time before mutation',async()=>{
 const owner='00000000-0000-0000-0000-000000000007',device='00000000-0000-0000-0000-000000000070';
 let allowed=true;const calls=[];
 const handler=createTodoPushHandler({url:'https://fixture.supabase.co',publicKey:'fixture-public',serviceKey:'fixture-service',fetcher:async(url,options)=>{
  if(url.endsWith('/auth/v1/user'))return Response.json({id:owner,email_confirmed_at:'2026-12-29',is_anonymous:false});
  if(url.endsWith('/mlp_check_access'))return Response.json(allowed);
  if(url.endsWith('/mlp_push_schedule')){calls.push(JSON.parse(options.body));return Response.json({daily_minute:300});}
  throw Error('unexpected request');
 }});
 const request=minute=>new Request('https://fixture.supabase.co/functions/v1/todo-push',{method:'POST',headers:{Authorization:'Bearer fixture-user','Content-Type':'application/json'},body:JSON.stringify({action:'schedule',device_id:device,owner_id:device,daily_minute:minute})});
 assert.equal((await handler(request(300))).status,200);assert.deepEqual(calls,[{owner_id:owner,device,minute:300}]);
 for(const minute of [-1,1440,300.5,'300',null])assert.equal((await handler(request(minute))).status,400);
 allowed=false;assert.equal((await handler(request(480))).status,403);assert.equal(calls.length,1);
});
