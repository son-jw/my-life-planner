# 소셜 로그인 확장 준비: Google · 카카오 · 네이버

현재 운영 정책은 Google 공개 가입이다. 추가 제공자를 나중에 활성화할 수 있는 공통 인증 기반을 구현했으며, 후속 배포 승인으로 2026-12-24 운영 DB 적용을 완료했다. Pages는 본 변경의 main 커밋에서 GitHub Actions로 배포한다. 카카오·네이버와 추가 계정 연결은 DB/배포 설정 모두 비활성이다. 실제 Google 계정 재인증과 새 휴대폰 알림 수신은 자동 검사와 구분한다.

## 구현 상태

| 항목 | 상태 |
| --- | --- |
| Google 기존 로그인·세션 키·Pages 복귀 경로 | 유지, 로컬 회귀 검증 |
| 카카오·네이버 로그인·기존 계정 연결 UI | 구현, 기본 비활성 |
| 제공자별 PKCE·복귀 identity 검사·UUID 변경 거부 | 구현, 실제 Auth SDK + 모의 응답 검증 |
| 공통 DB 가입·개인 데이터·푸시·그룹·개인/그룹 백업 접근 조건 | 운영 DB 적용 완료, 임시 PostgreSQL/운영 읽기 전용 검증 |
| 카카오/네이버 실제 이메일·검증 claim 및 사용자 식별자 매핑 | 미검증, 활성화 전 필수 |
| 운영 DB 마이그레이션 | `20261224062650_oauth_provider_foundation` 적용 완료 |
| Pages 배포 | main 커밋의 CI 테스트·빌드·배포 워크플로 사용, Google만 활성 |
| Google 실계정 재인증/새 기기 표시 | 사용자 Google 인증 및 기기 응답으로 별도 확인 |
| 이미 따로 가입한 두 UUID의 기록 병합, 연결 해제 | 미구현, 이번 범위 밖 |

## 설정 계약

브라우저에는 비밀이 아닌 다음 값만 전달한다. `.env.example`은 자동 로드되지 않는다.

```text
AUTH_PROVIDERS=google
ACCOUNT_LINKING_ENABLED=false
GOOGLE_ONLY=true
PRIVATE_GOOGLE_ONLY=false
```

기본값은 현재 Google 전용 UI다. `AUTH_PROVIDERS`는 쉼표로 구분하며 `google,kakao,naver`만 허용한다. Google 삭제, 중복·알 수 없는 제공자는 빌드를 실패시킨다. `naver`는 고정된 Supabase 식별자 `custom:naver`에 대응한다. 개인 Google 전용 모드와 다중 제공자 설정을 함께 사용하면 실패한다.

`GOOGLE_ONLY`는 기존 비밀번호 가입·로그인 차단과의 호환 플래그다. 다중 OAuth에서도 `true`를 유지한다. OAuth 버튼은 `authProviders`, 계정 연결은 `accountLinkingEnabled`가 제어한다. 설정을 생략한 예전 일반 모드(`googleOnly:false`)의 Google 수동 연결은 회귀 호환을 유지한다.

빌드 스크립트는 위 환경 변수를 읽는다. 이번 운영 배포의 Pages workflow는 `AUTH_PROVIDERS=google`, `ACCOUNT_LINKING_ENABLED=false`를 명시하여 저장소 변수와 관계없이 Google 전용을 유지한다. 검증을 마친 카카오까지 공개할 때는 별도 승인된 변경에서 workflow를 `AUTH_PROVIDERS=google,kakao`, `ACCOUNT_LINKING_ENABLED=true`로 변경하거나 같은 이름의 Repository Variables에 연결한다. **UI 설정만으로 DB 접근 권한을 얻을 수 없다.**

## 데이터 보존 및 동일 사용자 기준

- 같은 신뢰할 수 있는 이메일의 자동 identity 연결은 Supabase Auth에 맡긴다. 클라이언트에서 이메일로 사용자를 검색하거나 UUID를 합치지 않는다.
- 다른 이메일/이메일 미제공 계정은 기존 Google 계정으로 로그인한 뒤 설정의 연결 버튼에서 인증한다. 원래 UUID와 다른 응답은 세션에 저장하지 않는다.
- 연결 대상이 다른 사용자에 이미 등록되었다면 중단한다. 별도로 가입한 두 계정의 일기·일정·그룹·백업·기기를 자동으로 옮기지 않는다.
- 취소·충돌·잘못된 제공자·요청 만료·중복 복귀·계정 변경·로그아웃 후 늦은 응답은 기존 세션 보호 절차를 따른다. 제공자 토큰은 저장하지 않는다.
- 기존 `.google` 요청 키와 Google 메서드 래퍼를 유지하여 기존 세션/호출부와 호환한다. 신규 요청에는 provider를 함께 기록하며, 이전 요청은 Google로 해석한다.

## 서버 준비와 적용 순서

1. 기존 DB 스키마/마이그레이션 상태와 Google 로그인·데이터·백업·푸시 기준 상태를 확인한다. 운영 변경은 별도로 승인된 시점에 실행한다.
2. `20261224020000_oauth_provider_foundation.sql`을 이전 그룹 백업 마이그레이션 다음에 **한 번** 적용한다. 기존 파일을 재실행하지 않는다. 이 마이그레이션은 Google만 활성화하고 `kakao`, `custom:naver`는 비활성으로 등록한다.
3. 개인 RLS, 허용 목록, 푸시, 그룹/공유 일정, 개인 백업 스케줄/claim, 그룹 백업은 `oauth_account_allowed()`로 같은 접근 조건을 사용한다. 기존 소유자·멤버·작성자 조건과 정책, cron 시간, 데이터 행은 보존한다.
4. `verify-oauth-providers.readonly.sql`로 객체·설정·권한·조건·RLS를 점검한다. Google 실계정으로 기존 UUID, 데이터와 푸시를 확인한다.
5. 해당 제공자를 Supabase와 개발자 콘솔에 등록하고 테스트 계정의 실제 identity 응답을 확인한다. 로그에 전체 토큰·개인정보를 남기지 않는다.
6. 이메일 검증 조건을 충족함을 확인한 제공자에 한해 관리 SQL로 `mlp_private.oauth_providers.enabled=true`를 적용한다. 이 테이블은 브라우저·Auth 관리자·service_role에서 읽거나 변경할 수 없다.
7. 그 후 Pages 공개 설정과 연결 플래그를 활성화하고 배포한다. Google 계정에서 연결 → 각 제공자 재로그인 → 같은 UUID/기록 유지, 신규 가입, 두 사용자 간 읽기·쓰기·삭제 차단, 개인/그룹 백업·푸시를 실제로 검증한다.

DB 접근에는 허용 목록 등록, 비익명/확인된 Auth 사용자, 활성 제공자의 신뢰할 수 있는 identity, `email_verified=true`, primary 이메일과의 일치가 모두 필요하다. 사용자 metadata나 프런트 설정으로 이를 대체하지 않는다. provider를 비활성화하면 그 provider만 가진 사용자의 데이터 접근은 기존 JWT로도 차단된다. 다른 활성 identity가 남아 있다면 계정 전체는 계속 사용할 수 있으므로, provider 비활성화는 사용자 전체 강제 로그아웃 기능과 다르다.

일부 제공자는 이메일을 제공하지 않거나 검증 claim을 제공하지 않는다. 그 상태에서는 **신규 사용자 등록/접근을 자동 허용하지 않는다.** 기존 Google identity를 보유한 계정에 수동 연결하는 방식부터 검증한다. 새로운 이메일 검증 방식을 도입하려면 별도 서버 검증 설계/테스트가 필요하다.

## 제공자 콘솔에서 준비할 것

**카카오:** Developers 앱, 카카오 로그인 사용 설정, REST API 키, 활성화된 Client Secret, 웹 서비스 정보, Redirect URI, 필요한 최소 동의항목. 이메일 권한의 앱 자격/심사를 확인한다. Supabase 기본 Kakao Provider에 입력하며 비밀키는 소스·채팅·GitHub Variables에 저장하지 않는다.

**네이버:** Developers 앱, 네이버 로그인 API, 웹 서비스 URL, Callback URL, Client ID/Secret, 테스트 계정, 공개 이용을 위한 검수 자료와 개인정보처리방침. Supabase Custom OAuth/OIDC 제공자 식별자는 `custom:naver`로 맞춘다. Naver OIDC의 ID 토큰에는 이메일이 포함되지 않으므로, 프로필 조회/사용자 식별자/검증 정보 매핑을 실제 Supabase 응답으로 먼저 확인한다. Custom Provider 등록만으로 호환 완료로 판단하지 않는다.

제공자 콘솔의 Callback/Redirect URI는 **Supabase Provider 설정에 표시되는 callback**을 복사한다. Supabase의 Site URL/허용 Redirect URL에는 기존 `https://son-jw.github.io/my-life-planner/`를 유지한다. 두 종류의 복귀 주소를 혼동하지 않는다. Supabase `Allow manual linking`이 켜져 있는지 확인한다. Google OAuth Client를 다시 만들 필요는 없다.

## 검증

```text
npm test
npm run test:rls
npm run test:owner
npm run test:google-signup
npm run test:backup
npm run test:daily-backup
npm run test:push
npm run test:groups
npm run test:group-backup
npm run test:auth-providers
npm run build
npm run verify:build
node tests/auth_providers_browser_test.mjs
```

`verify:build`에는 유효한 형식의 공개 Supabase 설정이 필요하다. 로컬 검증은 가상 프로젝트/키로 빌드하며 운영 연결을 검증한 것으로 표현하지 않는다. 브라우저 테스트는 Playwright 설치 또는 ESM 진입점의 파일 URL인 `MLP_PLAYWRIGHT_MODULE`, 필요 시 `MLP_CHROMIUM` 실행 파일 경로를 사용한다. 모든 외부 인증 응답은 모의 처리하고 실제 계정 로그인/메일/푸시 발송은 하지 않는다.

현재 로컬 결과: Node 89개(만료 푸시 구독 갱신 3개 포함), 기존 SQL 8개 실행 항목과 신규 제공자 SQL 1개, 모바일 Chrome Pages/OAuth 브라우저 검증 통과. Google 전용 및 다중 제공자 설정으로 각각 빌드/검증했으며, 기존 운영 공개 설정을 사용한 Google 전용 빌드도 통과했다. 실제 카카오·네이버 계정 인증은 미완료다.

운영 DB 적용 직후 회원/identity·개인 기록·그룹·백업·푸시 구독/키·cron·RLS 정책의 전후 집계/지문이 모두 일치했다. 원문 데이터·계정 식별자·지문 값·비밀키는 저장소에 기록하지 않는다. 기존 두 사용자의 Auth UID로 실제 `authenticated` 역할의 개인 6개 테이블/백업 격리, Google 접근 게이트, `service_role`의 기존 푸시 상태 및 그룹 목록 접근, `anon` 읽기 차단을 읽기 전용 트랜잭션으로 확인했다. 카카오/네이버 비활성, 공통 게이트 7개 함수 적용, 등록 누락 0건, 설정 테이블의 client/Auth 관리자/service_role 접근 차단도 확인했다.

운영 보안·성능·상태 검사는 모두 완료됐고 신규 경고는 없었다. 기존 [비밀번호 유출 방지 비활성 경고](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) 1건은 적용 전후 동일하다. 이번 Google 전용 배포에서 비밀번호 가입을 활성화하지 않는다.

## 운영 배포 및 실제 푸시 후속 확인

첫 배포 커밋 `fe96ff0`의 [GitHub Actions](https://github.com/son-jw/my-life-planner/actions/runs/51527130221)는 전체 테스트·빌드·Pages 배포를 통과했다. 운영 HTTP 200, 실제 Google 활성/공개 가입 상태, Google 전용 UI, SDK PKCE 진입과 Pages 복귀 주소, Supabase의 Google 인증 HTTP 302 및 callback을 확인했다. 실제 계정 선택·동의·로그인 완료를 대신 수행하지 않았다.

배포 직후 기준 비교에서 기존 푸시 구독/키가 동일했지만, 기존 관리자 기기 한 대에 대한 테스트 발송은 제공자의 HTTP 404/410에 해당하는 `expired`로 끝났다. 서버는 기존 만료 처리에 따라 해당 기기를 비활성화했고 새 표시 응답은 없었다. 이것을 정상 수신으로 보고하지 않는다. 만료 endpoint를 임의로 재활성화하거나 테스트를 반복 발송하지 않는다.

후속 수정은 사용자가 **이 기기 알림 켜기**를 누를 때 서버 상태가 `expired`라면 같은 VAPID 키여도 브라우저의 이전 구독을 해제하고 새로 구독하도록 한다. 정상 구독은 유지하며, 이전 구독 해제 실패 시 등록을 중단하고 새 등록 실패 시 새 구독을 정리한다. 이 동작의 로컬 테스트 3개를 추가했다.

위 재등록 안내 이후 사용자가 기기를 재등록하고 수신을 확인했다. 2026-12-24 06:37:31 UTC 발송·06:37:37 UTC 표시 응답, 작업 `displayed`와 기기 `enabled=true`를 후속 읽기 전용 점검에서도 확인했다. 만료 구독 재연결 보완 main `1d5b261`의 [CI·Pages 배포](https://github.com/son-jw/my-life-planner/actions/runs/51528286440)도 완료했다. 이번 문서·보안 점검에서는 테스트 알림을 추가 발송하지 않았다. 정규 08시 지속 수신·iOS 실기기·새 Google 계정 동의 완료까지 검증한 결과는 아니다. [보안 점검과 현재 설정](../SECURITY_REVIEW_2026-12-24.md).

참고: [Supabase identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking), [Kakao](https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao), [Custom OAuth/OIDC](https://supabase.com/docs/guides/auth/custom-oauth-providers), [네이버 개발 가이드](https://developers.naver.com/docs/login/devguide/devguide.md).
