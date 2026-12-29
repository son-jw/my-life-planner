import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=await readFile(new URL('../scripts/local-recovery-sw.js',import.meta.url),'utf8');
const data={id:'fixture-job',token:'fixture-capability'};
function worker(outcome='ok'){
 const handlers={},messages=[],opened=[],requests=[];let posts=0,pending;
 const client={url:'http://127.0.0.1:54350/setup/',postMessage:m=>messages.push(m),focus:async()=>opened.push('focus')};
 runInNewContext(source,{
  URL,Promise,AbortSignal,setTimeout:fn=>{fn();return 1;},
  fetch:async(url,options)=>{
   requests.push({url,options});
   if(url==='/setup/')return new Response('<input id="csrf" type="hidden" value="abcdef">');
   posts++;
   if(outcome==='network')throw Error('offline');
   if(outcome==='denied')return new Response(null,{status:401});
   if(outcome==='invalid')return Response.json({recorded:false});
   if(outcome==='transient'&&posts===1)return new Response(null,{status:503});
   if(outcome==='transient')assert.deepEqual(opened,['focus'],'navigation must not wait for receipt retries');
   return Response.json({recorded:true});
  },
  self:{location:{origin:'http://127.0.0.1:54350'},addEventListener:(n,f)=>handlers[n]=f,
   clients:{matchAll:async()=>[client],openWindow:async url=>opened.push(url)},registration:{showNotification:async()=>{}}}
 });
 return {handlers,messages,opened,requests,get posts(){return posts;},
  async click(){const notification={data,close(){this.data=null;}};handlers.notificationclick({notification,waitUntil:p=>pending=p});await pending;}};
}

test('local notification click snapshots data, retries transient failure and focuses without waiting for receipts',async()=>{
 const w=worker('transient');await w.click();
 assert.equal(w.posts,2);assert.deepEqual(w.opened,['focus']);
 assert.ok(w.messages.some(m=>m.kind==='clicked'&&m.result==='recorded'));
 const posts=w.requests.filter(r=>r.url.endsWith('/receipt'));
 assert.deepEqual(JSON.parse(posts[0].options.body),{...data,kind:'clicked'});
 assert.equal(posts[0].options.cache,'no-store');assert.equal(posts[0].options.redirect,'error');
 assert.ok(w.messages.every(m=>!JSON.stringify(m).includes(data.token)));
});

test('local receipt rejection is visible and cannot claim a click; network retries are bounded',async()=>{
 for(const outcome of ['denied','invalid','network']){
  const w=worker(outcome);await w.click();
  assert.equal(w.posts,outcome==='network'?3:1);
  assert.ok(w.messages.some(m=>m.result==='failed'));
  assert.ok(!w.messages.some(m=>m.result==='recorded'));
  assert.deepEqual(w.opened,['focus']);
 }
});

test('local worker distinguishes dismissals and reports its active protocol version',async()=>{
 const w=worker();let pending,capabilities;
 w.handlers.notificationclose({waitUntil:p=>pending=p});await pending;
 assert.ok(w.messages.some(m=>m.kind==='closed'));assert.equal(w.posts,0);
 w.handlers.message({data:{type:'LOCAL_PUSH_CAPABILITIES'},ports:[{postMessage:m=>capabilities=m}]});
 assert.equal(capabilities.version,'local-recovery-v2');
});
