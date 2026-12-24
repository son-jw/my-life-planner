"""Real mobile Chrome/Pages UI, mocked Auth and group API. Never contacts production."""
import functools,http.server,json,os,pathlib,threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Pages(http.server.SimpleHTTPRequestHandler):
 def translate_path(self,path):return super().translate_path(path[len('/my-life-planner'):] if path.startswith('/my-life-planner/') else '/__missing__')
 def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Pages,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}';base=origin+'/my-life-planner/'
cloud='https://groups-browser-test.supabase.co';uid='00000000-0000-0000-0000-000000000077';gid='10000000-0000-0000-0000-000000000001';token='a'*64
state={'group':None,'member':None,'owner':True,'fail':False};calls=[];errors=[];unexpected=[]
def respond(route,body,status=200):route.fulfill(status=status,content_type='application/json',headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body=json.dumps(body))
def route_all(route):
 req=route.request;u=urlparse(req.url)
 if req.url.startswith(origin+'/'):
  if u.path.endswith('/src/config.js'):route.fulfill(content_type='text/javascript',body='export const config='+json.dumps({'supabaseUrl':cloud,'supabaseKey':'sb_publishable_fixture','googleOnly':True,'privateGoogleOnly':False})+';')
  else:route.continue_()
 elif u.hostname=='groups-browser-test.supabase.co':
  if req.method=='OPTIONS':respond(route,{})
  elif u.path=='/auth/v1/user':respond(route,{'id':uid,'email':'groups@example.test','email_confirmed_at':'2026-12-23T00:00:00Z'})
  elif u.path.startswith('/auth/v1/logout'):respond(route,{})
  elif u.path.endswith('/mlp_check_access'):respond(route,True)
  elif u.path=='/functions/v1/group-backups':respond(route,{'backups':[]})
  elif u.path=='/functions/v1/family-groups':
   b=req.post_data_json;calls.append(b);a=b['action'];assert 'actor' not in b
   if state['fail']:respond(route,{},400);return
   if a=='list':respond(route,{'groups':[{'id':gid,'name':state['group'],'is_owner':state['owner']}] if state['member'] else []})
   elif a=='create':state.update(group=b['title'],member=b['nickname'],owner=True);respond(route,{'group_id':gid})
   elif a=='detail':respond(route,{'id':gid,'name':state['group'],'is_owner':state['owner'],'members':[{'id':uid,'nickname':state['member'],'is_me':True,'is_owner':state['owner']}],'invites':[{'id':gid,'expires_at':'2099-01-01T00:00:00Z','revoked':state.get('revoked',False),'used':False}] if state.get('invited') else []})
   elif a=='calendar_list':respond(route,{'events':[]})
   elif a=='invite':state['invited']=True;respond(route,{'token':token})
   elif a=='revoke':state['revoked']=True;respond(route,{'ok':True})
   elif a=='preview':respond(route,{'group_id':gid,'name':'친구 그룹','already_member':False})
   elif a=='accept':state.update(group='친구 그룹',member=b['nickname'],owner=False,invited=False);respond(route,{'group_id':gid})
   elif a=='nickname':state['member']=b['nickname'];respond(route,{'ok':True})
   elif a=='leave':state['member']=None;respond(route,{'ok':True})
   else:unexpected.append(a);route.abort()
  elif u.path.startswith('/rest/v1/'):assert req.method=='GET';respond(route,[])
  else:unexpected.append(u.path);route.abort()
 else:unexpected.append(u.hostname);route.abort()
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('MLP_CHROMIUM') or None)
  ctx=browser.new_context(viewport={'width':390,'height':844});ctx.route('**/*',route_all)
  session={'user':{'id':uid,'email':'groups@example.test'},'access_token':'fixture-jwt','refresh_token':'fixture-refresh','expires_at':9999999999}
  ctx.add_init_script("sessionStorage.setItem('mlp.auth.v1.groups-browser-test.supabase.co',JSON.stringify("+json.dumps(session)+"));")
  p=ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'#groups')
  expect(p.get_by_text('아직 가입한 그룹이 없습니다.',exact=True)).to_be_visible();expect(p.get_by_role('button',name='그룹 만들기',exact=True)).to_be_enabled()
  f=p.locator('[data-group-form=create]');f.locator('[name=title]').fill('<img src=x onerror=alert(1)>');f.locator('[name=nickname]').fill('내 별명');f.get_by_role('button').click()
  expect(p.locator('#family-groups h2').filter(has_text='<img')).to_be_visible();assert p.locator('#family-groups img').count()==0
  expect(p.locator('[data-group-form=nickname] [name=nickname]')).to_have_value('내 별명')
  p.get_by_role('button',name='초대 링크 만들기',exact=True).click();expect(p.get_by_label('초대 링크',exact=True)).to_have_value(base+'#invite='+token)
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  p.get_by_role('button',name='초대 취소',exact=True).click();expect(p.get_by_text('취소됨',exact=False)).to_be_visible();assert p.get_by_label('초대 링크',exact=True).count()==0
  # Opening an invite scrubs URL, retains context, previews only, never auto-accepts.
  state['member']=None;p.goto(base+'#invite='+token);expect(p.get_by_text('그룹으로 초대받았습니다.',exact=False)).to_be_visible();assert p.url.endswith('#groups')
  assert not any(c['action']=='accept' for c in calls)
  f=p.locator('[data-group-form=accept]');f.locator('[name=nickname]').fill('친구');f.get_by_role('button').click();expect(p.get_by_role('button',name='그룹 나가기',exact=True)).to_be_enabled();assert p.get_by_role('button',name='초대 링크 만들기',exact=True).count()==0
  assert p.evaluate('sessionStorage.getItem("mlp.family.invite")') is None
  f=p.locator('[data-group-form=nickname]');f.locator('[name=nickname]').fill('새 별명');f.get_by_role('button').click();expect(p.get_by_text('새 별명 · 나',exact=True)).to_be_visible()
  # Revoked access or API failure must clear old group detail and names.
  state['fail']=True;p.get_by_role('button',name='새로고침',exact=True).click();expect(p.locator('#family-groups [role=alert]')).to_be_visible();assert p.get_by_text('새 별명 · 나',exact=True).count()==0
  state['fail']=False;p.reload();expect(p.get_by_role('button',name='친구 그룹',exact=True)).to_be_enabled();p.get_by_role('button',name='친구 그룹',exact=True).click();expect(p.get_by_role('button',name='그룹 나가기',exact=True)).to_be_enabled()
  p.once('dialog',lambda d:d.accept());p.get_by_role('button',name='그룹 나가기',exact=True).click();expect(p.get_by_text('아직 가입한 그룹이 없습니다.',exact=True)).to_be_visible()
  # Anonymous invite entry survives until sign-in, but displays no membership.
  anon=browser.new_context(viewport={'width':390,'height':844});anon.route('**/*',route_all);q=anon.new_page();q.goto(base+'#invite='+token)
  expect(q.get_by_text('그룹 초대가 있습니다. Google 로그인 후 가입 내용을 확인해 주세요.',exact=True)).to_be_visible();assert q.url.endswith('#groups');assert q.get_by_role('button',name='초대 수락하고 가입',exact=True).count()==0
  assert not errors and not unexpected,(errors,unexpected)
  browser.close();print('PASS: mobile groups/create/nickname/invite/revoke/preview/explicit accept/leave, XSS escaping, failure clearing, URL token scrubbing, anonymous invite context; mocked Auth/API, no real invitation sent')
finally:server.shutdown();server.server_close()
