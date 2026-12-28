import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';
test('worker caches only offline resources, displays generic pushes, sends bounded receipts and opens internal TODO',async()=>{
 const handlers={},notifications=[],requests=[],opened=[];let pending;
 const context={URL,Request,Promise,Uint8Array,AbortController,setTimeout,clearTimeout,fetch:async(url,opts)=>{requests.push({url,opts});return Response.json({recorded:true});},
  caches:{open:async()=>({addAll:async paths=>{assert.ok(paths.every(p=>p.cache==='reload'),'new SW must not seal stale HTTP-cached icons into its cache');assert.deepEqual(Array.from(paths,p=>new URL(p.url).pathname.split('/my-life-planner/')[1]).sort(),['offline.html','assets/offline.css','assets/themes.css','src/appearance.js','src/offline.js','assets/icons/icon-192.png','assets/icons/icon-512.png'].sort());}}),keys:async()=>[],match:async()=>new Response('offline')},
  self:{location:{href:'https://example.test/my-life-planner/sw.js'},addEventListener:(n,f)=>handlers[n]=f,
   registration:{showNotification:async(t,o)=>notifications.push({t,o})},clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async u=>opened.push(u)}}};
 vm.runInNewContext(await readFile(new URL('../site/sw.js',import.meta.url),'utf8'),context);
 handlers.install({waitUntil:p=>pending=p});await pending;
 const data={title:'Life Planner 테스트',body:'알림을 눌러 확인하세요.',url:'https://evil.test',job_id:'00000000-0000-0000-0000-000000000001',receipt_token:'00000000-0000-0000-0000-000000000002',receipt_url:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/todo-push'};
 handlers.push({data:{json:()=>data},waitUntil:p=>pending=p});await pending;assert.equal(notifications.length,1);assert.equal(requests.length,1);assert.ok(!requests[0].opts.headers.Authorization);
 handlers.notificationclick({notification:{close(){},data},waitUntil:p=>pending=p});await pending;assert.deepEqual(opened,['https://example.test/my-life-planner/#tasks']);
 handlers.push({data:{json:()=>({...data,receipt_url:'https://evil.test'})},waitUntil:p=>pending=p});await pending;assert.equal(requests.length,2,'invalid receipt URL cannot cause a request');
 let intercepted=false;handlers.fetch({request:{url:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co/rest/v1/diary_entries',mode:'cors',method:'GET'},respondWith(){intercepted=true;}});assert.equal(intercepted,false);
 handlers.push({data:{json:()=>({})},waitUntil:p=>pending=p});await pending;assert.equal(notifications.at(-1).t,'Dayweave');assert.equal(notifications.at(-1).o.tag,'mlp-todo');
 const ops={...data,category:'operations',receipt_url:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/ops-alerts'};
 const prior=requests.length;handlers.push({data:{json:()=>ops},waitUntil:p=>pending=p});await pending;assert.equal(requests.length,prior+1);
 handlers.notificationclick({notification:{close(){},data:ops},waitUntil:p=>pending=p});await pending;assert.equal(opened.at(-1),'https://example.test/my-life-planner/#settings');
 handlers.push({data:{json:()=>({...ops,receipt_url:ops.receipt_url+'/evil'})},waitUntil:p=>pending=p});await pending;assert.equal(requests.length,prior+2,'unapproved suffix cannot receive capability');
 let capabilities;handlers.message({data:{type:'GET_NOTIFICATION_CAPABILITIES'},ports:[{postMessage:d=>capabilities=d}]});assert.equal(capabilities.operationsSettings,true);assert.equal(capabilities.receiptRetry,true);
 handlers.notificationclick({notification:{close(){},data:{...ops,category:undefined,tag:'mlp-ops-test-2026-12-28'}},waitUntil:p=>pending=p});await pending;assert.equal(opened.at(-1),'https://example.test/my-life-planner/#settings');
});

test('notification navigation does not wait for receipt retries, and invalid/rate-limited receipts are final',async()=>{
 for(const outcome of ['transient','network','invalid','rate']){
  const handlers={},opened=[];let pending,calls=0;
  vm.runInNewContext(await readFile(new URL('../site/sw.js',import.meta.url),'utf8'),{URL,Promise,AbortController,clearTimeout:()=>{},setTimeout:(fn,ms)=>{if(ms<5000)fn();return 1;},fetch:async()=>{calls++;if(outcome==='network')throw Error('offline');if(outcome==='invalid')return new Response(null,{status:401});if(outcome==='rate')return new Response(null,{status:429});if(calls===1){assert.equal(opened.length,0);return new Response(null,{status:503});}assert.equal(opened.length,1,'navigation happens before retry completes');return Response.json({recorded:true});},self:{location:{href:'https://example.test/my-life-planner/sw.js'},addEventListener:(n,f)=>handlers[n]=f,clients:{matchAll:async()=>[],openWindow:async u=>opened.push(u)}}});
  const data={category:'operations',job_id:'00000000-0000-0000-0000-000000000001',receipt_token:'00000000-0000-0000-0000-000000000002',receipt_url:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/todo-push'};
  handlers.notificationclick({notification:{close(){},data},waitUntil:p=>pending=p});await pending;assert.equal(opened[0],'https://example.test/my-life-planner/#settings');assert.equal(calls,outcome==='transient'?2:outcome==='network'?3:1);
 }
});
