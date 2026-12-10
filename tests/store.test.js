import {test} from 'node:test';import assert from 'node:assert/strict';import {DemoStore,CloudStore} from '../site/src/store.js';import {TABLES} from '../site/src/core.js';
function memory(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
const cfg={supabaseUrl:'https://abc.supabase.co',supabaseKey:'sb_publishable_test'};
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
