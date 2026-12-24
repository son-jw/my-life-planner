import {test} from 'node:test';import assert from 'node:assert/strict';import webpush from 'web-push';
import {createTodoPushHandler} from '../supabase/functions/todo-push/handler.js';
import {CloudStore} from '../site/src/store.js';
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`,url='https://aaaaaaaaaaaaaaaaaaaa.supabase.co',keys=webpush.generateVAPIDKeys(),deviceKeys=webpush.generateVAPIDKeys();
const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/synthetic',keys:{p256dh:deviceKeys.publicKey,auth:Buffer.alloc(16).toString('base64url')}};
const req=(b,token)=>new Request(url+'/functions/v1/todo-push',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(b)});
test('push worker rejects invalid/replayed jobs and records provider acceptance, expiry, failure and uncertainty',async()=>{
 for(const outcome of [201,410,503,'network','replay']){const finished=[];let sent=0;const brandedPush={...webpush,generateRequestDetails(s,p,o){const data=JSON.parse(p);assert.equal(data.title,'Dayweave 테스트 알림');assert.equal(data.tag,'mlp-test-'+id(1));assert.equal(o.topic,'mlp-test');return webpush.generateRequestDetails(s,p,o);}};const h=createTodoPushHandler({url,publicKey:'public',serviceKey:'server',push:brandedPush,fetcher:async(u,o)=>{
  if(u.endsWith('/mlp_push_claim'))return Response.json(outcome==='replay'?null:{kind:'test',day:'2026-12-23',subscription,keys,receipt_token:id(3)});
  if(u.endsWith('/mlp_push_finish')){finished.push(JSON.parse(o.body).result);return Response.json(true);}
  assert.equal(u,subscription.endpoint);sent++;assert.ok(o.body.length>0);assert.equal(o.redirect,'error');if(outcome==='network')throw Error('private provider secret');return new Response(null,{status:outcome});
 }});const r=await h(req({job_id:id(1),token:id(2)}));assert.ok(!(await r.text()).includes('private provider secret'));
 assert.equal(sent,outcome==='replay'?0:1);assert.deepEqual(finished,outcome==='replay'?[]:[outcome==='network'?'unknown':outcome===201?'accepted':outcome===410?'expired':'failed']);}
});
test('user request binds owner to Auth verified UUID, hides keys and requires gate; receipt is separate capability',async()=>{
 const seen=[];let allowed=true;const h=createTodoPushHandler({url,publicKey:'public',serviceKey:'server',push:webpush,fetcher:async(u,o)=>{
  if(u.endsWith('/auth/v1/user')){assert.equal(o.headers.Authorization,'Bearer user-jwt');return Response.json({id:id(7),email_confirmed_at:'2026-12-23',is_anonymous:false});}
  if(u.endsWith('/mlp_check_access'))return Response.json(allowed);
  if(u.endsWith('/mlp_push_user')){seen.push(JSON.parse(o.body));return Response.json({enabled:true});}
  if(u.endsWith('/mlp_push_receipt'))return Response.json(false);throw Error('unexpected request');
 }});
 assert.equal((await h(req({action:'status',device_id:id(70)}))).status,401);
 assert.equal((await h(req({action:'status',device_id:id(70),owner_id:id(8)},'user-jwt'))).status,200);assert.equal(seen[0].owner_id,id(7));
 allowed=false;assert.equal((await h(req({action:'register',device_id:id(70),subscription},'user-jwt'))).status,403);assert.equal(seen.length,1);
 assert.equal((await h(req({action:'receipt',job_id:id(1),receipt_token:id(2)}))).status,401);
});
test('persistent-session safety detects logout/account change before refresh without replacing new session',async()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};let calls=0;
 const s=new CloudStore({supabaseUrl:url,supabaseKey:'sb_publishable_fixture'},storage,async()=>{calls++;throw Error('must not request');});s.remember({user:{id:id(7)},access_token:'a',refresh_token:'r',expires_at:0});storage.removeItem(s.sessionKey);await assert.rejects(()=>s.token(true));assert.equal(calls,0);
 const other={user:{id:id(8)},access_token:'other',refresh_token:'other',expires_at:9999999999};storage.setItem(s.sessionKey,JSON.stringify(other));await assert.rejects(()=>s.token(true));assert.deepEqual(JSON.parse(storage.getItem(s.sessionKey)),other);
});
