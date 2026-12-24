"""Real Chrome/SW/manifest/offline/session. Push subscription, Auth and sender are mocked."""
import functools,http.server,json,os,pathlib,threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Pages(http.server.SimpleHTTPRequestHandler):
 def translate_path(self,path):return super().translate_path(path[len('/my-life-planner'):] if path.startswith('/my-life-planner/') else '/__missing__')
 def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Pages,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}';base=origin+'/my-life-planner/'
cloud='https://push-browser-test.supabase.co';user='00000000-0000-0000-0000-000000000077';state={'configured':True,'enabled':False,'public_key':'B'*87,'last_result':None,'last_sent_at':None,'last_displayed_at':None};calls=[];errors=[];unexpected=[]
def respond(route,body,status=200):route.fulfill(status=status,content_type='application/json',headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body=json.dumps(body))
def route_all(route):
 req=route.request;u=urlparse(req.url)
 if req.url.startswith(origin+'/'):
  if u.path.endswith('/src/config.js'):route.fulfill(content_type='text/javascript',body='export const config='+json.dumps({'supabaseUrl':cloud,'supabaseKey':'sb_publishable_fixture','googleOnly':True,'privateGoogleOnly':False})+';')
  else:route.continue_()
 elif u.hostname=='push-browser-test.supabase.co':
  if req.method=='OPTIONS':respond(route,{})
  elif u.path=='/auth/v1/user':respond(route,{'id':user,'email':'pwa@example.test','email_confirmed_at':'2026-12-23T00:00:00Z'})
  elif u.path.startswith('/auth/v1/logout'):respond(route,{})
  elif u.path.endswith('/mlp_check_access'):respond(route,True)
  elif u.path=='/functions/v1/todo-push':
   b=req.post_data_json;calls.append(b['action']);assert 'owner_id' not in b and req.headers['authorization']=='Bearer fixture-jwt'
   if b['action']=='register':assert b['subscription']['endpoint'].startswith('https://fcm.googleapis.com/');state.update(enabled=True,last_result='registered')
   elif b['action']=='disable':state.update(enabled=False,last_result='disabled')
   elif b['action']=='test':state.update(last_result='accepted',last_sent_at='2026-12-23T00:00:00Z')
   respond(route,state)
  elif u.path.startswith('/rest/v1/'):respond(route,[])
  else:unexpected.append(u.path);route.abort()
 else:unexpected.append(u.hostname);route.abort()
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('MLP_CHROMIUM') or None)
  ctx=browser.new_context(permissions=['notifications'],viewport={'width':390,'height':844});ctx.route('**/*',route_all)
  token={'user':{'id':user,'email':'pwa@example.test'},'access_token':'fixture-jwt','refresh_token':'fixture-refresh','expires_at':9999999999}
  ctx.add_init_script("if(!localStorage.getItem('seeded')){localStorage.setItem('seeded','true');localStorage.setItem('mlp.remember-device','true');localStorage.setItem("+json.dumps('mlp.auth.v1.push-browser-test.supabase.co')+",JSON.stringify("+json.dumps(token)+"));}")
  ctx.add_init_script("""(()=>{let sub=null;Object.defineProperty(ServiceWorkerRegistration.prototype,'pushManager',{get(){return {getSubscription:async()=>sub,subscribe:async options=>(sub={options,toJSON:()=>({endpoint:'https://fcm.googleapis.com/fcm/send/fixture',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}),unsubscribe:async()=>{sub=null;return true;}})}}});})();""")
  p=ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'#settings')
  expect(p.get_by_role('button',name='이 기기 알림 켜기',exact=True)).to_be_visible()
  assert p.evaluate('navigator.serviceWorker.ready.then(r=>r.scope)')==base
  cdp=ctx.new_cdp_session(p);manifest=cdp.send('Page.getAppManifest');assert json.loads(manifest['data'])['display']=='standalone'
  p.get_by_role('button',name='이 기기 알림 켜기',exact=True).click();expect(p.get_by_text('이 기기: 수신 ON',exact=True)).to_be_visible();assert 'register' in calls
  p.get_by_role('button',name='테스트 알림 보내기',exact=True).click();expect(p.locator('#push-state')).to_contain_text('발송 서비스 접수');assert calls.count('test')==1
  state.update(last_result='displayed',last_displayed_at='2026-12-23T00:00:01Z');p.get_by_role('button',name='알림 상태 새로고침',exact=True).click();expect(p.locator('#push-state')).to_contain_text('기기 알림 표시 확인')
  p.get_by_role('button',name='알림 끄기',exact=True).click();expect(p.get_by_text('이 기기: 수신 OFF',exact=True)).to_be_visible()
  second=ctx.new_page();second.goto(base+'#settings');expect(second.get_by_text('pwa@example.test',exact=True)).to_be_visible();assert second.locator('#app .shell').count()==1;second.close()
  urls=p.evaluate('caches.keys().then(async ns=>(await Promise.all(ns.map(async n=>(await (await caches.open(n)).keys()).map(r=>r.url)))).flat())')
  assert sorted(urls)==sorted(base+p for p in ['offline.html','assets/offline.css','assets/themes.css','src/appearance.js','src/offline.js','assets/icons/icon-192.png','assets/icons/icon-512.png']),urls
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  p.get_by_role('button',name='로그아웃',exact=True).click();expect(p.get_by_role('button',name='Google로 계속하기',exact=True)).to_be_visible();assert p.evaluate('localStorage.getItem("mlp.auth.v1.push-browser-test.supabase.co")') is None
  ctx.set_offline(True);p.reload();expect(p.get_by_text('인터넷 연결을 확인해 주세요.',exact=True)).to_be_visible();expect(p.get_by_text('이 화면에서는 기록을 저장하지 않습니다.',exact=True)).to_be_visible()
  assert not errors and not unexpected,(errors,unexpected)
  browser.close();print('PASS: real SW/manifest/Pages scope/public-only cache/offline page, mobile, persistent reopen/logout; push permission/subscription/ON/OFF/test/status flow uses mocked Auth/provider')
finally:server.shutdown();server.server_close()
