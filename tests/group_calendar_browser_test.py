"""Two real mobile Chrome sessions, mocked Auth/API. SQL authorization is tested separately."""
import datetime,functools,http.server,json,os,pathlib,threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Pages(http.server.SimpleHTTPRequestHandler):
 def translate_path(self,path):return super().translate_path(path[len('/my-life-planner'):] if path.startswith('/my-life-planner/') else '/__missing__')
 def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Pages,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}';base=origin+'/my-life-planner/'
cloud='https://calendar-browser-test.supabase.co';gid='10000000-0000-0000-0000-000000000001';today=str(datetime.date.today());rows=[];errors=[];calls=[];active={'A':True,'B':True}
def user(w):return '00000000-0000-0000-0000-0000000000'+('77' if w=='A' else '78')
def respond(r,b,status=200):r.fulfill(status=status,content_type='application/json',headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body=json.dumps(b))
def route_all(r):
 req=r.request;u=urlparse(req.url);who=req.headers.get('authorization','').removeprefix('Bearer fixture-')
 if req.url.startswith(origin+'/'):
  if u.path.endswith('/src/config.js'):r.fulfill(content_type='text/javascript',body='export const config='+json.dumps({'supabaseUrl':cloud,'supabaseKey':'sb_publishable_fixture','googleOnly':True,'privateGoogleOnly':False})+';')
  else:r.continue_()
 elif u.hostname=='calendar-browser-test.supabase.co':
  if req.method=='OPTIONS':respond(r,{})
  elif u.path=='/auth/v1/user':respond(r,{'id':user(who),'email':'fixture@example.test','email_confirmed_at':'2026-12-23'})
  elif u.path.endswith('/mlp_check_access'):respond(r,True)
  elif u.path=='/functions/v1/group-backups':respond(r,{'backups':[]})
  elif u.path.startswith('/rest/v1/'):
   assert req.method=='GET','personal records must never be mutated'
   respond(r,[{'id':'private-event','title':'나만의 일정','event_date':today,'user_id':user(who)}] if u.path.endswith('/events') else [])
  elif u.path=='/functions/v1/family-groups':
   b=req.post_data_json;a=b['action'];calls.append((who,b));assert 'actor' not in b
   if a=='list':respond(r,{'groups':[{'id':gid,'name':'가족 그룹','is_owner':who=='A'}] if active[who] else []})
   elif not active[who]:respond(r,{},400)
   elif a=='detail':respond(r,{'id':gid,'name':'가족 그룹','is_owner':who=='A','members':[{'id':user(who),'nickname':who,'is_owner':who=='A','is_me':True}],'invites':[]})
   elif a=='calendar_list':respond(r,{'events':[{**e,'is_mine':e['writer']==who,'can_edit':who=='A' or e['writer']==who,'author_nickname':e['writer']} for e in rows if not e.get('deleted') and b['payload']['from']<=e['event_date']<=b['payload']['to']]})
   elif a=='calendar_create':
    p=b['payload'];old=next((e for e in rows if e.get('request_key')==p['request_key'] and e['writer']==who),None)
    if old:respond(r,{'id':old['id'],'version':old['version']})
    else:
     e={**p,'id':'20000000-0000-0000-0000-'+str(len(rows)+1).zfill(12),'writer':who,'version':1};rows.append(e);respond(r,{'id':e['id'],'version':1})
   elif a in ('calendar_update','calendar_delete'):
    e=next(e for e in rows if e['id']==b['eid']);assert who=='A' or e['writer']==who
    if b['version']!=e['version'] or e.get('deleted'):respond(r,{},409)
    else:
     e['version']+=1
     if a=='calendar_update':e.update(b['payload'])
     else:e['deleted']=True
     respond(r,{'id':e['id'],'version':e['version']})
   else:raise AssertionError(a)
  else:raise AssertionError(u.path)
 else:raise AssertionError(u.hostname)
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('MLP_CHROMIUM') or None)
  def page(w):
   ctx=browser.new_context(viewport={'width':390,'height':844});ctx.route('**/*',route_all)
   session={'user':{'id':user(w)},'access_token':'fixture-'+w,'refresh_token':'fixture-refresh','expires_at':9999999999}
   ctx.add_init_script("sessionStorage.setItem('mlp.auth.v1.calendar-browser-test.supabase.co',JSON.stringify("+json.dumps(session)+"));")
   p=ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'#groups');p.get_by_role('button',name='가족 그룹'+(' · 그룹장' if w=='A' else ''),exact=True).click();expect(p.get_by_role('button',name='그룹에 일정 공유',exact=True)).to_be_enabled();return p
  a=page('A');f=a.locator('[data-calendar-form]');f.locator('[name=title]').fill('<img src=x onerror=alert(1)>');f.locator('[name=notes]').fill('가족만 보는 메모');f.locator('[name=event_time]').fill('08:00');f.get_by_role('button',name='그룹에 일정 공유',exact=True).click();expect(a.locator('.shared-event')).to_have_count(1);assert a.locator('#group-calendar img').count()==0
  b=page('B');expect(b.locator('.shared-event')).to_have_count(1);assert b.get_by_role('button',name='공유 일정 수정',exact=True).count()==0
  f=b.locator('[data-calendar-form]');f.locator('[name=title]').fill('멤버 일정');f.get_by_role('button',name='그룹에 일정 공유',exact=True).click();expect(b.locator('.shared-event')).to_have_count(2)
  b.get_by_role('button',name='공유 일정 수정',exact=True).click();f=b.locator('[data-calendar-form]');f.locator('[name=title]').fill('내 미저장 초안')
  a.get_by_role('button',name='일정 새로고침',exact=True).click();expect(a.locator('.shared-event')).to_have_count(2);a.locator('.shared-event').filter(has_text='멤버 일정').get_by_role('button',name='공유 일정 수정',exact=True).click();a.locator('[data-calendar-form] [name=title]').fill('그룹장이 변경');a.get_by_role('button',name='공유 일정 변경 저장',exact=True).click();expect(a.locator('.shared-event').filter(has_text='그룹장이 변경')).to_have_count(1)
  b.get_by_role('button',name='공유 일정 변경 저장',exact=True).click();expect(b.get_by_role('button',name='최신 내용 불러오기',exact=True)).to_be_visible();expect(b.locator('[data-calendar-form] [name=title]')).to_have_value('내 미저장 초안');assert rows[1]['title']=='그룹장이 변경'
  b.once('dialog',lambda d:d.accept());b.get_by_role('button',name='최신 내용 불러오기',exact=True).click();expect(b.locator('[data-calendar-form] [name=title]')).to_have_value('그룹장이 변경');b.locator('[data-calendar-form] [name=title]').fill('멤버가 다시 저장');b.get_by_role('button',name='공유 일정 변경 저장',exact=True).click();expect(b.locator('.shared-event').filter(has_text='멤버가 다시 저장')).to_have_count(1)
  a.get_by_role('button',name='일정 새로고침',exact=True).click();expect(a.locator('.shared-event').filter(has_text='멤버가 다시 저장')).to_have_count(1);a.once('dialog',lambda d:d.accept());a.locator('.shared-event').filter(has_text='멤버가 다시 저장').get_by_role('button',name='공유 일정 삭제',exact=True).click();expect(a.locator('.shared-event')).to_have_count(1)
  assert a.evaluate('document.documentElement.scrollWidth<=innerWidth')
  a.get_by_role('button',name='다음 달',exact=True).click();expect(a.locator('.shared-event')).to_have_count(0);a.get_by_role('button',name='오늘',exact=True).click();expect(a.locator('.shared-event')).to_have_count(1)
  active['B']=False;b.get_by_role('button',name='일정 새로고침',exact=True).click();expect(b.locator('#group-calendar [role=alert]')).to_be_visible();assert b.locator('.shared-event,[data-calendar-form]').count()==0
  for boundary in ['1000-01-01','9999-12-31']:
   f=a.locator('[data-calendar-form]');f.locator('[name=title]').fill('범위 경계 일정');f.locator('[name=event_date]').fill(boundary);f.get_by_role('button',name='그룹에 일정 공유',exact=True).click();expect(a.locator('.shared-event').filter(has_text='범위 경계 일정')).to_have_count(1);a.get_by_role('button',name='오늘',exact=True).click();expect(a.locator('.shared-event')).to_have_count(1)
  a.goto(base+'#calendar');expect(a.get_by_text('나만의 일정',exact=True).first).to_be_visible();assert '<img src=x' not in a.locator('.content').inner_text()
  assert not errors,errors;browser.close();print('PASS: two-session mobile shared calendar CRUD, member read-only vs owner editing, conflict/draft preservation, latest reload, month/today, XSS safety, removed-member clearing and personal calendar isolation; Auth/API mocked')
finally:server.shutdown();server.server_close()
