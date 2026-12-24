"""Real mobile Chrome UI, mocked Auth/calendar/backup API; no production access."""
import datetime,functools,http.server,json,os,pathlib,threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Pages(http.server.SimpleHTTPRequestHandler):
 def translate_path(self,path):return super().translate_path(path[len('/my-life-planner'):] if path.startswith('/my-life-planner/') else '/__missing__')
 def log_message(self,*_):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Pages,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}';base=origin+'/my-life-planner/';cloud='https://group-backup-test.supabase.co'
gid='10000000-0000-0000-0000-000000000001';bid='20000000-0000-0000-0000-000000000001';today=str(datetime.date.today());calls=[];errors=[]
state={'backup':False,'available':True,'deleted':False,'rev':1,'owner':True,'doc':None,'automatic':{'last_result':'success','last_success_at':'2026-12-24T00:00:00Z'}}
def uid(w):return '00000000-0000-0000-0000-0000000000'+('77' if w=='A' else '78')
def respond(r,b,status=200):r.fulfill(status=status,content_type='application/json',headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body=json.dumps(b))
def route_all(r):
 req=r.request;u=urlparse(req.url);who=req.headers.get('authorization','').removeprefix('Bearer fixture-')
 if req.url.startswith(origin+'/'):
  if u.path.endswith('/src/config.js'):r.fulfill(content_type='text/javascript',body='export const config='+json.dumps({'supabaseUrl':cloud,'supabaseKey':'sb_publishable_fixture','googleOnly':True,'privateGoogleOnly':False})+';')
  else:r.continue_()
 elif u.hostname=='group-backup-test.supabase.co':
  if req.method=='OPTIONS':respond(r,{})
  elif u.path=='/auth/v1/user':respond(r,{'id':uid(who),'email':'fixture@example.test','email_confirmed_at':'2026-12-24'})
  elif u.path.endswith('/mlp_check_access'):respond(r,True)
  elif u.path.startswith('/rest/v1/'):assert req.method=='GET';respond(r,[])
  elif u.path=='/functions/v1/family-groups':
   b=req.post_data_json;a=b['action']
   if a=='list':respond(r,{'groups':[{'id':gid,'name':'가족 그룹','is_owner':who=='A'}]})
   elif a=='detail':respond(r,{'id':gid,'name':'가족 그룹','is_owner':who=='A','members':[{'id':uid(who),'nickname':who,'is_owner':who=='A','is_me':True}],'invites':[]})
   elif a=='calendar_list':respond(r,{'events':[] if state['deleted'] else [{'id':bid,'title':'복원할 일정','notes':'보존 메모','event_date':today,'event_time':None,'version':state['rev'],'author_nickname':'A','can_edit':who=='A','is_mine':who=='A'}]})
   elif a=='calendar_delete':state.update(deleted=True,rev=state['rev']+1);respond(r,{'deleted':True})
   else:raise AssertionError(a)
  elif u.path=='/functions/v1/group-backups':
   b=req.post_data_json;a=b['action'];calls.append((who,b));assert 'actor' not in b and b['gid']==gid
   if who!='A' or not state['owner']:respond(r,{},403);return
   meta={'id':bid,'kind':'manual','created_at':'2026-12-24T00:00:00Z','event_count':1}
   if a=='list':respond(r,{'backups':[meta] if state['backup'] and state['available'] else [],'automatic':state['automatic']})
   elif a=='create':
    state['backup']=True;state['doc']={'format':'dayweave/group-calendar-v1','backup_id':bid,'group_id':gid,'group_name':'가족 그룹','created_at':'2026-12-24T00:00:00Z','events':[{'title':'복원할 일정'}]};respond(r,{'backup_id':bid})
   elif a=='download':respond(r,state['doc'])
   elif a in ('preview','file_preview'):
    if a=='file_preview' and b['payload']!=state['doc']:respond(r,{},422)
    else:respond(r,{'backup_id':bid,'added':0,'revived':int(state['deleted']),'skipped':int(not state['deleted']),'conflicts':0,'state':str(state['rev']).zfill(64)})
   elif a in ('restore','file_restore'):
    if b['expected_state']!=str(state['rev']).zfill(64):respond(r,{},409)
    else:state.update(deleted=False,rev=state['rev']+1);respond(r,{'added':0,'revived':1,'skipped':0})
   else:raise AssertionError(a)
  else:raise AssertionError(u.path)
 else:raise AssertionError(u.hostname)
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('MLP_CHROMIUM') or None)
  def page(w):
   ctx=browser.new_context(viewport={'width':390,'height':844},accept_downloads=True);ctx.route('**/*',route_all);session={'user':{'id':uid(w)},'access_token':'fixture-'+w,'refresh_token':'fixture-refresh','expires_at':9999999999}
   ctx.add_init_script("sessionStorage.setItem('mlp.auth.v1.group-backup-test.supabase.co',JSON.stringify("+json.dumps(session)+"));");p=ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'#groups');p.get_by_role('button',name='가족 그룹'+(' · 그룹장' if w=='A' else ''),exact=True).click();return p
  a=page('A');expect(a.get_by_role('button',name='지금 그룹 백업',exact=True)).to_be_enabled();a.get_by_role('button',name='지금 그룹 백업',exact=True).click();expect(a.get_by_role('button',name='그룹 백업 다운로드',exact=True)).to_be_enabled()
  with a.expect_download() as dl:a.get_by_role('button',name='그룹 백업 다운로드',exact=True).click()
  path=dl.value.path();assert json.loads(pathlib.Path(path).read_text('utf8'))==state['doc']
  a.once('dialog',lambda d:d.accept());a.get_by_role('button',name='공유 일정 삭제',exact=True).click();expect(a.locator('.shared-event')).to_have_count(0)
  a.get_by_role('button',name='그룹 복원 미리보기',exact=True).click();expect(a.locator('#group-backup [role=status]')).to_contain_text('삭제 복구 1개');a.get_by_role('button',name='복원 취소',exact=True).click();assert state['deleted']
  a.get_by_role('button',name='그룹 복원 미리보기',exact=True).click();expect(a.get_by_role('button',name='확인하고 그룹 복원',exact=True)).to_be_enabled();state['rev']+=1;a.get_by_role('button',name='확인하고 그룹 복원',exact=True).click();expect(a.locator('#group-backup [role=alert]')).to_contain_text('미리보기');assert state['deleted']
  a.get_by_role('button',name='그룹 백업 새로고침',exact=True).click();a.get_by_role('button',name='그룹 복원 미리보기',exact=True).click();a.get_by_role('button',name='확인하고 그룹 복원',exact=True).click();expect(a.locator('.shared-event')).to_have_count(1)
  state.update(deleted=True,available=False,rev=state['rev']+1);expect(a.locator('[data-gb-file]')).to_be_enabled();a.locator('[data-gb-file]').set_input_files(path);expect(a.get_by_role('button',name='확인하고 그룹 복원',exact=True)).to_be_enabled();a.get_by_role('button',name='확인하고 그룹 복원',exact=True).click();expect(a.get_by_role('button',name='확인하고 그룹 복원',exact=True)).to_have_count(0);expect(a.locator('[data-gb-file]')).to_be_enabled();expect(a.locator('.shared-event')).to_have_count(1)
  forged={**state['doc'],'group_name':'tampered'};a.locator('[data-gb-file]').set_input_files({'name':'forged.json','mimeType':'application/json','buffer':json.dumps(forged).encode()});expect(a.locator('#group-backup [role=alert]')).to_contain_text('원본 그룹 백업')
  before=len(calls);a.locator('[data-gb-file]').set_input_files({'name':'oversized.json','mimeType':'application/json','buffer':b'x'*(20*1024*1024+1)});expect(a.locator('#group-backup [role=alert]')).to_contain_text('20MB');assert len(calls)==before
  state['automatic']={'last_result':'failed','reason':'size_limit'};a.get_by_role('button',name='그룹 백업 새로고침',exact=True).click();expect(a.locator('[data-gb-status]')).to_contain_text('자동 백업 실패');expect(a.locator('[data-gb-status]')).to_contain_text('20MB')
  b=page('B');expect(b.get_by_text('그룹 전체 백업과 복원은 그룹장이 관리합니다.',exact=True)).to_be_visible();assert b.locator('[data-gb-action],[data-gb-file]').count()==0
  assert a.evaluate('document.documentElement.scrollWidth<=innerWidth');state['owner']=False;a.get_by_role('button',name='그룹 백업 새로고침',exact=True).click();expect(a.locator('#group-backup [role=alert]')).to_contain_text('그룹장');assert a.locator('[data-gb-action],[data-gb-file]').count()==0
  assert not errors,errors;browser.close();print('PASS: owner-only mobile backup create/download, cancel/preview/restore, stale conflict, downloaded-file import after retention, tamper rejection, calendar refresh, member controls absent, revocation clearing; Auth/API mocked')
finally:server.shutdown();server.server_close()
