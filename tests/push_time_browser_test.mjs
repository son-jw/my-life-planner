// Built UI, synthetic Auth/API responses only. Never connects to a real project.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
const {chromium}=await import(process.env.MLP_PLAYWRIGHT_MODULE||'playwright');
const {expect}=await import(process.env.MLP_PLAYWRIGHT_MODULE?new URL('./test.mjs',process.env.MLP_PLAYWRIGHT_MODULE).href:'playwright/test');
const root=resolve('dist'),cloud='https://push-time-fixture.supabase.co',user={id:'fixture-owner',email:'fixture@example.test',email_confirmed_at:'2026-12-29',is_anonymous:false,identities:[{provider:'google'}]};
let browser,supported=true,legacy=false,failed=false,minute=480;const writes=[],errors=[];
const server=http.createServer(async(req,res)=>{try{
 const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname);assert.ok(pathname.startsWith('/my-life-planner/'));
 const file=resolve(root,pathname.slice('/my-life-planner/'.length)||'index.html');assert.ok(file.startsWith(root+sep));
 res.setHeader('Content-Type',({'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}/my-life-planner/`;
try{
 browser=await chromium.launch({headless:true,...(process.env.MLP_CHROMIUM?{executablePath:process.env.MLP_CHROMIUM}:{})});
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 await context.addInitScript(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:'mlp.auth.v1.push-time-fixture.supabase.co',value:{user,access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600}});
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url()),json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(url.origin===new URL(base).origin){
   if(url.pathname.endsWith('/src/config.js'))return route.fulfill({contentType:'text/javascript',body:'export const config='+JSON.stringify({supabaseUrl:cloud,supabaseKey:'sb_publishable_fixture',googleOnly:true,privateGoogleOnly:false,authProviders:['google'],accountLinkingEnabled:false})});
   return route.continue();
  }
  assert.equal(url.origin,cloud,'unexpected external request');
  if(url.pathname.endsWith('/user'))return json(user);
  if(url.pathname.endsWith('/mlp_check_access'))return json(true);
  if(url.pathname.endsWith('/ops-alerts'))return json({error:'administrator_required'},403);
  if(url.pathname.startsWith('/rest/v1/')){assert.equal(request.method(),'GET','no business writes');return json([]);}
  if(url.pathname.endsWith('/todo-push')){
   const body=request.postDataJSON();
   if(body.action==='schedule'){
    writes.push(body);if(failed)return json({error:'fixture_failure'},503);
    assert.ok(Number.isInteger(body.daily_minute));minute=body.daily_minute;
   }else assert.equal(body.action,'status');
   return json({configured:true,enabled:true,last_result:'displayed',...(legacy?{}:{daily_minute:minute,schedule_supported:supported})});
  }
  throw Error('unexpected fixture route');
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'#settings');await expect(page.locator('#push-time')).toHaveValue('08:00');
 await page.locator('#push-time').fill('05:00');await page.getByRole('button',{name:'알림 시간 저장',exact:true}).click();
 await expect(page.locator('#toast')).toContainText('알림 시간을 저장했습니다');assert.equal(minute,300);
 await page.reload();await expect(page.locator('#push-time')).toHaveValue('05:00');
 await page.locator('#push-time').fill('04:35');await page.getByRole('button',{name:'알림 시간 저장',exact:true}).click();
 await expect(page.locator('#toast')).toContainText('알림 시간을 저장했습니다');assert.equal(minute,275);
 failed=true;await page.locator('#push-time').fill('08:00');await page.getByRole('button',{name:'알림 시간 저장',exact:true}).click();
 await expect(page.locator('#toast')).toContainText('저장 결과를 확인하지 못했습니다');assert.equal(minute,275);
 await page.getByRole('button',{name:'알림 상태 새로고침',exact:true}).click();await expect(page.locator('#push-time')).toHaveValue('04:35');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile must not overflow');
 supported=false;await page.reload();await expect(page.locator('#push-time')).toHaveCount(0);await expect(page.getByText('시간 선택 기능은 준비 중입니다.',{exact:false})).toBeVisible();
 legacy=true;await page.setViewportSize({width:1280,height:900});await page.reload();await expect(page.getByText('매일 08:00 (한국시간)',{exact:true})).toBeVisible();await expect(page.locator('#push-time')).toHaveCount(0);
 assert.ok(writes.every(b=>b.action==='schedule'&&Object.keys(b).sort().join(',')==='action,daily_minute,device_id'));
 assert.deepEqual(errors,[]);
 console.log('PASS: synthetic Chrome mobile/desktop, 08:00 default, 05:00/custom save+reload, explicit failure, unsupported/legacy fallback, no business writes');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
