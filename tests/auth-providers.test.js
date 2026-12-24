import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authOptions,providerDetails,validOAuthTarget} from '../site/src/auth-providers.js';
import {CloudStore} from '../site/src/store.js';

const root='https://son-jw.github.io/my-life-planner/';
const cfg={supabaseUrl:'https://providers-test.supabase.co',supabaseKey:'sb_publishable_fixture',
  googleOnly:true,authProviders:['google','kakao','naver'],accountLinkingEnabled:true};
const account=(provider='google',id='original')=>({id,email:'original@example.test',email_confirmed_at:'2026-12-24T00:00:00Z',
  is_anonymous:false,identities:[{provider:providerDetails(provider).id,user_id:id,identity_data:{email:'other@example.test'}}]});
const session=user=>({user,access_token:'fixture-access',refresh_token:'fixture-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer'});
function fixture(provider){
  const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const state={user:account(provider),old:account(),target:provider==='kakao'?'https://kauth.kakao.com/oauth/authorize?fixture=1':'https://nid.naver.com/oauth2/authorize?fixture=1'},calls=[];
  const fetcher=async(href,opts={})=>{
    const u=new URL(href);assert.equal(u.origin,cfg.supabaseUrl);calls.push({u,opts});
    if(u.pathname.endsWith('/identities/authorize')){
      assert.equal(u.searchParams.get('provider'),providerDetails(provider).id);
      assert.equal(opts.headers.Authorization,'Bearer fixture-access');
      if(state.collision)return Response.json({error_code:'identity_already_exists',message:'private'},{status:422});
      return Response.json({url:state.target});
    }
    if(u.pathname.endsWith('/token')){
      assert.equal(u.searchParams.get('grant_type'),'pkce');
      const body=JSON.parse(opts.body);assert.equal(body.auth_code,'fixture-code');assert.ok(body.code_verifier.length>=43);
      return Response.json({...session(state.user),provider_token:'never-persist-provider-token'});
    }
    if(u.pathname.endsWith('/user'))return Response.json(state.user);
    throw Error('Unexpected endpoint');
  };
  return {state,calls,storage,cloud:(config=cfg)=>new CloudStore(config,storage,fetcher)};
}

test('provider switches default to Google; unsupported, duplicate and private-mode expansions fail closed',()=>{
  assert.deepEqual(authOptions().providers,['google']);assert.equal(authOptions().linking,false);
  for(const authProviders of [[],['kakao'],['google','google'],['google','__proto__'],['google','custom:evil'],'google'])
    assert.throws(()=>authOptions({authProviders}));
  assert.throws(()=>authOptions({privateGoogleOnly:true,authProviders:['google','kakao']}));
  assert.throws(()=>authOptions({privateGoogleOnly:true,accountLinkingEnabled:true}));
  assert.throws(()=>authOptions({accountLinkingEnabled:'true'}));
});

test('disabled provider rejects before network or session mutation; password entry remains disabled',async()=>{
  const f=fixture('kakao'),s=f.cloud({...cfg,authProviders:['google'],accountLinkingEnabled:false});
  s.remember(session(account()));const before=f.storage.getItem(s.sessionKey);
  await assert.rejects(()=>s.startOAuth(root,{provider:'kakao',link:true}),{code:'oauth_provider_disabled'});
  await assert.rejects(()=>s.login('x@example.test','fixture'),{code:'google_only'});
  assert.equal(f.calls.length,0);assert.equal(f.storage.getItem(s.sessionKey),before);
});

for(const provider of ['kakao','naver']){
  test(`${provider}: SDK PKCE login binds provider, scrubs provider tokens and keeps the Pages return route`,async()=>{
    const f=fixture(provider),s=f.cloud(),url=new URL(await s.startOAuth(root+'#groups',{provider}));
    assert.equal(url.searchParams.get('provider'),providerDetails(provider).id);assert.ok(url.searchParams.get('code_challenge'));
    assert.equal(url.searchParams.get('redirect_to'),root);assert.equal(url.searchParams.has('prompt'),false);
    const result=await f.cloud().finishOAuth(new URLSearchParams('code=fixture-code'),root);
    assert.equal(result.provider,provider);assert.equal(result.returnHash,'#groups');assert.equal(result.user.id,'original');
    assert.ok(!f.storage.getItem(s.sessionKey).includes('never-persist'));assert.equal(f.storage.getItem(s.oauthKey),null);
    assert.ok(f.calls.every(c=>!c.u.pathname.startsWith('/rest/')),'OAuth never merges or rewrites business data');
  });

  test(`${provider}: linking a different email retains UUID; cancel/collision/foreign UUID preserve the original session`,async()=>{
    for(const mode of ['success','cancel','collision','foreign','wrong-provider','disabled-callback']){
      const f=fixture(provider),s=f.cloud();f.state.user=f.state.old;s.remember(session(f.state.old));
      const before=f.storage.getItem(s.sessionKey);f.state.collision=mode==='collision';
      if(mode==='collision'){await assert.rejects(()=>s.startOAuth(root,{provider,link:true}),{code:'identity_already_exists'});}
      else{
        await s.startOAuth(root+'#settings',{provider,link:true});
        f.state.user=account(provider,mode==='foreign'?'other-user':'original');
        if(mode==='wrong-provider')f.state.user=account('google');
        const next=f.cloud(mode==='disabled-callback'?{...cfg,authProviders:['google']}:cfg);
        const params=new URLSearchParams(mode==='cancel'?'error=access_denied':'code=fixture-code');
        if(mode==='success'){
          const result=await next.finishOAuth(params,root);assert.equal(result.linked,true);assert.equal(result.user.id,'original');
          assert.equal(result.user.email,'original@example.test');assert.equal(result.user.identities[0].identity_data.email,'other@example.test');
        }else await assert.rejects(()=>next.finishOAuth(params,root));
      }
      if(mode!=='success')assert.equal(f.storage.getItem(s.sessionKey),before);
    }
  });
}

test('consent target allowlist rejects cross-provider, credentials, foreign origins and paths',()=>{
  for(const [provider,valid] of [['google','https://accounts.google.com/o/oauth2/v2/auth'],['kakao','https://kauth.kakao.com/oauth/authorize'],['naver','https://nid.naver.com/oauth2/authorize']]){
    assert.equal(validOAuthTarget(new URL(valid),cfg.supabaseUrl,provider),true);
    for(const url of ['https://evil.test/oauth/authorize',valid.replace('https://','http://'),valid.replace('https://','https://user:pass@'),valid.replace('/oauth','/evil'),cfg.supabaseUrl+'/auth/v1/authorize?provider=evil'])
      assert.equal(validOAuthTarget(new URL(url),cfg.supabaseUrl,provider),false,url);
  }
  assert.equal(validOAuthTarget(new URL('https://accounts.google.com/o/oauth2/v2/auth'),cfg.supabaseUrl,'kakao'),false);
});
