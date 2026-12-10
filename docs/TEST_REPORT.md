# v0.1.0 검증 보고서

검증일: 2026-12-10. Node.js v22.15.0, 실제 Chrome 및 Playwright 사용. 실제 운영 데이터 미사용.

| 검증 | 결과 | 범위 |
|---|---|---|
| `npm test` | PASS 21/21 | 기존 날짜/저장소 테스트, fetch 호출 대상, 회원가입 요청·응답, 이메일 인증 필요/불필요 응답, 입력 검증, 오류 코드, 인증 토큰 확인 및 세션 미저장 |
| `npm run build` | PASS | dist 정적 파일 생성 및 .nojekyll |
| HTTP smoke | PASS | 로컬 HTTP 서버 index.html, app.js, happy.svg 응답 확인 |
| JavaScript/Python 문법 검사 | PASS | JS 소스, Python E2E 테스트 구문 확인 |
| 기존 Playwright UI | PASS | 일기 저장·새로고침, 목표/할 일 연결, 캘린더, 습관, 테마, JSON 백업, 모바일, 로그아웃 |
| 회원가입 Playwright UI | PASS / Auth 응답 모의 | 화면 전환, 비밀번호 불일치, 오류 후 재시도, 중복 제출 차단, 이메일 인증 콜백 및 URL 토큰 제거, 접근 거부·로그인, 모바일 가로 넘침 없음 |
| PostgreSQL 마이그레이션 / RLS | PASS / Auth 스키마 모의 | PGlite의 PostgreSQL 엔진에서 마이그레이션 반복 적용, 기존 인증 계정 등록, Auth 관리자 역할의 신규 가입·인증 트리거, 여섯 테이블의 타 계정 읽기·수정·삭제 차단, 소유자 위조·복합 FK 차단, 미인증·익명 계정 거부, 기존 기록 보존. 운영 DB 검증과 구분 |
| Supabase 운영 설정 조회 | PASS / 읽기 전용 | 이메일 로그인·회원가입 활성, 이메일 인증 필요, 익명 로그인 비활성 확인. 실계정 생성·메일 발송은 실행하지 않음 |
| Supabase 운영 DB 마이그레이션 | PENDING | 관리자 앱 연결 후 `202612100001_verified_signup.sql` 적용 및 실계정 간 분리 확인 필요 |
| GitHub Pages | 기존 배포 확인 | 이전 배포의 공개 설정과 사이트 응답 정상. 이번 회원가입 변경의 배포 결과는 Actions에서 확인 |

## 사용자 환경에서 실행할 테스트

1. Node 테스트: `npm test` 및 `npm run build`.
2. 브라우저: Python 설치 후 `python -m pip install playwright` 및 `python -m playwright install chromium`.
3. 터미널 A에서 `npm start`, 터미널 B에서 `python tests/browser_test.py`.
4. 시스템 Chromium 사용 시 `MLP_CHROMIUM` 지정 가능. 다른 포트인 경우 `MLP_URL` 지정.
5. 회원가입 UI: `python tests/signup_browser_test.py`. 자체 로컬 서버와 모의 Auth 응답을 사용하며 실계정이나 인증 메일을 생성하지 않습니다.
6. SQL/RLS: 선택적 테스트 의존성 `npm install --no-save --package-lock=false @electric-sql/pglite` 설치 후 `node tests/signup_rls_test.mjs`. 실제 PostgreSQL 엔진을 메모리에서 실행하고 Auth 스키마는 모의합니다. 제품 실행에는 이 의존성이 필요하지 않습니다.
7. 실제 Supabase DB: 신규 프로젝트만 schema.sql 실행 → 기존/신규 모두 verified_signup 마이그레이션 적용 → 두 계정 회원가입·이메일 인증 → `verify-rls.example.sql`을 로컬 `verify-rls.sql`로 복사하고 UUID 입력 후 실행 → 본인 기록 CRUD와 타 계정 접근 차단 확인.

## 출시 승인 게이트

- 브라우저 저장/수정/삭제/새로고침, 모바일 UI, 로그아웃 정상 확인.
- RLS 이메일 미인증·익명·타 계정 요청 차단, 소유권 변경 불가 확인.
- GitHub Pages에 개인 데이터/비밀 키가 없는지 확인.
- 장기 운영 전 백업 복원 시험, 성능 및 동시 편집 검증 필요.

모의 Auth 응답과 로컬 PostgreSQL 검증을 실계정 가입·메일 전송·운영 DB 검증으로 간주하지 않습니다. 운영 프로젝트의 마이그레이션과 두 실계정 검증이 남아 있습니다.
