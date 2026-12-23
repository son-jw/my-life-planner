import {test} from 'node:test';import assert from 'node:assert/strict';import {DemoStore,CloudStore} from '../site/src/store.js';import {TABLES} from '../site/src/core.js';
function memory(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
const cfg={supabaseUrl:'https://abc.supabase.co',supabaseKey:'sb_publishable_test',googleOnly:false,privateGoogleOnly:false};
const signupRedirect='https://son-jw.github.io/my-life-planner/';
const reply=(body,status=200)=>new Response(body===null?null:JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

test('default fetch keeps the browser global receiver during login',async(t)=>{
  const token={access_token:'jwt',refresh_token:'refresh',expires_at:9999999999,user:{id:'u'}};
  const fetchMock=t.mock.method(globalThis,'fetch',async function(url,options){
    if(this!==globalThis)throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
    assert.equal(url,cfg.supabaseUrl+'/auth/v1/token?grant_type=password');
    assert.equal(options.method,'POST');
    return reply(token);
  });
  const store=new CloudStore(cfg,memory());
  assert.deepEqual(await store.login('u@example.com','pw'),token.user);
  assert.equal(fetchMock.mock.callCount(),1);
});
test('demo CRUD persistence and goal unlink',async()=>{const mem=memory(),s=new DemoStore(mem);await s.load();const g=await s.save('goals',{title:'test'});const t=await s.save('tasks',{title:'task',goal_id:g.id,status:'open'});await s.save('tasks',{id:t.id,status:'done'});const s2=new DemoStore(mem);assert.equal((await s2.load()).tasks.find(x=>x.id===t.id).status,'done');await s2.remove('goals',g.id);assert.equal((await s2.load()).tasks.find(x=>x.id===t.id).goal_id,null);await assert.rejects(()=>s.save('unknown',{}));});
test('cloud login, access check, pagination, update strips owner, logout',async()=>{const calls=[];const token={access_token:'jwt',refresh_token:'refresh',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'u',email:'u@example.com'}};const s=new CloudStore(cfg,memory(),async(url,opt)=>{calls.push([url,opt]);if(url.includes('grant_type=password'))return reply(token);if(url.includes('mlp_check_access'))return reply(true);if(url.includes('/logout'))return reply(null,204);if(opt.method==='PATCH')return reply([{id:'t',title:'new'}]);if(url.includes('/tasks?')&&url.includes('offset=0'))return reply(Array.from({length:500},(_,i)=>({id:i})));if(url.includes('/tasks?')&&url.includes('offset=500'))return reply([{id:500}]);return reply([]);});await s.login('u@example.com','pw');assert.equal((await s.load()).tasks.length,501);await s.save('tasks',{id:'t',user_id:'evil',created_at:'old',title:'new'});const patch=calls.find(x=>x[1].method==='PATCH');assert.deepEqual(JSON.parse(patch[1].body),{title:'new'});assert.equal(patch[1].headers.Authorization,'Bearer jwt');await s.logout();assert.equal(s.session,null);});
test('cloud denies unlisted account',async()=>{const s=new CloudStore(cfg,memory(),async(url)=>url.includes('grant_type')?reply({access_token:'x',refresh_token:'y',expires_at:9999999999,user:{id:'u'}}):reply(false));await s.login('a','b');await assert.rejects(()=>s.load(),/허용된 개인 계정/);});
test('concurrent refresh uses one request',async()=>{let n=0;const s=new CloudStore(cfg,memory(),async(url)=>{if(url.includes('refresh_token')){n++;return reply({access_token:'new',refresh_token:'next',expires_at:9999999999,user:{id:'u'}});}return reply({access_token:'old',refresh_token:'old',expires_at:1,user:{id:'u'}});});await s.login('a','b');assert.deepEqual(await Promise.all([s.token(),s.token(),s.token()]),['new','new','new']);assert.equal(n,1);});

test('signup sends credentials only to Auth and waits for email confirmation',async()=>{
  const mem=memory(),calls=[];
  const s=new CloudStore(cfg,mem,async(url,options)=>{calls.push([url,options]);return reply({id:'new-user'});});
  assert.deepEqual(await s.signUp(' new@example.com ','password123',signupRedirect),{requiresEmailConfirmation:true});
  assert.equal(calls.length,1);
  const requestUrl=new URL(calls[0][0]);
  assert.equal(requestUrl.origin,cfg.supabaseUrl);
  assert.equal(requestUrl.pathname,'/auth/v1/signup');
  assert.equal(requestUrl.searchParams.get('redirect_to'),signupRedirect);
  assert.equal(calls[0][1].method,'POST');
  assert.deepEqual(JSON.parse(calls[0][1].body),{email:'new@example.com',password:'password123'});
  assert.equal(calls[0][1].headers.Authorization,undefined);
  assert.equal(s.session,null);
  assert.equal(mem.getItem(s.sessionKey),null);
});

test('signup without email confirmation still requires an explicit login',async()=>{
  const mem=memory();
  const s=new CloudStore(cfg,mem,async()=>reply({user:{id:'new-user'},access_token:'signup-token',refresh_token:'signup-refresh'}));
  assert.deepEqual(await s.signUp('new@example.com','password123',signupRedirect),{requiresEmailConfirmation:false});
  assert.equal(s.user,null);
  assert.equal(mem.getItem(s.sessionKey),null);
});

test('signup rejects invalid input without sending a request and exposes Auth error codes',async()=>{
  let calls=0;
  const s=new CloudStore(cfg,memory(),async()=>{calls++;return reply({msg:'Signups disabled',error_code:'signup_disabled'},422);});
  await assert.rejects(()=>s.signUp('invalid','password123',signupRedirect),/이메일/);
  await assert.rejects(()=>s.signUp('new@example.com','short',signupRedirect),/8자/);
  assert.equal(calls,0);
  await assert.rejects(()=>s.signUp('new@example.com','password123',signupRedirect),error=>error.code==='signup_disabled'&&error.status===422);
  assert.equal(s.session,null);
});

test('confirmation link verifies the token without storing it as a session',async()=>{
  const mem=memory();
  const s=new CloudStore(cfg,mem,async(url,options)=>{
    assert.equal(url,cfg.supabaseUrl+'/auth/v1/user');
    assert.equal(options.headers.Authorization,'Bearer email-link-token');
    return reply({id:'new-user',email_confirmed_at:'2026-12-10T00:00:00Z'});
  });
  await s.confirmEmail('email-link-token');
  assert.equal(s.session,null);
  assert.equal(mem.getItem(s.sessionKey),null);
});

test('unconfirmed email links and invalid signup responses fail clearly',async()=>{
  const s=new CloudStore(cfg,memory(),async()=>reply({id:'new-user'}));
  await assert.rejects(()=>s.confirmEmail('unconfirmed-token'),/인증이 완료되지/);
  await assert.rejects(()=>s.confirmEmail(''),/인증 링크/);
  const invalid=new CloudStore(cfg,memory(),async()=>reply({}));
  await assert.rejects(()=>invalid.signUp('new@example.com','password123',signupRedirect),/회원가입 응답/);
});

test('signup keeps the local callback and rejects unsafe or missing redirect URLs before sending credentials',async()=>{
  const calls=[];
  const s=new CloudStore(cfg,memory(),async(url)=>{calls.push(url);return reply({id:'new-user'});});
  const local='http://127.0.0.1:8080/';
  await s.signUp('new@example.com','password123',local);
  assert.equal(new URL(calls[0]).searchParams.get('redirect_to'),local);
  for(const redirect of [undefined,'invalid','javascript:alert(1)','http://example.com/','https://user:pass@example.com/','https://example.com/?access_token=private','https://example.com/#private']){
    await assert.rejects(()=>s.signUp('new@example.com','password123',redirect),/복귀 주소/);
  }
  assert.equal(calls.length,1);
  assert.equal(s.session,null);
});

test('account deletion is gated, clears the session only on confirmed success, and sends no target UUID',async()=>{
  const mem=memory(),calls=[];
  const token={user:{id:'u'},access_token:'test-session',refresh_token:'test-refresh',expires_at:9999999999};
  const s=new CloudStore({...cfg,accountDeletionEnabled:true},mem,async(url,options)=>{calls.push([url,options]);return reply({deleted:true});});
  s.remember(token);
  await s.deleteAccount('test-password','회원 탈퇴');
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],cfg.supabaseUrl+'/functions/v1/delete-account');
  assert.equal(calls[0][1].headers.Authorization,'Bearer test-session');
  assert.deepEqual(JSON.parse(calls[0][1].body),{password:'test-password',confirmation:'회원 탈퇴'});
  assert.equal(s.session,null);
  assert.equal(mem.getItem(s.sessionKey),null);
  const disabled=new CloudStore(cfg,memory(),async()=>{throw Error('Must not send request');});
  disabled.remember(token);
  await assert.rejects(()=>disabled.deleteAccount('p','회원 탈퇴'),/사용할 수 없습니다/);
  assert.equal(disabled.user.id,'u');
});

test('account deletion does not retry failed requests or discard the existing session',async()=>{
  for(const status of [401,500,200]){
    let calls=0;
    const s=new CloudStore({...cfg,accountDeletionEnabled:true},memory(),async()=>{calls++;return reply(status===200?{}:{message:'실패'},status);});
    s.remember({user:{id:'u'},access_token:'test-session',refresh_token:'test-refresh',expires_at:9999999999});
    await assert.rejects(()=>s.deleteAccount('test-password','회원 탈퇴'));
    assert.equal(calls,1);
    assert.equal(s.user.id,'u');
    await assert.rejects(()=>s.deleteAccount('','회원 탈퇴'),/확인/);
    await assert.rejects(()=>s.deleteAccount('test-password','wrong confirmation'),/확인/);
    assert.equal(calls,1);
  }
});
