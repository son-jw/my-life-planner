# v0.1.0 검증 보고서

검증일: 2026-12-10. Node.js v22.16.0 환경. 실제 운영 데이터 미사용.

| 검증 | 결과 | 범위 |
|---|---|---|
| `npm test` | PASS 15/15 | 날짜/윤년/D-Day, 월·주 그리드, 진행률, ABC, XSS escape, 설정 검증, 체험 CRUD/저장, API mock 로그인/페이지/수정/로그아웃, allowlist 거부, 동시 refresh, SVG, HTML CSP, SQL 정책 정적 확인 |
| `npm run build` | PASS | dist 정적 파일 생성 및 .nojekyll |
| HTTP smoke | PASS | 로컬 HTTP 서버 index.html, app.js, happy.svg 응답 확인 |
| JavaScript/Python 문법 검사 | PASS | JS 소스, Python E2E 테스트 구문 확인 |
| Playwright UI | BLOCKED / 미검증 | Chromium 관리 정책 URLBlocklist로 localhost 탐색이 ERR_BLOCKED_BY_ADMINISTRATOR. 테스트 코드는 제공하지만 브라우저 동작 확인 및 스크린샷 미완료 |
| Supabase 실 DB / RLS | NOT RUN | 계정/프로젝트 접근 권한 없음. schema.sql 및 verify-rls.sql 제공. SQL 문법 및 실행은 실제 DB에서 확인 필요 |
| GitHub Pages 실제 배포 | NOT RUN | 저장소 미연결. Actions workflow와 배포 가이드 제공 |

## 사용자 환경에서 실행할 테스트

1. Node 테스트: `npm test` 및 `npm run build`.
2. 브라우저: Python 설치 후 `python -m pip install playwright` 및 `python -m playwright install chromium`.
3. 터미널 A에서 `npm start`, 터미널 B에서 `python tests/browser_test.py`.
4. 시스템 Chromium 사용 시 `MLP_CHROMIUM` 지정 가능. 다른 포트인 경우 `MLP_URL` 지정.
5. 실제 Supabase DB: 신규 프로젝트에 schema/allow-owner 적용 → verify-rls.sql 실행 → 계정 로그인 및 CRUD 확인. 별도 미허용 계정이 데이터 읽기/쓰기 할 수 없는지 확인. 실제 개인정보는 이후 입력.

## 출시 승인 게이트

- 브라우저 저장/수정/삭제/새로고침, 모바일 UI, 로그아웃 정상 확인.
- RLS 미허용 계정 및 비인증 요청 차단, 소유권 변경 불가 확인.
- GitHub Pages에 개인 데이터/비밀 키가 없는지 확인.
- 장기 운영 전 백업 복원 시험, 성능 및 동시 편집 검증 필요.

현재는 개발 초안(MVP 소스 배포) 상태이며 운영 배포나 보안 검증 완료 상태가 아닙니다.
