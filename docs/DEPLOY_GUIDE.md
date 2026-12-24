# Dayweave · 설치 및 배포 가이드

> 2026-12-24 현재 설치·배포 순서는 [README](../README.md#배포와-서버-준비)와 [OAuth 공통 기반](auth/08_MULTI_PROVIDER_FOUNDATION.md)을 우선합니다. 신규 프로젝트는 아래 초기 단계 이후에도 `supabase/migrations/`를 마지막 `20261224020000_oauth_provider_foundation.sql`까지 적용해야 합니다. 기존 운영에는 이미 적용했으며 로컬/운영 버전 차이를 확인하지 않은 전체 db push는 금지합니다. 현재 CI는 SQL 테스트 9종을 실행하며 `AUTH_PROVIDERS=google`, `ACCOUNT_LINKING_ENABLED=false`도 고정합니다. 일반 설정의 서버 백업 관리 카드는 숨겨져 있습니다. [현재 보안 점검](SECURITY_REVIEW_2026-12-24.md).

2026-12-23 현재 정책은 **누구나 Google로 자동 가입·로그인**하는 방식입니다. 기존 관리자 계정/데이터는 보존합니다. Google 관리자 설정은 반복하지 않으며 [공개 가입 전환 기록](auth/07_PUBLIC_GOOGLE_SIGNUP.md)을 우선합니다. 사용자별 RLS와 DB의 검증된 Google identity 조건을 유지합니다.

## A. Supabase

공유 캘린더는 `20261223084649_family_shared_calendar.sql`과 기존 `family-groups` Edge 업데이트를 적용합니다. 운영 이력은 동일 SQL의 `20261223085429_family_shared_calendar`입니다. 개인 events나 기존 그룹 데이터를 초기화하지 않습니다. [권한·배포·검증·백업 범위](GROUP_CALENDAR.md)를 확인하세요.

가족·친구 그룹 추가 시 새 `family_group_invites` 마이그레이션과 `family-groups` Edge 함수를 배포합니다. 기존 계정/개인 테이블을 초기화하지 않습니다. 함수 내부에서 Auth 및 Google 접근을 검사하므로 해당 함수만 `verify_jwt=false`를 사용합니다. 별도 비밀 키나 Google 설정 변경은 없습니다. [그룹 배포·검증](FAMILY_GROUPS.md).

현재 운영 그룹 마이그레이션 이력은 `20261223083426_family_group_invites`, 로컬 파일은 `20261223082403_family_group_invites.sql`로 내용이 같습니다. 적용 도구가 운영 버전을 부여했으므로 로컬 시각만 보고 중복 적용하거나 전체 `db push`를 실행하지 않습니다.

1. https://supabase.com/dashboard 접속 → New project. DB 비밀번호는 안전하게 보관.
2. 신규 프로젝트 SQL Editor에서 `supabase/schema.sql` 전체를 한 번 실행. 기존 동일 테이블이 있다면 실행하지 말고 별도 프로젝트 또는 마이그레이션 검토. PostgreSQL 15 이상 필요(복합 FK의 부분 SET NULL 사용).
3. 신규 프로젝트는 기존 마이그레이션을 시간순으로 실행하고 `20261223015555_public_google_signup.sql` 다음 `20261223041632_atomic_backup_restore.sql`, `20261223052315_daily_server_backups.sql`, `20261223052826_daily_backup_schedule.sql`까지 적용합니다. 기존 프로젝트는 운영 이력과 실제 함수/트리거/RLS를 확인하고 누락된 변경만 적용합니다. 현재 운영 DB에는 공개 Google 가입 정책과 백업 복원 RPC를 적용했습니다. 이전 이메일/개인 정책을 마지막에 다시 실행하지 않습니다. 운영/로컬 migration version 차이는 [인증 전환 기록](auth/07_PUBLIC_GOOGLE_SIGNUP.md)과 [백업 복원 기록](BACKUP_RESTORE.md)에 있습니다. Pages 배포가 DB 마이그레이션을 대신하지 않으며 기존 DB에 schema.sql을 다시 실행하지 않습니다.
4. Authentication에서 **Google Provider와 Allow new users to sign up**을 켜고 익명 로그인은 끕니다. Google 인증을 마치면 자동 가입되며 이메일/비밀번호 가입과 수동 allowlist 등록은 필요하지 않습니다. 현재 운영 프로젝트의 기존 설정은 다시 저장하지 않습니다.
5. Authentication → URL Configuration의 Site URL과 Redirect URLs에 `https://son-jw.github.io/my-life-planner/`를 등록하고 Google Client에는 Supabase `/auth/v1/callback`을 등록합니다. 기존 운영 값은 반복 변경하지 않습니다. 로컬 인증이 필요할 때만 실제 로컬 주소를 별도 등록합니다. 현재 Google 자동 가입은 이메일 확인 메일이나 Custom SMTP 설정이 필요하지 않습니다.
6. Project Settings → API Keys 또는 Connect 메뉴에서 Project URL (`https://<project-ref>.supabase.co`) 및 publishable key (`sb_publishable_...`) 확인. 레거시 anon JWT도 지원합니다. secret/service_role 키 절대 사용 금지.
7. 관리 연결에서 `supabase/verify-public-google-rls.rollback.sql`로 자동 등록과 여섯 테이블 상호 격리를 검증합니다. 가상 Auth/업무 쓰기는 모두 롤백합니다. 실제 Google 계정 두 개로 자동 가입/재로그인·각자 기록 유지도 확인합니다. 다른 사용자의 기록 조회·수정·삭제가 가능하면 실패입니다.
8. 사이트 로그인 후 목표/일기 생성, 새로고침, 로그아웃, 타 계정 접근 실패 확인. 실제 개인정보 입력 전 반드시 확인.

## B. 로컬 사용 (Node.js 22+)

`site/src/config.example.js`를 `site/src/config.js`로 복사한 뒤 다음과 같이 편집합니다. 실제 `config.js`는 Git에서 제외됩니다. 설정 파일이 없으면 로컬 서버와 빌드는 빈 예제 설정을 사용해 체험 모드를 제공합니다. 이 값들은 클라이언트 공개용입니다.

```js
export const config = Object.freeze({
  supabaseUrl: 'https://YOUR_PROJECT.supabase.co',
  supabaseKey: 'sb_publishable_YOUR_KEY',
  accountDeletionEnabled: false,
  googleOnly: true,
  privateGoogleOnly: false
});
```

PowerShell:

```powershell
npm ci
npm test
npm start
```

`http://127.0.0.1:8080` 접속. 체험 모드를 사용할 수 있으며 Google 로그인은 해당 로컬 복귀 주소가 등록된 경우 이용합니다. `npm ci`는 SDK·esbuild·임시 PostgreSQL 테스트 의존성을 설치합니다. `npm run build`는 OAuth SDK 로컬 번들을 재생성하고 `dist/`를 만듭니다. Windows에서는 `start.cmd`도 제공.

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
5. 승인된 범위에서 Actions → Test and deploy My Life Planner → Run workflow(또는 main push). Node 22에서 `npm ci` → `npm test` → `npm run test:rls` → `npm run test:owner` → `npm run test:google-signup` → `npm run test:backup` → `npm run test:daily-backup` → `npm run test:push` → `npm run build` → `npm run verify:build` 통과 후 `dist/`만 배포합니다. 공개 설정과 `googleOnly:true`, `privateGoogleOnly:false`가 필요합니다. workflow는 `GOOGLE_ONLY=true`, `PRIVATE_GOOGLE_ONLY=false`를 고정합니다. DB 마이그레이션/Edge Function 배포는 수행하지 않습니다.
6. `https://YOUR_ACCOUNT.github.io/my-life-planner/` 접속. 상대 경로 및 hash routing을 사용해 하위 경로에서도 작동합니다.
7. 기존 Google 가입/로그인·PKCE 복귀와 세션 갱신을 확인합니다. 현재는 Google 전용이며 이메일 가입/인증 메일/비밀번호 재설정 UI는 운영에서 제공하지 않습니다. 기존 관리자 설정은 반복 저장하지 않습니다.
8. 회원 탈퇴는 기본 비활성화입니다. `ACCOUNT_DELETION_ENABLED` Repository Variable은 미설정 또는 `false`로 유지합니다. Pages 배포로 Edge Function이 배포되지는 않습니다. [별도 검증·활성화 절차](auth/03_ACCOUNT_DELETION_RELEASE_CHECKLIST.md)를 완료하고 승인받은 후에만 활성화합니다.

Google OAuth 관리자 설정은 사용자 완료 보고 상태입니다. 설정을 다시 실행할 필요 없이 [Google 로그인 가이드](GOOGLE_LOGIN_GUIDE.md)와 [실제 인증 검증 절차](auth/04_GOOGLE_OAUTH_RELEASE.md)를 따릅니다. OAuth는 전체 앱 루트의 `?code=...`로 돌아오며 별도 callback 파일이 필요하지 않습니다.

## D. gh-pages 브랜치 방식 (대안)

Actions 배포 대신 브랜치 배포를 원한다면 먼저 `npm run build`를 실행합니다. `dist` 폴더의 **내용물만** 별도 `gh-pages` 브랜치 루트에 커밋(숨김 `.nojekyll` 포함)합니다. Settings → Pages → Deploy from a branch → `gh-pages` / `(root)` 선택. 원본 main 소스와 배포용 파일을 혼합하지 마세요. Actions 방식과 동시에 설정할 필요 없습니다.

## E. 장애 해결

| 상황 | 조치 |
|---|---|
| 로그인 폼 대신 설정 안내 | config.js 또는 Actions variables 확인 후 다시 배포 |
| 계정 사용 준비가 완료되지 않음 | 검증된 Google identity와 Auth 이메일 일치, 공개 Google 가입 트리거/접근 검사 확인. 수동 등록으로 우회하지 않음 |
| 회원가입 비활성화 | Supabase Auth의 Allow new users to sign up 활성화 |
| Google 가입/로그인 실패 | Auth 로그와 콜백 URI/제공자 설정 확인. 현재 흐름에는 인증 메일/SMTP가 필요하지 않음 |
| REST 401/403 | URL/공개 키·세션, 검증된 Google identity, RLS 및 자동 등록 상태 확인 |
| REST 404 / schema cache | schema.sql이 올바른 프로젝트에 적용됐는지 확인 |
| 브라우저 접속 안 됨 | npm start 실행, 포트 충돌이면 PORT 변경 |
| GH Pages 빈 화면 | dist 루트 배포 및 상대 경로 확인 |
| 재접속 데이터 없음 | 체험/실계정 모드가 다른지 확인 |

## F. 백업 및 보안

- JSON 내보내기를 정기적으로 안전한 저장소에 보관합니다. `20261223041632_atomic_backup_restore.sql` 적용 후 설정에서 기존 v1 파일을 검증·미리보기·병합 복원할 수 있습니다. DB 전체/Auth 계정 백업과 동등하지 않으며 서버 자동 백업의 별도 SQL/Edge 배포와 endpoint 지정은 [자동 백업 운영 문서](AUTOMATIC_BACKUPS.md)를 따릅니다. 현재 운영에는 적용했습니다. 시점 복원은 제공하지 않습니다.
- Supabase 무료 플랜의 백업/중지 및 저장 한도를 공식 페이지에서 확인. 20년 운영을 보장하지 않습니다.
- 실제 데이터는 브라우저 메모리와 Supabase에 저장되며 토큰은 기본 탭의 sessionStorage, 개인 기기 로그인 유지 동의 시 localStorage에 보관됩니다. PWA·푸시는 별도 [마이그레이션/Edge/기기 검증](PWA_PUSH_GUIDE.md)이 필요하며 현재 운영 서버 초기화는 완료했습니다. 로그인 중인 탭을 공용 PC에 방치하지 마세요. 다중 탭 및 장기 세션 관리 고도화는 후속 개발.
- CSP, 텍스트 이스케이프, 허용 목록 및 RLS를 적용했지만 전문 보안 감사를 수행한 것은 아닙니다.

공식 참고: https://supabase.com/docs/guides/database/postgres/row-level-security · https://supabase.com/docs/guides/getting-started/api-keys · https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
