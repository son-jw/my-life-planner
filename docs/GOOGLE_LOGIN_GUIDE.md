# Google 로그인 및 기존 계정 연결

업데이트: 2026-12-22 (Asia/Seoul).

운영 UI 배포·Google 계정 생성·단독 소유자 UUID 연결을 완료했습니다. 실제 Google 로그인, 다섯 기능의 저장/수정, 새로고침과 로그아웃/재로그인 후 기록 유지를 확인했습니다. 이전 `redirect_uri_mismatch`와 `invalid_client`는 해결됐습니다. [최신 운영 검증](auth/06_PRODUCTION_ACCEPTANCE.md)에서 실제 검증과 남은 항목을 확인합니다.

현재 요청은 **지정된 Google 계정 한 개만 사용하는 개인 모드**입니다. 개인 모드 화면은 Google 로그인만 제공하고 이메일 가입·비밀번호 로그인·다른 identity 추가는 차단합니다. 지정 이메일은 Git 제외 서버 설정과 운영 private 테이블에만 저장합니다. [개인 소유자 마이그레이션](../supabase/migrations/202612220001_private_google_owner.sql)은 운영에 적용했고 이전 회원 초기화와 본인 Google 인증도 완료했습니다. 현재 계정은 1개이며 회원 초기화를 다시 실행하지 않습니다.

Google 로그인·기존 계정 연결·PKCE 복귀 처리를 구현했습니다. 현재 운영 검증은 개인 Google 전용 흐름에 한정합니다. 기존 다중 사용자 모드의 자동/수동 연결은 아래 회귀 검증 범위를 따릅니다. Google Cloud OAuth Client, Supabase Google Provider, Allow manual linking, Site URL 및 Redirect URLs는 다시 설정할 필요가 없습니다. Client Secret은 사용자가 직접 관리하며 소스에 저장하지 않습니다.

## 이전 다중 사용자 모드와 회귀 검증 범위

아래 동작은 `privateGoogleOnly:false`인 기존 모드의 회귀 범위입니다. 현재 운영용 빌드는 개인 Google 전용 모드로 고정하며, 다른 이메일 연결·일반 사용자 가입은 제공하지 않습니다. UI 옵션을 변경해도 DB의 소유자 제한은 풀리지 않습니다.

| 상황 | 처리 | 데이터 소유자 |
|---|---|---|
| 인증 완료된 기존 계정과 같은 Google 이메일 | Google로 계속하기 → Supabase 자동 연결 결과 수용 | Auth가 반환한 기존 UUID |
| 다른 Google 이메일을 기존 계정에 추가 | 기존 이메일로 로그인 → 설정 → Google 계정 연결 | 시작 UUID와 서버 확인 UUID가 같아야 성공 |
| 기존 계정 없는 Google 사용자 | Auth 신규 가입 → 기존 가입 트리거/RLS 적용 | 새 UUID, 빈 기록 |
| 다른 사용자에게 이미 연결된 Google 계정 | 충돌 안내, 기존 로그인 유지 | 계정·기록을 합치지 않음 |
| 취소·만료·중복 복귀·잘못된 사용자 ID | 성공 처리하지 않고 기존 세션 보존 | 기존 소유자 유지 |

같은 이메일의 자동 연결은 Supabase Auth가 수행합니다. 클라이언트가 이메일로 UUID를 찾거나 기록을 옮기지 않습니다. 미인증 계정의 identity 처리 및 실제 자동 연결 결과는 실계정 검증이 필요합니다. [계정 연결 공식 안내](https://supabase.com/docs/guides/auth/auth-identity-linking)

현재 업무 테이블은 목표·할 일·일정·일기·습관·습관 기록 여섯 개입니다. **가계부 UI·테이블은 없으며 가계부 보존 검증 결과도 없습니다.** 운영에 별도 가계부 테이블이 있다면 별도 스키마/RLS 점검이 필요합니다.

## 인증과 세션

- 공식 `@supabase/auth-js` 2.120.1을 esbuild로 로컬 ESM 번들로 제공합니다. 외부 CDN 및 CSP 완화는 사용하지 않습니다.
- OAuth는 PKCE이며 같은 탭에서 시작·복귀합니다. verifier·작업 목적·예상 UUID·시각을 프로젝트별 sessionStorage에 임시 저장합니다.
- 운영 복귀 주소는 `https://son-jw.github.io/my-life-planner/`입니다. 로컬은 현재 앱 루트를 사용합니다. 별도 callback 페이지가 없어 Pages 직접 복귀 404를 피합니다.
- 등록된 정확한 URL을 유지합니다. SDK의 실험적 `appendPkceFlowIdToRedirects`는 켜지 않고, 발급된 flow ID를 탭에 보관해 교환에 명시합니다. 관리자 허용 URL에 새 query 패턴을 요구하지 않습니다.
- 복귀 query/hash의 code·오류·토큰은 네트워크 요청 전에 주소에서 지웁니다. 기존 이메일 인증의 `type=signup` 처리도 유지합니다.
- SDK는 OAuth 시작/교환 중에만 생성하고 작업 후 dispose합니다. SDK 세션은 임시 메모리에 두고 verifier만 탭에 저장합니다. 앱 세션 저장과 refresh-token 갱신은 기존 CloudStore 한 곳에서 처리합니다. SDK의 독립 refresh 요청은 서버로 보내지 않습니다.
- 코드 교환 후 `/auth/v1/user`에서 사용자와 Google identity를 확인합니다. 수동 연결은 시작 UUID와 일치해야 합니다. 처리 도중 세션 변경/취소 시 새 세션을 저장하지 않습니다. Google provider token도 저장하지 않습니다.
- 실패 시 기존 세션을 덮어쓰지 않고 복원을 시도합니다. 기존 세션 자체가 만료·폐기되거나 DB가 접근을 거부하면 재로그인이 필요할 수 있습니다.
- 오류 원문·토큰을 출력하지 않고 정해진 한국어 메시지를 사용합니다.

참고: [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [signInWithOAuth](https://supabase.com/docs/reference/javascript/auth-signinwithoauth), [linkIdentity](https://supabase.com/docs/reference/javascript/auth-linkidentity).

## DB와 검증

기존 `202612100001_verified_signup.sql` 이후 개인 소유자 마이그레이션을 적용했습니다. 지정 계정의 검증된 Auth 필드와 실제 Google identity를 확인해 UUID를 고정하고 허용 목록에 등록합니다. 사용자 수정 metadata로 인증 여부를 판정하지 않습니다. 이전 가입 마이그레이션을 뒤에 재실행해 접근 함수를 덮어쓰지 않습니다.

운영 정책과 실제 소유자의 업무 CRUD를 검증했습니다. 과거 승인된 회원 초기화의 범위와 운영/로컬 migration history 차이는 [운영 실행 기록](auth/05_ACCOUNT_RESET_BOOTSTRAP.md)을 참조합니다. [읽기 전용 점검 SQL](../supabase/verify-google-auth.readonly.sql)은 기본 점검용이며 개인 정책은 최신 운영 검증도 함께 확인합니다. 기존 DB에 schema.sql 전체를 재실행하지 않습니다.

로컬 재현에는 Node.js 22 이상과 Python/Playwright/Chrome이 필요합니다.

```powershell
npm ci
npm test
npm run test:rls
npm run test:owner
npm run build
$env:MLP_CHROMIUM='C:/Program Files/Google/Chrome/Application/chrome.exe'
python tests/signup_browser_test.py
python tests/oauth_browser_test.py
```

기존 플래너 UI 회귀는 `npm start` 후 다른 터미널에서 `python tests/browser_test.py`를 실행합니다. OAuth 브라우저 테스트는 dist를 `/my-life-planner/`에서 제공하고 공식 SDK를 실행하되 Auth는 모의하며 그 외 외부 통신을 차단합니다.

`site/src/vendor/supabase-auth.js`와 라이선스는 생성된 배포 자산으로 버전 관리합니다. SDK 업데이트는 lockfile 수정 후 `npm run build:auth`로 재생성하고 인증 회귀를 검증합니다. `npm run build`도 번들을 재생성합니다.

## 배포와 실제 인증

개인 모드는 이미 배포됐고 실제 인증과 기록 유지를 확인했습니다. [최신 운영 검증](auth/06_PRODUCTION_ACCEPTANCE.md)을 우선 따릅니다. 관리자 설정을 반복할 필요는 없습니다. 비밀값·비밀번호·인증 링크는 공유하지 않습니다. 회원 탈퇴는 기존 기본 OFF이며 Google 전용 계정 탈퇴는 후속 범위입니다.
