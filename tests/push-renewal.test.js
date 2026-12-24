import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializePwa,enablePush} from '../site/src/pwa.js';

function fixture(t,{expired=false,mismatched=false,unsubscribe=true,registerFailure=false}={}){
 const names=['navigator','window','isSecureContext','PushManager','Notification','localStorage'];
 const saved=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 t.after(()=>{for(const [name,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}});
 const key=new Uint8Array(65).fill(1),publicKey=Buffer.from(key).toString('base64url'),calls=[];
 const fresh={toJSON:()=>({endpoint:'https://fcm.googleapis.com/new-endpoint',keys:{}}),unsubscribe:async()=>{calls.push('cleanup-new');return true;}};
 const old={options:{applicationServerKey:mismatched?new Uint8Array(65).fill(2):key},toJSON:()=>({endpoint:'https://fcm.googleapis.com/expired-or-current-endpoint',keys:{}}),unsubscribe:async()=>{calls.push('unsubscribe-old');return unsubscribe;}};
 const registration={addEventListener(){},pushManager:{getSubscription:async()=>old,subscribe:async options=>{assert.deepEqual(new Uint8Array(options.applicationServerKey),key);calls.push('subscribe-new');return fresh;}}};
 const storage=new Map();
 const values={navigator:{serviceWorker:{controller:{},ready:Promise.resolve(registration),register:async()=>registration}},window:{addEventListener(){}},isSecureContext:true,PushManager:class{},Notification:{permission:'granted'},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}};
 for(const [name,value] of Object.entries(values))Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
 const cloud={user:{id:'fixture-owner'},pushRequest:async(action,id,body)=>{
  assert.match(id,/^[a-f0-9-]{36}$/);calls.push(action);
  if(action==='status')return {configured:true,public_key:publicKey,enabled:!expired,last_result:expired?'expired':'accepted'};
  assert.equal(action,'register');assert.ok(body.subscription.endpoint);
  if(registerFailure)throw Error('fixture registration failed');return body.subscription;
 }};
 return {cloud,calls};
}

test('explicit reconnect replaces an expired endpoint even when its VAPID key is unchanged',async t=>{
 const f=fixture(t,{expired:true});await initializePwa();const result=await enablePush(f.cloud);
 assert.equal(result.endpoint,'https://fcm.googleapis.com/new-endpoint');
 assert.deepEqual(f.calls,['status','unsubscribe-old','subscribe-new','register']);
});

test('healthy subscription is preserved; a changed application key still renews it',async t=>{
 for(const mismatched of [false,true]){
  const f=fixture(t,{mismatched});await initializePwa();const result=await enablePush(f.cloud);
  assert.equal(result.endpoint,mismatched?'https://fcm.googleapis.com/new-endpoint':'https://fcm.googleapis.com/expired-or-current-endpoint');
  assert.deepEqual(f.calls,mismatched?['status','unsubscribe-old','subscribe-new','register']:['status','register']);
 }
});

test('failed old unsubscribe stops registration; failed new registration cleans up the new subscription',async t=>{
 for(const options of [{expired:true,unsubscribe:false},{expired:true,registerFailure:true}]){
  const f=fixture(t,options);await initializePwa();await assert.rejects(()=>enablePush(f.cloud));
  assert.deepEqual(f.calls,options.unsubscribe===false?['status','unsubscribe-old']:['status','unsubscribe-old','subscribe-new','register','cleanup-new']);
 }
});
