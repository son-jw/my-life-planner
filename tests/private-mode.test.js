import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CloudStore} from '../site/src/store.js';
const cfg={supabaseUrl:'https://private-test.supabase.co',supabaseKey:'sb_publishable_test'};
const memory=()=>{const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};};

test('private Google mode defaults on and rejects password signup/login and extra identity linking before network',async()=>{
  let calls=0;const s=new CloudStore(cfg,memory(),async()=>{calls++;throw Error('Network forbidden');});
  assert.equal(s.privateGoogleOnly,true);
  await assert.rejects(()=>s.signUp('owner@example.test','fixture-password','https://example.test/'),{code:'private_google_only'});
  await assert.rejects(()=>s.login('owner@example.test','fixture-password'),{code:'private_google_only'});
  await assert.rejects(()=>s.startGoogle('https://example.test/',{link:true}),{code:'private_google_only'});
  assert.equal(calls,0);assert.equal(s.session,null);
});

test('private Google login can start PKCE without publishing the designated email',async()=>{
  let calls=0;const storage=memory(),s=new CloudStore(cfg,storage,async()=>{calls++;throw Error('Network forbidden');});
  const url=new URL(await s.startGoogle('https://son-jw.github.io/my-life-planner/'));
  assert.equal(url.searchParams.get('provider'),'google');assert.equal(calls,0);
  assert.equal(url.searchParams.has('login_hint'),false);assert.equal(storage.getItem(s.sessionKey),null);
  s.cancelGoogle();
});
