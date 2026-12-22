# STEP 01 · Google OAuth 사전 준비

2026-12-21 후속: 아래는 사전 분석 당시의 기록입니다. 현재 Google 설정은 사용자 완료 보고 상태이며 로그인·연결 소스 구현 및 로컬 검증은 [출시 검증 문서](04_GOOGLE_OAUTH_RELEASE.md)를 참조합니다. 운영 DB·실제 Google 검증은 남아 있습니다.

작성일: 2026-12-10 (Asia/Seoul).

후속 변경(2026-12-11): 아래는 사전 분석 당시의 상태다. 이후 사용자가 이메일 복귀 오류의 소스 수정과 탈퇴 기능 준비를 요청했다. 해당 변경·검증·운영 반영 대기 상태는 [이메일 복귀 수정 및 회원 탈퇴 문서](02_EMAIL_REDIRECT_AND_ACCOUNT_DELETION.md)에 기록한다. 기존의 “소스 변경 없음” 설명은 최초 사전 준비 범위의 기록이며 후속 변경의 부재를 뜻하지 않는다.

이 문서는 **인증 계정 자동 등록 SQL·보안 영향 분석, Google Cloud 및 Supabase 설정 가이드, 운영 DB 적용 확인 절차**를 다룬다. TASK 03·04 보완 과정에서 공개 Auth 설정을 읽기 전용으로 조회했다. Supabase 관리자 설정 저장과 운영 DB 검증은 완료로 표시하지 않는다. 애플리케이션 소스, 기존 SQL, 운영·기존 DB, RLS 및 인증 설정은 변경하지 않았다. 신규 라이브러리 설치, 실제 계정 생성·연결, 운영 배포도 하지 않았다. 문서의 단계별 커밋·푸시는 이후 사용자의 명시적 요청에 따라 별도 문서 브랜치에서 진행하는 범위다. 임시 로컬 DB 실행 검증 명령은 자동 승인 검토에서 차단되어 실제로 실행되지 않았다.

상태 표기:

- **확인**: 로컬 파일, 실행한 테스트, 공개 배포 파일 또는 공개 설정 GET 응답으로 확인했다.
- **정적 분석**: 저장소 SQL·코드를 검토한 결과이며 운영 DB 동작 검증이 아니다.
- **로컬 실행 검증**: 별도 임시 DB와 최소 Auth 스텁으로 실행한 결과이며 실제 Supabase·Google 인증 검증이 아니다.
- **사용자 확인 필요**: 관리자 화면 또는 운영 DB에서 확인해야 한다.
- **후속 범위**: 실제 인증 기능 개발·실계정 검증 등 이후 승인 단계에서 진행할 항목이다.

## 1. 기존 인증 환경 분석

| 항목 | 확인 결과 | 근거 |
|---|---|---|
| 인증 방식 | Supabase Auth REST 직접 호출. 인증 SDK 및 외부 npm 의존성 선언 없음 | `site/src/store.js`의 `CloudStore`, `package.json` |
| 이메일 가입 | `/auth/v1/signup`에 이메일·비밀번호 전송. 가입 응답을 로그인 세션으로 저장하지 않음 | `CloudStore.signUp()` |
| 이메일 확인 | 링크의 access token으로 `/auth/v1/user`를 조회하여 `email_confirmed_at` 확인. 세션 저장 없이 재로그인 안내 | `CloudStore.confirmEmail()`, `app.js` 초기 실행 함수 |
| 이메일 로그인 | `/auth/v1/token?grant_type=password` 사용 | `CloudStore.login()` |
| 세션 | 탭의 `sessionStorage`에 프로젝트 호스트별로 저장. 복원 시 `/auth/v1/user`와 ID 대조. 만료 전 갱신 및 401 재시도 | `remember()`, `restore()`, `token()`, `api()` |
| 접근 게이트 | 데이터 조회 전 `public.mlp_check_access()` RPC 호출 | `CloudStore.load()` |
| 데이터 소유자 | 여섯 테이블의 `user_id`는 `auth.users.id` 참조 | `supabase/schema.sql` |
| 체험 모드 | `DemoStore`가 `localStorage`의 `mlp.demo.v1` 사용. Supabase 인증과 별도 | `site/src/store.js` |
| OAuth 현재 상태 | Google 로그인·수동 연결·PKCE 코드 교환 미구현. hash 토큰 복귀는 `type=signup`만 처리 | `site/src/app.js:82` 이후, `CloudStore` |

환경 확인 근거:

- 운영 앱: `https://son-jw.github.io/my-life-planner/` — 공개 GET 응답 HTTP 200 확인.
- 운영 공개 설정: `https://son-jw.github.io/my-life-planner/src/config.js` — HTTP 200, Supabase URL이 로컬 `site/src/config.js`와 같음 확인. 키 값은 문서에 기록하지 않는다.
- 확인한 Supabase URL: `https://zcoqqnbqzafhhtqlsfiv.supabase.co`.
- 로컬 기본 앱: `http://127.0.0.1:8080/`. `scripts/serve.js`는 `127.0.0.1`에 바인딩하며 `PORT` 미설정 시 8080을 사용하고 `site/`를 루트로 제공한다. 서버를 실제 실행한 결과가 아니라 소스에서 확인한 기본값이다.
- `.github/workflows/deploy.yml`은 저장소 Variables의 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`로 빌드한다. `scripts/build.js`는 정적 파일을 `dist/`에 생성하며 DB 마이그레이션을 실행하지 않는다. 관리자 화면의 실제 Variables 값은 미확인이다.
- `.env.example`은 자동 로드되지 않는다. 로컬 `config.js`는 `.gitignore` 대상이다.

기존 `docs/GOOGLE_LOGIN_GUIDE.md`는 구현 계획으로 참고했다. 그 문서의 과거 Provider 점검 설명이나 “미적용이면 적용” 안내를 이번 운영 설정 확인 또는 SQL 실행 승인으로 해석하지 않는다.

## 2. Google Cloud 설정 절차

아래는 사용자가 직접 실행할 절차다. Google Cloud Console에 로그인하여 설정을 저장한 사실은 아직 확인하지 않았다. 메뉴 설명은 2026-12-10에 확인한 공식 문서 기준이며 계정 언어에 따라 이름이 다를 수 있다.

### 2.1 프로젝트 선택 또는 생성

1. [Google Cloud Console](https://console.cloud.google.com/)에 접속한다.
2. 상단 프로젝트 선택기에서 이 서비스용 기존 프로젝트를 선택한다. 다른 앱이 사용하는 동의 화면·클라이언트가 있다면 영향 확인 없이 수정하지 않는다.
3. 새로 만드는 경우 **New project / 새 프로젝트**를 선택한다. 표시 이름 예: `My Life Planner`. 조직·위치 항목은 본인 계정에 맞게 선택한다. Project ID는 Google이 발급한 실제 값을 사용한다.
4. 프로젝트를 선택한 뒤 **Google Auth Platform → Overview**로 이동한다. 미설정 상태라면 **Get started**를 누른다.
5. 개발·테스트용과 공개 운영용 프로젝트는 분리한다. 운영 OAuth 클라이언트에 로컬 주소를 계속 넣어두는 구성으로 공개하지 않는다. 별도 Supabase 개발 환경을 쓴다면 그 프로젝트의 콜백을 다시 확인한다.

근거: [Google Auth Platform 시작 안내](https://support.google.com/cloud/answer/15544987?hl=en), [개발·운영 분리 정책](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance).

### 2.2 Branding / OAuth 동의 화면

1. **Google Auth Platform → Branding**을 연다.
2. App name에 `My Life Planner`를 입력한다.
3. User support email은 실제 확인 가능한 본인 또는 서비스 지원 주소를 선택한다. Developer contact에도 실제 관리 주소를 사용한다. 문서에는 개인 이메일을 채워 넣지 않는다.
4. App home page 입력값은 다음 주소다.

   ```text
   https://son-jw.github.io/my-life-planner/
   ```

5. Privacy Policy 및 Terms of Service에는 실제 공개된 문서 주소만 입력한다. 검토한 `site/`, `docs/`에서 개인정보처리방침·약관 링크를 확인하지 못했다. `/privacy`, `/terms` 같은 경로를 임의로 만들거나 입력하지 않는다. 공개 운영의 동의 화면·브랜드 검증 전 보완 항목이다.
6. Authorized domains는 전체 URL이 아닌 도메인 항목이다. JavaScript 원본이나 콜백 URI 입력란과 구분한다. Google이 요구하는 도메인 등록·소유권 검증을 화면에서 확인한다. GitHub Pages 및 Supabase의 공유 호스팅 도메인을 본인 소유로 검증했다고 가정하지 않는다. 소유권 검증 요구가 충족되지 않으면 공개 전환을 보류하고 실제 검증 가능한 도메인 또는 해당 호스팅에 적용되는 공식 절차를 검토한다.
7. 저장 후 앱 이름·지원 주소·링크를 다시 확인한다. 로고·브랜드 검증 상태와 Audience의 공개 상태는 각각 기록한다.

Google은 공개 앱의 홈페이지·개인정보처리방침 등과 브랜드 검증 요건을 구분하여 안내한다. 현재 로그인 화면만으로 공개 심사 요건을 충족한다고 판단하지 않는다. 근거: [Branding 관리](https://support.google.com/cloud/answer/15549049?hl=en), [브랜드 검증 및 도메인 요건](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification).

### 2.3 Audience / 대상 사용자와 테스트 계정

1. **Google Auth Platform → Audience**에서 **External**을 선택한다. 일반 Google 계정의 신규 가입을 지원하는 목표에 맞는 선택이다.
2. Internal은 연결된 조직 구성원 전용이므로 이 서비스의 일반 공개 목적에 맞지 않는다. Personal이 표시되더라도 생성자 한 계정 전용이므로 선택하지 않는다.
3. 우선 **Testing** 상태에서 준비한다. Test users → Add users에서 소유한 테스트 계정을 등록한다. 같은 이메일 연결용, 다른 이메일 연결용, 신규 가입용 계정을 구분하되 실제 주소는 저장소에 남기지 않는다.
4. 테스트 사용자 제한을 보안상 허용 목록으로 간주하지 않는다. Google 공식 안내에 따르면 기본 로그인 범위만 요청하는 경우에는 테스트 사용자 등록·경고·7일 만료 규칙의 예외가 적용된다.

| 상태 | 의미와 주의점 |
|---|---|
| Testing | 일반적으로 테스트 사용자 최대 100명, 테스트 승인 및 Google refresh token의 7일 만료 규칙이 있음. 단, `openid`, 이메일, 프로필 범위만 사용하는 로그인에는 공식 예외가 있음 |
| In production | Audience의 Publish app으로 공개. 일반 Google 계정 사용 가능. 공개 전환이 브랜드 또는 민감한 권한 심사의 완료를 뜻하지 않음 |

Google Provider 토큰의 규칙과 Supabase 세션 토큰의 유효기간은 별개다. Google Workspace 관리자의 접근 제한 등도 따로 적용될 수 있다. 근거: [Audience·Testing 예외 공식 설명](https://support.google.com/cloud/answer/15549945?hl=en).

### 2.4 Data Access / 요청 범위

**Google Auth Platform → Data Access**에서 로그인에 필요한 다음 범위만 확인한다.

```text
openid
https://www.googleapis.com/auth/userinfo.email
https://www.googleapis.com/auth/userinfo.profile
```

Google Calendar, Gmail, Drive 권한은 이번 로그인 목적에 필요하지 않다. 앱의 실제 OAuth 요청도 이 범위에 맞는지는 기능 구현 후 확인해야 한다. 근거: [Supabase Google 로그인 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google#setup-required-scopes).

### 2.5 OAuth Client 생성

1. **Google Auth Platform → Clients → Create client**를 선택한다.
2. Application type은 **Web application / 웹 애플리케이션**을 선택한다. GitHub Pages 앱이어도 OAuth 코드 교환과 Secret 보관은 Supabase가 담당하므로 이 구성을 사용한다.
3. 이름 예: `My Life Planner Web Production` 또는 테스트 프로젝트에서 `My Life Planner Web Test`.
4. 운영용 **Authorized JavaScript origins / 승인된 JavaScript 원본**:

   ```text
   https://son-jw.github.io
   ```

   `/my-life-planner/`, query, hash는 원본에 포함하지 않는다.

5. **Authorized redirect URIs / 승인된 리디렉션 URI**:

   ```text
   https://zcoqqnbqzafhhtqlsfiv.supabase.co/auth/v1/callback
   ```

   위 값은 운영 공개 설정과 로컬 설정에서 확인한 Project URL로 구성했다. **저장 전 Supabase의 Google Provider 화면에 표시되는 Callback URL과 반드시 대조한다.** Auth 사용자 지정 도메인이 설정되어 있다면 화면의 실제 값을 우선하고 이 문서를 갱신한다. 관리자 Callback URL 자체는 아직 미확인이다.

6. 테스트용 클라이언트의 로컬 원본은 현재 개발 서버 기본값 기준 다음과 같다.

   ```text
   http://127.0.0.1:8080
   ```

   로컬 프런트엔드가 같은 호스팅 Supabase를 사용한다면 Google 콜백은 위 Supabase HTTPS 주소 그대로다. 이는 운영 인증 환경과 분리된 테스트가 아니다. 운영 Provider의 Client ID·Secret을 테스트용 값으로 교체하면 운영 인증에도 영향을 주므로, 개발·운영 분리에는 별도 Supabase 개발 프로젝트를 우선 검토한다. 별도 개발 Supabase를 사용하면 그 프로젝트 Callback URL로 바꾼다. 현재 프로젝트에는 Supabase 로컬 스택 설정이 확인되지 않았으므로 `127.0.0.1:54321`을 입력값으로 사용하지 않는다.

7. Create를 눌러 Client ID와 Client Secret을 발급받는다. Secret은 생성 시에만 전체 확인이 가능할 수 있으므로 관리형 비밀 저장소에 안전하게 보관하고 Supabase Google Provider의 Secret 입력란에 직접 전달한다. JSON 자격 증명 파일을 프로젝트 폴더에 다운로드하지 않는다.
8. Secret을 채팅, 문서, `.env.example`, `config.js`, Actions 공개 Variables, 스크린샷 또는 Git에 남기지 않는다. Client ID는 Secret과 구분하되 이번 문서에는 실제 발급값을 기록하지 않는다.
9. 다시 Clients 상세 화면을 열어 유형·원본·콜백 URI·클라이언트 상태를 확인한다. Secret을 잃어버리면 새 Secret 발급·교체 절차를 사용한다. 설정 반영에는 지연이 있을 수 있다.

원본·콜백 구성 근거: [Supabase 프로젝트 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google#project-setup). URI 제약·Secret 관리 근거: [Google OAuth Clients 관리](https://support.google.com/cloud/answer/15549257?hl=en), [redirect URI 정확 일치 규칙](https://developers.google.com/identity/protocols/oauth2/web-server#redirect-uri-validation).

## 3. Supabase 설정 절차

**가이드 작성 완료 / 관리자 화면 저장 상태는 사용자 확인 필요.** 아래는 사용자가 직접 수행할 절차다. 이번 작업에서 관리자 화면에 접근하거나 설정을 변경하지 않았다. 공개 GET으로 확인한 항목은 3.9절에 별도 기록했다.

먼저 [대상 Supabase 프로젝트](https://supabase.com/dashboard/project/zcoqqnbqzafhhtqlsfiv)에 로그인하고 프로젝트 ref가 `zcoqqnbqzafhhtqlsfiv`인지 확인한다. 변경 전 비밀값을 제외한 활성 상태·URL·정책을 기록한다. 메뉴 이름은 언어·화면 개편에 따라 다를 수 있으므로 아래 직접 링크와 설정 이름을 함께 사용한다.

### 3.1 Google Provider 활성화

1. **Authentication → Sign In / Providers → Google**을 연다. [대상 Providers 화면](https://supabase.com/dashboard/project/zcoqqnbqzafhhtqlsfiv/auth/providers).
2. Callback URL을 복사하여 Google Cloud Client의 승인된 리디렉션 URI와 대조한다. 현재 Project URL로 구성한 기대값은 다음과 같다.

   ```text
   https://zcoqqnbqzafhhtqlsfiv.supabase.co/auth/v1/callback
   ```

3. **Enable Sign in with Google**을 켜고 3.2·3.3절의 자격 증명을 입력한 뒤 저장한다. 이번에는 사용자가 수행할 절차만 제공하며 실제 활성화는 하지 않는다.
4. 화면을 다시 열어 활성 상태를 확인한다. 공개 설정의 `external.google=true`도 보조 확인에 쓸 수 있지만 자격 증명의 유효성이나 OAuth 성공 증명은 아니다.

현재 공개 설정은 `external.google=false`다. Google이 꺼져 있다는 사실만으로 Client ID·Secret이 미등록이라고 단정하지 않는다. 근거: [Supabase Google Provider 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google#project-setup).

### 3.2 Google Client ID 등록

1. 같은 Google Provider 화면의 **Client IDs / Client ID** 입력란을 찾는다.
2. Google Auth Platform → Clients에서 만든 **Web application**의 Client ID를 입력한다. Google Project ID, Supabase project ref, publishable key와 혼동하지 않는다.
3. 여러 Client ID를 받는 입력란이어도 이번 웹 로그인에는 해당 웹 Client만 사용한다. 다른 플랫폼의 값을 임의로 추가하지 않는다.
4. 저장 후 Google Cloud에서 선택한 Client와 일치하는지 관리자가 직접 확인한다. 실제 발급값은 문서나 결과 회신에 포함하지 않는다.

### 3.3 Google Client Secret 등록

1. 같은 화면의 **Client Secret / Client Secret (for OAuth)** 입력란에 해당 웹 Client와 짝인 Secret을 직접 입력한다.
2. Secret은 Supabase 서버의 Provider 설정에만 보관한다. 앱의 `config.js`, `.env.example`, 빌드 인자, Actions Variables에 추가하지 않는다.
3. 저장 후 등록 상태만 확인한다. 마스킹된 기존 값은 오류로 간주하여 빈 값이나 다른 Client의 Secret으로 덮어쓰지 않는다.
4. 관리자 확인 결과에는 **등록 여부**만 남긴다. Secret, 토큰 또는 자격 증명 JSON을 채팅·문서로 보내지 않는다.

3.2·3.3절 근거: [Supabase Google 프로젝트 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google#project-setup). 현재 Client ID의 일치 여부와 Secret 등록·유효성은 미확인이다.

### 3.4 Site URL 확인

1. **Authentication → URL Configuration**을 연다. [대상 URL Configuration](https://supabase.com/dashboard/project/zcoqqnbqzafhhtqlsfiv/auth/url-configuration).
2. Site URL을 다음 운영 앱 루트와 대조한다. 이미 같다면 유지한다.

   ```text
   https://son-jw.github.io/my-life-planner/
   ```

3. 다른 값이면 기존 이메일 인증 복귀에 미칠 영향을 검토한 뒤 사용자가 수정·저장한다. 로컬 테스트 때문에 운영 Site URL을 `127.0.0.1`로 바꾸지 않는다.
4. 다시 열어 하위 경로 `/my-life-planner/`와 마지막 `/`까지 확인한다.

`CloudStore.signUp()`은 별도 이메일 복귀 주소를 지정하지 않는다. 따라서 기존 이메일 가입·인증 링크의 기본 복귀 설정도 유지해야 한다. Site URL은 Google의 콜백 입력란이 아니다. 근거: `site/src/store.js`의 `signUp()`, [Supabase Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

### 3.5 Redirect URLs 등록

같은 URL Configuration의 **Redirect URLs → Add URL**에서 앱이 복귀할 정확한 주소를 추가한다. 기존의 필요한 주소를 일괄 삭제하지 않는다.

운영 앱 복귀 주소:

```text
https://son-jw.github.io/my-life-planner/
```

현재 로컬 기본 주소를 사용할 때만 추가할 개발 복귀 주소:

```text
http://127.0.0.1:8080/
```

저장 후 두 주소를 재확인한다. 로컬은 별도 Supabase 개발 환경에 등록하는 방식을 우선한다. 운영과 같은 프로젝트에 등록하면 공유되는 인증 설정이라는 점을 기록한다. `localhost`, 다른 포트, `/auth/callback` 또는 와일드카드를 임의로 추가하지 않는다.

향후 구현의 `redirectTo`도 등록한 앱 루트와 일치시켜야 한다. 현재는 OAuth 시작·복귀 코드가 없으므로 주소 등록만으로 성공 테스트를 할 수 없다. Google Cloud에는 이 앱 루트 대신 **Supabase `/auth/v1/callback`**을 등록한다. 근거: [Supabase Redirect URLs와 정확한 운영 경로 권고](https://supabase.com/docs/guides/auth/redirect-urls).

### 3.6 Allow Manual Linking 활성화

1. **Authentication → Sign In / Providers**로 돌아가 **Allow manual linking**을 찾는다. [대상 설정 화면](https://supabase.com/dashboard/project/zcoqqnbqzafhhtqlsfiv/auth/providers).
2. 기존 로그인 계정에 다른 이메일의 Google identity를 연결하려면 **ON**으로 설정·저장한다.
3. 다시 열어 저장 상태를 확인한다. 이 값은 이번 공개 `/auth/v1/settings` 응답에 없으므로 응답에 없다는 이유로 OFF 또는 ON으로 추정하지 않는다.
4. 이 설정만으로 사용자 계정이 연결되거나 합쳐지지 않는다. 로그인한 사용자의 명시적 연결 요청과 사용자 ID 대조는 다음 개발 단계에서 구현한다. 같은 이메일 자동 연결과도 구분한다.

수동 연결은 공식 문서상 beta다. 현재 관리자 활성 상태는 미확인이다. 근거: [Supabase 수동 연결](https://supabase.com/docs/guides/auth/auth-identity-linking#manual-linking-beta), [일반 인증 설정](https://supabase.com/docs/guides/auth/general-configuration).

### 3.7 기존 이메일 인증 정책 확인

1. **Authentication → Sign In / Providers → Email**에서 이메일 로그인 활성 상태를 **ON**으로 유지한다.
2. Email Provider의 **Confirm Email**을 **ON**으로 유지한다. 메일 도착 문제를 해결하려고 끄지 않는다. 이 옵션을 끄면 Auth가 DB에서 이메일을 암묵적으로 확인 처리하여 SQL의 인증 게이트 의미가 달라진다.
3. 기존 비밀번호 정책, 인증 메일 템플릿, Site URL을 함께 확인한다. 이번 Google 준비를 이유로 비밀번호 정책·메일 템플릿을 임의 변경하지 않는다.
4. **Authentication → Custom SMTP**에서 실제 서비스 발송 준비 여부를 확인한다. [대상 SMTP 설정](https://supabase.com/dashboard/project/zcoqqnbqzafhhtqlsfiv/auth/smtp). SMTP 비밀번호는 조회·출력·문서화하지 않는다.
5. 현재 공개 GET에서는 `external.email=true`, `mailer_autoconfirm=false`를 확인했다. 관리자 저장 상태·메일 전달 성공·기존 비밀번호 로그인 성공은 별도 확인 사항이다. 이번에는 인증 메일 발송이나 실제 로그인을 수행하지 않았다.

근거: [Supabase Confirm Email 의미 및 위치](https://supabase.com/docs/guides/auth/general-configuration), [SMTP 제약과 설정](https://supabase.com/docs/guides/auth/auth-smtp). `CloudStore.confirmEmail()`과 마이그레이션은 Auth의 `email_confirmed_at`에 의존한다.

### 3.8 신규 사용자 가입 허용 정책 확인

1. **Authentication → Sign In / Providers**에서 **Allow new users to sign up**을 **ON**으로 유지한다. 기존 이메일 신규 가입 및 Google 신규 사용자 지원에 필요하다.
2. **Allow anonymous sign-ins**는 현재 프로젝트 방침대로 **OFF**를 유지한다. 체험 모드는 Supabase 익명 로그인이 아니라 `DemoStore`의 로컬 저장이므로 영향을 받지 않는다.
3. **Authentication → Auth Hooks** 및 **Attack Protection**에 별도 가입 제한·CAPTCHA가 있는지 확인한다. [Auth Hooks](https://supabase.com/dashboard/project/zcoqqnbqzafhhtqlsfiv/auth/auth-hooks), [Attack Protection](https://supabase.com/dashboard/project/zcoqqnbqzafhhtqlsfiv/auth/protection). 기존 제한을 끄거나 새 CAPTCHA를 켜는 작업은 이번 가이드 범위에 포함하지 않는다.
4. 가입 허용과 이메일 인증 완료 계정의 앱 접근 허용을 구분한다. Auth 사용자 생성 후에도 `is_allowed()`·RLS가 만족되어야 앱 데이터를 사용할 수 있다.
5. 현재 `disable_signup=false`, `external.anonymous_users=false`는 공개 응답으로 확인했지만, hooks·발송 제한 등까지 통과하여 실제 가입된다는 뜻은 아니다.

근거: [Supabase 신규 가입·익명 로그인 설정](https://supabase.com/docs/guides/auth/general-configuration), `DemoStore`, `CloudStore.load()`, 지정 마이그레이션의 `mlp_private.is_allowed()`.

### 3.9 읽기 전용으로 확인한 공개 설정과 남은 확인

확인일: 2026-12-10 (Asia/Seoul). 프로젝트 URL의 **GET `/auth/v1/settings`**, HTTP 200. 기존 로컬 공개 설정의 publishable key를 요청 헤더에만 사용했고, 응답에서 아래 boolean만 추려 기록했다. 로그인·가입·설정 저장·DB SQL은 실행하지 않았다.

| 공개 응답 필드 | 실제 값 | 해석 |
|---|---|---|
| `external.google` | `false` | Google Provider 비활성화 확인 |
| `external.email` | `true` | 이메일 Provider 활성화 확인 |
| `disable_signup` | `false` | 전역 신규 가입 비활성화 옵션이 꺼짐 |
| `mailer_autoconfirm` | `false` | 이메일 자동 확인이 꺼져 확인 절차를 요구하는 설정 |
| `external.anonymous_users` | `false` | Supabase 익명 로그인 비활성화 확인 |

필드 의미는 [Supabase Auth의 공식 `Settings` 구현](https://github.com/supabase/auth/blob/master/internal/api/settings.go) 및 [인증 설정 설명](https://supabase.com/docs/guides/auth/general-configuration)을 대조했다. 이 조회는 설정 스냅샷으로, 관리자가 이후 바꾸면 결과도 바뀐다.

**여전히 사용자 확인 필요:** 실제 Callback URL, Client ID 일치, Secret 등록·유효성, Site URL, Redirect URLs, Manual Linking, SMTP·Auth hooks·추가 가입 제한, 운영 마이그레이션 적용 상태. 공개 설정 API로 이 항목들을 확인했다고 보고하지 않는다.

## 4. 운영 및 로컬 환경별 입력값

| 입력 위치·용도 | 운영 | 로컬 프런트엔드 + 동일 호스팅 Supabase |
|---|---|---|
| 앱 접속·앱 복귀 주소 | `https://son-jw.github.io/my-life-planner/` | `http://127.0.0.1:8080/` |
| Google JavaScript 원본 | `https://son-jw.github.io` | 테스트용 클라이언트에 `http://127.0.0.1:8080` |
| Supabase Project URL | `https://zcoqqnbqzafhhtqlsfiv.supabase.co` | 운영과 동일. 현재 로컬 설정 기준 |
| Google redirect URI | `https://zcoqqnbqzafhhtqlsfiv.supabase.co/auth/v1/callback` | 동일. 로컬 웹 서버 주소로 바꾸지 않음 |
| Supabase Site URL | 운영 앱 주소를 유지하는 것이 기존 이메일 인증 링크와 일치 | 로컬 테스트만을 위해 운영 Site URL을 바꾸지 않음 |
| Supabase Redirect URLs 후보 | 운영 앱 복귀 주소 | 로컬 앱 복귀 주소 추가 여부를 관리자 확인 |

근거: `site/src/config.js`, 운영 공개 `src/config.js`, `scripts/serve.js`, `docs/DEPLOY_GUIDE.md`. Supabase URL Configuration 및 Google Callback URL의 실제 저장값은 사용자 확인 필요다. 임의 와일드카드나 구현되지 않은 `/auth/callback` 경로는 등록하지 않는다.

두 리디렉션의 방향:

```text
Google 인증 완료
  → Supabase /auth/v1/callback  [Google Cloud에 등록]
  → 앱 루트 복귀 주소           [Supabase에서 허용, 후속 앱 코드가 처리]
```

현재 앱의 hash 라우팅은 OAuth 콜백 처리와 다르다. 로컬 `PORT`를 바꾸거나 다른 Supabase 개발 프로젝트를 쓰면 해당 입력값을 다시 계산해야 한다.

## 5. 인증 계정 자동 등록 SQL 분석

검토 대상: `supabase/migrations/202612100001_verified_signup.sql`. 전제 스키마: `supabase/schema.sql`. **이 절의 판단은 정적 분석이며 운영 적용 확인이 아니다.**

### 5.1 목적과 실제 변경

하나의 `BEGIN`/`COMMIT` 안에서 다음을 수행한다.

1. `mlp_private.sync_verified_signup()` 트리거 함수를 생성·교체한다.
2. `auth.users`의 `mlp_sync_verified_signup` 트리거를 생성·교체한다.
3. 기존 인증 계정의 `id`를 `mlp_private.allowed_users`에 일괄 등록한다.
4. 기존 `mlp_private.is_allowed()`를 이메일 인증 상태까지 검사하도록 교체한다.
5. 두 함수의 일반 사용자 실행 권한을 제한한다.

**등록 조건 세 가지**는 `email IS NOT NULL`, `email_confirmed_at IS NOT NULL`, `NOT COALESCE(is_anonymous, false)`다. `raw_user_meta_data.email_verified`, 표시 이름, 클라이언트가 제출한 관리자 표시 등은 읽지 않는다. OAuth identity를 연결하거나 `auth.users`에 계정을 생성하는 SQL은 아니다.

### 5.2 계정별 호환성

| 계정 상황 | SQL상 결과 | 제한·확인 필요 |
|---|---|---|
| 새 이메일 가입, 인증 전 | 자동 등록하지 않고 `is_allowed()`도 거부 | Auth의 Confirm Email 실제 활성화 확인 필요 |
| 가입 후 이메일 인증 완료 | 대상 컬럼 UPDATE 트리거가 등록 | 트리거 활성화·실제 권한 확인 필요 |
| 기존 인증된 비익명 이메일 계정 | backfill로 등록 | 기존 수동 허용 명단 밖 계정도 포함 |
| 기존 허용 계정이나 미인증·이메일 없음·익명 | 명단에 남아 있어도 접근 거부 | 기존 수동 등록만으로 이용하던 계정은 차단될 수 있음 |
| 신규 Google 계정 | Auth가 위 세 조건을 충족하여 INSERT하거나 이후 대상 컬럼 UPDATE하면 등록 | Google 이메일이 있다는 사실만으로 성공 확정 불가. 실제 Auth 필드 확인 필요 |
| 같은 이메일의 Google identity 자동 연결 | 기존 사용자에 identity만 추가하면 소유자 UUID 변경 불필요 | 자동 연결은 Supabase Auth 책임. SQL이 연결을 보장하지 않음 |
| 다른 이메일의 Google identity 수동 연결 | 기존 사용자에 올바르게 연결되면 기존 UUID 기준 계속 접근 | 기존 로그인·연결 기능과 사용자 ID 대조는 후속 개발 |
| Google identity가 다른 사용자에 이미 연결됨 | 이 SQL은 충돌 해결·병합을 하지 않음 | 별도 계정을 만들어 우회하거나 데이터 소유자를 바꾸면 안 됨 |

같은 이메일 자동 연결은 Supabase의 공식 동작이지만 미인증 identity 제거 규칙이 있다. 기존 **인증 완료 이메일 계정**에서 기존 비밀번호 로그인과 UUID 보존을 실제로 확인해야 한다. 미인증 기존 계정의 로그인 수단까지 무조건 보존된다고 약속할 수 없다. 근거: [Auth identities 연결 규칙](https://supabase.com/docs/guides/auth/identities#how-auth-links-identities).

### 5.3 트리거와 누락 가능성

- `AFTER INSERT OR UPDATE OF email, email_confirmed_at, is_anonymous ON auth.users FOR EACH ROW`다. INSERT 및 UPDATE의 대상 컬럼 목록에 해당 컬럼이 포함될 때 동작한다. 같은 값을 다시 설정해도 UPDATE 대상으로 지정하면 트리거가 실행된다.
- 조건을 충족하면 명단에 추가한다. 조건이 해제되어도 명단에서 삭제하지 않는다. 대신 `is_allowed()`가 현재 Auth 행을 JOIN하므로 인증 해제·익명 상태에서는 접근을 거부한다.
- `auth.identities` 자체에는 트리거가 없다. identity 추가만 발생하고 `auth.users` 대상 컬럼 UPDATE가 없으면 재등록하지 않는다. 정상적으로 backfill된 기존 사용자에게는 문제가 없지만, 명단 누락을 일반 로그인이나 identity 연결이 항상 복구한다고 볼 수 없다.
- 이미 존재하는 사용자도 적용 시점에 인증 조건을 충족해야 backfill된다. 이후 인증되는 계정은 활성화된 트리거가 담당한다.
- 운영 트리거 비활성화, 다른 함수 정의, 과거 수동 명단 삭제 또는 잘못된 프로젝트 적용 시 등록 누락이 가능하다. 6절의 실제 객체·누락 건수 확인이 필요하다.
- 트리거 INSERT가 권한·스키마 오류로 실패하면 해당 Auth 쓰기 트랜잭션도 실패할 수 있다. 함수 실패를 무시하고 가입 성공으로 처리하는 구조가 아니다.

트리거 의미 근거: [PostgreSQL CREATE TRIGGER](https://www.postgresql.org/docs/15/sql-createtrigger.html).

### 5.4 중복 방지와 재실행 안전성

- `allowed_users.user_id`는 PK이며 `auth.users(id)` FK를 갖는다. 트리거·backfill 모두 `ON CONFLICT (user_id) DO NOTHING`이므로 같은 UUID를 중복 등록하지 않는다. 동일 이메일 계정 중복·identity 충돌 해결과는 별개다.
- 함수와 트리거는 `CREATE OR REPLACE`, 데이터 추가는 충돌 무시이므로 **정상 선행 스키마·호환 PostgreSQL·권한을 전제로 구조적 재실행이 가능**하다. 업무 테이블이나 기존 UUID를 삭제·변경하지 않는다.
- **권한 정책상 재실행이 무해하다는 뜻은 아니다.** 관리자가 명단에서 제외한 인증 계정도 backfill 때 재등록된다. 재실행 사이 새로 인증된 계정도 등록된다.
- `schema.sql`을 먼저 한 번 적용한 DB가 전제다. private schema, 허용 테이블 또는 Auth 컬럼이 없으면 실패한다. `schema.sql`은 신규 프로젝트용이며 기존 운영 DB에 전체 재적용하면 안 된다.
- `CREATE OR REPLACE FUNCTION`은 기존 함수 소유자·기존 권한을 자동 초기화하지 않는다. SQL이 취소하지 않은 다른 역할의 과거 EXECUTE 권한은 남을 수 있다. 운영 객체 ACL을 별도로 확인한다.

근거: 마이그레이션의 충돌 처리·트랜잭션, `schema.sql:6`, [PostgreSQL 함수 교체와 권한](https://www.postgresql.org/docs/15/sql-createfunction.html).

### 5.5 RLS와 복합 FK

대상 테이블: `goals`, `tasks`, `events`, `diary_entries`, `habits`, `habit_logs`.

- 각 테이블의 `owner_only`는 authenticated에 대해 `USING`과 `WITH CHECK` 양쪽에 `user_id = auth.uid()` 및 `mlp_private.is_allowed()`를 요구한다. 미인증 사용자는 테이블 권한과 RPC EXECUTE도 부여받지 않는다.
- SQL은 이 정책·테이블·FK를 교체하지 않는다. 하지만 정책이 호출하는 **`is_allowed()`의 의미가 바뀌므로 접근 권한에는 실질적 영향이 있다.**
- `tasks(user_id, goal_id) → goals(user_id, id)`는 다른 사용자 목표 참조를 차단한다. `ON DELETE SET NULL (goal_id)`는 `user_id`를 유지한다.
- `habit_logs(user_id, habit_id) → habits(user_id, id)`도 소유자 일치를 강제한다.
- 원본 schema는 `id`, `user_id`, `created_at`, `updated_at`의 클라이언트 UPDATE 권한을 제외한다. `CloudStore.save()`도 소유자·생성/수정 시각을 전송 대상에서 제거한다. 보안 경계는 서버의 권한·RLS·FK다.
- 운영에서 추가된 permissive 정책은 기존 정책과 OR 결합되어 차단 조건을 약화시킬 수 있다. `owner_only` 하나의 존재만 보고 안전 판정하지 않는다. 테이블 소유자·BYPASSRLS 역할·service role 접근은 일반 사용자 RLS 검증과 구분한다.

### 5.6 허용 목록과 SECURITY DEFINER

| 점검 | 분석 결과 |
|---|---|
| 등록 대상 범위 | 모든 인증된 비익명 이메일 계정. 특정 이메일·도메인·초대 명단·Google Provider 조건 없음 |
| 정책 영향 | 개인 승인형 명단이 아니라 인증 완료 기반 자동 접근 게이트로 동작. 일반 가입 허용 목표와 일치하지만 수동 승인 정책이었다면 의도 확인 필요 |
| 클라이언트 위조 | 사용자 수정 가능 metadata를 신뢰하지 않음. 원본 schema는 명단 직접 접근을 차단. `auth.users` 인증 필드 보호는 Supabase Auth 권한 경계에 의존하므로 실제 ACL을 별도 확인해야 함 |
| 함수 권한 | 동기화 함수는 PUBLIC·anon·authenticated EXECUTE 취소. `is_allowed()`는 authenticated만 명시적 허용. private schema의 CREATE 권한이 클라이언트에 없어야 함 |
| DEFINER 목적 | 일반 인증 역할에 비공개 명단과 Auth 테이블 직접 권한을 열지 않고 등록·접근 판정을 수행 |
| search_path | 두 함수 모두 `SET search_path = ''`. 테이블·사용자 함수는 `mlp_private.*`, `auth.*`로 한정. 사용자 입력으로 객체명을 조합하는 동적 SQL 없음 |
| 남은 확인 | 함수 소유자가 신뢰된 관리 역할인지, 필요한 INSERT·SELECT 권한이 있는지, 예상 외 역할·PUBLIC의 권한이 없는지는 운영에서 확인 필요 |

정적 분석 범위에서는 metadata 위조나 이 두 함수의 문자열 SQL 주입으로 게이트를 우회하는 경로를 확인하지 못했다. 운영 전체 권한 안전성은 확정하지 않는다. Auth에서 Confirm Email을 끄거나 관리 API가 인증 시각을 채우면 이 SQL은 그 상태를 신뢰한다. 이 함수가 별도로 메일 소유권을 검증하는 것은 아니다.

### 5.7 발견한 정책상 주의점과 수정 방향

1. **허용 목록 삭제가 지속적 이용 차단이 아님.** 다음 대상 컬럼 UPDATE 또는 마이그레이션 재실행 시 다시 등록될 수 있다. 이용 정지가 필요하다면 기존 명단 삭제만 사용하는 운영 절차를 중단하고, 별도 승인 단계에서 차단 정책·Auth 세션 폐기 및 회귀 테스트를 설계한다.
2. **기존 미인증 허용 계정 접근 차단 가능.** 적용 전에 누락·미인증 계정 집계를 확인하고, 필요한 사용자는 정상 이메일 인증을 완료하게 한다. 인증 조건을 완화하거나 RLS를 제거하는 수정은 제안하지 않는다.
3. **명단 누락의 자동 복구 보장 없음.** 운영에서 누락이 나오면 실제 트리거·함수·ACL·이력을 먼저 확인한다. backfill이 필요하더라도 모든 인증 계정을 다시 허용하는 영향을 검토하고 별도 승인된 마이그레이션으로 처리한다.
4. **과거 ACL·소유자 차이 잔존 가능.** 운영 조회에서 예상 밖 권한이 발견되면, 필요한 관리 역할을 확인한 후 역할을 명시하여 제한하는 별도 최소 변경 마이그레이션을 검토한다.

이번 단계에서 위 수정이나 backfill을 실행하지 않는다. 즉시 코드 수정을 요구하는 확정된 SQL 결함과 운영 정책 확인 사항을 혼동하지 않는다.

### 5.8 TASK 04 검증 요약과 증거 수준

| 요구 항목 | 확인 근거·판단 | 운영 확인 |
|---|---|---|
| 목적·실제 동작 | 동기화 함수·트리거·backfill·게이트 교체를 5.1절에서 구분 | 실제 객체 정의는 6.3절 |
| 이메일 가입 호환성 | 인증 시 대상 컬럼 UPDATE로 등록하는 설계. 공개 설정에서 이메일 활성·자동 확인 비활성 확인 | 가입·메일 확인·로그인 실검증 필요 |
| Google 신규 등록 | Provider와 무관한 Auth 필드 3조건이 충족되면 등록 가능 | 현재 Google 비활성. 실제 Google 계정 등록은 미검증 |
| 인증 상태 변경 | 대상 컬럼 UPDATE 시 등록, 인증 해제·익명 전환 시 게이트 거부 | 실제 트리거 활성·호출 권한 확인 필요 |
| 기존 계정 누락 | 적용 시 backfill. 미인증·익명·이메일 없는 계정은 제외 | 6.5절 누락·접근 불가 집계 필요 |
| 중복·재실행 | PK와 충돌 무시. 제외 계정 재등록이라는 정책 영향 존재 | PK/FK와 실제 정의를 확인한 뒤 재실행 여부 별도 판단 |
| RLS·복합 FK | 원본 정책·FK를 바꾸지 않으며 게이트 함수의 판단만 강화 | 6.4절의 전체 정책·권한·제약 확인 필요 |
| 허용 목록·권한 우회 | metadata 미신뢰, 명단 직접 접근 차단. 관리자 승인 명단으로는 동작하지 않음 | 운영의 추가 정책·권한·Auth 필드 ACL 확인 필요 |
| SECURITY DEFINER | 빈 search_path·스키마 한정 참조·명시적 EXECUTE 제한 | 실제 소유자·잔존 ACL·필요 권한 확인 필요 |
| 적용 증빙 | SQL Editor 수동 실행과 CLI 이력은 별개. 파일 존재·Pages 배포로 적용 확정 불가 | 6.1~6.6절 결과와 관리자 기록 필요 |

이 표는 정적 분석 및 공개 설정 확인의 요약이다. 로컬 또는 운영에서 SQL을 실행하여 통과했다고 보고하는 결과가 아니다.

## 6. 운영 DB 확인용 읽기 전용 SQL

**운영 DB 미접속·미실행.** 연결된 도구에는 Supabase 관리자·DB 연결 기능이 없으며, 공개 publishable key로 private 객체 정의나 마이그레이션 이력을 읽었다고 가정하지 않는다. 사용자는 Supabase Dashboard에서 프로젝트 ref `zcoqqnbqzafhhtqlsfiv`를 확인한 후 **SQL Editor → New query**에서 아래 조회를 실행한다. 관리 권한이 필요하며, 권한 오류를 객체 없음이나 검사 통과로 해석하지 않는다. 사용자 UUID, 이메일, 비밀번호 해시, 토큰, 일기 본문을 조회하지 않는다.

각 블록은 독립적으로 전체 선택하여 실행한다. 의도치 않은 쓰기를 막기 위해 읽기 전용 트랜잭션을 사용한다. 실패하면 SQL Editor에서 해당 트랜잭션을 ROLLBACK하고 원인을 확인한다. 다음 코드는 객체 정의·권한의 조회이며 실제 사용자 역할의 읽기/쓰기 격리 테스트를 대신하지 않는다.

화면에서 여러 SELECT 중 마지막 결과만 보인다면 확인할 SELECT 하나를 `BEGIN READ ONLY;`와 `ROLLBACK;`으로 감싸 개별 실행한다. 일부 결과만 본 상태에서 블록 전체 검증 완료로 표시하지 않는다.

### 6.1 선행 객체와 마이그레이션 이력 테이블 존재

```sql
begin read only;
select current_setting('server_version') as postgres_version,
       current_user as inspection_role;
select to_regclass('auth.users') as auth_users,
       to_regclass('mlp_private.allowed_users') as allowed_users,
       to_regprocedure('mlp_private.sync_verified_signup()') as signup_function,
       to_regprocedure('mlp_private.is_allowed()') as access_function,
       to_regprocedure('public.mlp_check_access()') as access_rpc,
       to_regclass('supabase_migrations.schema_migrations') as history_table;
select column_name, data_type
from information_schema.columns
where table_schema = 'auth' and table_name = 'users'
  and column_name in ('id', 'email', 'email_confirmed_at', 'is_anonymous')
order by column_name;
select column_name, data_type
from information_schema.columns
where table_schema = 'supabase_migrations' and table_name = 'schema_migrations'
  and column_name = 'version';
rollback;
```

판정: Auth 필드 4개와 함수·허용 테이블·RPC가 예상대로 있어야 한다. `history_table`이 NULL이면 다음 이력 조회는 실행하지 않는다. 이력 테이블이 없다는 사실만으로 SQL 미적용을 확정하지 않는다.

### 6.2 실행 이력만 별도로 확인

6.1에서 이력 테이블이 있을 때만 실행한다. `version` 컬럼이 존재하지 않는다면 해당 도구의 실제 이력 구조를 확인하고 중단한다.

```sql
begin read only;
select version
from supabase_migrations.schema_migrations
where version::text = '202612100001';
rollback;
```

판정: 1행이면 해당 버전의 이력 등록이 있다는 뜻이다. 0행이면 이력으로 적용을 입증할 수 없다. 이 SQL 파일은 자체적으로 이력 테이블을 기록하지 않으며 SQL Editor 수동 실행은 CLI 이력에 자동 등록되었다고 가정할 수 없다. **이력 있음도 현재 객체 정의의 일치를 보장하지 않는다.** 수동 적용은 6.3~6.6 결과 및 관리자의 실행 기록으로 별도 확인한다.

### 6.3 실제 함수·트리거 정의와 함수 실행 권한

```sql
begin read only;
select n.nspname as schema_name, p.proname,
       pg_get_userbyid(p.proowner) as owner,
       p.prosecdef as security_definer, p.proconfig,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where p.pronargs = 0 and
  ((n.nspname = 'mlp_private' and p.proname in
    ('sync_verified_signup', 'is_allowed')) or
   (n.nspname = 'public' and p.proname = 'mlp_check_access'))
order by n.nspname, p.proname;

select t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
where t.tgrelid = to_regclass('auth.users') and not t.tgisinternal
  and (t.tgname = 'mlp_sync_verified_signup' or
       t.tgfoid = to_regprocedure('mlp_private.sync_verified_signup()'));

-- ACL defaults are expanded too, so an implicit PUBLIC grant is visible.
select n.nspname, p.proname,
       case when a.grantee = 0 then 'PUBLIC'
            else pg_get_userbyid(a.grantee) end as grantee,
       a.privilege_type, a.is_grantable
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl,
  acldefault('f', p.proowner))) a
where p.pronargs = 0 and
  ((n.nspname = 'mlp_private' and p.proname in
    ('sync_verified_signup', 'is_allowed')) or
   (n.nspname = 'public' and p.proname = 'mlp_check_access'))
order by n.nspname, p.proname, grantee;

select r.rolname, n.nspname, p.proname,
       has_function_privilege(r.oid, p.oid, 'EXECUTE') as can_execute,
       r.rolsuper, r.rolbypassrls
from pg_roles r cross join pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where r.rolname in ('anon', 'authenticated') and p.pronargs = 0
  and ((n.nspname = 'mlp_private' and p.proname in
       ('sync_verified_signup', 'is_allowed')) or
       (n.nspname = 'public' and p.proname = 'mlp_check_access'))
order by r.rolname, n.nspname, p.proname;
rollback;
```

판정:

- 함수 3개의 정의를 원본과 비교한다. `sync_verified_signup`과 `is_allowed`는 DEFINER, `mlp_check_access`는 INVOKER다. `proconfig`에 빈 search_path 설정이 있어야 한다.
- 트리거는 일반 쓰기에서 실행되는 상태여야 한다(`O`, 또는 의도를 확인한 `A`). `D`는 비활성, `R`만 설정된 상태는 일반 Auth 쓰기에서 실행되지 않는다. 이름·대상 컬럼·AFTER·FOR EACH ROW·호출 함수가 원본과 일치해야 한다. 중복 트리거도 확인한다.
- PUBLIC·anon에는 세 함수의 EXECUTE가 없어야 한다. authenticated에는 `is_allowed`와 RPC만 허용하고 동기화 함수는 거부해야 한다. 예상 밖 역할의 권한과 함수 소유자도 확인한다.
- `anon`, `authenticated`의 superuser·BYPASSRLS는 false여야 한다. 함수 존재와 권한만으로 실제 가입 성공을 확정하지 않는다.

### 6.4 RLS·복합 FK·private 권한

```sql
begin read only;
select c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) as owner
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and c.relname in ('goals','tasks','events','diary_entries','habits','habit_logs')
order by c.relname;

select r.rolname, c.relname,
       has_table_privilege(r.oid, c.oid, 'SELECT') as can_select,
       has_table_privilege(r.oid, c.oid, 'INSERT') as can_insert,
       has_table_privilege(r.oid, c.oid, 'DELETE') as can_delete,
       has_table_privilege(r.oid, c.oid, 'UPDATE') as table_update,
       has_any_column_privilege(r.oid, c.oid, 'UPDATE') as any_column_update,
       has_table_privilege(r.oid, c.oid, 'TRUNCATE') as can_truncate
from pg_roles r cross join pg_class c
join pg_namespace n on n.oid = c.relnamespace
where r.rolname in ('anon','authenticated') and n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in ('goals','tasks','events','diary_entries','habits','habit_logs')
order by r.rolname, c.relname;

select tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname = 'public'
  and tablename in ('goals','tasks','events','diary_entries','habits','habit_logs')
order by tablename, policyname;

select n.nspname, c.relname, k.conname, k.contype, k.convalidated,
       pg_get_constraintdef(k.oid) as definition
from pg_constraint k join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
where (n.nspname = 'mlp_private' and c.relname = 'allowed_users')
   or (n.nspname = 'public' and c.relname in
       ('goals','tasks','events','diary_entries','habits','habit_logs')
       and k.contype in ('f','p','u'))
order by n.nspname, c.relname, k.conname;

select r.rolname,
       has_schema_privilege(r.oid, n.oid, 'USAGE') as private_usage,
       has_schema_privilege(r.oid, n.oid, 'CREATE') as private_create
from pg_roles r cross join pg_namespace n
where r.rolname in ('anon','authenticated') and n.nspname = 'mlp_private';

select r.rolname,
       has_table_privilege(r.oid, c.oid, 'SELECT') as can_select,
       has_table_privilege(r.oid, c.oid, 'INSERT') as can_insert,
       has_table_privilege(r.oid, c.oid, 'UPDATE') as can_update,
       has_table_privilege(r.oid, c.oid, 'DELETE') as can_delete,
       has_table_privilege(r.oid, c.oid, 'TRUNCATE') as can_truncate,
       has_any_column_privilege(r.oid, c.oid, 'SELECT') as any_column_select,
       has_any_column_privilege(r.oid, c.oid, 'INSERT') as any_column_insert,
       has_any_column_privilege(r.oid, c.oid, 'UPDATE') as any_column_update
from pg_roles r cross join pg_class c
join pg_namespace n on n.oid = c.relnamespace
where r.rolname in ('anon','authenticated')
  and n.nspname = 'mlp_private' and c.relname = 'allowed_users';

select r.rolname, c.relname, a.attname,
       has_column_privilege(r.oid, c.oid, a.attnum, 'UPDATE') as can_update
from pg_roles r cross join pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid
where r.rolname in ('anon','authenticated') and n.nspname = 'public'
  and c.relname in ('goals','tasks','events','diary_entries','habits','habit_logs')
  and a.attname in ('id','user_id','created_at','updated_at')
  and a.attnum > 0 and not a.attisdropped
order by r.rolname, c.relname, a.attname;

-- Auth verification fields must not be directly writable by API client roles.
select r.rolname, a.attname,
       has_column_privilege(r.oid, c.oid, a.attnum, 'UPDATE') as can_update
from pg_roles r cross join pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid
where r.rolname in ('anon','authenticated') and n.nspname = 'auth'
  and c.relname = 'users' and a.attnum > 0 and not a.attisdropped
  and a.attname in ('id','email','email_confirmed_at','is_anonymous')
order by r.rolname, a.attname;
rollback;
```

판정: RLS 테이블 조회는 6행, 두 클라이언트 역할의 업무 테이블 권한 조회는 12행이 기대값이다. 여섯 테이블에 RLS가 활성화되고 예상 정책의 두 조건이 있어야 한다. 원본 기준 authenticated는 SELECT·INSERT·DELETE와 수정 가능한 컬럼 UPDATE만 허용하고, 테이블 전체 UPDATE·TRUNCATE는 거부한다. anon의 표시된 권한은 모두 false여야 한다. 추가 정책의 결합 결과도 검토한다. 원본 schema는 FORCE RLS를 설정하지 않으므로 그 값이 false인 것만으로 결함은 아니다. 복합 FK의 소유자 컬럼 포함·참조 대상·삭제 동작·검증 상태 및 명단의 PK/FK를 비교한다. private CREATE는 두 클라이언트 역할 모두 false, authenticated USAGE만 true가 원본 기준이다. 명단의 데이터 읽기·쓰기 권한, 업무 테이블 보호 컬럼 및 Auth 인증 필드의 직접 UPDATE는 false여야 한다. 실제 운영 RLS 격리 테스트는 후속 검증 범위로 남긴다.

### 6.5 등록 누락·현재 접근 불가 계정 집계

6.1의 Auth 컬럼과 허용 테이블이 확인된 뒤 실행한다. 계정 식별자 없이 건수만 반환한다.

```sql
begin read only;
select
  count(*) filter (where u.email is not null
    and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous, false)) as eligible_accounts,
  count(*) filter (where u.email is not null
    and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous, false)
    and a.user_id is null) as eligible_but_missing,
  count(*) filter (where a.user_id is not null
    and (u.email is null or u.email_confirmed_at is null
         or coalesce(u.is_anonymous, false))) as listed_but_ineligible
from auth.users u
left join mlp_private.allowed_users a on a.user_id = u.id;

select count(*) as orphaned_allowlist_rows
from mlp_private.allowed_users a
left join auth.users u on u.id = a.user_id
where u.id is null;
rollback;
```

판정: `eligible_but_missing = 0`이 기대값이다. 0이어도 트리거 정상 동작이나 Google 신규 가입의 증명은 아니다. `listed_but_ineligible > 0`은 트리거가 삭제하지 않는 설계상 가능하지만, 해당 사용자는 새 게이트에서 거부되므로 영향 확인이 필요하다. `orphaned_allowlist_rows`는 0이어야 한다.

### 6.6 적용 상태 판정표

| 실행 이력 | 실제 함수·트리거·권한·집계 | 판정 |
|---|---|---|
| 있음 | 원본과 일치 | 등록 이력과 현재 정의 확인. 실계정 동작은 별도 검증 |
| 있음 | 불일치·비활성 | 적용 후 변경 등을 조사. 정상 적용 완료로 판정하지 않음 |
| 없음·이력 테이블 없음 | 원본과 일치 | 수동 적용 가능성. 실체 확인·이력 미확인으로 구분하고 관리자 실행 기록 대조 |
| 없음 | 객체 없음 | 미적용 또는 불완전 의심. 자동 적용하지 않음 |
| 미실행·권한 부족 | 미확인 | 현재 상태. 적용 완료로 보고할 수 없음 |

### 6.7 사용자가 전달할 결과 요약

다음 항목의 상태·건수와 예상 정의와의 차이만 알려주면 후속 판정에 사용할 수 있다. 관리자 키·Secret·토큰·실사용자 식별자·개인 데이터는 필요하지 않다.

```text
관리자 확인일:
대상 project ref 일치 여부:
6.1 Auth 필드·함수·허용 테이블·RPC 존재 여부 / PostgreSQL 버전:
6.2 이력 테이블·version 컬럼 존재 여부 / 해당 버전 조회 행 수:
6.3 함수 정의·소유자·search_path·EXECUTE / 트리거 정의·활성 상태의 차이:
6.4 RLS 테이블 수 / 정책·역할 권한·보호 컬럼·복합 FK의 차이:
6.5 eligible_accounts / eligible_but_missing / listed_but_ineligible:
6.5 orphaned_allowlist_rows:
관리자 설정 8개 항목의 확인·미확인 상태(Secret은 등록 여부만):
```

조회 오류가 있다면 비밀값을 제외한 오류 코드와 해당 절 번호를 기록한다. 이력·정의·집계 중 하나라도 확인하지 못하면 해당 항목을 미확인으로 유지한다.

## 7. 보안 및 기존 기능 영향

| 대상 | 판단과 근거 |
|---|---|
| 기존 Auth UUID | 마이그레이션은 `auth.users.id`를 변경하지 않음. 올바른 identity 연결은 기존 사용자를 유지하지만 실Google 계정의 연결 전후 비교는 미실시 |
| 기존 데이터 소유권 | 업무 데이터 변경 SQL 없음. 여섯 테이블의 `user_id`와 복합 FK 유지. 소유자를 Google 이메일로 대체하지 않음 |
| 미인증 접근 | 원본 schema에서 anon의 테이블 접근과 접근 RPC 거부. 운영 권한은 미확인 |
| 다른 사용자 접근 | 원본 schema에서 RLS의 두 조건과 복합 FK로 제한. 실DB에서 전체 작업 검증은 미실시 |
| 이메일 로그인 | 이번 코드 변경 없음. 인증 완료 계정의 비밀번호 흐름은 유지하는 설계. 미인증 기존 계정·identity 정리의 예외는 5절 참조 |
| 체험 모드 | 로컬 저장만 사용하므로 마이그레이션 대상 아님. Google 신규 사용자에게 체험 데이터를 자동 이전하는 처리 없음 |
| Secret·관리 키 | 로컬 설정은 기존 `validateConfig()`로 공개 설정의 유효성 확인. 운영 공개 config에서 Google Secret 형식·Supabase secret 키 형식·service_role JWT를 검출하지 않음. 실값은 기록하지 않음 |
| 조사 한계 | 위 키 확인은 검토 대상과 공개 config에 한정. Git 이력·Actions 내부·관리자 화면의 모든 비밀정보를 감사한 결과가 아님 |

권한 근거는 `supabase/schema.sql`, 세션과 소유자 필드 처리는 `site/src/store.js`, 공개 설정 검사는 `site/src/core.js`의 `validateConfig()`다. Google 연동의 토큰 처리를 기존 `remember()`에 단순 추가하여 완성으로 처리할 수 없다. PKCE, 복귀 URL 정리, 연결 시작·완료 시 사용자 ID 일치, 기존 세션 보존은 후속 개발의 설계 사항이다.

## 8. 위험 요소 및 대응 방안

| 위험·조건 | 대응 |
|---|---|
| 자동 등록을 관리자 승인제로 오해 | 전체 인증 계정 등록 방침 확인. 대상 제한이 필요하면 별도 설계를 승인 후 검토 |
| 설정에서 이메일 확인 비활성화 | Confirm Email과 신규 가입 정책을 관리자 화면에서 확인. SQL의 시각 확인만 소유권 검증의 대용으로 쓰지 않음 |
| Google 콜백과 앱 복귀 주소 혼동 | 4절의 방향·값으로 대조. Google에는 Supabase callback URI 등록 |
| 현재 앱에서 OAuth 시험 | 현재 복귀 처리로는 미지원. Google 설정이 끝나도 로그인 기능 성공 판정 금지 |
| 운영 Site URL을 로컬로 변경 | 기존 인증 메일의 복귀 주소가 바뀌므로 운영 Site URL 유지. 로컬은 별도의 허용 복귀 주소로 검토 |
| 등록 트리거 실패 | 실체·소유자·권한 확인 후 별도 테스트 계정으로 등록 검증 |
| 과거 가이드를 적용 증명으로 사용 | 관리자 화면·이력·실제 DB 정의를 구분하여 기록 |
| 공개용 개인정보 문서·도메인 검증 미준비 | 실제 링크와 검증 상태를 준비한 뒤 공개 여부 판단 |

롤백 방안(이번에 실행하지 않음):

- 관리자 설정 변경 전 비밀정보를 제외한 설정값·상태를 안전하게 기록한다. 문제 시 이번에 추가한 Google Provider·OAuth Client의 활성 상태나 URL 변경만 직전 상태로 되돌리고 이메일 인증 설정을 유지한다.
- Secret 노출 시 발급처에서 교체한다. Secret을 문서의 변경 전 값으로 저장하지 않는다.
- 이 마이그레이션에는 down SQL이 없다. 향후 적용 전 함수·트리거 정의, ACL, 허용 사용자 상태를 Git 외의 안전한 저장소에 확보하고 별도 복구 절차를 검토한다.
- 함수만 이전으로 돌려도 backfill된 명단은 복구되지 않는다. 이전 `is_allowed()`는 이메일 인증을 재검사하지 않아 단순 복귀는 권한을 약화시킬 수 있다. 데이터 삭제나 `schema.sql` 재실행을 롤백으로 쓰지 않는다. 승인된 최소 수정 마이그레이션을 우선 검토한다.

## 9. 변경 전 테스트 결과

2026-12-10, Node.js `v22.15.0`, 프로젝트 루트에서 실행했다.

| 검증 | 결과 | 확인 범위 |
|---|---|---|
| `npm test` | **21/21 성공, 실패 0, 스킵 0** | 기존 core·store·static 테스트. 이메일 가입·확인·로그인, 세션 갱신, 접근 RPC, 체험 CRUD 등 |
| `npm run build` | **성공** | 현재 정적 사이트 빌드. 생성물은 Git 제외 대상 `dist/` |
| 운영 사이트·공개 config GET | **HTTP 200, Supabase URL 일치** | 공개 배포 주소와 연결 대상만 확인. 인증 설정·RLS 적용 증명이 아님 |
| `tests/signup_rls_test.mjs` | **미실행** | 기존 선택 의존성 `@electric-sql/pglite` 미설치. 이번에 설치하지 않음 |
| 로컬 PostgreSQL로 SQL 실행 검증 | **미실행** | 설치된 PostgreSQL `18.7` 확인. 임시 클러스터 생성·기존 fixture·문서 SQL 실행·정리를 묶은 명령이 자동 승인 검토에서 정책상 차단되어 실행되지 않음. 구체적 사유 미제공 |
| 공개 Auth 설정 GET | **HTTP 200** | Google 비활성, 이메일 활성, 신규 가입 허용, 이메일 자동 확인·익명 로그인 비활성 확인. 3.9절 참조 |
| 브라우저 실인증·Google 연결·운영 DB | **미실시** | 설정·테스트 계정 및 승인 후 구현 필요 |

`npm test`는 `tests/*.test.js`만 실행한다. `tests/static.test.js`의 SQL 검사는 문자열 확인이며 SQL 실행이나 RLS 격리 실증이 아니다. 기존 `tests/signup_rls.sql`에는 마이그레이션 재실행, 미인증·익명 거부, 여섯 테이블 격리, 소유자 위조·복합 FK 거부 등의 검사가 있지만 최소 Auth 스텁을 사용하는 로컬 검증이며 운영 Google 인증이 아니다. 이번 로컬 실행 명령도 차단되었으므로 해당 SQL과 문서의 조회 SQL은 실행 검증 완료로 표시하지 않는다. `supabase/verify-rls.example.sql`도 테스트 쓰기를 포함하므로 이번 읽기 전용 운영 검사에서는 실행하지 않는다.

## 10. 사용자 작업 체크리스트

- [ ] Google Cloud 대상 프로젝트와 개발·운영 분리 방침을 결정한다.
- [ ] Google Auth Platform Branding을 설정하고 External·Testing을 확인한다.
- [ ] 테스트 계정을 정리하고 기본 로그인 scope의 Testing 예외를 이해한다.
- [ ] Data Access를 기본 3개 scope로 제한한다.
- [ ] Web application Client를 만들고 4절의 원본·콜백 주소를 대조한다.
- [ ] Callback URL을 Supabase Google Provider 화면에서 실제로 대조한다.
- [ ] Client Secret을 안전하게 관리하고 Supabase Secret 입력란에 직접 전달한다. 값을 채팅·문서에 붙이지 않는다.
- [ ] 공개용 개인정보 문서와 필요한 도메인·브랜드 검증 상태를 확인한다.
- [ ] 6절의 읽기 전용 SQL로 이력과 실체를 별도 확인하고 건수·상태·정의 차이만 보고한다.
- [ ] 전체 인증 계정 자동 등록 방침과 기존 미인증 계정의 영향을 확인한다.
- [ ] 3절 순서대로 Google Provider·Client ID·Secret·Site URL·Redirect URLs·Manual Linking·이메일 확인·신규 가입 설정을 관리자 화면에서 확인한다. 공개 GET 확인 항목과 관리자 저장 확인을 구분한다.
- [ ] 이메일 인증 메일의 localhost 복귀 문제를 11.1절 순서대로 확인하고, 새 메일이 운영 주소로 복귀하는지 검증한다.
- [ ] 구현 전 분석과 미확인 사항을 검토하고 다음 단계를 승인한다.

## 11. 다음 개발 단계의 선행 조건

1. 운영 마이그레이션의 실체·권한·등록 누락 확인 결과를 확보한다. 이력이 없으면 수동 적용 증빙을 구분하여 기록한다. 미확인 상태를 적용 완료로 표시하지 않는다.
2. Supabase 관리자 설정 확인을 마친다. Google Client와 Provider 연결, 이메일 확인·기존 로그인 유지, Manual Linking, 신규 가입·복귀 URL 방침을 확정한다.
3. 올바른 기존 사용자에게 identity를 연결하는 방법과 동일 이메일·다른 이메일·충돌·신규 사용자의 검증 계획을 준비한다. 미인증 identity 예외도 포함한다.
4. 현재 REST/sessionStorage와 OAuth/PKCE를 통합할 방법을 결정한다. 라이브러리 추가·코드 변경은 다음 단계에서 승인 후 진행한다.
5. 사용자 ID·데이터 건수의 연결 전후 비교 및 다른 사용자 접근 거부를 실제 테스트에 포함한다. 본문 등 개인 데이터는 보고서에 출력하지 않는다.
6. 사용자 검토·승인 후 개발을 진행한다. 공개 운영 전 Google 공개·브랜드·정책 요건도 충족한다.

### 11.1 남은 작업의 우선순위와 완료 기준

문서 커밋·푸시 전 공개 Auth 설정을 다시 조회했고 3.9절과 동일한 boolean 상태를 확인했다. Google은 여전히 비활성이다. 관리자가 Site URL 등을 수정했는지는 이 API로 확인할 수 없으며, 사용자 완료 보고도 아직 없다.

| 순서 | 작업·담당 | 완료 기준 | 현재 상태 |
|---|---|---|---|
| 1 | 사용자: 이메일 인증 복귀 주소 점검 | URL Configuration의 Site URL·Redirect URLs가 운영 앱 루트와 일치하고, 새로 발송된 인증 메일로 인증 후 운영 앱에 복귀하여 이메일 로그인 성공 | localhost를 포함한 링크가 보고됨. 설정 변경·새 메일 결과 미확인 |
| 2 | 사용자: 6절 읽기 전용 SQL 실행 및 결과 전달 | 이력과 실제 함수·트리거·ACL·RLS·FK·누락 건수를 각각 확인. 이력이 없으면 수동 적용 증빙을 별도 기록 | 운영 적용 여부 미확인 |
| 3 | 사용자: Google Cloud 설정 | 웹 Client 생성, 정확한 콜백 대조, 기본 scope·Audience·개인정보 문서·필요한 검증 상태 확인 | 발급·저장 상태 미확인 |
| 4 | 사용자: Supabase 8개 관리자 설정 | 3절의 항목별 저장 상태 확인. Secret은 등록 여부만 기록 | 공개 정책 일부만 확인. Google 비활성, Manual Linking·URL 등 미확인 |
| 5 | 사용자·개발자: 사전 준비 재검토 | 운영 SQL 결과와 관리자 설정 증빙을 검토하고 구현 시작을 명시적으로 승인 | NO-GO 유지 |
| 6 | 승인 후 개발자: OAuth·계정 연결 구현 | 단일 세션 관리, PKCE 복귀 처리, 동일 이메일 자동 연결·다른 이메일 수동 연결·신규 가입·충돌 처리를 구현 | 미구현. 이번 문서 커밋 요청은 기능 구현 승인이 아님 |
| 7 | 승인 후 사용자·개발자: 실제 연결·권한 검증 | 기존 이메일 로그인·체험 모드 회귀, 연결 전후 UUID·데이터 유지, 여섯 테이블의 다른 사용자 접근 거부, 취소·만료·재로그인 확인 | 미검증 |
| 8 | 사용자 승인 후 개발자: 병합·배포 및 운영 확인 | 준비 문서 검토, 별도 구현 검증, 승인된 main 반영·Pages 배포와 운영 재확인 | 이번 문서는 별도 브랜치로 푸시. main 푸시는 자동 배포를 실행함 |

이메일 복귀 문제의 확인 순서:

1. 3.4절에서 Site URL을 `https://son-jw.github.io/my-life-planner/`로 확인한다.
2. 3.5절에서 동일한 운영 앱 루트를 허용 복귀 주소로 확인한다.
3. 기존 메일의 링크가 자동 갱신된다고 기대하지 않고, 설정 저장 후 새로 받은 인증 메일로 확인한다. `CloudStore.signUp()`은 별도 복귀 주소를 지정하지 않으므로 기본 URL 설정의 영향을 받는다.
4. 새 메일에도 localhost가 남으면 Authentication → Email Templates → Confirm signup에 localhost가 직접 들어 있는지 확인한다. 실제 템플릿은 미확인이다.
5. 보고할 때는 복귀 주소와 성공·실패 상태만 전달한다. 사용자에게 받은 실제 인증 링크나 토큰은 문서·커밋에 포함하지 않는다.

DB 확인 결과가 미적용 또는 잘못된 권한을 가리키더라도 자동 수정하지 않는다. 5.7절의 영향 검토 후 별도의 최소 변경안을 만들고 적용 승인을 받는다.

## 12. 최종 준비 상태 판정

**다음 구현·운영 적용 판정: NO-GO(선행 확인 대기).** SQL 정적 분석, Google Cloud·Supabase 설정 가이드 및 운영 DB 읽기 전용 확인 절차는 작성했다. 공개 Auth 설정도 일부 확인했다. 운영 마이그레이션 적용 확인이 남아 있으므로 STEP 01 전체 완료나 Google 로그인 이용 가능 상태는 선언하지 않는다.

| 확인 항목 | 상태 |
|---|---|
| 지정 SQL의 동작·호환성·권한·재실행 위험 분석 | 정적 분석 완료 |
| 실제 URL과 Google Cloud 설정 절차 | 작성 완료. 운영 공개 config와 로컬 Project URL 일치 확인 |
| 기존 테스트 기준선·빌드 | 성공 |
| 운영 마이그레이션 이력·실체·ACL | **사용자 확인 필요. 적용 완료로 판정하지 않음** |
| Google Cloud Client 발급·설정 저장 | **사용자 확인 필요** |
| Supabase 8개 설정 항목의 화면 경로·입력값·확인 절차 | 가이드 작성 완료. **실제 관리자 저장 상태는 사용자 확인 필요** |
| 공개 Auth Provider·전역 가입·이메일 확인 정책 | GET 확인 완료. **Google 비활성**, 이메일·신규 가입 활성, 이메일 자동 확인·익명 로그인 비활성 |
| Site URL·Redirect URLs·Manual Linking·자격 증명·추가 제한 | **미확인** |
| 이메일 인증 메일의 localhost 복귀 문제 해결 | **사용자 확인 필요. 수정 방법만 안내했고 새 메일 검증은 미실시** |
| SQL 실행 테스트·운영 RLS 격리·실Google 연결 | **미검증** |
| 구현 시작에 대한 사용자 승인 | **미취득** |

미확인 항목이 해소되면 재판정한다. 이번 결과물은 관리자가 설정·대조할 자료이며 설정 완료의 증명이 아니다.
