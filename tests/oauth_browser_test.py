"""Built Pages-path regression using the real SDK and fully mocked Auth.

Run npm run build first. All non-local/non-fixture network is blocked.
This never signs into Google, sends mail, or accesses a real Supabase project.
"""
import copy
import datetime
import functools
import http.server
import json
import os
import pathlib
import threading
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
assert (DIST / "src/vendor/supabase-auth.js").exists(), "Run npm run build first"


class PagesHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        prefix = "/my-life-planner"
        return super().translate_path(path[len(prefix):] if path.startswith(prefix + "/") else "/__missing__")

    def log_message(self, *_):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(PagesHandler, directory=str(DIST)))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f"http://127.0.0.1:{server.server_port}"
base = origin + "/my-life-planner/"
cloud = "https://oauth-browser-test.supabase.co"
key = "mlp.auth.v1.oauth-browser-test.supabase.co"
today = str(datetime.date.today())
tables = ["goals", "tasks", "events", "diary_entries", "habits", "habit_logs"]
records = {
    "goals": [{"id": "goal", "title": "보존할 목표", "progress_mode": "manual", "progress": 20}],
    "tasks": [{"id": "task", "title": "보존할 할 일", "priority": "A", "priority_order": 1, "status": "open"}],
    "events": [{"id": "event", "title": "보존할 일정", "event_date": today}],
    "diary_entries": [{"id": "diary", "entry_date": today, "title": "보존할 일기", "body": "기존 본문", "mood": "calm"}],
    "habits": [{"id": "habit", "title": "보존할 습관", "active": True, "start_date": today}],
    "habit_logs": [{"id": "log", "habit_id": "habit", "log_date": today}],
}
for rows in records.values():
    for row in rows:
        row["user_id"] = "existing-owner"
snapshot = copy.deepcopy(records)
state = {"linked": False, "candidate": "existing-owner", "google_email": "different@example.com", "collision": False, "pkce": 0, "refresh": 0}
unexpected, errors, console_secrets = [], [], []


def account(identifier="existing-owner", google=False):
    return {"id": identifier, "email": "owner@example.com" if identifier == "existing-owner" else "new@example.com",
            "email_confirmed_at": "2026-12-21T00:00:00Z", "is_anonymous": False,
            "identities": [{"provider": "google" if google else "email", "user_id": identifier,
                            "identity_data": {"email": state["google_email"] if google else "owner@example.com"}}]}


def session(identifier="existing-owner", google=False, token="password-token"):
    return {"access_token": token, "refresh_token": "fixture-refresh", "expires_in": 3600,
            "token_type": "bearer", "user": account(identifier, google)}


def respond(route, body, status=200):
    route.fulfill(status=status, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))


def route_all(route):
    request = route.request
    url = urlparse(request.url)
    if request.url.startswith(origin + "/"):
        if url.path.endswith("/src/config.js"):
            route.fulfill(content_type="text/javascript", body="export const config=" + json.dumps({"supabaseUrl": cloud, "supabaseKey": "sb_publishable_test", "accountDeletionEnabled": False, "googleOnly": state.get("google_only", False), "privateGoogleOnly": state.get("private", False)}) + ";")
        else:
            route.continue_()
        return
    if url.hostname == "accounts.google.com" and request.is_navigation_request():
        route.fulfill(content_type="text/html", body="<h1>Mock Google consent</h1>")
        return
    if url.hostname != "oauth-browser-test.supabase.co":
        unexpected.append(url.hostname)
        route.abort("blockedbyclient")
        return
    query = parse_qs(url.query)
    if url.path.endswith("/authorize"):
        assert query["provider"] == ["google"]
        assert query["redirect_to"] == [base]
        assert query["code_challenge_method"] == ["s256"]
        assert query["code_challenge"]
        if url.path.endswith("/identities/authorize"):
            assert request.headers["authorization"] == "Bearer password-token"
            if state["collision"]:
                respond(route, {"error_code": "identity_already_exists", "message": "private-not-for-ui"}, 422)
            else:
                respond(route, {"url": "https://accounts.google.com/o/oauth2/v2/auth?mock=1"})
        else:
            assert request.is_navigation_request()
            route.fulfill(content_type="text/html", body="<h1>Mock Supabase OAuth</h1>")
    elif url.path.endswith("/token"):
        grant = query["grant_type"][0]
        if grant == "password":
            respond(route, session(google=state["linked"]))
        elif grant == "pkce":
            state["pkce"] += 1
            body = request.post_data_json
            assert body["auth_code"] == "fixture-code" and len(body["code_verifier"]) >= 43
            state["linked"] = True
            respond(route, {**session(state["candidate"], True, "oauth-token"), "provider_token": "private-provider-token"})
        elif grant == "refresh_token":
            state["refresh"] += 1
            respond(route, session(state["candidate"], True, "oauth-token"))
        else:
            raise AssertionError(grant)
    elif url.path.endswith("/user"):
        identifier = state["candidate"] if request.headers["authorization"] == "Bearer oauth-token" else "existing-owner"
        respond(route, account(identifier, state["linked"]))
    elif url.path.endswith("/logout"):
        respond(route, {})
    elif url.path.endswith("/mlp_check_access"):
        respond(route, state.get("allowed", True))
    elif url.path == "/rest/v1/mlp_backups":
        respond(route, [])
    elif url.path == "/functions/v1/todo-push":
        respond(route, {"configured": False, "enabled": False})
    elif url.path == "/functions/v1/family-groups":
        body = request.post_data_json
        if body["action"] == "list":
            respond(route, {"groups": []})
        elif body["action"] == "preview":
            assert body["token"] == "b" * 64
            respond(route, {"group_id": "10000000-0000-0000-0000-000000000001", "name": "OAuth 초대 그룹", "already_member": False})
        else:
            raise AssertionError("Invite must not auto-accept")
    elif url.path.startswith("/rest/v1/"):
        assert request.method == "GET", "OAuth must never modify business data"
        identifier = state["candidate"] if request.headers["authorization"] == "Bearer oauth-token" else "existing-owner"
        respond(route, records[url.path.rsplit("/", 1)[1]] if identifier == "existing-owner" else [])
    else:
        unexpected.append(url.path)
        route.abort("blockedbyclient")


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("MLP_CHROMIUM") or None)
        context = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
        context.route("**/*", route_all)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: console_secrets.append(msg.text) if "private-provider-token" in msg.text or "private-not-for-ui" in msg.text else None)

        def settings():
            page.goto(base + "#settings")
            expect(page.locator("[data-account-id]")).to_have_text("existing-owner")

        def email_login():
            page.goto(base)
            page.locator('#login-form [name="email"]').fill("owner@example.com")
            page.locator('#login-form [name="password"]').fill("fixture-password")
            page.locator('#login-form button[type="submit"]').click()
            expect(page.locator(".hero")).to_be_visible()
            settings()

        def backup():
            with page.expect_download() as download:
                page.get_by_role("button", name="JSON 내보내기", exact=True).click()
            return json.loads(pathlib.Path(download.value.path()).read_text(encoding="utf-8"))["data"]

        def start_link():
            page.get_by_role("button", name="Google 계정 연결", exact=True).click()
            page.wait_for_url("https://accounts.google.com/**")

        def clear_login():
            page.goto(base)
            page.evaluate("sessionStorage.clear()")
            page.goto(base)
            expect(page.locator("#login-form")).to_be_visible()

        email_login()
        before = backup()
        start_link()
        page.goto(base + "?code=fixture-code#provider_token=private-provider-token")
        expect(page.get_by_text("Google 연결됨", exact=True)).to_be_visible()
        expect(page.get_by_text("Google 이메일: different@example.com", exact=True)).to_be_visible()
        assert page.url == base + "#settings"
        assert backup() == before
        assert "private-provider-token" not in page.evaluate("JSON.stringify(sessionStorage)")
        page.reload()
        expect(page.get_by_text("Google 연결됨", exact=True)).to_be_visible()

        # Expired session uses the existing refresh owner, then validates /user.
        page.evaluate("key=>{const s=JSON.parse(sessionStorage.getItem(key));s.expires_at=1;sessionStorage.setItem(key,JSON.stringify(s))}", key)
        page.reload()
        expect(page.locator("[data-account-id]")).to_have_text("existing-owner")
        assert state["refresh"] == 1
        assert backup() == before

        # Same-email automatic linking is performed by mocked Auth; verify the
        # app accepts its UUID unchanged and retrieves the same records.
        page.get_by_role("button", name="로그아웃", exact=True).click()
        state.update(candidate="existing-owner", google_email="owner@example.com")
        page.get_by_role("button", name="Google로 계속하기", exact=True).click()
        page.wait_for_url(cloud + "/auth/v1/authorize?*")
        page.goto(base + "?code=fixture-code")
        expect(page.locator("[data-account-id]")).to_have_text("existing-owner")
        assert page.url == base + "#settings", "OAuth preserves the requested app destination"
        settings()
        assert backup() == before

        # A new Google UUID starts with empty datasets.
        page.get_by_role("button", name="로그아웃", exact=True).click()
        state.update(candidate="new-google-user", google_email="new@example.com")
        page.get_by_role("button", name="Google로 계속하기", exact=True).click()
        page.wait_for_url(cloud + "/auth/v1/authorize?*")
        page.goto(base + "?code=fixture-code")
        expect(page.locator("[data-account-id]")).to_have_text("new-google-user")
        page.goto(base + "#settings")
        expect(page.locator("[data-account-id]")).to_have_text("new-google-user")
        assert all(not rows for rows in backup().values())

        # Collision, cancellation, foreign UUID, and replay preserve login.
        for mode in ["collision", "cancel", "foreign"]:
            clear_login()
            state.update(linked=False, candidate="existing-owner", collision=mode == "collision")
            email_login()
            old = page.evaluate("key=>sessionStorage.getItem(key)", key)
            count = state["pkce"]
            if mode == "collision":
                page.get_by_role("button", name="Google 계정 연결", exact=True).click()
                expect(page.locator("#toast")).to_contain_text("다른 사용자에게 연결")
            else:
                start_link()
                if mode == "cancel":
                    page.goto(base + "?error=access_denied&error_description=private-not-for-ui")
                    expect(page.locator("#toast")).to_contain_text("취소")
                    assert state["pkce"] == count
                else:
                    state["candidate"] = "other-user"
                    page.goto(base + "?code=fixture-code")
                    expect(page.locator("#toast")).to_contain_text("계정이 일치하지")
            expect(page.locator("[data-account-id]")).to_have_text("existing-owner")
            assert page.evaluate("key=>sessionStorage.getItem(key)", key) == old
            assert "private-not-for-ui" not in page.url
            assert backup() == before

        count = state["pkce"]
        page.goto(base + "?code=fixture-code")
        expect(page.locator("#toast")).to_contain_text("인증 요청이 없거나 만료")
        assert state["pkce"] == count
        expect(page.locator("[data-account-id]")).to_have_text("existing-owner")

        # Missing request in another tab cannot use the original tab's PKCE.
        isolated = context.new_page()
        isolated.goto(base + "?code=fixture-code")
        expect(isolated.locator("#login-form")).to_be_visible()
        assert state["pkce"] == count
        isolated.close()

        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.get_by_role("button", name="컬러 모드 전환", exact=True).first.click()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        clear_login()
        expect(page.get_by_role("button", name="Google로 계속하기", exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.get_by_role("button", name="체험 모드 시작 →", exact=True).click()
        page.goto(base + "#settings")
        expect(page.get_by_role("button", name="Google 계정 연결", exact=True)).to_have_count(0)
        # The deployed private mode exposes only Google authentication. The
        # server access gate still decides access; hiding forms is not security.
        state.update(private=True, candidate="existing-owner", linked=True, allowed=True)
        page.goto(base)
        page.evaluate("sessionStorage.clear()")
        page.reload()
        expect(page.locator("#login-form, #signup-form")).to_have_count(0)
        expect(page.locator('[data-action="auth-signup"], [data-action="auth-login"]')).to_have_count(0)
        expect(page.get_by_role("button", name="Google로 계속하기", exact=True)).to_be_visible()
        page.get_by_role("button", name="Google로 계속하기", exact=True).click()
        page.wait_for_url(cloud + "/auth/v1/authorize?*")
        page.goto(base + "?code=fixture-code")
        expect(page.locator(".hero")).to_be_visible()
        page.goto(base + "#settings")
        expect(page.get_by_text("개인 계정 전용", exact=True)).to_be_visible()
        expect(page.locator('[data-action="google-link"]')).to_have_count(0)
        expect(page.locator("[data-account-id]")).to_have_text("existing-owner")
        page.get_by_role("button", name="로그아웃", exact=True).click()
        state.update(candidate="other-user", allowed=False)
        page.get_by_role("button", name="Google로 계속하기", exact=True).click()
        page.wait_for_url(cloud + "/auth/v1/authorize?*")
        page.goto(base + "?code=fixture-code")
        expect(page.get_by_text("지정된 Google 계정과 관리자 설정을 확인해 주세요.", exact=True)).to_be_visible()
        assert page.evaluate("key=>sessionStorage.getItem(key)", key) is None
        expect(page.locator(".hero, #login-form, #signup-form")).to_have_count(0)
        # Public Google-only mode admits a new UUID into an empty workspace.
        state.update(private=False, google_only=True, candidate="new-google-user", allowed=True)
        page.reload()
        expect(page.get_by_text("Google 계정으로 누구나 시작할 수 있습니다.", exact=False)).to_be_visible()
        expect(page.locator("#login-form, #signup-form")).to_have_count(0)
        page.get_by_role("button", name="Google로 계속하기", exact=True).click()
        page.wait_for_url(cloud + "/auth/v1/authorize?*")
        page.goto(base + "?code=fixture-code")
        expect(page.locator("[data-account-id]")).to_have_text("new-google-user")
        page.goto(base + "#settings")
        expect(page.get_by_text("Google로 가입·로그인", exact=True)).to_be_visible()
        expect(page.locator("[data-account-id]")).to_have_text("new-google-user")
        expect(page.locator('[data-action="google-link"]')).to_have_count(0)
        assert all(not rows for rows in backup().values())
        page.reload()
        expect(page.locator("[data-account-id]")).to_have_text("new-google-user")
        # Real SDK PKCE must preserve the separate invite context, return to
        # groups, scrub the token and preview without any automatic join.
        page.get_by_role("button", name="로그아웃", exact=True).click()
        page.goto(base + "#invite=" + "b" * 64)
        expect(page.get_by_text("그룹 초대가 있습니다. Google 로그인 후 가입 내용을 확인해 주세요.", exact=True)).to_be_visible()
        assert page.url.endswith("#groups")
        page.get_by_role("button", name="Google로 계속하기", exact=True).click()
        page.wait_for_url(cloud + "/auth/v1/authorize?*")
        assert "b" * 64 not in page.url
        page.goto(base + "?code=fixture-code")
        expect(page.get_by_text("OAuth 초대 그룹", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="초대 수락하고 가입", exact=True)).to_be_enabled()
        assert page.url == base + "#groups"
        assert records == snapshot and not unexpected and not errors and not console_secrets, (unexpected, errors, console_secrets)
        browser.close()
        print("PASS: built Pages path, SDK PKCE, legacy flows/preservation, cancel/collision/UUID rejection, refresh, mobile/demo, private denial, public Google-only new user and reload isolation; all Auth mocked")
finally:
    server.shutdown()
    server.server_close()
