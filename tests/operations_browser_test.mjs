// Real built UI in mobile Chromium; Auth/API responses are local mocks.
import assert from 'node:assert/strict';import http from 'node:http';import {readFile} from 'node:fs/promises';import {resolve,sep,extname} from 'node:path';
const {chromium}=await import(process.env.MLP_PLAYWRIGHT_MODULE||'playwright');
const {expect}=await import(process.env.MLP_PLAYWRIGHT_MODULE?new URL('./test.mjs',process.env.MLP_PLAYWRIGHT_MODULE).href:'playwright/test');
const root=resolve('dist'),cloud='https://operations-browser-test.supabase.co',errors=[];let browser,serveLegacyWorker=true;
const server=http.createServer(async(req,res)=>{try{const p=decodeURIComponent(new URL(req.url,'http://local').pathname);assert.ok(p.startsWith('/my-life-planner/'));const file=resolve(root,p.slice('/my-life-planner/'.length)||'index.html');assert.ok(file.startsWith(root+sep));res.setHeader('Content-Type',({'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'})[extname(file)]||'application/octet-stream');res.setHeader('Cache-Control','no-store');if(p.endsWith('/sw.js')&&serveLegacyWorker){res.end("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));");return;}res.end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}/my-life-planner/`;
try{
 browser=await chromium.launch({headless:true,...(process.env.MLP_CHROMIUM?{executablePath:process.env.MLP_CHROMIUM}:{})});
 for(const admin of [true,false]){
  const user={id:admin?'admin-fixture':'regular-fixture',email:'fixture@example.test',email_confirmed_at:'2026-12-28',is_anonymous:false,identities:[{provider:'google'}]};
  const context=await browser.newContext({viewport:{width:412,height:915},serviceWorkers:'allow'});let testRequests=0,writes=0;
  await context.addInitScript(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:'mlp.auth.v1.operations-browser-test.supabase.co',value:{user,access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600}});
  await context.route('**/*',async route=>{
   const r=route.request(),u=new URL(r.url()),json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   if(u.origin===new URL(base).origin){if(u.pathname.endsWith('/src/config.js'))return route.fulfill({contentType:'text/javascript',body:'export const config='+JSON.stringify({supabaseUrl:cloud,supabaseKey:'sb_publishable_fixture',googleOnly:true,privateGoogleOnly:false,accountLinkingEnabled:false,authProviders:['google']})});return route.continue();}
   assert.equal(u.origin,cloud);
   if(u.pathname==='/auth/v1/user')return json(user);
   if(u.pathname.endsWith('/mlp_check_access'))return json(true);
   if(u.pathname.endsWith('/ops-alerts')){const b=r.postDataJSON();assert.deepEqual(Object.keys(b),['action']);if(!admin)return json({error:'administrator_required'},403);if(b.action==='test'){testRequests++;return json({queued:1});}return json({enabled:true,admin_devices:1,test_used_today:1+testRequests,test_limit:5,last_checked_at:'2026-12-28T00:30:00Z',checks:[{kind:'morning_push',check_day:'2026-12-28',state:'warning',summary:{scheduler_ok:true,expected:1,displayed:0,accepted:1,unconfirmed:1,failed:0}}],deliveries:[{kind:'test',check_day:'2026-12-28',status:'displayed'}]});}
   if(u.pathname.endsWith('/todo-push'))return json({enabled:false});
   if(u.pathname.startsWith('/rest/v1/')){if(r.method()!=='GET'){writes++;return json({error:'unexpected_write'},400);}const t=u.pathname.split('/').at(-1);return json(t==='tasks'?[{id:'fixture-task',user_id:user.id,title:'보존할 TODO',status:'open',priority:'A',priority_order:1,due_date:'2026-12-28',push_preview:false}]:[]);}
   throw Error('Unexpected path '+u.pathname);
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'#settings');
  await expect(page.getByRole('button',{name:'로그아웃',exact:true})).toBeVisible();
  if(admin){
   await expect(page.getByRole('heading',{name:'운영 상태 점검',exact:true})).toBeVisible();await expect(page.locator('#operations-panel')).toContainText('확인 필요');await expect(page.locator('#operations-panel')).toContainText('기기 표시 확인');
   await page.getByRole('button',{name:'관리자 알림 테스트',exact:true}).click();await expect(page.locator('#toast')).toContainText('이전 버전');assert.equal(testRequests,0,'stale worker cannot consume the daily test');
   serveLegacyWorker=false;await page.reload();await expect(page.getByRole('button',{name:'새 버전으로 업데이트',exact:true})).toBeVisible();await page.getByRole('button',{name:'새 버전으로 업데이트',exact:true}).click();await expect(page.getByRole('heading',{name:'운영 상태 점검',exact:true})).toBeVisible();
   await page.getByRole('button',{name:'관리자 알림 테스트',exact:true}).click();await expect(page.locator('#toast')).toContainText('관리자 테스트 알림');assert.equal(testRequests,1);await page.getByRole('button',{name:'점검 결과 새로고침',exact:true}).click();
  }
  else{await expect(page.locator('#operations-panel')).toBeHidden();await expect(page.getByRole('button',{name:'관리자 알림 테스트',exact:true})).toHaveCount(0);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,'mobile page has no horizontal overflow');
  await page.goto(base+'#tasks');await expect(page.getByText('보존할 TODO',{exact:true})).toBeVisible();assert.equal(writes,0);await context.close();
 }
 assert.deepEqual(errors,[]);console.log('PASS: mobile admin panel, real stale-worker quota protection, waiting-worker update/handshake and session preservation, hidden regular-user panel, refresh/test, no business writes, preserved TODO; Auth/API mocked');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
