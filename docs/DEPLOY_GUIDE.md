# My Life Planner · 설치 및 배포 가이드

2026-12-22 현재 운영 준비는 **지정 Google 계정 한 개만 허용**하는 정책입니다. Google 관리자 설정은 이미 완료 보고 상태이므로 반복하지 않습니다. 아래 신규 프로젝트/이메일 설정 안내보다 [개인 모드 초기화 절차](auth/05_ACCOUNT_RESET_BOOTSTRAP.md)를 우선합니다. DB 제한 적용 전 UI만 배포한 상태를 접근 제한 완료로 간주하지 않습니다.

## A. Supabase

1. https://supabase.com/dashboard 접속 → New project. DB 비밀번호는 안전하게 보관.
2. 신규 프로젝트 SQL Editor에서 `supabase/schema.sql` 전체를 한 번 실행. 기존 동일 테이블이 있다면 실행하지 말고 별도 프로젝트 또는 마이그레이션 검토. PostgreSQL 15 이상 필요(복합 FK의 부분 SET NULL 사용).
3. **기존 프로젝트는 먼저 확인:** [인증 사전 준비 문서 6절](auth/01_GOOGLE_AUTH_PREPARATION.md#6-운영-db-확인용-읽기-전용-sql)의 읽기 전용 SQL로 `202612100001_verified_signup.sql`의 이력과 실제 함수·트리거·권한·등록 누락을 확인합니다. 미적용일 때는 영향 검토와 적용 승인 후 해당 마이그레이션만 실행합니다. 이메일 인증 완료 시 허용 목록에 자동 등록하며 기존 인증 계정도 반영하므로, 수동 승인 정책이나 기존 미인증 계정의 접근에 영향이 있습니다. 중복 등록은 방지하지만 재실행도 정책상 무해하다고 단정하지 않습니다. GitHub Pages 배포만으로 DB에 적용되지는 않으며, 기존 운영 DB에 `schema.sql` 전체를 다시 실행하지 않습니다.
4. Authentication 설정에서 **이메일/비밀번호 로그인, Allow new users to sign up, Confirm Email을 켜고**, 익명 로그인은 끕니다. 사이트의 회원가입 화면에서 계정을 만들고 이메일 인증 후 로그인합니다. 관리자 수동 승인은 필요하지 않습니다. `allow-owner.example.sql`은 이전 개인 계정 방식의 참고용입니다.
5. Authentication → URL Configuration의 **Site URL과 Redirect URLs 모두** `https://son-jw.github.io/my-life-planner/` 전체 경로를 등록합니다. 로컬 테스트가 필요하면 실제 사용 주소 `http://127.0.0.1:8080/`도 Redirect URLs에 별도로 추가합니다. 가입 요청에서 `redirect_to`를 명시하는 [이메일 복귀 수정](auth/02_EMAIL_REDIRECT_AND_ACCOUNT_DELETION.md#1-이메일-인증-복귀-수정)을 배포한 뒤 새 메일로 확인합니다. Site URL만으로 하위 경로 복귀를 보장하지 않습니다. Supabase 기본 메일 발송은 프로젝트 팀 주소로 제한되므로 일반 사용자에게 인증 메일을 보내려면 [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)를 설정합니다. 비밀번호와 SMTP 비밀값은 Git에 넣지 마세요.
6. Project Settings → API Keys 또는 Connect 메뉴에서 Project URL (`https://<project-ref>.supabase.co`) 및 publishable key (`sb_publishable_...`) 확인. 레거시 anon JWT도 지원합니다. secret/service_role 키 절대 사용 금지.
7. `supabase/verify-rls.example.sql`을 Git에서 제외되는 `supabase/verify-rls.sql`로 복사하고 서로 다른 두 이메일 인증 완료 테스트 계정의 UUID를 입력해 SQL Editor에서 실행합니다. 두 계정 모두 사용할 수 있지만 서로의 기록은 읽거나 수정·삭제할 수 없어야 합니다. 이 SQL의 테스트 쓰기는 롤백합니다.
8. 사이트 로그인 후 목표/일기 생성, 새로고침, 로그아웃, 타 계정 접근 실패 확인. 실제 개인정보 입력 전 반드시 확인.

## B. 로컬 사용 (Node.js 22+)

`site/src/config.example.js`를 `site/src/config.js`로 복사한 뒤 다음과 같이 편집합니다. 실제 `config.js`는 Git에서 제외됩니다. 설정 파일이 없으면 로컬 서버와 빌드는 빈 예제 설정을 사용해 체험 모드를 제공합니다. 이 값들은 클라이언트 공개용입니다.

```js
export const config = Object.freeze({
  supabaseUrl: 'https://YOUR_PROJECT.supabase.co',
  supabaseKey: 'sb_publishable_YOUR_KEY',
  accountDeletionEnabled: false,
  privateGoogleOnly: true
});
```

PowerShell:

```powershell
npm ci
npm test
npm start
```

`http://127.0.0.1:8080` 접속. 로그인 페이지에서 Supabase 계정 입력. `npm ci`는 SDK·esbuild·임시 PostgreSQL 테스트 의존성을 설치합니다. `npm run build`는 OAuth SDK 로컬 번들을 재생성하고 `dist/`를 만듭니다. Windows에서는 `start.cmd`도 제공.

## C. GitHub Pages (권장: Actions)

1. GitHub에서 빈 `my-life-planner` 저장소 생성. 무료 Pages 사용 시 공개 저장소가 필요할 수 있습니다. 소스만 커밋하고 개인 일기, 백업 JSON, 비밀번호는 제외합니다.
2. 프로젝트 루트에서:

```powershell
git init
git add .
git commit -m "Initial My Life Planner MVP"
git branch -M main
git remote add origin https://github.com/YOUR_ACCOUNT/my-life-planner.git
git push -u origin main
```

3. Settings → Secrets and variables → Actions → Variables에 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`를 등록합니다. 공개 키만 사용합니다. 로컬 `config.js`는 Git에 올라가지 않으므로 Pages 배포에서는 두 변수를 모두 등록해야 합니다. 하나만 설정하면 빌드는 실패합니다.
   - **New repository variable**로 두 값을 각각 등록합니다. 현재 워크플로는 `vars`를 읽으므로 Secrets 또는 `github-pages` Environment에만 등록한 값은 build 작업에서 읽지 못합니다.
   - `.env.example`은 예제이며 자동으로 로드되지 않습니다. 여기에 값을 넣거나 Supabase에서 계정을 생성하는 것만으로 배포 사이트의 연결 설정이 채워지지는 않습니다.
   - 변수 변경 후에는 아래 Run workflow로 새 빌드와 배포를 실행해야 사이트에 반영됩니다.
4. Settings → Pages → Build and deployment → Source: GitHub Actions 선택.
5. 승인 후 Actions → Test and deploy My Life Planner → Run workflow (또는 main push). Node 22에서 `npm ci` → `npm test` → `npm run test:rls` → `npm run test:owner` → `npm run build` → `npm run verify:build` 통과 후 `dist/`만 배포합니다. 마지막 검증에는 유효한 공개 Supabase 설정과 `privateGoogleOnly:true`가 필요합니다. workflow는 `PRIVATE_GOOGLE_ONLY=true`를 명시합니다. DB 마이그레이션과 Edge Function 배포는 수행하지 않습니다.
6. `https://YOUR_ACCOUNT.github.io/my-life-planner/` 접속. 상대 경로 및 hash routing을 사용해 하위 경로에서도 작동합니다.
7. Supabase Authentication의 Site URL 및 Redirect URLs를 실제 Pages 전체 경로로 확인하고, 새 인증 메일의 `redirect_to`도 같은 경로인지 확인합니다. 회원가입 후 인증 링크로 돌아오면 링크 토큰을 URL에서 지우고 인증 여부를 확인한 뒤 로그인 화면을 제공합니다. 비밀번호 재설정 UI는 미구현입니다.
8. 회원 탈퇴는 기본 비활성화입니다. `ACCOUNT_DELETION_ENABLED` Repository Variable은 미설정 또는 `false`로 유지합니다. Pages 배포로 Edge Function이 배포되지는 않습니다. [별도 검증·활성화 절차](auth/03_ACCOUNT_DELETION_RELEASE_CHECKLIST.md)를 완료하고 승인받은 후에만 활성화합니다.

Google OAuth 관리자 설정은 사용자 완료 보고 상태입니다. 설정을 다시 실행할 필요 없이 [Google 로그인 가이드](GOOGLE_LOGIN_GUIDE.md)와 [실제 인증 검증 절차](auth/04_GOOGLE_OAUTH_RELEASE.md)를 따릅니다. OAuth는 전체 앱 루트의 `?code=...`로 돌아오며 별도 callback 파일이 필요하지 않습니다.

## D. gh-pages 브랜치 방식 (대안)

Actions 배포 대신 브랜치 배포를 원한다면 먼저 `npm run build`를 실행합니다. `dist` 폴더의 **내용물만** 별도 `gh-pages` 브랜치 루트에 커밋(숨김 `.nojekyll` 포함)합니다. Settings → Pages → Deploy from a branch → `gh-pages` / `(root)` 선택. 원본 main 소스와 배포용 파일을 혼합하지 마세요. Actions 방식과 동시에 설정할 필요 없습니다.

## E. 장애 해결

| 상황 | 조치 |
|---|---|
| 로그인 폼 대신 설정 안내 | config.js 또는 Actions variables 확인 후 다시 배포 |
| 계정 사용 준비가 완료되지 않음 | 이메일 인증 여부 및 verified_signup 마이그레이션 적용 확인 |
| 회원가입 비활성화 | Supabase Auth의 Allow new users to sign up 활성화 |
| Email address not authorized / 인증 메일 미수신 | Custom SMTP 설정 및 스팸함 확인. 기본 SMTP는 프로젝트 팀 주소로 제한됨 |
| REST 401/403 | URL/키, 이메일 확인, RLS, 허용 사용자 확인 |
| REST 404 / schema cache | schema.sql이 올바른 프로젝트에 적용됐는지 확인 |
| 브라우저 접속 안 됨 | npm start 실행, 포트 충돌이면 PORT 변경 |
| GH Pages 빈 화면 | dist 루트 배포 및 상대 경로 확인 |
| 재접속 데이터 없음 | 체험/실계정 모드가 다른지 확인 |

## F. 백업 및 보안

- JSON 내보내기를 정기적으로 안전한 저장소에 보관. DB 전체 백업과 동등하지 않으며 자동 복원은 후속 개발.
- Supabase 무료 플랜의 백업/중지 및 저장 한도를 공식 페이지에서 확인. 20년 운영을 보장하지 않습니다.
- 실제 데이터는 브라우저 메모리와 Supabase에 저장되며 토큰은 탭의 sessionStorage에 보관됩니다. 로그인 중인 탭을 공용 PC에 방치하지 마세요. 다중 탭 및 장기 세션 관리 고도화는 후속 개발.
- CSP, 텍스트 이스케이프, 허용 목록 및 RLS를 적용했지만 전문 보안 감사를 수행한 것은 아닙니다.

공식 참고: https://supabase.com/docs/guides/database/postgres/row-level-security · https://supabase.com/docs/guides/getting-started/api-keys · https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
