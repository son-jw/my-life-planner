import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pushMinute,pushTime} from '../site/src/push-schedule.js';
import {createTodoPushHandler} from '../supabase/functions/todo-push/handler.js';

test('push time roundtrips every minute and rejects malformed/out-of-range input',()=>{
 for(let minute=0;minute<1440;minute++)assert.equal(pushMinute(pushTime(minute)),minute);
 assert.equal(pushMinute('05:00'),300);assert.equal(pushMinute('08:00'),480);
 for(const value of ['5:00','24:00','08:60','08:00:01','<script>',null])assert.throws(()=>pushMinute(value));
 for(const value of [-1,1440,1.5,'300',null])assert.throws(()=>pushTime(value));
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
