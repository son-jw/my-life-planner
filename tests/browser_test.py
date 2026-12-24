"""Start npm start; install playwright and Chromium. MLP_CHROMIUM optional."""
import os, pathlib
from playwright.sync_api import sync_playwright, expect
BASE=os.environ.get('MLP_URL','http://127.0.0.1:8080')
OUT=os.environ.get('MLP_SCREENSHOTS')
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True, executable_path=os.environ.get('MLP_CHROMIUM') or None, args=['--no-sandbox'])
    p=browser.new_page(viewport={'width':1440,'height':1000},accept_downloads=True)
    errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(BASE);expect(p.get_by_text('나만의 다이어리')).to_be_visible()
    p.get_by_role('button',name='체험 모드 시작 →').click();expect(p.locator('.hero')).to_be_visible()
    if OUT:
        pathlib.Path(OUT).mkdir(exist_ok=True,parents=True);p.screenshot(path=f'{OUT}/dashboard.png',full_page=True)
    def nav(name):p.locator(f'.sidebar a[href="#{name}"]').click()
    def save():p.locator('dialog button[type=submit]').click()
    nav('diary');p.locator('[name=title]').fill('브라우저 검증 <script>');p.locator('[name=body]').fill('일기 저장 및 복원 검증');p.locator('[data-mood=happy]').click();p.get_by_role('button',name='일기 저장').click();expect(p.locator('#toast')).to_have_text('일기를 저장했습니다.')
    if OUT:p.screenshot(path=f'{OUT}/diary.png',full_page=True)
    p.reload();p.get_by_role('button',name='체험 모드 시작 →').click();expect(p.locator('[name=title]')).to_have_value('브라우저 검증 <script>');expect(p.locator('[data-mood=happy]')).to_have_attribute('aria-pressed','true')
    nav('goals');p.get_by_role('button',name='+ 목표 추가').click();p.locator('dialog [name=title]').fill('테스트 목표');p.locator('dialog [name=progress_mode]').select_option('tasks');save();g=p.locator('.goal-card').filter(has_text='테스트 목표');expect(g).to_be_visible();g.get_by_role('button',name='+ 연결 할 일').click();p.locator('dialog [name=title]').fill('연결 테스트 과제');save();expect(g.get_by_text('연결 테스트 과제')).to_be_visible();g.get_by_role('button',name='완료 처리: 연결 테스트 과제').click();expect(g.get_by_text('100%')).to_be_visible()
    nav('calendar');p.get_by_role('button',name='+ 일정 추가').click();p.locator('dialog [name=title]').fill('테스트 일정');save();expect(p.get_by_text('테스트 일정').first).to_be_visible();p.get_by_role('button',name='연간',exact=True).click();expect(p.locator('.year-month')).to_have_count(12);p.get_by_role('button',name='주간',exact=True).click();expect(p.locator('.day-cell')).to_have_count(7);p.get_by_role('button',name='월간',exact=True).click();expect(p.locator('.day-cell')).to_have_count(42)
    nav('habits');p.get_by_role('button',name='+ 습관 추가').click();p.locator('dialog [name=title]').fill('테스트 습관');save();expect(p.get_by_text('테스트 습관').first).to_be_visible();p.locator('.panel').last.get_by_role('button',name='테스트 습관 실천 완료').click();expect(p.locator('.panel').last.get_by_role('button',name='테스트 습관 실천 취소')).to_be_visible()
    previous=p.locator('html').get_attribute('data-theme');p.get_by_role('button',name='컬러 모드 전환').click();expect(p.locator('html')).to_have_attribute('data-theme','dark' if previous=='light' else 'light');nav('settings')
    with p.expect_download() as dl:p.get_by_role('button',name='JSON 내보내기').click()
    assert dl.value.suggested_filename.endswith('.json')
    p.set_viewport_size({'width':390,'height':844});p.locator('.mobile-nav a[href="#home"]').click();expect(p.locator('.hero')).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    if OUT:p.screenshot(path=f'{OUT}/mobile.png',full_page=True)
    p.locator('.mobile-nav a[href="#calendar"]').click();assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    p.get_by_role('button',name='로그아웃').click();expect(p.get_by_text('나만의 다이어리')).to_be_visible();assert not errors,errors
    browser.close();print('Browser E2E PASS: diary, persistence, goal/tasks, calendar, habit, theme, backup, mobile, logout')
