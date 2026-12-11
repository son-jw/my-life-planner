# Google 로그인 및 기존 계정 연결 가이드

작성 기준: 2026-12-10. My Life Planner의 Supabase Auth 구성에 Google 로그인을 추가하기 위한 작업 절차입니다.

이 문서는 구현 계획입니다. 현재 Google 로그인 버튼, Google 계정 연결, OAuth 복귀 처리는 아직 구현되지 않았습니다. 이메일 회원가입 기능과 혼동하지 않습니다.

2026-12-11 후속 작업: 이메일 인증의 하위 경로 복귀 수정과 기본 비활성화 상태의 회원 탈퇴 소스 준비는 [별도 문서](auth/02_EMAIL_REDIRECT_AND_ACCOUNT_DELETION.md)에 기록합니다. 운영 배포와 실제 계정 삭제는 수행하지 않았습니다.

## 1. 구현할 동작

| 사용자 상황 | 기대 동작 | 데이터 소유자 |
|---|---|---|
| 기존 계정 이메일과 Google 이메일이 같음 | Google 로그인 시 Supabase의 자동 연결 사용 | 기존 `auth.users.id` 유지 |
| 기존 계정 이메일과 Google 이메일이 다름 | 기존 계정으로 로그인한 뒤 설정에서 Google 계정 연결 | 기존 `auth.users.id` 유지 |
| 기존 계정이 없는 Google 사용자 | Google 인증 후 새 사용자 등록 | 새 `auth.users.id` 발급 |
| Google 계정이 이미 다른 사용자에게 연결됨 | 연결 충돌을 안내하고 기존 세션과 기록 보존 | 임의로 계정이나 기록을 합치지 않음 |

일기·목표·할 일의 `user_id`는 계속 Supabase 사용자 ID를 사용합니다. 이메일 주소나 Google 표시 이름을 데이터 소유자 기준으로 사용하지 않습니다.

Supabase는 같은 이메일의 identity를 자동 연결하며, 로그인한 사용자는 다른 이메일의 OAuth identity도 수동으로 연결할 수 있습니다. 수동 연결은 현재 베타 기능입니다. [계정 연결 공식 안내](https://supabase.com/docs/guides/auth/auth-identity-linking)

## 2. 현재 프로젝트의 준비 상태

| 항목 | 상태 및 필요한 작업 |
|---|---|
| 이메일 회원가입·로그인 | 구현됨 |
| 계정별 데이터 구분 | 기존 RLS와 복합 FK 사용. Google 로그인에서도 유지 |
| 인증 계정 자동 등록 | SQL 파일 준비됨. 운영 DB 적용 여부 확인 필요 |
| Google 제공자 | 최근 점검 시 비활성화. 실제 설정 시 재확인 |
| Google 로그인·연결 버튼 | 추가 필요 |
| OAuth 복귀 처리 | 추가 필요. 현재는 이메일 가입 인증 링크만 처리 |
| 인증 라이브러리 | 현재 자체 REST 요청과 `sessionStorage` 사용. SDK 도입 시 세션 관리 통합 필요 |

운영 설정은 바뀔 수 있으므로 구현을 시작할 때 다시 확인합니다.

## 3. Google Cloud 준비

1. Google Cloud에서 이 서비스에 사용할 프로젝트를 생성하거나 선택합니다.
2. Google Auth Platform에서 서비스 이름, 지원 이메일, 동의 화면과 대상 사용자를 설정합니다. 테스트 사용자와 공개 범위를 확인합니다.
3. OAuth 클라이언트를 생성하고 애플리케이션 유형을 **웹 애플리케이션**으로 선택합니다.
4. 승인된 JavaScript 원본에 다음 주소를 등록합니다. 원본에는 `/my-life-planner/` 경로를 붙이지 않습니다.

   ```text
   https://son-jw.github.io
   ```

5. 승인된 리디렉션 URI에는 Supabase Google 제공자 화면에서 복사한 콜백 주소를 등록합니다.

   ```text
   https://<project-ref>.supabase.co/auth/v1/callback
   ```

6. 발급받은 **Client ID와 Client Secret**을 Supabase Google 제공자 설정에 입력합니다. Secret은 `.env.example`, `site/src/config.js`, Git 커밋이나 브라우저 코드에 넣지 않습니다.

로컬 웹사이트에서도 시험한다면 실제 사용하는 원본(`http://127.0.0.1:8080` 등)을 추가합니다. 프런트엔드만 로컬에서 실행하고 운영 Supabase에 연결하는 경우, 제공자의 콜백 주소는 운영 Supabase 주소를 사용합니다. Supabase 자체를 로컬 실행하는 경우의 콜백과 구분합니다. [Google 설정 공식 안내](https://supabase.com/docs/guides/auth/social-sign-in/auth-google#project-setup)

## 4. Supabase 준비

1. Authentication → Sign In / Providers에서 **Google**을 활성화하고 Client ID·Secret을 저장합니다.
2. URL Configuration에 사이트 주소와 사용할 복귀 주소를 등록합니다.

   | 용도 | 주소 |
   |---|---|
   | 운영 Site URL·허용 복귀 주소 | `https://son-jw.github.io/my-life-planner/` |
   | 로컬 프런트엔드 허용 복귀 주소 | `http://127.0.0.1:8080/` |
   | Google 개발자 설정에 넣는 콜백 | `https://<project-ref>.supabase.co/auth/v1/callback` |

3. Auth 설정에서 **수동 계정 연결(Manual linking)**을 활성화합니다. 이는 기존 계정에 다른 Google 이메일을 연결하는 데 필요합니다. [수동 연결 설정](https://supabase.com/docs/guides/auth/auth-identity-linking#manual-linking-beta)
4. 기존 이메일 인증 정책과 새 사용자 가입 허용 설정을 확인합니다.
5. [인증 계정 자동 등록 마이그레이션](../supabase/migrations/202612100001_verified_signup.sql)의 운영 DB 적용 여부를 읽기 전용 SQL로 확인합니다. 미적용이라면 영향 검토와 별도 승인 이후 해당 마이그레이션만 적용합니다. 이번 사전 준비 단계에서는 실행하지 않으며, 기존 프로젝트에 `schema.sql` 전체를 다시 실행하지 않습니다.

마이그레이션은 인증된 이메일 계정을 허용 목록에 등록합니다. Google 신규 계정도 Auth가 제공하는 이메일·인증 상태에 따라 접근할 수 있어야 하며, 실제 Google 계정으로 이 흐름을 확인해야 합니다. RLS의 `user_id = auth.uid()` 조건은 유지합니다.

## 5. 화면과 인증 코드 구현

### A. 로그인 화면: Google로 계속하기

1. 이메일 로그인·회원가입 화면에 **Google로 계속하기** 버튼을 추가합니다.
2. Google 인증을 시작하고 인증 완료 후 앱의 등록된 복귀 주소로 돌아오도록 합니다.
3. 반환된 인증 결과를 Supabase에서 검증하고 세션을 확정합니다.
4. 같은 이메일의 기존 사용자가 있으면 Supabase가 연결한 기존 사용자 ID로 기록을 불러옵니다. 새 사용자라면 빈 다이어리를 제공합니다.

기존 이메일 계정은 이메일 인증이 완료된 경우를 기본 검증 대상으로 합니다. 미인증 identity에는 Supabase의 보안상 제거 규칙이 적용될 수 있으므로, 미인증 계정까지 기존 로그인 수단이 항상 유지된다고 가정하지 않습니다. [Auth identity 연결 규칙](https://supabase.com/docs/guides/auth/identities#how-auth-links-identities)

### B. 설정 화면: 기존 계정에 Google 연결

1. 기존 이메일 계정으로 로그인합니다.
2. 설정 → 계정에서 **Google 계정 연결**을 선택합니다.
3. 연결을 시작한 사용자 ID와 작업 목적을 해당 탭의 임시 상태에 저장합니다.
4. Supabase의 `linkIdentity({ provider: 'google' })`에 해당하는 인증 연결을 시작합니다. 일반 Google 로그인과 연결 요청을 구분합니다.
5. Google 인증 후 돌아오면 서버가 확인한 사용자 ID가 연결을 시작한 ID와 같은지 검사합니다.
6. Google identity의 연결 상태를 다시 조회하고 성공을 표시합니다. 연결된 Google 이메일과 대표 계정 이메일이 다르면 화면에서 구분해 보여줍니다.
7. 로그아웃 후 Google로 다시 로그인해 기존 기록이 그대로 보이는지 확인합니다.

이미 다른 사용자에게 연결된 Google identity는 연결 오류를 처리합니다. 두 독립 사용자와 그 기록을 합치는 데이터 마이그레이션은 이 작업 범위에 포함하지 않습니다. [Identity 충돌 오류](https://supabase.com/docs/guides/auth/debugging/error-codes)

### C. 인증 복귀 및 세션 처리

- OAuth에는 **PKCE 방식과 공식 Supabase Auth 클라이언트 사용을 우선 검토**합니다. 현재 자체 REST 코드와 SDK가 서로 다른 세션을 저장하거나 각각 갱신하지 않도록 인증 상태를 한 곳에서 관리합니다.
- GitHub Pages의 기존 경로와 호환되도록 앱 루트 복귀 주소에서 `?code=...`를 처리합니다. 별도 콜백 경로를 쓴다면 직접 접속 시에도 404가 나지 않도록 배포 구성을 함께 준비합니다.
- PKCE 코드 교환에는 인증을 시작한 브라우저에 보관한 verifier가 필요합니다. 복귀 처리는 한 번만 실행하고, 성공·실패 후 주소에서 인증 파라미터를 정리합니다. [PKCE 공식 안내](https://supabase.com/docs/guides/auth/sessions/pkce-flow)
- 기존 이메일 인증 링크 처리도 유지합니다. 현재 `type=signup` 이외의 결과를 로그인 화면으로 돌려보내는 코드는 OAuth 흐름에 맞게 분리합니다.
- 연결 취소·오류 시 기존 로그인 세션을 보존합니다. 복귀 결과의 사용자 ID가 예상과 다르면 연결 성공으로 처리하지 않습니다.
- 토큰, 비밀번호, Client Secret을 로그·토스트·문서·Git에 기록하지 않습니다.

## 6. 변경할 파일

| 파일 | 작업 |
|---|---|
| [site/src/app.js](../site/src/app.js) | 로그인·설정 버튼, 연결 상태, 인증 복귀 화면과 오류 처리 |
| [site/src/store.js](../site/src/store.js) | Google 인증 시작, 계정 연결, 세션 확인·복원과 identity 조회 |
| [site/assets/style.css](../site/assets/style.css) | Google 버튼 및 연결 상태 표시. 모바일·다크/라이트 테마 확인 |
| [package.json](../package.json), 빌드 구성 | SDK 도입 시 의존성과 번들링 또는 배포 방법 결정. 기존 CSP와 호환 확인 |
| [tests/store.test.js](../tests/store.test.js) | 세션·연결 실패·사용자 ID 검증 테스트 추가 |
| 브라우저 테스트 | 로그인, 연결, 취소, 충돌, 기존 기록 유지 검증 추가 |
| [DEPLOY_GUIDE.md](DEPLOY_GUIDE.md) | Google 설정과 운영 검증 절차 반영 |

## 7. 검증 체크리스트

- [ ] 기존 이메일 인증 완료 계정과 같은 이메일의 Google 로그인 시 사용자 ID가 같다.
- [ ] 기존 계정에서 다른 Google 이메일을 연결해도 사용자 ID가 같다.
- [ ] 연결 전 일기·목표·할 일·일정·습관과 기록 수가 연결 후에도 같다.
- [ ] 이메일 로그인과 Google 로그인으로 동일한 기록을 조회·수정할 수 있다.
- [ ] 새 Google 사용자는 새 ID를 받고 다른 사용자의 기록은 볼 수 없다.
- [ ] 다른 사용자에게 연결된 Google 계정을 연결하면 명확한 오류가 나오고 데이터가 바뀌지 않는다.
- [ ] Google 인증 취소·만료·중복 복귀에도 기존 세션과 기록이 보존된다.
- [ ] 로그아웃 후 재로그인, 새로고침, 만료된 토큰 갱신이 동작한다.
- [ ] 여섯 테이블 모두 다른 사용자의 조회·수정·삭제와 소유자 변경을 차단한다.
- [ ] 기존 이메일 회원가입·인증과 체험 모드가 계속 동작한다.
- [ ] `npm test`, `npm run build`, 브라우저 테스트가 통과한다.
- [ ] 모의 OAuth 테스트와 실제 Google·Supabase 연동 검증 결과를 구분해 기록한다.

## 8. 실제 적용 순서

1. 운영 DB의 인증 계정 자동 등록 규칙을 확인합니다.
2. Google Cloud와 Supabase의 제공자·복귀 주소·수동 연결 설정을 완료합니다.
3. 인증 상태 관리 방식을 정하고 로그인·계정 연결·복귀 코드를 구현합니다.
4. 모의 테스트와 별도 실제 테스트 계정으로 위 체크리스트를 검증합니다.
5. `main`에 반영하고 Actions 배포 후 운영 주소에서도 같은 이메일 로그인과 다른 이메일 연결을 각각 확인합니다.

설정값과 개인정보는 예제 문서에 채워 넣지 않고 해당 서비스의 관리 화면이나 Git에서 제외되는 로컬 설정으로 관리합니다.
