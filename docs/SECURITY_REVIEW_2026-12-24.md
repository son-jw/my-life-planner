# 보안 노출 점검 · 2026-12-24

후속: 사용자가 승인한 [보안 보완 및 남은 항목](SECURITY_HARDENING_2026-12-24.md)에 커밋/배포 검사·Actions·브라우저 방어의 변경과 이메일 설정 승인 대기·Pages 헤더 제약을 기록했습니다. 아래 표는 최초 점검 당시의 상태입니다.

## 결론과 범위

**이번 범위에서 실제 비밀키·개인 기록·백업의 공개 노출은 발견하지 못했습니다.** 이메일 인증 제공자 활성화, 브랜딩 후 백업 파일명의 Git 제외 누락, 배포 보안 헤더에는 보완 여지가 있습니다. 미발견은 모든 경로의 안전성 보장이 아닙니다.

- 기준 소스: `main 1d5b26123c9c2714d1d7b4cebf0ed85ef67dfc08`. 시작 시 origin을 새로 fetch했고 전달받은 기준과 일치했습니다. 문서 작업은 `docs/readme-security-review-20261224`에서 수행했습니다.
- 원격: `son-jw/my-life-planner`. 기존 빈 작업 폴더의 설정·파일을 확인한 뒤 origin을 추가했습니다. 기존 참고 폴더와 미추적 사용자 자료는 이동·삭제·추가하지 않았습니다.
- 소스 범위: 추적 파일 160개, 가져온 원격 3개 브랜치에서 도달 가능한 전체 33커밋·398개 고유 blob(텍스트 388개). 이미지 등 바이너리의 OCR/메타데이터 전체 검사는 하지 않았습니다.
- 배포 범위: [실제 운영 Pages](https://son-jw.github.io/my-life-planner/)의 텍스트 자원 38개(HTML/JS/CSS/SVG/manifest, 생성 Auth 번들·라이선스·공개 config 포함), 별도 민감 경로 7개. 앱 버전 문자열은 `1d5b26123c9c2714`였습니다.
- 서버 범위: 승인된 **my-life-planner 프로젝트 하나만**, Supabase 관리 연결의 읽기 전용 조회와 공개 HTTP 요청. Auth/RLS/ACL/Storage/Edge 원본·버전/마이그레이션/cron을 점검했습니다.
- 운영 정책·키·계정·업무 데이터·스케줄은 변경하지 않았습니다. 실제 로그인 대행, 테스트 알림, 백업 생성·복원, 취약점 악용 요청은 수행하지 않았습니다. 이번 문서 변경으로 운영 배포를 실행하지 않았습니다.

## 확인된 사실

### 공개 소스와 배포 산출물

| 점검 | 결과와 근거 |
| --- | --- |
| 비밀키 형식 | Git 전체 도달 가능 blob에서 `sb_secret_`, 개인키 PEM, GitHub 토큰, Google Client Secret, AWS 키, 자격증명 포함 URL, JWT 역할, 비밀 필드 리터럴을 검색. 실제 키 일치 없음 |
| 검색 후보 재검토 | 필드 리터럴 후보 61건(이력 중복 포함)은 UI 비밀번호 안내 또는 테스트용 고정 문자열. `tests/*`의 mock 토큰·가상 키를 운영 유출로 분류하지 않음 |
| 개인정보·백업 | 텍스트 이메일은 example/test/invalid 도메인, 식별자 후보는 테스트 fixture 문맥. 실제 이메일·전화번호·계정 UUID·개인 기록/백업 파일로 확인된 항목 없음. 테스트의 합성 일기·JSON은 실제 백업과 구분 |
| 민감 파일 이력 | `.env`, 실제 `site/src/config.js`, 개인키 파일, 백업 JSON·ZIP/SQL 압축파일로 식별되는 경로가 가져온 이력에 없음 |
| 공개 config | URL과 publishable key를 브라우저에 제공. 이는 의도된 공개 설정이며 관리자 비밀키와 다름. 키 전체 값은 보고서에 저장하지 않음 |
| 공개 파일 38개 | 전부 HTTP 200, 비밀키 형식·JWT·인증 토큰 리터럴·이메일 후보 일치 없음. JavaScript source map 참조 없음. 공개 앱 코드 자체는 예상된 배포 내용 |
| 배포 제외 경로 | `.env`, `.git/HEAD`, `supabase/schema.sql`, `supabase/functions/todo-push/index.ts`, `package-lock.json`, `README.md`, `backup.json` 모두 HTTP 404. 이 경로들의 결과를 임의의 모든 백업 경로 비공개 증거로 확대하지 않음 |

`site/src/core.js`의 `validateConfig`, `scripts/build.js`, `scripts/verify-build.js`는 공개 키 형식 확인과 서버 소스 제외를 검사합니다. 빌드 검사가 개발자가 임의로 추가한 모든 파일/비밀값을 찾아주는 전용 secret scanner는 아닙니다.

공개 URL/키는 [Supabase API 키 안내](https://supabase.com/docs/guides/api/api-keys)에 따른 클라이언트 설정입니다. 데이터 접근은 키 비공개에 의존하지 않고 ACL/RLS·서버 권한 검사를 요구합니다.

### Auth·RLS·함수 권한

- Auth 공개 settings: Google ON, 신규 가입 허용, 익명 사용자 OFF, Kakao OFF. 배포 config는 `authProviders=['google']`, `accountLinkingEnabled=false`, `googleOnly=true`, `privateGoogleOnly=false`, `accountDeletionEnabled=false`였습니다. DB registry도 Google만 ON이고 Kakao/`custom:naver`는 OFF입니다.
- `auth.users`의 가입 guard 트리거가 활성입니다. 공통 게이트는 [OAuth 마이그레이션](../supabase/migrations/20261224020000_oauth_provider_foundation.sql)의 `guard_google_signup`, `has_verified_oauth_identity`, `oauth_account_allowed`, `is_allowed`입니다. 사용자 편집 metadata 대신 Auth identity의 검증된 이메일·활성 제공자와 등록 상태를 요구합니다.
- 개인 6개 public 테이블과 `mlp_backups`, private 테이블 14개 모두 RLS ON. 개인 `owner_only`는 authenticated에만 적용되고 `USING`/`WITH CHECK` 모두 `user_id=auth.uid()`와 공통 접근 검사를 요구합니다. 개인 백업은 본인 SELECT만 허용합니다.
- 실제 public 테이블 7개에 publishable key만 사용하는 미인증 REST 조회(`limit=0`)는 모두 HTTP 401 / `42501`. `mlp_check_access`, `mlp_push_keys` 익명 RPC도 401 / `42501`였습니다. 데이터 본문을 가져오지 않았습니다.
- 기존 서로 다른 두 사용자의 UUID를 DB 안에서만 선택하고 `BEGIN READ ONLY` → `SET LOCAL ROLE authenticated` → 로컬 JWT subject 설정으로 검사한 뒤 ROLLBACK했습니다. 두 사용자 모두 접근 게이트 true, 타인의 개인 6개 테이블/백업 메타데이터/Storage 객체 가시성 false였습니다. 식별자·행 원문·지문은 출력하거나 파일에 저장하지 않았습니다.
- 위 운영 검사는 **읽기 격리와 DB 역할 검증**입니다. 브라우저 로그인·신규 가입·실제 JWT 발급·운영 쓰기/삭제 거부를 이번에 재시험한 것은 아닙니다. 쓰기·위조 소유자·복합 FK·그룹 경계는 이번 로컬 PostgreSQL 모의 회귀와 기존 운영 검증 기록을 참고합니다.
- 실제 public 함수는 모두 SECURITY INVOKER이며 public SECURITY DEFINER는 0개입니다. 사용자 실행은 `mlp_check_access`, `mlp_restore_backup`만 허용되고 worker/키/그룹 RPC는 service_role 전용입니다. 익명 실행은 불가합니다.
- private SECURITY DEFINER 함수는 빈 search_path이며 일반 사용자는 자기 접근 판정인 `is_allowed()`만 실행할 수 있습니다. client의 private 테이블 직접 읽기/쓰기 권한은 없습니다. OAuth registry는 service_role SELECT도 거부합니다.
- private `touch_updated_at()`은 anon/authenticated EXECUTE가 남아 있으나 trigger 반환형·INVOKER 함수이며 anon은 schema USAGE도 없습니다. 외부 RPC 또는 임의 데이터 접근 수단으로 확인되지 않았습니다. 모든 private 함수가 일괄 실행 차단되어 있다고 표현하지 않습니다.

RLS와 함수 실행 ACL은 별도 경계입니다. 검토 기준은 [Supabase Data API 보호 안내](https://supabase.com/docs/guides/api/securing-your-api)입니다.

### Storage·Edge·예약 작업

- Storage 버킷은 `mlp-daily-backups` 하나이며 `public=false`, `storage.objects` RLS ON입니다. 본인 UUID 경로와 접근 게이트를 요구하는 SELECT, 이 버킷에 대한 client INSERT/UPDATE/DELETE를 막는 RESTRICTIVE 정책을 확인했습니다.
- 익명 Storage 목록 요청은 HTTP 200 / 빈 배열이었습니다. 이를 HTTP 오류 차단이라고 쓰지 않습니다. 실제 두 사용자 역할에서 상대 파일 비가시성을 별도로 확인했습니다. 객체 경로·본문·서명 URL은 수집하지 않았습니다.
- 운영 `family-groups v2`, `daily-backup v1`, `group-backups v1`, `todo-push v3`의 `index.ts`/`handler.js`를 관리 도구로 받아 현재 소스와 비교했습니다. 줄바꿈·마지막 공백을 제외하고 모두 일치하며 비밀키 리터럴은 없었습니다.
- 네 함수의 `verify_jwt=false`는 내부 인증 경로가 있기 때문입니다. 그룹/그룹 백업은 Auth `/user` + 접근 게이트로 actor를 정하고 서버 전용 RPC에서 현재 멤버/그룹장 권한을 재검사합니다. 푸시는 사용자 JWT 또는 제한된 job/receipt 토큰, 개인 백업은 DB가 발급한 일회용 job 토큰을 검사합니다. 프런트의 caller UUID를 그대로 신뢰하지 않습니다.
- 미인증 POST의 `family-groups` 목록, `group-backups` 목록, `daily-backup` 빈 작업은 각각 401로 거부됐습니다. `todo-push`의 device_id 없는 status는 입력 검증에서 400, 유효 형식의 가상 device_id를 넣은 미인증 status는 401 / `sign_in_required`였습니다. 발송 action은 호출하지 않았습니다.
- 활성 cron은 개인 백업 UTC `0,15,30,45 18 * * *`, TODO UTC `0,5,10 23 * * *`, 그룹 백업 UTC `15,20,25 18 * * *`입니다. 명령 원문/작업 토큰은 조회하지 않았습니다. 스케줄 존재만으로 매일 성공을 보장하지 않습니다.
- 기존 재등록 이후 테스트의 발송 2026-12-24 06:37:31 UTC, 표시 응답 06:37:37 UTC 및 enabled 기기·displayed 작업을 읽기 전용으로 재확인했습니다. 추가 알림은 보내지 않았습니다.

## 잠재 위험과 조치 우선순위

P1은 즉시 차단/키 회수, P2는 다음 보안 변경에서 우선 검토, P3는 방어 강화입니다. 이번 범위에 P1로 확정한 유출은 없습니다.

| 우선순위 | 확인된 상태·근거 | 영향과 권장 조치 |
| --- | --- | --- |
| P2 | 실제 Auth settings의 `external.email=true`; `auth_leaked_password_protection` warning 1건 | 앱 화면의 Google 전용 정책이 Auth 이메일 API 비활성화를 뜻하지 않음. 현재 비밀번호 자격증명은 없고 가입 guard가 비OAuth 신규 가입을 거부하므로 비밀번호 유출·권한 우회로 판정하지 않음. 기존 OAuth 사용자의 향후 비밀번호 설정/이메일 인증 경로는 미시험. Google 전용 운영 방침에 맞춰 이메일 제공자를 끌지, 필요한 인증 경로를 남기고 유출 비밀번호 보호를 켤지 관리자가 검토한 뒤 별도 승인으로 변경 |
| P2 | [.gitignore](../.gitignore)는 `my-life-planner-*.json`만 제외. [app.js](../site/src/app.js)의 다운로드는 `dayweave-*.json`, [group-backup.js](../site/src/group-backup.js)는 `dayweave-group-*.json` | 백업을 저장소 안에 내려받으면 실수로 추적할 가능성. 실제 해당 파일은 이력에 없음. 사본은 저장소 밖에 보관하고, 다음 코드 변경에서 `dayweave-*.json` 및 전용 비공개 백업 폴더 제외·커밋 전 secret scan을 추가. 이번 문서 전용 변경에서는 규칙을 변경하지 않음 |
| P3 | 운영 index 응답에 CSP 헤더·X-Frame-Options·명시적 Referrer-Policy·X-Content-Type-Options 없음. [index.html](../site/index.html)의 CSP meta는 있음; HSTS는 있음 | 현재 CSP의 script/object/base 제한은 유효하나 meta는 frame-ancestors를 제공할 수 없어 iframe 삽입 방어가 부족. 실제 clickjacking 악용이나 정보 유출을 확인한 것은 아님. 헤더 설정이 가능한 호스팅/프록시에서 CSP `frame-ancestors`와 보안 헤더를 검토하고 호스팅 변경은 별도 승인 |
| P3 | [deploy.yml](../.github/workflows/deploy.yml)의 Actions는 버전 태그 참조, Pages 쓰기/OIDC 권한이 workflow 전체에 설정 | 현재 의존성/Actions 침해 증거 없음. 향후 Actions를 검토한 커밋 SHA로 고정하고 Pages 쓰기/OIDC를 필요한 job으로 좁히는 방어 강화 검토 |

Supabase의 security/performance/health check는 모두 complete였습니다. 기존 비밀번호 경고 외에는 private RLS ON/no policy 14건(info), `family_invites.accepted_by` FK 인덱스 누락 1건(info)입니다. private 테이블의 client ACL 차단과 서버 전용 접근을 함께 확인했으므로 no-policy를 공개 허용으로 오해해 정책을 추가하지 않습니다. FK 인덱스는 성능 검토 항목입니다.

관련 안내: [유출 비밀번호 보호](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection), [CSP frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors), [GitHub Actions 보안 강화](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions).

## 미검증과 별도 승인 범위

- Google Client Secret 원문, 관리자 콘솔의 전체 Redirect allowlist/manual linking/세션 정책을 읽지 않았습니다. 공개 settings·배포 플래그·DB registry만으로 전체 Auth 관리자 설정을 보증하지 않습니다.
- 최신 버전의 새 Google 계정 동의·로그인 완료, 카카오/네이버 실계정 인증, iOS 실기기, 다음 정규 08시 수신은 이번 점검 범위 밖입니다.
- GitHub 삭제된 refs/도달 불가 객체·fork·이슈/첨부·Actions 전체 로그·과거 비공개 artifact·외부 사본은 조사하지 않았습니다. 현재 Pages가 아닌 모든 과거 배포 파일도 전수 확인하지 않았습니다.
- 비밀값 검사와 개인정보 후보 확인은 패턴/문맥 기반이며 모든 고엔트로피 비밀·자연어 개인정보를 탐지하는 전문 도구의 전수 감사는 아닙니다. 의존성 감사도 등록된 advisory 범위입니다.
- 서비스 키/Client Secret/VAPID 교체, Git 이력 재작성, Auth/Storage/RLS 변경, 의존성 업그레이드, 호스팅 전환과 운영 배포는 실행하지 않았습니다. 실제 키 유출이 후속 확인되면 위치·사용처·영향을 비밀값 없이 정리하고 **키 폐기/재발급 → 서버 반영·회귀 → Git 이력/캐시 정리**를 별도 승인할 수 있게 준비해야 합니다. 현재는 재발급·이력 재작성 근거가 없습니다.

## 이번 검증 기록

| 검증 | 결과·범위 |
| --- | --- |
| 설치 | 잠금 파일의 `npm ci` 완료. 로컬 Node 24.24.0; 기존 CI는 Node 22 |
| 단위 테스트 | `npm test` 89/89 통과 |
| PostgreSQL | `test:rls`, `test:owner`, `test:google-signup`, `test:backup`, `test:daily-backup`, `test:push`, `test:groups`, `test:group-backup`, `test:auth-providers` 전부 통과. 임시 PGlite와 Auth/Storage/net 모의 |
| 빌드 | 가상 프로젝트 URL/publishable fixture와 현재 Google 전용 플래그로 build/verify:build 통과. 운영 API 연결 성공의 증거와 구분 |
| 의존성 | `npm audit --json`: 알려진 취약점 0건. 직접 의존성 버전 고정·package-lock 유지. Edge `web-push@3.6.7`도 같은 고정 버전이나 Deno 런타임 전체 공급망의 보안 보장은 아님 |
| 운영 읽기 전용 | RLS/ACL/Storage/함수/제공자/마이그레이션/cron/Edge 원본 비교, 두 사용자 역할의 읽기 격리, 미인증 HTTP 응답 확인 |
| 문서 | 변경 문서의 상대 파일 링크 73개 정상. Git diff 공백 검사 통과 |
| 브라우저 | 시스템 Chrome + 임시 설치 Playwright 1.66.1로 `auth_providers_browser_test.mjs` 통과. 모바일 Google 전용 기본값·세션 유지·선택적 제공자/연결·충돌·다른 UUID 거부·PKCE 복귀. 외부 제공자는 전부 모의. Python 기반 전체 브라우저 회귀는 미실행 |

로컬의 첫 npm 설치는 sandbox DNS 제한으로 실패했고 허용된 네트워크 실행으로 재시도해 완료했습니다. 운영 검증 결과와 혼동하지 않습니다. 문서 변경은 검토 브랜치로 게시하며 main 병합·운영 배포는 이번 점검 범위에 포함하지 않습니다.
