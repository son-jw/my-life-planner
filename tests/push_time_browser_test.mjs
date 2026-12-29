// Built UI, synthetic Auth/API responses only. Never connects to a real project.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
const {chromium}=await import(process.env.MLP_PLAYWRIGHT_MODULE||'playwright');
const {expect}=await import(process.env.MLP_PLAYWRIGHT_MODULE?new URL('./test.mjs',process.env.MLP_PLAYWRIGHT_MODULE).href:'playwright/test');
const root=resolve('dist'),cloud='https://push-time-fixture.supabase.co',user={id:'fixture-owner',email:'fixture@example.test',email_confirmed_at:'2026-12-29',is_anonymous:false,identities:[{provider:'google'}]};
let browser,supported=true,legacy=false,failed=false,minute=480;const writes=[],errors=[],tasks=[],taskWrites=[];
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
  if(url.pathname==='/rest/v1/tasks'){
   if(request.method()==='GET')return json(tasks);
   const body=request.postDataJSON();taskWrites.push(body);
   if(request.method()==='POST')tasks.push({...body,id:'00000000-0000-0000-0000-000000000801',user_id:user.id});
   else{assert.equal(request.method(),'PATCH');Object.assign(tasks[0],body);}
   return json([tasks[0]]);
  }
  if(url.pathname.startsWith('/rest/v1/')){assert.equal(request.method(),'GET','no unrelated business writes');return json([]);}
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
 const setTime=async(name,value)=>{
  const picker=page.locator('[data-time-picker]').filter({has:page.locator('input[name="'+name+'"]')});
  if(value===''){await picker.getByLabel('오전·오후',{exact:true}).selectOption('');return;}
  const [hour,minute]=value.split(':').map(Number);
  await picker.getByLabel('오전·오후',{exact:true}).selectOption(hour<12?'am':'pm');
  await picker.getByLabel('시 (1~12)',{exact:true}).selectOption(String(hour%12||12));
  await picker.getByLabel('분',{exact:true}).selectOption(String(minute).padStart(2,'0'));
 };
 const summary=()=>page.locator('[data-time-picker] output');
 await page.goto(base+'#settings');await expect(page.locator('#push-time')).toHaveValue('08:00');
 await setTime('push_time','05:00');await page.getByRole('button',{name:'알림 시간 저장',exact:true}).click();
 await expect(page.locator('#toast')).toContainText('알림 시간을 저장했습니다');assert.equal(minute,300);
 await page.reload();await expect(page.locator('#push-time')).toHaveValue('05:00');
 await setTime('push_time','04:35');await page.getByRole('button',{name:'알림 시간 저장',exact:true}).click();
 await expect(page.locator('#toast')).toContainText('알림 시간을 저장했습니다');assert.equal(minute,275);
 failed=true;await setTime('push_time','08:00');await page.getByRole('button',{name:'알림 시간 저장',exact:true}).click();
 await expect(page.locator('#toast')).toContainText('저장 결과를 확인하지 못했습니다');assert.equal(minute,275);
 await page.getByRole('button',{name:'알림 상태 새로고침',exact:true}).click();await expect(page.locator('#push-time')).toHaveValue('04:35');
 failed=false;await setTime('push_time','');await page.getByRole('button',{name:'알림 시간 저장',exact:true}).click();await expect(page.locator('#push-time')).toHaveValue('08:00');assert.equal(minute,480,'empty settings reset default to 08:00');
 await page.goto(base+'#tasks');await page.getByRole('button',{name:'+ 할 일 추가',exact:true}).click();
 await page.getByRole('dialog').getByLabel('제목',{exact:true}).fill('합성 시간 지정 할 일');await setTime('reminder_time','05:00');
 await page.getByRole('dialog').getByRole('button',{name:'저장',exact:true}).click();
 await expect(page.locator('.task-row')).toContainText('알림 오전 5:00 (05:00)');assert.equal(taskWrites[0].reminder_minute,300);
 await page.getByRole('button',{name:'할 일 수정',exact:true}).click();await expect(page.locator('[name="reminder_time"]')).toHaveValue('05:00');
 await setTime('reminder_time','');await page.getByRole('dialog').getByRole('button',{name:'저장',exact:true}).click();
 await expect(page.locator('.task-row')).toContainText('알림 기본 시간');assert.equal(taskWrites[1].reminder_minute,null);
 await page.getByRole('button',{name:'할 일 수정',exact:true}).click();
 for(const [value,label] of [['17:00','오후 5:00 (17:00)'],['00:00','오전 12:00 (00:00)'],['12:00','오후 12:00 (12:00)']]){
  await setTime('reminder_time',value);await expect(summary()).toHaveText(label);
  await expect(page.locator('[name="reminder_time"]')).toHaveValue(value);
 }
 await setTime('reminder_time','17:00');await page.getByRole('dialog').getByRole('button',{name:'저장',exact:true}).click();
 assert.equal(taskWrites[2].reminder_minute,1020);await page.reload();
 await expect(page.locator('.task-row')).toContainText('알림 오후 5:00 (17:00)');
 await page.getByRole('button',{name:'할 일 수정',exact:true}).click();await expect(summary()).toHaveText('오후 5:00 (17:00)');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile time picker must not overflow');
 await page.setViewportSize({width:360,height:800});await expect(summary()).toBeVisible();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'narrow mobile must not overflow');
 await page.getByRole('dialog').getByRole('button',{name:'취소',exact:true}).click();
 await page.goto(base+'#settings');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile must not overflow');
 supported=false;await page.reload();await expect(page.locator('#push-time')).toHaveCount(0);await expect(page.getByText('시간 선택 기능은 준비 중입니다.',{exact:false})).toBeVisible();
 legacy=true;await page.setViewportSize({width:1280,height:900});await page.reload();await expect(page.getByText('매일 오전 8:00 (08:00) (한국시간)',{exact:true})).toBeVisible();await expect(page.locator('#push-time')).toHaveCount(0);
 assert.ok(writes.every(b=>b.action==='schedule'&&Object.keys(b).sort().join(',')==='action,daily_minute,device_id'));
 assert.deepEqual(errors,[]);
 assert.equal(taskWrites.length,3);
 console.log('PASS: synthetic Chrome mobile/desktop, explicit AM/PM + midnight/noon, optional TODO time create/edit, task/default empty fallback, verified settings save+reload/failure and legacy fallback; only intended fixture writes');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
