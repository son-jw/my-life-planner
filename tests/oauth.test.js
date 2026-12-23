import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CloudStore} from '../site/src/store.js';
import {TABLES} from '../site/src/core.js';
import {appRedirect,readAuthCallback,oauthMessage} from '../site/src/oauth.js';

const cfg={supabaseUrl:'https://oauth-test.supabase.co',supabaseKey:'sb_publishable_test',googleOnly:false,privateGoogleOnly:false};
const root='https://son-jw.github.io/my-life-planner/';
function memory(){const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};}
function user(id='owner',email='owner@example.com',google=true){return {id,email,email_confirmed_at:'2026-12-21T00:00:00Z',is_anonymous:false,identities:google?[{provider:'google',user_id:id,identity_data:{email}}]:[{provider:'email',user_id:id}]};}
function session(account,token='old-token'){return {user:account,access_token:token,refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer'};}
function fixture(){
  const storage=memory(),calls=[],state={candidate:user(),old:user('owner','owner@example.com',false),linkError:null};
  const rows=Object.fromEntries(TABLES.map(t=>[t,[{id:t+'-owner',user_id:'owner',title:'preserved '+t},{id:t+'-other',user_id:'other',title:'private '+t}]]));
  const fetcher=async(href,opts={})=>{
    const url=new URL(href);calls.push({url,opts});
    assert.equal(url.origin,cfg.supabaseUrl,'test must never use a real project');
    let body;
    if(url.pathname.endsWith('/identities/authorize')){
      assert.equal(opts.headers.Authorization,'Bearer old-token');
      assert.equal(url.searchParams.get('code_challenge_method'),'s256');
      if(state.linkError)return Response.json({error_code:state.linkError,message:'not exposed'},{status:422});
      body={url:'https://accounts.google.com/o/oauth2/v2/auth?fixture=1'};
    }else if(url.pathname.endsWith('/token')){
      assert.equal(url.searchParams.get('grant_type'),'pkce');
      const payload=JSON.parse(opts.body);assert.equal(payload.auth_code,'fixture-code');assert.ok(payload.code_verifier.length>=43);
      if(state.tokenError)return Response.json({code:'bad_code_verifier',message:'not exposed'},{status:400});
      body={...session(state.candidate,'candidate-token'),provider_token:'do-not-persist',provider_refresh_token:'do-not-persist'};
    }else if(url.pathname.endsWith('/user'))body=opts.headers.Authorization==='Bearer old-token'?state.old:(state.verified||state.candidate);
    else if(url.pathname.endsWith('/mlp_check_access'))body=true;
    else if(url.pathname.startsWith('/rest/v1/')){
      assert.equal(opts.method,'GET');
      const id=opts.headers.Authorization==='Bearer old-token'?state.old.id:state.candidate.id;
      body=rows[url.pathname.split('/').at(-1)].filter(r=>r.user_id===id);
    }else throw Error('Unexpected fixture endpoint');
    return Response.json(body);
  };
  const cloud=()=>new CloudStore(cfg,storage,fetcher);
  return {storage,calls,state,rows,cloud,fetcher};
}

test('Google OAuth returns to groups without putting invitation tokens in provider URLs',async()=>{
 const f=fixture(),cloud=f.cloud();
 const url=await cloud.startGoogle(root+'#groups');
 assert.ok(!url.includes('#invite'));
 const result=await cloud.finishGoogle(new URLSearchParams('code=fixture-code'),root);
 assert.equal(result.returnHash,'#groups');
});

test('Pages callback preserves the subdirectory and removes auth material from query and fragment',()=>{
  assert.equal(appRedirect(root+'?tracking=1#settings'),root);
  assert.equal(appRedirect('http://127.0.0.1:8080/#settings'),'http://127.0.0.1:8080/');
  for(const href of ['http://example.com/','https://name:pass@example.com/'])assert.throws(()=>appRedirect(href));
  const callback=readAuthCallback(root+'?code=fixture&sb_flow_id=flow&tracking=ok#access_token=private&refresh_token=private');
  assert.equal(callback.cleanUrl,'/my-life-planner/?tracking=ok');assert.equal(callback.oauth,true);
  assert.equal(callback.params.get('code'),'fixture');assert.equal(readAuthCallback(root+'#settings'),null);
  assert.equal(readAuthCallback(root+'#access_token=fixture&type=signup').params.get('type'),'signup');
  assert.ok(!oauthMessage({code:'unknown',message:'private-token'}).includes('private-token'));
});

test('official SDK generates PKCE, keeps the full Pages root, and stores no login session on initiation',async()=>{
  const f=fixture(),s=f.cloud();
  const url=new URL(await s.startGoogle(root+'?ignored=1#diary'));
  assert.equal(url.origin,cfg.supabaseUrl);assert.equal(url.searchParams.get('provider'),'google');
  assert.equal(url.searchParams.get('code_challenge_method'),'s256');assert.ok(url.searchParams.get('code_challenge'));
  const pending=JSON.parse(f.storage.getItem(s.oauthKey)),redirect=new URL(url.searchParams.get('redirect_to'));
  assert.equal(redirect.href,root);assert.ok(pending.flowId);
  assert.equal(f.storage.getItem(s.sessionKey),null);assert.equal(f.calls.length,0);
  assert.ok(f.storage.getItem(s.oauthKey+'.pkce'));s.cancelGoogle();
});

test('same-user Google result retains UUID and all six data sets, with no business-data mutation',async()=>{
  const f=fixture(),s=f.cloud();
  s.remember(session(f.state.old));const before=await s.load(),snapshot=structuredClone(f.rows);
  await s.startGoogle(root,{link:true});const result=await f.cloud().finishGoogle(new URLSearchParams({code:'fixture-code'}),root);
  assert.equal(result.linked,true);assert.equal(result.user.id,'owner');
  const restored=f.cloud();assert.equal(await restored.restore(),true);assert.deepEqual(await restored.load(),before);
  assert.deepEqual(f.rows,snapshot);assert.ok(!f.storage.getItem(s.sessionKey).includes('do-not-persist'));
  assert.equal(f.storage.getItem(s.oauthKey),null);assert.equal(f.storage.getItem(s.oauthKey+'.pkce'),null);
  await assert.rejects(()=>restored.finishGoogle(new URLSearchParams({code:'fixture-code'}),root),{code:'oauth_state_missing'});
  assert.equal(f.calls.filter(c=>c.url.searchParams.get('grant_type')==='pkce').length,1);
});

test('different-email manual identity linking preserves the original account UUID and primary email',async()=>{
  const f=fixture(),s=f.cloud();s.remember(session(f.state.old));
  f.state.candidate=user();f.state.candidate.identities[0].identity_data.email='different@example.com';
  await s.startGoogle(root,{link:true});const result=await f.cloud().finishGoogle(new URLSearchParams({code:'fixture-code'}),root);
  assert.equal(result.user.id,'owner');assert.equal(result.user.email,'owner@example.com');
  assert.equal(result.user.identities[0].identity_data.email,'different@example.com');
});

test('Google login accepts the server existing UUID or a new UUID, with isolated data',async()=>{
  for(const id of ['owner','new-google-user']){
    const f=fixture(),s=f.cloud();f.state.candidate=user(id);const snapshot=structuredClone(f.rows);
    await s.startGoogle(root);const result=await s.finishGoogle(new URLSearchParams({code:'fixture-code'}),root);
    assert.equal(result.linked,false);assert.equal(result.user.id,id);
    const data=await s.load();for(const table of TABLES)assert.equal(data[table].length,id==='owner'?1:0);
    assert.deepEqual(f.rows,snapshot);
  }
});

test('cancel, collision and PKCE failure preserve the original session and never write data',async()=>{
  for(const mode of ['cancel','collision','token']){
    const f=fixture(),s=f.cloud();s.remember(session(f.state.old));const old=f.storage.getItem(s.sessionKey);
    if(mode==='collision')f.state.linkError='identity_already_exists';
    if(mode==='collision')await assert.rejects(()=>s.startGoogle(root,{link:true}),{code:'identity_already_exists'});
    else{
      await s.startGoogle(root,{link:true});f.state.tokenError=mode==='token';
      const params=mode==='cancel'?new URLSearchParams({error:'access_denied',error_description:'private'}):new URLSearchParams({code:'fixture-code'});
      await assert.rejects(()=>f.cloud().finishGoogle(params,root));
    }
    assert.equal(f.storage.getItem(s.sessionKey),old);assert.equal(f.storage.getItem(s.oauthKey),null);assert.equal(f.storage.getItem(s.oauthKey+'.pkce'),null);
    assert.ok(f.calls.every(c=>!c.url.pathname.startsWith('/rest/v1/')));
  }
});

test('foreign UUID, unverified/anonymous result, missing identity, or mismatched server user cannot replace a session',async()=>{
  for(const mode of ['foreign','unverified','anonymous','no-google','user-mismatch']){
    const f=fixture(),s=f.cloud();s.remember(session(f.state.old));await s.startGoogle(root,{link:true});
    const old=f.storage.getItem(s.sessionKey);
    if(mode==='foreign')f.state.candidate=user('other');
    if(mode==='unverified')f.state.candidate.email_confirmed_at=null;
    if(mode==='anonymous')f.state.candidate.is_anonymous=true;
    if(mode==='no-google')f.state.candidate.identities=[];
    if(mode==='user-mismatch')f.state.verified=user('other');
    await assert.rejects(()=>f.cloud().finishGoogle(new URLSearchParams({code:'fixture-code'}),root));
    assert.equal(f.storage.getItem(s.sessionKey),old);
  }
});

test('missing, expired, wrong-tab, changed-user and wrong-flow callbacks fail before code exchange',async()=>{
  for(const mode of ['missing','expired','wrong-root','changed-user','wrong-flow']){
    const f=fixture(),s=f.cloud();if(mode!=='missing')await s.startGoogle(root);
    if(mode==='expired'){const p=JSON.parse(f.storage.getItem(s.oauthKey));p.startedAt-=11*60*1000;f.storage.setItem(s.oauthKey,JSON.stringify(p));}
    if(mode==='changed-user')s.remember(session(user('other')));
    const params=new URLSearchParams({code:'fixture-code'});if(mode==='wrong-flow')params.set('sb_flow_id','wrong');
    await assert.rejects(()=>f.cloud().finishGoogle(params,mode==='wrong-root'?'https://son-jw.github.io/':root));
    assert.equal(f.calls.length,0);
  }
});

test('simultaneous duplicate callbacks exchange once and cannot erase the first callback verifier',async()=>{
  const f=fixture(),s=f.cloud();await s.startGoogle(root);
  const results=await Promise.allSettled([f.cloud().finishGoogle(new URLSearchParams({code:'fixture-code'}),root),f.cloud().finishGoogle(new URLSearchParams({code:'fixture-code'}),root)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(f.calls.filter(c=>c.url.searchParams.get('grant_type')==='pkce').length,1);
  assert.equal(JSON.parse(f.storage.getItem(s.sessionKey)).user.id,'owner');
});

test('logout or cancellation while exchange is in flight prevents a late session commit',async()=>{
  const f=fixture();await f.cloud().startGoogle(root);
  let release,entered;
  const gate=new Promise(resolve=>{release=resolve;}),ready=new Promise(resolve=>{entered=resolve;});
  const s=new CloudStore(cfg,f.storage,async(href,opts)=>{
    const response=await f.fetcher(href,opts);
    if(new URL(href).searchParams.get('grant_type')==='pkce'){entered();await gate;}
    return response;
  });
  const completion=s.finishGoogle(new URLSearchParams({code:'fixture-code'}),root);
  const rejected=assert.rejects(()=>completion,{code:'oauth_user_mismatch'});
  await ready;s.cancelGoogle();release();await rejected;
  assert.equal(f.storage.getItem(s.sessionKey),null);
});

test('refresh-token responses cannot switch the existing account UUID',async()=>{
  const f=fixture(),s=new CloudStore(cfg,f.storage,async()=>Response.json(session(user('other'))));
  s.remember({...session(user()),expires_at:1});const before=f.storage.getItem(s.sessionKey);
  await assert.rejects(()=>s.token(),{code:'oauth_user_mismatch'});
  assert.equal(f.storage.getItem(s.sessionKey),before);assert.equal(s.user.id,'owner');
});

test('CloudStore refreshes expiring link sessions once before the temporary SDK reads them',async()=>{
  const f=fixture();let refreshes=0;
  const s=new CloudStore(cfg,f.storage,async(href,opts)=>{
    if(new URL(href).searchParams.get('grant_type')==='refresh_token'){refreshes++;return Response.json(session(f.state.old));}
    return f.fetcher(href,opts);
  });
  s.remember({...session(f.state.old),expires_at:1});
  await s.startGoogle(root,{link:true});assert.equal(refreshes,1);
  assert.equal(JSON.parse(f.storage.getItem(s.sessionKey)).user.id,'owner');s.cancelGoogle();
});
