"""Real Chrome/CSS/media/keyboard/storage; Auth/push API mocked, production blocked."""
import functools,http.server,json,os,pathlib,threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Pages(http.server.SimpleHTTPRequestHandler):
 def translate_path(self,path):return super().translate_path(path[len('/my-life-planner'):] if path.startswith('/my-life-planner/') else '/__missing__')
 def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Pages,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}';base=origin+'/my-life-planner/';cloud='https://appearance-test.supabase.co';key='mlp.auth.v1.appearance-test.supabase.co'
calls=[];errors=[];unexpected=[]
def uid(w):return '00000000-0000-0000-0000-0000000000'+('77' if w=='A' else '78')
def token(w):return {'user':{'id':uid(w),'email':'fixture@example.test'},'access_token':'fixture-'+w,'refresh_token':'fixture-refresh','expires_at':9999999999}
def respond(r,b):r.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body=json.dumps(b))
def route_all(r):
 req=r.request;u=urlparse(req.url)
 if req.url.startswith(origin+'/'):
  if u.path.endswith('/src/config.js'):r.fulfill(content_type='text/javascript',body='export const config='+json.dumps({'supabaseUrl':cloud,'supabaseKey':'sb_publishable_fixture','googleOnly':True,'privateGoogleOnly':False})+';')
  else:r.continue_()
 elif u.hostname=='appearance-test.supabase.co':
  if req.method=='OPTIONS':respond(r,{})
  elif u.path=='/auth/v1/user':respond(r,{'id':uid(req.headers.get('authorization','').removeprefix('Bearer fixture-')),'email':'fixture@example.test','email_confirmed_at':'2026-12-23'})
  elif u.path.endswith('/logout'):respond(r,{})
  elif u.path.endswith('/mlp_check_access'):respond(r,True)
  elif u.path=='/functions/v1/todo-push':calls.append(req.post_data_json['action']);respond(r,{'configured':True,'enabled':True,'last_result':'displayed'})
  elif u.path.startswith('/rest/v1/'):assert req.method=='GET','theme must never mutate personal records';respond(r,[])
  else:unexpected.append(u.path);r.abort()
 else:unexpected.append(u.hostname);r.abort()
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(headless=True,executable_path=os.environ.get('MLP_CHROMIUM') or None);ctx=b.new_context(viewport={'width':1440,'height':1000},color_scheme='light');ctx.route('**/*',route_all)
  ctx.add_init_script("if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','true');localStorage.setItem('mlp.theme','dark');sessionStorage.setItem("+json.dumps(key)+",JSON.stringify("+json.dumps(token('A'))+"));}window.permissionRequests=0;Notification.requestPermission=async()=>{window.permissionRequests++;throw Error('unexpected permission prompt')};")
  p=ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'#settings');expect(p.get_by_role('button',name='시스템 설정',exact=True)).to_be_visible()
  expect(p.locator('html')).to_have_attribute('data-theme','dark');expect(p.locator('html')).to_have_attribute('data-design-theme','productivity')
  out=pathlib.Path(os.environ['MLP_SCREENSHOTS']) if os.environ.get('MLP_SCREENSHOTS') else None
  if out:out.mkdir(parents=True,exist_ok=True)
  for theme,name in [('productivity','생산성'),('cozy','감성'),('cat','고양이')]:
   p.locator('[data-appearance-theme='+theme+']').click();expect(p.locator('[data-appearance-theme='+theme+']')).to_have_attribute('aria-pressed','true')
   for mode,label in [('light','라이트'),('dark','다크')]:
    p.get_by_role('button',name=label,exact=True).click();expect(p.locator('html')).to_have_attribute('data-theme',mode);expect(p.locator('html')).to_have_attribute('data-design-theme',theme)
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    p.goto(base+'#home');expect(p.locator('.hero')).to_be_visible();assert p.locator('.cat:visible').count()>0 if theme=='cat' else p.locator('.cat:visible').count()==0
    if out:p.screenshot(path=str(out/f'{theme}-{mode}-desktop.png'),full_page=True)
    p.set_viewport_size({'width':390,'height':844});assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    if out:p.screenshot(path=str(out/f'{theme}-{mode}-mobile.png'),full_page=True)
    p.set_viewport_size({'width':1440,'height':1000});p.goto(base+'#settings')
  assert p.evaluate('window.permissionRequests')==0 and all(a=='status' for a in calls),calls
  p.locator('[data-appearance-theme=cozy]').click();p.get_by_role('button',name='시스템 설정',exact=True).click();p.emulate_media(color_scheme='dark');expect(p.locator('html')).to_have_attribute('data-theme','dark');p.emulate_media(color_scheme='light');expect(p.locator('html')).to_have_attribute('data-theme','light');expect(p.get_by_role('button',name='시스템 설정',exact=True)).to_have_attribute('aria-pressed','true')
  p.reload();expect(p.locator('html')).to_have_attribute('data-design-theme','cozy');expect(p.get_by_role('button',name='시스템 설정',exact=True)).to_be_visible()
  p.goto(base+'#tasks');p.locator('[data-action=new-task]').first.click();modal=p.locator('dialog');modal.locator('[name=title]').fill('미저장 모달');p.emulate_media(color_scheme='dark');expect(modal.locator('[name=title]')).to_have_value('미저장 모달');assert modal.evaluate('el=>getComputedStyle(el).backgroundColor')==p.evaluate('getComputedStyle(document.querySelector(".panel")).backgroundColor');modal.locator('[data-action=close-modal]').first.click()
  # Colour switching preserves the same input node and unsaved diary draft.
  p.goto(base+'#diary');p.locator('[name=body]').fill('저장하지 않은 초안');p.evaluate('window.draftNode=document.querySelector("[name=body]")');p.get_by_role('button',name='컬러 모드 전환',exact=True).click();expect(p.locator('[name=body]')).to_have_value('저장하지 않은 초안');assert p.evaluate('window.draftNode===document.querySelector("[name=body]")')
  p.once('dialog',lambda d:d.accept());p.goto(base+'#settings');expect(p.locator('[data-appearance-theme=cozy]')).to_be_visible()
  # Keyboard operation retains visible focus and exposes selected state.
  choice=p.locator('[data-appearance-theme=cat]');choice.focus();p.keyboard.press('Enter');expect(choice).to_have_attribute('aria-pressed','true');assert p.evaluate('getComputedStyle(document.activeElement).outlineStyle')!='none'
  p.locator('[data-appearance-theme=cozy]').click();p.get_by_role('button',name='다크',exact=True).click()
  p.evaluate('([k,t])=>sessionStorage.setItem(k,JSON.stringify(t))',[key,token('B')]);p.reload();expect(p.locator('html')).to_have_attribute('data-design-theme','productivity');expect(p.locator('html')).to_have_attribute('data-color-mode','system');p.locator('[data-appearance-theme=cat]').click();p.get_by_role('button',name='라이트',exact=True).click()
  p.evaluate('([k,t])=>sessionStorage.setItem(k,JSON.stringify(t))',[key,token('A')]);p.reload();expect(p.locator('html')).to_have_attribute('data-design-theme','cozy');expect(p.locator('html')).to_have_attribute('data-theme','dark')
  expect(p.get_by_role('button',name='시스템 설정',exact=True)).to_be_visible();p.evaluate('navigator.serviceWorker.ready.then(()=>true)');ctx.set_offline(True);p.reload();expect(p.get_by_text('인터넷 연결을 확인해 주세요.',exact=True)).to_be_visible();expect(p.locator('html')).to_have_attribute('data-design-theme','cozy');expect(p.locator('html')).to_have_attribute('data-theme','dark');ctx.set_offline(False);p.get_by_role('link',name='다시 열기',exact=True).click();expect(p.get_by_role('button',name='시스템 설정',exact=True)).to_be_visible()
  p.get_by_role('button',name='로그아웃',exact=True).click();expect(p.get_by_role('button',name='Google로 계속하기',exact=True)).to_be_visible();expect(p.locator('html')).to_have_attribute('data-design-theme','productivity')
  fresh=b.new_context(color_scheme='dark');fresh.route('**/*',route_all);q=fresh.new_page();q.goto(base);expect(q.locator('html')).to_have_attribute('data-design-theme','productivity');expect(q.locator('html')).to_have_attribute('data-color-mode','system');expect(q.locator('html')).to_have_attribute('data-theme','dark');assert q.title()=='Dayweave · 데이위브'
  assert not errors and not unexpected,(errors,unexpected);b.close();print('PASS: six palettes desktop/mobile, legacy mode, system changes, reload, two-account/login isolation, keyboard/selected state, diary draft retention and no theme-triggered push mutations/permissions; Auth/API mocked')
finally:server.shutdown();server.server_close()
