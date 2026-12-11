import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeleteAccountHandler} from '../supabase/functions/delete-account/handler.js';

const userId='00000000-0000-0000-0000-000000000001';
const otherId='00000000-0000-0000-0000-000000000002';
const origin='https://son-jw.github.io';
const account={id:userId,email:'owner@example.com',email_confirmed_at:'2026-12-11T00:00:00Z',is_anonymous:false};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
const request=(body={password:'test-password',confirmation:'회원 탈퇴'},headers={},method='POST')=>new Request('https://test.supabase.co/functions/v1/delete-account',{
  method,headers:{Origin:origin,Authorization:'Bearer current-test-session','Content-Type':'application/json',...headers},
  ...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{})
});
function setup({enabled=true,user=account,credentialsStatus=200,reauthenticatedId=userId,deleteStatus=200,throwOnDelete=false}={}){
  const calls=[];
  const handle=createDeleteAccountHandler({url:'https://test.supabase.co',anonKey:'public-test-key',serviceKey:'server-only-test-key',enabled,origins:[origin],fetcher:async(url,options)=>{
    calls.push({url,...options});
    if(url.endsWith('/auth/v1/user'))return user===null?json({},401):json(user);
    if(url.includes('/auth/v1/token?'))return json({user:{id:reauthenticatedId},access_token:'temporary-test-session'},credentialsStatus);
    if(url.includes('/auth/v1/admin/users/')){
      if(throwOnDelete)throw Error('server-only-test-key must never be returned');
      return json({private_details:'not for the browser'},deleteStatus);
    }
    if(url.includes('/auth/v1/logout?'))return new Response(null,{status:204});
    throw Error('Unexpected upstream request');
  }});
  return {handle,calls};
}

test('account deletion is disabled by default and never contacts Auth while disabled',async()=>{
  const {handle,calls}=setup({enabled:false});
  assert.equal((await handle(request())).status,503);
  assert.equal(calls.length,0);
});

test('account deletion rejects foreign origins, missing bearer tokens and wrong methods before upstream calls',async()=>{
  const {handle,calls}=setup();
  assert.equal((await handle(request(undefined,{Origin:'https://other.example'}))).status,403);
  assert.equal((await handle(request(undefined,{Authorization:''}))).status,401);
  assert.equal((await handle(request(undefined,{},'GET'))).status,405);
  const preflight=await handle(request(undefined,{},'OPTIONS'));
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
  assert.equal(calls.length,0);
});

test('account deletion requires valid JSON, password, typed confirmation and refuses a caller-supplied target',async()=>{
  const {handle,calls}=setup();
  for(const body of ['{',null,[],{}, {password:'p',confirmation:'yes'}, {password:'p',confirmation:'회원 탈퇴',user_id:otherId}]){
    assert.equal((await handle(request(body))).status,400);
  }
  assert.equal((await handle(request(undefined,{'Content-Type':'text/plain'}))).status,400);
  assert.equal(calls.length,0);
});

test('invalid sessions, unconfirmed accounts and anonymous users cannot reach the admin endpoint',async()=>{
  for(const user of [null,{...account,email_confirmed_at:null},{...account,is_anonymous:true},{...account,id:'not-a-uuid'}]){
    const {handle,calls}=setup({user});
    const response=await handle(request());
    assert.equal(response.status,user===null?401:403);
    assert.equal(calls.length,1);
    assert.equal(calls[0].headers.Authorization,'Bearer current-test-session');
  }
});

test('wrong passwords and Auth rate limits stop account deletion',async()=>{
  for(const credentialsStatus of [400,429]){
    const {handle,calls}=setup({credentialsStatus});
    assert.equal((await handle(request())).status,credentialsStatus===429?429:401);
    assert.equal(calls.length,2);
    assert.deepEqual(JSON.parse(calls[1].body),{email:account.email,password:'test-password'});
    assert.ok(!calls.some(call=>call.method==='DELETE'));
  }
});

test('password-only deletion cannot bypass an existing verified MFA factor',async()=>{
  const {handle,calls}=setup({user:{...account,factors:[{status:'verified',factor_type:'totp'}]}});
  const response=await handle(request());
  assert.equal(response.status,403);
  assert.equal((await response.json()).code,'mfa_required');
  assert.equal(calls.length,1);
});

test('password verification cannot switch the deletion target to another account',async()=>{
  const {handle,calls}=setup({reauthenticatedId:otherId});
  assert.equal((await handle(request())).status,403);
  assert.ok(!calls.some(call=>call.method==='DELETE'));
  assert.ok(calls.at(-1).url.includes('/logout?scope=local'));
  assert.equal(calls.at(-1).headers.Authorization,'Bearer temporary-test-session');
});

test('only the Auth-verified account is hard-deleted and server credentials never reach the browser',async()=>{
  const {handle,calls}=setup();
  const response=await handle(request());
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{deleted:true});
  const deletion=calls.find(call=>call.method==='DELETE');
  assert.equal(deletion.url,'https://test.supabase.co/auth/v1/admin/users/'+userId);
  assert.equal(deletion.headers.apikey,'server-only-test-key');
  assert.deepEqual(JSON.parse(deletion.body),{should_soft_delete:false});
  assert.ok(calls.at(-1).url.includes('/logout?scope=local'));
  assert.equal(response.headers.get('Cache-Control'),'no-store');
});

test('upstream deletion errors are sanitized and temporary reauthentication sessions are cleaned up',async()=>{
  for(const options of [{deleteStatus:500},{throwOnDelete:true}]){
    const {handle,calls}=setup(options);
    const response=await handle(request());
    assert.equal(response.status,502);
    const text=await response.text();
    assert.doesNotMatch(text,/server-only-test-key|private_details|test-password|temporary-test-session/);
    assert.ok(calls.at(-1).url.includes('/logout?scope=local'));
  }
});
