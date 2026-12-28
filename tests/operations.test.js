import {test} from 'node:test';import assert from 'node:assert/strict';
import webpush from 'web-push';
import {createOperationsHandler} from '../supabase/functions/ops-alerts/handler.js';
import {operationsMarkup} from '../site/src/operations.js';
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`,url='https://aaaaaaaaaaaaaaaaaaaa.supabase.co';
const req=(input,token)=>new Request(url+'/functions/v1/ops-alerts',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(input)});
test('operations API uses verified Auth actor, rejects regular users and never accepts client admin metadata',async()=>{
 let deny=false,calls=0;const h=createOperationsHandler({url,publicKey:'public',serviceKey:'server',fetcher:async(u,o)=>{
  if(u.endsWith('/auth/v1/user'))return Response.json({id:id(7),email_confirmed_at:'2026-12-28',is_anonymous:false});
  assert.ok(u.endsWith('/mlp_ops_user'));const b=JSON.parse(o.body);assert.equal(b.actor,id(7));assert.equal(o.headers.Authorization,'Bearer server');calls++;return Response.json(deny?{message:'private detail'}:{checks:[]},{status:deny?403:200});
 }});assert.equal((await h(req({action:'status'}))).status,401);assert.equal(calls,0);
 assert.equal((await h(req({action:'status',actor:id(8),is_admin:true},'user-jwt'))).status,200);deny=true;
 const denied=await h(req({action:'status'},'user-jwt'));assert.equal(denied.status,403);assert.ok(!(await denied.text()).includes('private detail'));
 assert.equal((await h(req({action:'scan'},'user-jwt'))).status,400);
});
test('operations push has no user records, bounded provider transport, safe failure states and replay rejection',async()=>{
 const keys=webpush.generateVAPIDKeys(),device=webpush.generateVAPIDKeys(),sub={endpoint:'https://fcm.googleapis.com/fcm/send/ops-synthetic',keys:{p256dh:device.publicKey,auth:Buffer.alloc(16).toString('base64url')}};
 for(const result of [201,410,503,'network','replay']){const finished=[];let sends=0;
  const h=createOperationsHandler({url,publicKey:'public',serviceKey:'server',push:{...webpush,generateRequestDetails(s,p,o){const d=JSON.parse(p);assert.equal(d.category,'operations');assert.equal(d.receipt_url,url+'/functions/v1/todo-push');assert.match(d.receipt_url,/^https:\/\/[a-z0-9]{20}\.supabase\.co\/functions\/v1\/todo-push$/,'pre-operations worker accepts the receipt URL');assert.ok(d.body.includes('개인 백업'));assert.ok(!p.includes('user_id'));assert.ok(!p.includes('fixture-private'));return webpush.generateRequestDetails(s,p,o);}},fetcher:async(u,o)=>{
   if(u.endsWith('/mlp_ops_claim'))return Response.json(result==='replay'?null:{kind:'personal_backup',day:'2026-12-28',subscription:sub,keys,receipt_token:id(3)});
   if(u.endsWith('/mlp_ops_finish')){finished.push(JSON.parse(o.body).result);return Response.json(true);}
   assert.equal(u,sub.endpoint);assert.equal(o.redirect,'error');sends++;if(result==='network')throw Error('private message');return new Response(null,{status:result});
  }});const r=await h(req({job_id:id(1),token:id(2)}));assert.ok(!(await r.text()).includes('private message'));assert.equal(sends,result==='replay'?0:1);assert.deepEqual(finished,result==='replay'?[]:[result==='network'?'unknown':result===201?'accepted':result===410?'expired':'failed']);
 }
});
test('operations receipts require exact capability and status UI escapes untrusted fields',async()=>{
 const h=createOperationsHandler({url,publicKey:'public',serviceKey:'server',fetcher:async(u,o)=>{assert.ok(u.endsWith('/mlp_ops_receipt'));assert.equal(JSON.parse(o.body).receipt,id(2));return Response.json(true);}});
 assert.equal((await h(req({action:'receipt',job_id:id(1),receipt_token:'bad'}))).status,401);assert.equal((await h(req({action:'receipt',job_id:id(1),receipt_token:id(2)}))).status,200);
 const html=operationsMarkup({enabled:true,admin_devices:1,checks:[{kind:'<img src=x>',check_day:'<script>',state:'<script>',summary:{expected:'<script>',scheduler_ok:true}}]});assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img src=x>'));assert.ok(html.includes('관리자 전용'));
});
test('administrator test usage is visible and the fifth use disables only the test button',()=>{
 const remaining=operationsMarkup({enabled:true,admin_devices:1,test_used_today:1});assert.ok(remaining.includes('오늘 1 / 5회'));assert.match(remaining,/data-ops="test" >관리자 알림 테스트/);
 const full=operationsMarkup({enabled:true,admin_devices:1,test_used_today:5});assert.match(full,/data-ops="test" disabled/);assert.match(full,/data-ops="refresh">/);
});
