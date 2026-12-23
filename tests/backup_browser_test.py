"""Built Pages-path backup UI. Demo is real; cloud/Auth are isolated fixtures."""
import copy, datetime, functools, hashlib, http.server, json, os, pathlib, tempfile, threading, uuid
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

ROOT=pathlib.Path(__file__).resolve().parents[1]
class Pages(http.server.SimpleHTTPRequestHandler):
    def translate_path(self,path):
        return super().translate_path(path[len('/my-life-planner'):] if path.startswith('/my-life-planner/') else '/__missing__')
    def log_message(self,*_): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Pages,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'; base=origin+'/my-life-planner/'
cloud='https://backup-browser-test.supabase.co'; user='00000000-0000-0000-0000-000000000077'
tables=['goals','tasks','events','diary_entries','habits','habit_logs']; today=str(datetime.date.today())
rid=lambda n:f'a0000000-0000-0000-0000-{n:012d}'
backup={'format':'my-life-planner/v1','exported_at':'2026-12-23T00:00:00.000Z','data':{
 'goals':[{'id':rid(1),'title':'복원 목표','description':'임시 검증','progress_mode':'tasks','progress':0}],
 'tasks':[{'id':rid(2),'title':'복원 할 일','goal_id':rid(1),'priority':'A','priority_order':1,'status':'done'}],
 'events':[{'id':rid(3),'title':'<img src=x onerror=alert(1)>','event_date':today}],
 'diary_entries':[{'id':rid(4),'entry_date':today,'title':'덮어쓰면 안 되는 일기','body':'백업 본문','mood':'happy'}],
 'habits':[{'id':rid(5),'title':'복원 습관','start_date':today,'active':True}],
 'habit_logs':[{'id':rid(6),'habit_id':rid(5),'log_date':today}]}}
unexpected=[]; errors=[]
state={'records':{t:[] for t in tables},'rpc_calls':0,'pending':None,'hold':True}
state['records']['diary_entries']=[{'id':rid(99),'user_id':user,'entry_date':today,'title':'현재 일기','body':'반드시 유지','mood':'calm','gratitude':'','tomorrow':''}]
server_id=rid(80);server_day='2026-12-23';server_path=f'{user}/{server_day}/{server_id}.json'
state['manifest']=[{'id':server_id,'backup_day':server_day,'status':'complete','created_at':'2026-12-23T00:00:00Z','completed_at':'2026-12-23T00:00:01Z','counts':{t:1 for t in tables},'byte_size':2000,'object_path':server_path}]
def respond(route,body,status=200):route.fulfill(status=status,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(body))
def target(t,source):return str(uuid.UUID(hashlib.sha256(f'my-life-planner/restore/v1:{user}:{t}:{source}'.encode()).hexdigest()[:32]))
def route_all(route):
    req=route.request; url=urlparse(req.url)
    if req.url.startswith(origin+'/'):
        if url.path.endswith('/src/config.js'):respond_js='export const config='+json.dumps({'supabaseUrl':cloud,'supabaseKey':'sb_publishable_test','googleOnly':True,'privateGoogleOnly':False,'accountDeletionEnabled':False})+';';route.fulfill(content_type='text/javascript',body=respond_js)
        else:route.continue_()
    elif url.hostname=='backup-browser-test.supabase.co':
        if url.path=='/auth/v1/user':respond(route,{'id':user,'email':'backup@example.test','email_confirmed_at':'2026-12-23T00:00:00Z','identities':[{'provider':'google','user_id':user}]})
        elif url.path.endswith('/mlp_check_access'):respond(route,True)
        elif url.path=='/functions/v1/todo-push':respond(route,{'configured':False,'enabled':False})
        elif url.path=='/rest/v1/mlp_backups':
            if state.get('status_error'):respond(route,{'message':'private-server-message'},500)
            else:respond(route,state['manifest'])
        elif url.path=='/storage/v1/object/authenticated/mlp-daily-backups/'+server_path:
            assert req.headers['authorization']=='Bearer fixture-token'
            respond(route,{'message':'private-server-message'} if state.get('download_error') else backup,403 if state.get('download_error') else 200)
        elif url.path.endswith('/mlp_restore_backup'):
            state['rpc_calls']+=1
            if state['hold']:state['pending']=route;return
            payload=req.post_data_json;assert list(payload)==['payload']
            counts={};maps={'goals':{},'habits':{}}
            for t in tables:
                counts[t]={'added':0,'skipped':0}
                for source in payload['payload']['data'][t]:
                    r=copy.deepcopy(source);r['id']=target(t,r['id']);r['user_id']=user
                    if t=='tasks' and r['goal_id']:r['goal_id']=maps['goals'][r['goal_id']]
                    if t=='habit_logs':r['habit_id']=maps['habits'][r['habit_id']]
                    found=next((x for x in state['records'][t] if x['id'] in [source['id'],r['id']] or t=='diary_entries' and x['entry_date']==r['entry_date']),None)
                    if t in maps:maps[t][source['id']]=found['id'] if found else r['id']
                    if found:counts[t]['skipped']+=1
                    else:state['records'][t].append(r);counts[t]['added']+=1
            respond(route,{'counts':counts})
        elif url.path.startswith('/rest/v1/'):
            assert req.method=='GET','restore must use one RPC, not per-row writes'
            rows=state['records'][url.path.rsplit('/',1)[1]];offset=int(parse_qs(url.query).get('offset',['0'])[0]);respond(route,rows[offset:offset+500])
        else:unexpected.append(url.path);route.abort()
    else:unexpected.append(url.hostname);route.abort()
try:
  with tempfile.TemporaryDirectory(prefix='mlp-backup-ui-') as temp, sync_playwright() as pw:
    valid=pathlib.Path(temp)/'valid-backup.json';valid.write_text(json.dumps(backup,ensure_ascii=False),encoding='utf-8')
    invalid=pathlib.Path(temp)/'invalid.json';invalid.write_text('{invalid',encoding='utf-8')
    browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('MLP_CHROMIUM') or None)
    context=browser.new_context(viewport={'width':1280,'height':900},accept_downloads=True);context.route('**/*',route_all)
    p=context.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(base);p.get_by_role('button',name='체험 모드 시작 →').click()
    p.locator('.sidebar a[href="#diary"]').click();p.locator('[name="title"]').fill('현재 일기');p.locator('[name="body"]').fill('반드시 유지');p.get_by_role('button',name='일기 저장',exact=True).click();expect(p.locator('#toast')).to_have_text('일기를 저장했습니다.')
    def settings():p.locator('.sidebar a[href="#settings"]').click()
    def export():
        with p.expect_download() as d:p.get_by_role('button',name='JSON 내보내기',exact=True).click()
        return json.loads(pathlib.Path(d.value.path()).read_text(encoding='utf-8'))['data']
    settings();before=export();p.locator('#backup-file').set_input_files(str(invalid));expect(p.locator('#toast')).to_contain_text('JSON 파일을 읽을 수 없습니다.');assert export()==before
    p.locator('#backup-file').set_input_files(str(valid));expect(p.get_by_text('총 추가 5개 · 기존 기록 유지 1개',exact=True)).to_be_visible();p.get_by_role('button',name='취소',exact=True).click();expect(p.locator('dialog')).to_have_count(0);assert export()==before
    p.locator('#backup-file').set_input_files(str(valid));p.get_by_role('button',name='없는 기록 추가하기',exact=True).click();expect(p.locator('#toast')).to_have_text('복원 완료: 5개 추가, 기존 기록 1개 유지.')
    after=export();assert after['diary_entries']==before['diary_entries']
    assert len(after['goals'])==len(before['goals'])+1
    goal=next(r for r in after['goals'] if r['title']=='복원 목표');task=next(r for r in after['tasks'] if r['title']=='복원 할 일');assert task['goal_id']==goal['id']
    p.reload();p.get_by_role('button',name='체험 모드 시작 →').click();settings();assert export()==after
    p.set_viewport_size({'width':390,'height':844});p.locator('#backup-file').set_input_files(str(valid));expect(p.get_by_text('총 추가 0개 · 기존 기록 유지 6개',exact=True)).to_be_visible();expect(p.get_by_role('button',name='없는 기록 추가하기',exact=True)).to_be_disabled();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth');p.keyboard.press('Escape');assert export()==after
    p.set_viewport_size({'width':1280,'height':900});p.locator('.sidebar a[href="#tasks"]').click()
    toggle=p.get_by_role('button',name='푸시 미리보기:',exact=False).first;tid=toggle.get_attribute('data-id');toggle.click();expect(p.locator('[data-action=\"toggle-push-preview\"][data-id=\"'+tid+'\"]')).to_have_attribute('aria-pressed','true');settings();assert next(t for t in export()['tasks'] if t['id']==tid)['push_preview'] is True
    context.close()
    # Cloud failure is sanitized; the button/Escape cannot submit twice or close in flight.
    context=browser.new_context(viewport={'width':1280,'height':900});context.route('**/*',route_all)
    token={'user':{'id':user,'email':'backup@example.test'},'access_token':'fixture-token','refresh_token':'fixture-refresh','expires_at':9999999999}
    context.add_init_script('sessionStorage.setItem('+json.dumps('mlp.auth.v1.backup-browser-test.supabase.co')+',JSON.stringify('+json.dumps(token)+'));')
    p=context.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'#settings');expect(p.get_by_role('button',name='백업 JSON 가져오기',exact=True)).to_be_visible()
    original=copy.deepcopy(state['records']);p.locator('#backup-file').set_input_files(str(valid));p.get_by_role('button',name='없는 기록 추가하기',exact=True).click();expect(p.locator('[data-action="restore-backup"]')).to_be_disabled();p.keyboard.press('Escape');expect(p.locator('dialog')).to_be_visible();assert state['rpc_calls']==1
    state['pending'].fulfill(status=500,content_type='application/json',body=json.dumps({'message':'server-private-body'}));expect(p.locator('[data-restore-error]')).to_contain_text('복원 결과를 확인하지 못했습니다.');assert 'server-private-body' not in p.locator('body').inner_text();assert state['records']==original
    state['hold']=False;p.get_by_role('button',name='없는 기록 추가하기',exact=True).click();expect(p.locator('#toast')).to_have_text('복원 완료: 5개 추가, 기존 기록 1개 유지.');assert state['rpc_calls']==2
    assert state['records']['diary_entries']==original['diary_entries'];assert all(len(state['records'][t])==1 for t in tables)
    expect(p.get_by_role('heading',name='서버 자동 백업',exact=True)).to_have_count(0)
    assert not errors and not unexpected,(errors,unexpected)
    browser.close();print('PASS: backup UI validation/cancel/preview, add-only restore, relationships, repeat/reload/mobile, single RPC, safe failure/retry, server status/download/restore/empty/failure; cloud/Auth/Storage mocked')
finally:server.shutdown();server.server_close()
