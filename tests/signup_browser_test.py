"""Signup UI regression with mocked Auth responses; no real account or email is created.

Install Playwright and a browser, then run python tests/signup_browser_test.py.
MLP_CHROMIUM can point to an existing Chrome/Chromium executable.
"""
import json
import os
import pathlib
import socket
import subprocess
import time
import urllib.request
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
base = f"http://127.0.0.1:{port}"
server = subprocess.Popen(
    ["node", "scripts/serve.js"], cwd=ROOT,
    env={**os.environ, "PORT": str(port)},
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
)
try:
    for attempt in range(50):
        try:
            urllib.request.urlopen(base, timeout=1).close()
            break
        except OSError:
            if attempt == 49:
                raise
            time.sleep(0.1)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=True, executable_path=os.environ.get("MLP_CHROMIUM") or None,
        )
        # This legacy Auth harness aliases a subdirectory through request routes.
        # Real SW/subdirectory/offline behavior is covered by pwa_browser_test.py.
        context = browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
        page = context.new_page()
        errors, calls, pending, unexpected_cloud = [], [], [], []
        state = {"mode": "confirmation", "allowed": False, "hold": False}
        page.on("pageerror", lambda error: errors.append(str(error)))
        def mock_config(route):
            route.fulfill(
                content_type="text/javascript",
                body="export const config=" + json.dumps({
                    "supabaseUrl": "https://signup-test.supabase.co", "supabaseKey": "sb_publishable_test",
                    "accountDeletionEnabled": state.get("deletion_enabled", False),
                    "privateGoogleOnly": False,
                    "googleOnly": False,
                }) + ";",
            )

        def block_unmocked_cloud(route):
            unexpected_cloud.append(urlparse(route.request.url).hostname)
            route.abort("blockedbyclient")

        page.route("https://*.supabase.co/**", block_unmocked_cloud)
        page.route("**/src/config.js", mock_config)

        def respond(route, body, status=200):
            route.fulfill(status=status, content_type="application/json",
                          headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(body))

        def auth(route):
            request = route.request
            calls.append(request.url)
            if urlparse(request.url).path == "/functions/v1/delete-account":
                assert request.post_data_json == {"password": "password123", "confirmation": "회원 탈퇴"}
                if state.get("hold_deletion"):
                    pending.append(route)
                elif state.get("deletion_error"):
                    respond(route, {"message": "비밀번호를 확인해 주세요.", "code": "reauthentication_failed"}, 401)
                else:
                    respond(route, {"deleted": True})
            elif urlparse(request.url).path == "/auth/v1/signup":
                assert parse_qs(urlparse(request.url).query)["redirect_to"] == [state.get("redirect", base + "/")]
                assert request.post_data_json == {"email": "new@example.com", "password": "password123"}
                if state["hold"]:
                    pending.append(route)
                elif state["mode"] == "disabled":
                    respond(route, {"msg": "Signups disabled", "error_code": "signup_disabled"}, 422)
                elif state["mode"] == "immediate":
                    respond(route, {"user": {"id": "new-user"}, "access_token": "new-token", "refresh_token": "new-refresh"})
                else:
                    respond(route, {"id": "new-user"})
            elif "/token?" in request.url:
                respond(route, {"user": {"id": "new-user", "email": "new@example.com"},
                                "access_token": "login-token", "refresh_token": "login-refresh", "expires_in": 3600})
            elif request.url.endswith("/user"):
                assert request.headers["authorization"] == "Bearer email-link-token"
                respond(route, {"id": "new-user", "email_confirmed_at": "2026-12-10T00:00:00Z"})
            elif request.url.endswith("/mlp_check_access"):
                respond(route, state["allowed"])
            else:
                respond(route, [])

        page.route("https://signup-test.supabase.co/**", auth)

        def open_signup():
            page.locator('[data-action="auth-signup"]').click()
            expect(page.locator("#signup-form")).to_be_visible()

        def fill_signup(confirm="password123"):
            page.locator('#signup-form [name="email"]').fill("new@example.com")
            page.locator('#signup-form [name="password"]').fill("password123")
            page.locator('#signup-form [name="passwordConfirm"]').fill(confirm)

        def no_saved_session():
            assert page.evaluate("Object.keys(sessionStorage).every(key=>!key.startsWith('mlp.auth.'))")

        page.goto(base)
        expect(page.locator("#login-form")).to_be_visible()
        open_signup()
        page.locator('[data-action="theme"]').click()
        expect(page.locator("#signup-form")).to_be_visible()
        fill_signup("different-password")
        page.locator('#signup-form button[type="submit"]').click()
        expect(page.locator("[data-auth-error]")).to_contain_text("비밀번호가 일치하지 않습니다")
        assert not calls

        state["mode"] = "disabled"
        fill_signup()
        page.locator('#signup-form button[type="submit"]').click()
        expect(page.locator("[data-auth-error]")).to_contain_text("회원가입이 비활성화")
        expect(page.locator('#signup-form button[type="submit"]')).to_be_enabled()
        expect(page.locator('#signup-form [name="email"]')).to_have_value("new@example.com")

        state.update(mode="confirmation", hold=True)
        before = len(calls)
        page.locator("#signup-form").evaluate("form=>{form.requestSubmit();form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));}")
        expect(page.locator('#signup-form button[type="submit"]')).to_be_disabled()
        page.wait_for_function("document.querySelector('#signup-form button[type=submit]').disabled")
        for _ in range(20):
            if pending:
                break
            page.wait_for_timeout(50)
        assert len(pending) == 1 and len(calls) == before + 1
        respond(pending.pop(), {"id": "new-user"})
        state["hold"] = False
        expect(page.locator("#login-form")).to_be_visible()
        expect(page.locator('[role="status"].notice')).to_contain_text("이메일의 인증 링크")
        expect(page.locator('#login-form [name="email"]')).to_have_value("new@example.com")
        expect(page.locator('#login-form [name="password"]')).to_have_value("")
        no_saved_session()

        page.goto("about:blank")
        page.goto(base + "/#access_token=email-link-token&refresh_token=link-refresh&type=signup")
        expect(page.locator('[role="status"].notice')).to_contain_text("이메일 인증을 완료")
        assert page.evaluate("location.hash") == ""
        no_saved_session()
        page.locator('#login-form [name="email"]').fill("new@example.com")
        page.locator('#login-form [name="password"]').fill("password123")
        page.locator('#login-form button[type="submit"]').click()
        expect(page.locator('[role="status"].notice')).to_contain_text("계정 사용 준비가 완료되지 않았습니다")
        no_saved_session()

        state["allowed"] = True
        page.locator('#login-form [name="email"]').fill("new@example.com")
        page.locator('#login-form [name="password"]').fill("password123")
        page.locator('#login-form button[type="submit"]').click()
        expect(page.locator(".shell")).to_be_visible()
        page.locator('a[href="#settings"]:visible').first.click()
        expect(page.locator('[data-action="delete-account"]')).to_have_count(0)
        page.locator('[data-action="logout"]').click()
        expect(page.locator("#login-form")).to_be_visible()
        state["mode"] = "immediate"
        open_signup()
        fill_signup()
        page.locator('#signup-form button[type="submit"]').click()
        expect(page.locator('[role="status"].notice')).to_contain_text("회원가입이 완료")
        no_saved_session()

        page.goto("about:blank")
        page.goto(base + "/#error=access_denied&error_description=expired")
        expect(page.locator('[role="status"].notice')).to_contain_text("인증 링크가 만료")
        assert page.evaluate("location.hash") == ""
        page.set_viewport_size({"width": 390, "height": 844})
        open_signup()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

        # Mirror the GitHub Pages subdirectory without hitting any live Auth endpoint.
        page.route(base + "/my-life-planner/**", lambda route: route.fulfill(
            response=route.fetch(url=route.request.url.replace(base + "/my-life-planner/", base + "/", 1)),
        ))
        page.route("**/src/config.js", mock_config)
        state.update(mode="confirmation", redirect=base + "/my-life-planner/", deletion_enabled=True)
        page.goto(base + "/my-life-planner/?source=test#settings")
        open_signup()
        fill_signup()
        page.locator('#signup-form button[type="submit"]').click()
        expect(page.locator('[role="status"].notice')).to_contain_text("이메일의 인증 링크")
        no_saved_session()

        page.locator('#login-form [name="email"]').fill("new@example.com")
        page.locator('#login-form [name="password"]').fill("password123")
        page.locator('#login-form button[type="submit"]').click()
        expect(page.locator(".shell")).to_be_visible()
        page.locator('a[href="#settings"]:visible').first.click()
        page.locator('[data-action="delete-account"]').click()
        expect(page.locator("#delete-account-form")).to_be_visible()
        expect(page.locator("#delete-account-form")).to_contain_text("영구 삭제")
        (ROOT / "playwright-report").mkdir(exist_ok=True)
        page.screenshot(path=str(ROOT / "playwright-report/account-deletion-mobile.png"), full_page=True)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        before = len(calls)
        page.locator('#delete-account-form [data-action="close-modal"]').first.click()
        assert len(calls) == before
        page.locator('[data-action="delete-account"]').click()
        form = page.locator("#delete-account-form")
        form.locator('[name="password"]').fill("password123")
        form.locator('[name="confirmation"]').fill("wrong")
        form.locator('button[type="submit"]').click()
        assert len(calls) == before
        form.locator('[name="confirmation"]').fill("회원 탈퇴")
        state["deletion_error"] = True
        form.locator('button[type="submit"]').click()
        expect(form.locator("[data-delete-error]")).to_contain_text("비밀번호를 확인")
        assert len(calls) == before + 1
        assert page.evaluate("Object.keys(sessionStorage).some(key=>key.startsWith('mlp.auth.'))")
        expect(form.locator('[name="password"]')).to_have_value("")
        form.locator('[name="password"]').fill("password123")
        state.update(deletion_error=False, hold_deletion=True)
        form.evaluate("form=>{form.requestSubmit();form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));}")
        expect(form.locator('button[type="submit"]')).to_be_disabled()
        for _ in range(20):
            if pending:
                break
            page.wait_for_timeout(50)
        assert len(pending) == 1 and len(calls) == before + 2
        respond(pending.pop(), {"deleted": True})
        expect(page.locator('[role="status"].notice')).to_contain_text("회원 탈퇴가 완료")
        no_saved_session()
        page.locator('[data-action="demo"]').click()
        page.locator('a[href="#settings"]:visible').first.click()
        expect(page.locator('[data-action="delete-account"]')).to_have_count(0)
        (ROOT / "playwright-report").mkdir(exist_ok=True)
        page.screenshot(path=str(ROOT / "playwright-report/signup-mobile.png"), full_page=True)
        assert not errors, errors
        assert not unexpected_cloud, unexpected_cloud
        browser.close()
        print("PASS: signup redirects, subdirectory, confirmation, login, deletion gate/cancel/error/success, session preservation, duplicate submit, demo and mobile")
finally:
    server.terminate()
    server.wait(timeout=10)
