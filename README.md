# Dayweave · 데이위브

**Better days, together.** 개인의 하루와 소중한 사람들의 일정을 함께 기록하는 플래너입니다. 기존 My Life Planner에서 이름과 외관을 변경했으며 저장소·배포 경로·기존 데이터와 백업 형식은 유지합니다. 패키지 버전은 `0.1.0`입니다.

**[운영 앱 열기](https://son-jw.github.io/my-life-planner/)** · [사용 안내](docs/USER_GUIDE.md) · [보안 점검 결과](docs/SECURITY_REVIEW_2026-12-24.md)

후속 [보안 보완 및 남은 항목](docs/SECURITY_HARDENING_2026-12-24.md): 백업/비밀정보 커밋 검사, 배포 산출물 검사, Actions 권한 축소·커밋 고정, Referrer 정책과 프레임 내 앱 실행 차단을 적용했습니다. 승인 후 운영 이메일 제공자를 OFF로 변경했고 Google 로그인·기존 계정·세션·데이터·푸시 구독 보존을 확인했습니다.

현재 상태는 **2026-12-29 할 일별 알림 시간·로컬 복구 검증** 기준이며 보안 코드 배포는 main `f119c99`에 포함됩니다. 과거 문서의 개인 1계정 제한·이메일 가입·미구현 표기는 해당 릴리스의 기록입니다. 현재 인증 정책은 [공개 Google 가입](docs/auth/07_PUBLIC_GOOGLE_SIGNUP.md)과 [공통 OAuth 기반](docs/auth/08_MULTI_PROVIDER_FOUNDATION.md)을 함께 따릅니다.

할 일 작성·수정의 선택 알림 시각을 우선하고, 미지정이면 설정의 기본 시간(설정도 비우면 08:00)을 사용합니다. [할 일별 알림 안내](docs/TASK_REMINDER_TIMES.md).

## 제공 기능

12/29 후속: [로컬 복구·실제 Google/PC 푸시 검증](docs/LOCAL_DOCKER_RECOVERY.md)을 완료했습니다. [기기별 알림 시간 선택](docs/PUSH_TIME_SETTINGS.md)과 [할 일별 알림 시각·오전/오후 표시](docs/TASK_REMINDER_TIMES.md)를 운영에 적용했습니다. 할 일 시간 → 기기 기본 시간 → 미지정 시 08:00 순서로 적용합니다. 기존 데이터·구독·백업 예약과 외부 자동 예약 OFF를 유지합니다. [운영 반영 기록](docs/PUSH_TIME_RELEASE.md).

| 영역 | 기능과 범위 |
| --- | --- |
| 계정 | 누구나 Google로 자동 가입·로그인, PKCE 복귀, 세션 갱신·복원·로그아웃, 개인 기기 로그인 유지 선택 |
| 홈 | 오늘 할 일, 올해 목표 진행률, 다음 일정 D-Day, 기분·습관 |
| 일기 | 날짜별 제목·본문·감사·내일 다짐, 12종 기분, 수정·삭제 |
| 캘린더 | 연·월·주·일 조회, 개인 일정 작성·수정·삭제, 날짜별 일기·할 일 연결 |
| 할 일·목표 | ABC 우선순위·순서, 마감일·완료 필터, 목표 연결, 수동/연결 과제 기반 진행률 |
| 습관·회고 | 습관 활성/중지·주간 실천·취소, 월별 완료율·일기/습관 횟수·감정 통계 |
| 그룹 | 가족·친구 그룹, 1회용 초대, 멤버 관리, 공유 일정과 작성자/그룹장 권한 |
| 백업 | 개인 JSON 내보내기·미리보기·원자적 병합 복원, 매일 개인 서버 백업, 그룹장 전용 일정 백업·복원 |
| PWA·푸시 | Android/iPhone 홈 화면용 아이콘, 설치 manifest·서비스 워커, 한국시간 할 일별 알림 시각·기기 기본 시간(미지정 시 오전 8시) |
| 운영 점검 | 백업·아침 푸시 결과와 예약 실행 점검, 관리자 전용 상태 화면·실패/표시 미확인 푸시 알림 |
| 외관 | 생산성(`productivity`)·감성(`cozy`)·고양이(`cat`) 테마, 라이트·다크·시스템 모드, 계정별 로컬 저장 |

### 인증과 데이터 보호

- 운영 화면은 **Google 로그인만** 제공합니다. 이메일/비밀번호 가입·로그인, 카카오·네이버, 추가 계정 연결은 화면에서 비활성입니다. 카카오·네이버 공통 코드가 있어도 운영 이용은 별도 제공자 검증·활성화가 필요합니다.
- 서버는 허용 등록, 비익명·확인된 사용자, 활성 OAuth 제공자의 검증된 identity와 이메일 일치를 확인합니다. 클라이언트 플래그나 사용자 편집 metadata를 권한 근거로 삼지 않습니다.
- 개인 `goals/tasks/events/diary_entries/habits/habit_logs`는 UUID 소유권 RLS로 분리합니다. 관리자에게도 타인의 개인 기록을 조회하는 예외는 없습니다.
- 그룹에는 **공유 캘린더에 직접 등록한 일정만** 공유합니다. 개인 일기·목표·할 일은 자동 공유하지 않습니다. 전체 그룹 백업은 현재 그룹장만 관리합니다.
- Supabase의 이메일 제공자는 **OFF**, Google 제공자와 신규 Google 가입은 **ON**입니다. 이메일 가입·비밀번호 로그인·이메일 OTP의 서버 거부와 실제 Google 로그인을 확인했습니다. 카카오·네이버는 계속 비활성이며 [설정 검증과 남은 제약](docs/SECURITY_HARDENING_2026-12-24.md)을 참고하세요.

### 백업과 복원

- **개인 수동 백업:** 설정에서 JSON 내보내기/가져오기. 기존 `my-life-planner/v1`, 최대 10MB·10,000개 기록입니다. 현재 계정에 없는 기록만 한 트랜잭션으로 추가하고 기존 내용은 유지합니다. 전체 교체·시점 되돌리기·Auth 계정 복원은 제공하지 않습니다.
- **개인 서버 백업:** 매일 한국시간 03:00 실행, 실패 시 03:15/30/45 재시도, 최근 성공 파일 7개 보관. 본인 전용 비공개 Storage/RLS를 사용합니다. **일반 설정 화면의 서버 백업 관리 카드는 숨겨져 있습니다.** 예약·보관·본인 접근 권한은 유지하며 운영 집계 점검은 관리자 전용 설정 화면과 관리 연결에서 수행합니다.
- **그룹 백업:** 별도 `dayweave/group-calendar-v1` 형식입니다. 그룹장이 수동 생성·다운로드·미리보기·복원하며 매일 03:15 자동 실행(03:20/25 재시도), 최근 스냅샷 7개 보관. 활성 일정의 최신 내용은 유지하고 삭제 일정 복구·충돌 검사를 수행합니다. 개인 복원과 동작이 다릅니다.
- JSON에는 개인 기록 또는 공유 일정·작성자 식별자가 포함됩니다. GitHub에 올리지 말고 안전한 별도 위치에 보관하세요. 같은 프로젝트의 서버 백업은 프로젝트 전체 유실에 대비한 외부 사본을 대신하지 않습니다.

[개인 복원](docs/BACKUP_RESTORE.md) · [자동 백업 운영](docs/AUTOMATIC_BACKUPS.md) · [그룹 백업](docs/GROUP_BACKUPS.md)

외부 암호화 백업은 DB/Auth·그룹 권한·Storage 파일을 별도 restic 저장소에 보관하는 **관리자 전용 운영 도구**이며 기존 앱 백업과 분리됩니다. B2 실제 백업과 격리 DB 복원(63개 테이블·접근24검사)을 완료했고, 별도 로컬 Docker에서 Storage12개 파일의 API 재적재/다운로드와 사용자별 HTTP 격리를 검증했습니다. 실제 기존 Google 계정 UUID·세션 갱신·다운로드 권한과 새 PC 푸시 발송·표시·클릭(2/2/2)을 확인했으며 외부 예약은 비활성입니다. [운영 기록](docs/EXTERNAL_BACKUP_RELEASE.md) · [격리 DB 복원](docs/EXTERNAL_RESTORE_DRILL.md) · [로컬 Docker 서비스 복원](docs/LOCAL_DOCKER_RECOVERY.md).

선택 저장소는 **Backblaze B2**입니다. 외부 자동 예약은 **OFF**이며, 활성화 시 매일 암호화 백업/구조 검사와 매월 1일 최신 사본 다운로드 검증으로 외부 전송을 줄이도록 구성되어 있습니다. 실제 예약 실행은 미검증입니다. 무료 사용량은 계정 전체 기준이며 무조건 무료를 보장하지 않습니다. [가입·버킷·Secrets 준비](docs/BACKBLAZE_B2_SETUP.md).

12/28의 [격리 DB 복원](docs/EXTERNAL_RESTORE_DRILL.md) 이후 12/29 [로컬 Supabase 서비스 복구 검증](docs/LOCAL_DOCKER_RECOVERY.md)에서 실제 Google 로그인·Storage API·PC 푸시까지 확인했습니다. 최신 알림 필드를 포함한 별도 네이티브 합성 dump/restore도 30개 테이블·17검사를 통과했습니다. 실제 운영 장애 전환·시점 복구와 iPhone 실기기 검증은 남아 있습니다.

### 설치와 알림

운영 주소를 브라우저에서 열어 홈 화면에 추가할 수 있습니다. 기존 PWA의 `id/scope/start_url=./`와 Pages 하위 경로는 유지합니다. iPhone용 자산 제공과 실제 iOS 설치·푸시 검증은 구분합니다.

설정에서 알림 권한에 동의하고 **이 기기 알림 켜기**를 선택합니다. 오늘까지 마감된 미완료 개인 TODO가 있으면 한국시간의 할 일 지정 시각 → 기기 기본 시간 → 미지정 시 08:00 순서로 발송합니다. 시각은 오전·오후를 함께 표시합니다. TODO별 미리보기는 기본 OFF이며 ON 항목의 제목·메모 일부는 잠금 화면에 표시될 수 있습니다. 테스트는 기기별 하루 5회·최소 1분 간격입니다. 만료된 구독은 명시적 재연결 시 새로 구독합니다.

실제 Android 수신과 서버 표시 응답을 확인했습니다. OS 절전·권한·네트워크·서버 중단에 따라 정각 도착은 보장되지 않습니다. 서비스 워커는 공개 오프라인 안내 자원만 캐시하며 개인 기록·인증·백업 응답은 캐시하지 않습니다. **오프라인 기록 편집·동기화는 제공하지 않습니다.**

[PWA·푸시 안내](docs/PWA_PUSH_GUIDE.md) · [TODO 미리보기](docs/TODO_PREVIEW_RELEASE.md) · [브랜드·테마·PWA 계약](docs/DAYWEAVE_REBRAND.md)

관리자 설정의 **운영 상태 점검**은 백업을 04시 이후, 푸시를 08시 25분 이후 확인합니다. 문제는 기존 관리자 알림 기기로 보내며 개인 기록 내용은 포함하지 않습니다. 일반 사용자에게는 표시되지 않습니다. 전체 Supabase 중단은 내부 감시만으로 통보할 수 없습니다. [동작·검증·한계](docs/OPERATIONS_MONITOR.md).

## 로컬 실행

Node.js **22 이상**과 npm이 필요합니다. 저장소를 복제하거나 ZIP을 푼 프로젝트 루트에서 실행합니다.

```powershell
npm ci
npm test
npm run security:check
npm start
```

`http://127.0.0.1:8080`에서 **체험 모드 시작**을 선택합니다. 포트 충돌 시 `$env:PORT='8765'` 설정 후 `npm start`로 실행합니다. `start.cmd`도 사용할 수 있습니다. ES modules 때문에 HTML 파일을 `file://`로 직접 여는 방식은 지원하지 않습니다.

체험 데이터는 localStorage에 저장되며 Supabase와 분리됩니다. 실제 개인정보를 넣지 마세요. 자동 클라우드 이전은 없으며 JSON 가져오기는 파일 내용을 현재 계정에 복사합니다.

개발용 커밋 전 검사는 `git config --local core.hooksPath .githooks`로 설치합니다. 기존에 다른 hooksPath가 있다면 덮어쓰지 말고 해당 훅에 `npm run security:staged`를 통합하세요. CI는 훅 설치 여부와 관계없이 소스와 빌드 산출물을 검사합니다. 패턴 기반 검사이므로 모든 비밀정보를 탐지한다는 보장은 없으며, 개인 백업은 저장소 밖에 보관해야 합니다.

### Supabase 연결

`site/src/config.example.js`를 `site/src/config.js`로 복사하고 프로젝트 URL과 **publishable key**만 입력합니다. 로컬 설정 파일은 Git에서 제외됩니다. `.env.example`은 설명용이며 자동으로 로드되지 않습니다.

```js
export const config = Object.freeze({
  supabaseUrl: 'https://YOUR_PROJECT.supabase.co',
  supabaseKey: 'sb_publishable_YOUR_KEY',
  accountDeletionEnabled: false,
  googleOnly: true,
  privateGoogleOnly: false,
  authProviders: ['google'],
  accountLinkingEnabled: false
});
```

브라우저 설정은 공개됩니다. **`service_role`, `sb_secret_`, OAuth Client Secret, VAPID 개인키를 넣지 마세요.** 세션은 기본 sessionStorage, 로그인 유지에 동의한 개인 기기는 localStorage를 사용합니다. 공용 기기에서는 로그인 유지를 선택하지 말고 사용 후 로그아웃하세요.

## 배포와 서버 준비

기존 운영 프로젝트에는 초기화 SQL이나 과거 정책을 다시 실행하지 마세요. 새 프로젝트를 구성할 때만 다음 순서를 따릅니다.

1. PostgreSQL 15 이상에서 `supabase/schema.sql`을 한 번 적용하고 `supabase/migrations/`를 이름순으로 **현재 마지막 `20261228015829_operations_test_quota.sql`까지** 적용합니다. pg_cron/pg_net 등 선행 조건은 기능별 운영 문서를 확인합니다.
2. Google OAuth·신규 가입을 설정하고 익명 로그인은 끕니다. Google 콘솔 callback은 Supabase가 표시하는 `/auth/v1/callback`, 앱 복귀 주소는 앱 루트입니다. 로컬 인증 시 실제 로컬 주소도 Supabase의 허용 Redirect URLs에 등록합니다.
3. 자동 백업·푸시·그룹에는 별도 Edge Functions와 서버 endpoint/스케줄 설정이 필요합니다. **Pages 빌드는 SQL과 Edge를 배포하지 않습니다.** 기존 운영 버전은 `todo-push v3`, `family-groups v2`, `daily-backup v1`, `group-backups v1`, `ops-alerts v2`입니다.
4. 사용자 사이의 개인·그룹·백업 접근 경계와 미인증 차단을 검증한 후 실제 기록을 입력합니다. 카카오·네이버·계정 연결·회원 탈퇴는 별도 검증 및 활성화 대상입니다.

**운영 마이그레이션 버전은 로컬 파일 시각과 다릅니다.** 예: 운영 `20261224062650_oauth_provider_foundation` ↔ 로컬 `20261224020000_oauth_provider_foundation.sql`. 이름·내용·적용 상태를 대조하고 누락분만 적용하세요. 이력 정리 없이 전체 `supabase db push`를 실행하면 중복 적용할 수 있습니다.

GitHub Pages는 `.github/workflows/deploy.yml`에서 Node 22로 테스트·빌드 후 `dist/`만 배포합니다. `main` push와 수동 실행은 배포를 유발하며 PR은 빌드만 수행합니다. Actions Repository **Variables**의 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`가 필요합니다. Secrets나 Environment에만 넣은 값은 현재 build 작업에서 읽지 못합니다.

현재 workflow는 아래 OAuth 플래그를 고정하며 회원 탈퇴 변수는 미설정/false로 유지합니다. `GOOGLE_ONLY`는 비밀번호 진입 차단 호환 플래그이고 OAuth 버튼은 `AUTH_PROVIDERS`가 결정합니다.

```text
AUTH_PROVIDERS=google
ACCOUNT_LINKING_ENABLED=false
GOOGLE_ONLY=true
PRIVATE_GOOGLE_ONLY=false
ACCOUNT_DELETION_ENABLED=false
```

`npm run build`는 shell 환경 변수 또는 로컬 `config.js`를 사용하고 설정이 없으면 체험용 예제를 만듭니다. 두 공개 환경 변수 중 하나만 지정하면 실패합니다. `npm run verify:build`는 유효한 공개 Supabase 설정을 요구합니다.

[설치·배포 상세](docs/DEPLOY_GUIDE.md) · [Google 콘솔 안내](docs/GOOGLE_LOGIN_GUIDE.md) · [OAuth 확장·이력 대응](docs/auth/08_MULTI_PROVIDER_FOUNDATION.md)

## 검증

```powershell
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
npm run test:operations
npm run build
npm run verify:build
```

Node 단위 테스트는 현재 125개입니다. SQL 10개 실행 항목은 **임시 PGlite PostgreSQL과 Auth/Storage/네트워크 모의 환경**을 사용하며 운영 DB를 수정하지 않습니다. `test:owner`는 과거 개인 정책의 회귀 검사이고 현재 운영 정책은 공개 Google 가입입니다. 성공 결과만으로 실제 Google 동의·로그인이나 알림 전달을 증명하지 않습니다.

브라우저 스크립트는 `tests/*browser_test.py`와 `tests/auth_providers_browser_test.mjs`입니다. Python/Playwright 또는 JS Playwright와 Chromium이 별도로 필요합니다. JS 테스트는 빌드된 `dist/`를 사용하며 `MLP_PLAYWRIGHT_MODULE`·`MLP_CHROMIUM`으로 설치 경로를 지정할 수 있습니다. 실제 렌더링·PKCE SDK를 사용해도 외부 인증 응답은 모의입니다.

이전 운영 릴리스의 실제 Google 로그인·개인/백업·그룹 검증 기록과 이번 읽기 전용 점검은 문서에서 구분합니다. 최신 배포의 새 Google 계정 동의·로그인 완료는 대행하지 않았습니다. Android 재등록 후 테스트 알림은 2026-12-24 06:37 UTC 발송·표시 응답을 확인했으며 추가 발송은 하지 않았습니다. iOS 실기기 및 정규 08시의 지속 수신은 별도 확인 대상입니다.

[기능별 검증 기록](docs/TEST_REPORT.md) · [이번 점검·한계](docs/SECURITY_REVIEW_2026-12-24.md) · [기존 CI·Pages 성공](https://github.com/son-jw/my-life-planner/actions/runs/51528286440)

## 구조와 제약

```text
site/                   정적 HTML/CSS/ES modules, 아이콘·테마·PWA
  src/                  화면, 순수 계산, 저장소, OAuth, 개인/그룹 백업
supabase/               기본 스키마, 마이그레이션, Edge Functions, 검증 SQL
scripts/                로컬 서버, Auth SDK 번들, dist 빌드·검증
tests/                  Node, 임시 PostgreSQL, 브라우저 회귀
docs/                   사용자·배포·설계·릴리스·보안 기록
.github/workflows/      CI 및 Pages 배포
```

공식 Supabase Auth SDK는 고정 버전으로 로컬 번들링합니다. 브라우저 → Auth/PostgREST/RLS 경계와 서버 역할 전용 Edge/RPC 경계를 유지합니다. [구조·확장 설계](docs/ARCHITECTURE.md)를 참고하세요.

현재 미제공 기능은 채팅, 사진 업로드, 가계부·자산, 커리어·이력서·AI, 계층형 목표/프로젝트, 자동 반복·이월, 자유 스티커 배치, 주·연간 회고 작성, 계정 간 데이터 병합·연결 해제, 시점 복원, 오프라인 동기화입니다. 외부 백업 자동 예약은 구현되어 있지만 운영 활성화 전입니다. 대량 데이터 전체 로딩 성능과 개인 기록의 다중 기기 동시 편집 충돌 처리도 추가 과제입니다.

프로젝트 중지·할당량·장애 동안 예약 백업과 알림은 멈출 수 있습니다. 장기 보존·상시 가동을 보장하지 않으며 중요한 JSON 사본은 외부에도 보관하세요. RLS·CSP·입력 검증과 이번 점검은 전문 침투 테스트나 모든 경로의 안전성 보장을 대신하지 않습니다.
