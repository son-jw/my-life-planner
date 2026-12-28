// Built Pages routes + real Auth SDK; all Auth/provider requests are mocked.
// Requires Playwright (or MLP_PLAYWRIGHT_MODULE pointing to its ESM entry).
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
const {chromium}=await import(process.env.MLP_PLAYWRIGHT_MODULE||'playwright');
const {expect}=await import(process.env.MLP_PLAYWRIGHT_MODULE?new URL('./test.mjs',process.env.MLP_PLAYWRIGHT_MODULE).href:'playwright/test');
const dist=resolve('dist'),cloud='https://providers-browser-test.supabase.co',sessionKey='mlp.auth.v1.providers-browser-test.supabase.co';
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname);
  if(!pathname.startsWith('/my-life-planner/'))throw Error('outside Pages');
  if(pathname==='/my-life-planner/frame-host.html'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Frame security fixture</title>');return;}
  const file=resolve(dist,pathname.slice('/my-life-planner/'.length)||'index.html');
  if(!file.startsWith(dist+sep))throw Error('outside dist');
  res.setHeader('Content-Type',({'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'})[extname(file)]||'application/octet-stream');
  res.end(await readFile(file));
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}/my-life-planner/`,errors=[],unexpected=[];
let browser;
const providerId=p=>p==='naver'?'custom:naver':p;
const user=(providers=['google'],id='original')=>({id,email:'original@example.test',email_confirmed_at:'2026-12-24T00:00:00Z',is_anonymous:false,
 identities:providers.map(p=>({provider:providerId(p),user_id:id,identity_data:{email:p==='google'?'original@example.test':'different@example.test'}}))});
const session=account=>({user:account,access_token:'fixture-access',refresh_token:'fixture-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer'});
const records={goals:[{id:'goal',user_id:'original',title:'보존할 목표',progress_mode:'manual',progress:0}],
 tasks:[{id:'task',user_id:'original',title:'보존할 TODO',priority:'A',priority_order:1,status:'open'}],
 events:[],diary_entries:[{id:'diary',user_id:'original',entry_date:'2026-12-24',title:'보존할 일기',body:'본문',mood:'calm'}],habits:[],habit_logs:[]};
const before=structuredClone(records),state={providers:['google'],linking:false,user:user(),collision:false};let authRequests=0;
try{
 browser=await chromium.launch({headless:true,...(process.env.MLP_CHROMIUM?{executablePath:process.env.MLP_CHROMIUM}:{})});
 const context=await browser.newContext({viewport:{width:412,height:915},serviceWorkers:'block'});
 await context.route('**/*',async route=>{
  const request=route.request(),u=new URL(request.url()),json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  if(u.origin===new URL(base).origin){
   if(u.pathname.endsWith('/src/config.js'))return route.fulfill({contentType:'text/javascript',body:'export const config='+JSON.stringify({supabaseUrl:cloud,supabaseKey:'sb_publishable_fixture',googleOnly:true,privateGoogleOnly:false,authProviders:state.providers,accountLinkingEnabled:state.linking})+';'});
   return route.continue();
  }
  if(['accounts.google.com','kauth.kakao.com','nid.naver.com'].includes(u.hostname)&&request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<h1>Mock consent</h1>'});
  if(u.origin!==cloud){unexpected.push(u.hostname);return route.abort();}
  authRequests++;
  if(u.pathname.endsWith('/identities/authorize')){
   if(state.collision)return route.fulfill({status:422,contentType:'application/json',body:JSON.stringify({error_code:'identity_already_exists',message:'private-upstream-error'})});
   const provider=u.searchParams.get('provider'),target=provider==='kakao'?'https://kauth.kakao.com/oauth/authorize':provider==='custom:naver'?'https://nid.naver.com/oauth2/authorize':'https://accounts.google.com/o/oauth2/v2/auth';
   assert.match(request.headers().authorization,/^Bearer (fixture|candidate)-access$/);return json({url:target+'?fixture=1'});
  }
  if(u.pathname.endsWith('/authorize'))return route.fulfill({contentType:'text/html',body:'<h1>Mock OAuth start</h1>'});
  if(u.pathname.endsWith('/token')){const body=request.postDataJSON();assert.equal(u.searchParams.get('grant_type'),'pkce');assert.equal(body.auth_code,'fixture-code');assert.ok(body.code_verifier.length>=43);return json({...session(state.user),access_token:'candidate-access',provider_token:'never-persist-provider-token'});}
  if(u.pathname.endsWith('/user'))return json(state.user.id==='foreign'&&request.headers().authorization==='Bearer fixture-access'?user():state.user);
  if(u.pathname.endsWith('/logout'))return json({});
  if(u.pathname.endsWith('/mlp_check_access'))return json(true);
  if(u.pathname==='/rest/v1/mlp_backups')return json([]);
  if(u.pathname==='/functions/v1/todo-push')return json({configured:false,enabled:false});
  if(u.pathname==='/functions/v1/ops-alerts')return route.fulfill({status:403,contentType:'application/json',body:'{"error":"administrator_required"}'});
  if(u.pathname.startsWith('/rest/v1/')){assert.equal(request.method(),'GET','OAuth cannot mutate records');const rows=records[u.pathname.split('/').at(-1)];assert.ok(rows);return json(state.user.id==='original'?rows:[]);}
  unexpected.push(u.pathname);return route.abort();
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.text().includes('never-persist')||m.text().includes('private-upstream'))errors.push('upstream secret leaked');});
 // Even with an existing same-origin session, an embedded app cannot restore
 // Auth or fetch private records. Top-level PWA/normal browser use is unchanged.
 const embedded=await context.newPage(),frameErrors=[];
 embedded.on('pageerror',e=>frameErrors.push(String(e)));
 await embedded.goto(base);await embedded.evaluate(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:sessionKey,value:session(state.user)});
 await embedded.goto(base+'frame-host.html');
 const requestsBeforeFrame=authRequests;
 await embedded.setContent(`<iframe src="${base}"></iframe>`);
 await expect(embedded.frameLocator('iframe').getByText('Dayweave는 브라우저에서 직접 열어 주세요.',{exact:true})).toBeVisible();
 await expect(embedded.frameLocator('iframe').locator('button,input,form')).toHaveCount(0);
 assert.equal(authRequests,requestsBeforeFrame);assert.ok(frameErrors.some(e=>e.includes('Embedded Dayweave execution blocked')));await embedded.close();
 await page.goto(base);await expect(page.getByRole('button',{name:'Google로 계속하기',exact:true})).toBeVisible();
 await expect(page.locator('[data-action="oauth-login"]')).toHaveCount(0);
 // Existing installed-session key remains valid with default Google-only config.
 await page.evaluate(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:sessionKey,value:session(state.user)});
 await page.goto(base+'#settings');await page.reload();await expect(page.locator('[data-account-id]')).toHaveText('original');
 await expect(page.locator('[data-action="oauth-link"]')).toHaveCount(0);
 state.providers=['google','kakao','naver'];state.linking=true;await page.reload();
 for(const [provider,label,origin] of [['kakao','카카오','https://kauth.kakao.com'],['naver','네이버','https://nid.naver.com']]){
  await expect(page.getByRole('button',{name:label+' 계정 연결',exact:true})).toBeVisible();
  await page.getByRole('button',{name:label+' 계정 연결',exact:true}).click();await page.waitForURL(origin+'/**');
  state.user=user(['google',...(provider==='naver'?['kakao']:[]),provider]);
  await page.goto(base+'?code=fixture-code');await expect(page.locator('[data-account-id]')).toHaveText('original');
  await expect(page.getByText(label+': 연결됨',{exact:true})).toBeVisible();assert.equal(new URL(page.url()).hash,'#settings');
  assert.ok(!(await page.evaluate(key=>sessionStorage.getItem(key),sessionKey)).includes('never-persist'));
 }
 // Cancellation and an already-used identity never overwrite the original UUID.
 for(const mode of ['cancel','collision','foreign']){
  state.user=user();state.collision=mode==='collision';await page.goto(base+'#settings');
  await page.evaluate(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:sessionKey,value:session(state.user)});await page.reload();
  await page.getByRole('button',{name:'카카오 계정 연결',exact:true}).click();
  if(mode==='collision')await expect(page.locator('#toast')).toContainText('다른 사용자');
  else{
   await page.waitForURL('https://kauth.kakao.com/**');
   if(mode==='foreign')state.user=user(['kakao'],'foreign');
   // Keep the old user's verification endpoint available for session recovery.
   if(mode==='cancel')await page.goto(base+'?error=access_denied');
   else{
    // Token/user response has a foreign UUID; the stored session must survive.
    await page.goto(base+'?code=fixture-code');await expect(page.locator('[data-account-id]')).toHaveText('original');
   }
  }
  assert.equal(JSON.parse(await page.evaluate(key=>sessionStorage.getItem(key),sessionKey)).user.id,'original');
 }
 state.user=user();state.collision=false;
 await page.goto(base);await page.evaluate(()=>sessionStorage.clear());await page.goto(base);
 for(const provider of ['google','kakao','naver']){
  const label=provider==='google'?'Google':provider==='kakao'?'카카오':'네이버';
  await page.getByRole('button',{name:label+'로 계속하기',exact:true}).click();await page.waitForURL(cloud+'/auth/v1/authorize?*');
  const url=new URL(page.url());assert.equal(url.searchParams.get('provider'),providerId(provider));assert.equal(url.searchParams.get('redirect_to'),base);
  state.user=user([provider]);await page.goto(base+'?code=fixture-code');await expect(page.locator('.hero')).toBeVisible();
  assert.ok(!page.url().includes('code='));await page.reload();await expect(page.locator('.hero')).toBeVisible();
  await page.evaluate(()=>sessionStorage.clear());await page.goto(base);
 }
 assert.deepEqual(records,before);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 console.log('PASS: mobile Pages default Google-only/session continuity; opt-in provider buttons; Kakao/Naver different-email linking/same UUID; cancel/collision/foreign UUID safety; all three PKCE login/callback/reload; no record mutations or secret leakage. All providers mocked.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
