# Dayweave · 데이위브 — v0.1.0

Dayweave는 기존 My Life Planner의 리브랜딩입니다. **Better days, together.** [브랜드·테마 구현 및 검증](docs/DAYWEAVE_REBRAND.md)을 참고하세요. 저장소·배포 경로·기존 데이터 계약은 유지합니다.

현재 정책은 **누구나 Google로 계속하기를 눌러 자동 가입·로그인**하는 방식입니다. 기존 관리자 계정과 데이터는 보존하며 각 사용자는 자기 기록만 읽고 수정·삭제할 수 있습니다. 이메일/비밀번호 가입과 추가 identity 연결은 운영 화면에서 제공하지 않습니다. [현재 적용·검증 상태](docs/auth/07_PUBLIC_GOOGLE_SIGNUP.md)를 따릅니다.

프랭클린 플래너 방식의 개인용 성장 다이어리. 2027년부터 기록하되 연도 제한 없이 사용합니다.

## 1. 즉시 체험 (Windows 11)

1. ZIP을 풀고 `my-life-planner` 폴더를 VS Code에서 엽니다.
2. Node.js 22 이상이 설치되어 있는지 확인합니다: `node -v`.
3. 터미널에서 다음 명령을 실행합니다. 고정된 SDK·빌드·테스트 의존성을 설치합니다.

```powershell
npm ci
npm test
npm start
```

4. 브라우저에서 `http://127.0.0.1:8080` 을 열고 **체험 모드 시작**을 선택합니다. 포트가 사용 중이면 PowerShell에서 `$env:PORT='8765'; npm start` 로 실행합니다.
5. 체험 데이터는 localStorage에 저장됩니다. 실제 개인정보는 입력하지 마세요. 체험 모드는 Supabase와 완전히 분리되며 자동 이전되지 않습니다.

`start.cmd`를 더블클릭해도 됩니다. HTML 파일을 직접 더블클릭하는 file:// 실행 방식은 ES modules 때문에 지원하지 않습니다.

## 2. 실제 Supabase 계정으로 사용

- Supabase 프로젝트 생성 → SQL Editor에서 `supabase/schema.sql` 실행(새 프로젝트, PostgreSQL 15+). 이미 생성한 테이블에는 재실행하지 않습니다.
- 신규 프로젝트는 `supabase/migrations/`를 시간순으로 적용하고 마지막 `public_google_signup` 정책까지 적용합니다. 기존 운영 프로젝트는 이미 적용된 이력을 확인하고 누락된 새 마이그레이션만 적용합니다. 이전 개인 정책이나 이메일 가입 정책을 마지막에 다시 실행하지 않습니다.
- Authentication에서 Google Provider와 신규 가입을 허용하고 익명 로그인은 끕니다. 현재 프로젝트의 Google 관리자 설정은 반복하지 않습니다. 다른 Google Cloud 프로젝트를 새로 연결할 때는 [Google 로그인 가이드](docs/GOOGLE_LOGIN_GUIDE.md)를 참고합니다.
- Google 인증을 마치면 Auth가 계정을 만들고 검증된 Google identity를 확인한 DB 트리거가 자동 등록합니다. 별도 이메일 가입이나 수동 허용 목록 등록은 필요하지 않습니다. 기존 관리자도 다른 사람의 기록을 읽는 우회 권한은 없습니다.
- 로컬에서는 `site/src/config.example.js`를 `site/src/config.js`로 복사하고 프로젝트 URL과 **publishable key**를 입력합니다. 실제 설정 파일은 Git에서 제외됩니다. GitHub Pages는 Actions의 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` 변수를 사용합니다. `service_role` 또는 `sb_secret_` 키를 절대 넣지 마세요.
- 더 자세한 배포 절차는 [배포 가이드](docs/DEPLOY_GUIDE.md)를 참고하세요.

## 3. 기능 범위

가족·친구 그룹 생성·1회용 초대·수락·멤버 관리와 [그룹 공유 캘린더](docs/GROUP_CALENDAR.md), [그룹장 전용 자동 백업·복원](docs/GROUP_BACKUPS.md)을 제공합니다. 개인 기록은 본인만 볼 수 있으며 그룹 캘린더에 직접 등록한 일정만 공유합니다. 채팅은 후속 단계입니다. [그룹 사용법](docs/FAMILY_GROUPS.md)을 참고하세요.

| 제공 기능 (v0.1) | 상세 |
|---|---|
| 계정 | Google 자동 가입·로그인(PKCE), 검증된 Google identity 자동 등록, 사용자별 데이터 분리, 세션 갱신·복원 및 로그아웃 |
| 홈 | 오늘 할 일, 올해 목표 평균, 다음 일정 D-Day, 기분, 습관 |
| 일기 | 날짜별 제목/본문/감사/내일 다짐, 12종 감정 스티커, 수정·삭제 |
| 캘린더 | 연/월/주/일 조회, 일정 CRUD, 날짜별 일기 및 할 일 연결 |
| 투두 | ABC 및 순서, 마감일, 목표 연결, 완료/미완료 필터, 수정·삭제 |
| 성장 목표 | 목표 분류, 기간, 수동 또는 연결 과제 기반 진행률 |
| 습관 | 활성/중지, 시작일, 주간 실천, 기록 취소 |
| 회고 | 월별 할 일 완료율, 일기/습관 횟수, 감정 통계 |
| 설정 | 생산성·감성·고양이 테마와 라이트·다크·시스템 모드, 계정별 로컬 저장, 수동 JSON 백업·병합 복원, 체험 초기화. 서버 자동 백업은 백그라운드 유지 |

**홈 화면 앱·푸시:** 설치용 manifest/아이콘·서비스 워커·안전한 오프라인 안내와 한국시간 08시 개인 TODO 푸시를 구현했습니다. 설정에서 기기별 수신 동의/해제·테스트·발송 및 표시 응답을 확인합니다. 개인 기기 로그인 유지도 선택할 수 있습니다. 실제 휴대폰 수신과 서버/모의 테스트 범위는 [PWA·푸시 안내](docs/PWA_PUSH_GUIDE.md)에 구분합니다. 오프라인 편집/동기화는 제공하지 않습니다.

**후속 버전:** 그룹 초대·공유 일정·채팅, 커리어/학력/자격, 가계부/예산/자산/저축, 여행, 사진 갤러리, 사용자 정의 게시판, 이력서/자기소개서 및 AI, 계층형 목표/프로젝트, 자동 반복/이월, 자유 스티커 배치, 주·연간 회고 작성, 외부 백업·시점 복원, 오프라인 동기화. 모든 기능을 개발한 완성판이 아닙니다.

## 4. 구조

```text
my-life-planner/
  site/                  정적 사이트 (그대로 배포 가능)
    index.html
    src/                 app.js 화면/이벤트, core.js 계산, store.js 저장, config.js 설정
    assets/              CSS와 자체 제작 SVG 고양이 12종
  supabase/              스키마, 허용 사용자 설정, RLS 확인 SQL
  scripts/               로컬 HTTP 서버 / 배포 빌드
  tests/                 Node 테스트, 선택적 Playwright 브라우저 테스트
  docs/                  배포, 사용, 설계, 검증, 확장 계획
  .github/workflows/     GitHub Pages 자동 빌드 및 배포
```

## 5. 주의사항 / 설계 변경

- 승인된 MVP 범위에 집중했습니다. **ES modules + CSS + Supabase REST/Auth**를 사용하며 Google OAuth용 공식 Auth SDK는 로컬 번들로 배포합니다. 빌드에는 `npm ci`가 필요합니다. 추후 프레임워크 전환은 화면과 데이터 접근 모듈 경계를 유지한 채 진행합니다.
- Google 자동 가입·로그인·세션 갱신, 운영 DB RLS/실제 두 계정의 데이터 분리와 Pages 배포를 검증했습니다. 각 기능의 모의/운영 검증 범위는 [검증 보고서](docs/TEST_REPORT.md)를 확인하세요.
- GitHub Pages의 웹 UI/소스는 공개될 수 있습니다. 개인 데이터는 절대 GitHub에 커밋하지 않습니다. RLS 및 허용 계정 검증 전 실제 개인정보를 입력하지 마세요.
- 무료 요금제의 사용량 제한 및 프로젝트 일시 중지 정책은 변경될 수 있습니다. 정기적으로 백업을 보관하세요. 설정에서 v1 JSON을 검증·미리보기 후 현재 계정에 없는 기록만 병합 복원할 수 있습니다. 매일 서버 자동 백업은 최근 7개를 보관하며 설정에서 상태·다운로드·복원을 제공합니다. 덮어쓰기는 제공하지 않습니다. [사용 방법](docs/USER_GUIDE.md#json-백업과-복원)을 참고하세요.
