# Dayweave 리브랜딩 · 3종 테마 구현 기록

이 릴리스는 사용자가 승인한 **Pages와 todo-push Edge 운영 배포** 대상입니다. DB 스키마·계정·OAuth 관리자 설정은 변경하지 않습니다. 아래 구현 검증과 실제 기기 확인을 구분합니다.

## 분석과 단계

기존 앱은 프레임워크 없이 HTML/CSS/ES modules와 Supabase Auth/PostgREST를 사용합니다. 단일 app.js가 화면을 구성하고 core/store와 그룹 캘린더 모듈은 분리되어 있습니다. 기존 `mlp.theme`는 계정 구분 없는 light/dark 값이며 캐릭터·기분 SVG 12종을 사용합니다. GitHub Pages 하위 경로, PKCE, private 그룹/공유 일정, 오전 8시 개인 TODO 푸시와 공개 자원만 캐시하는 SW가 있습니다.

구현은 ① 노출 명칭/메타/원본 아이콘 ② 독립된 테마/모드 상태와 토큰 ③ 공통 화면·기분 표시 이식 ④ 계정 분리/접근성/PWA·업무 회귀 순으로 진행했습니다. DB 마이그레이션이나 새 런타임 의존성은 없습니다. 기존 AGENTS.md의 데이터·권한·한국어·모바일 원칙을 유지하며, 팔레트는 이번 사용자가 확정한 브랜드 지침을 따릅니다.

## 브랜드·원본 자산

- 표시 이름: **Dayweave · 데이위브**, 슬로건 **Better days, together.** 로그인, 사이드바, 모바일 헤더, 설정 버전, 문서·탭 제목·설명·공유 메타·오프라인 화면·알림 fallback 및 푸시 서버 소스에 적용했습니다.
- 이미지 원본은 `Dayweave_Branding_Package.zip` 안의 `dayweave-source.png`입니다. `site/assets/brand/dayweave-source.png`에 바이트 그대로 보존했습니다. 1254×1254 RGB, SHA-256 `fb3db411d0d3a0befac17ff1587556bedde6e3bcc6fb51978b47c62b76466659`.
- `scripts/build-brand-icons.py`는 원본을 재그리거나 벡터화하지 않고 Pillow로 비율을 유지해 PNG만 생성합니다. 이미 생성된 PNG가 제품 자산이므로 Python/Pillow는 앱 실행·일반 npm build에 필요하지 않습니다. 재생성할 때 Pillow가 설치된 Python으로 `python scripts/build-brand-icons.py`를 실행합니다.
- `site/assets/icons/`: 일반 192/512, 별도 마스커블 192/512, Apple 180, PNG favicon 32. 원본의 네이비·화이트·민트 심볼을 유지합니다. 마스커블은 원본을 84%로 중앙 배치해 배경을 끝까지 채우고, 심볼의 모든 밝은 색 픽셀이 반지름 40% 원 안에 들어가는지 검사했습니다. SVG 원본이나 가짜 SVG는 만들지 않았습니다.

## 테마와 모드

`site/src/appearance.js`는 외부 네트워크나 Auth/업무 데이터를 읽지 않는 head의 blocking 로컬 스크립트입니다. 초기 스타일 전 적용으로 깜빡임을 줄입니다. 모듈 화면/개인/공유 일정 구조는 복제하지 않았습니다.

| 상태 | 값 |
|---|---|
| 디자인 테마 | productivity(생산성), cozy(감성), cat(고양이) |
| 컬러 모드 | light, dark, system |
| 루트 적용 | data-design-theme=선택 테마, data-color-mode=선택 모드, 기존 data-theme=해석된 light/dark |
| 기본값 | productivity + system |

`site/assets/themes.css`가 6개 조합을 정의합니다. 기존 `--bg/--side/--panel/--panel2/--paper/--text/--muted/--accent/--accent2/--primary/--primaryText/--line`을 재사용하고 success/warning/danger/focus-ring, 이벤트 태그, hero, radius 토큰을 추가했습니다. 직접 지정된 보라색 hero·로그인·진행률·모달 배경도 토큰으로 이식했습니다. 실제 사용자 지정 일정 색상 필드는 현재 앱에 없으며 업무 데이터는 변환하지 않았습니다.

고양이 테마만 기존 캐릭터를 표시합니다. 다른 테마의 기분 선택·일기·회고·달력은 텍스트 배지와 기존 기분 이름/선택 상태를 제공하며 기분 데이터 자체는 변경하지 않습니다. 브랜드 아이콘은 모든 테마에서 동일합니다. 설정 카드에는 색 미리보기·선택 체크·aria-pressed, 모드 버튼에는 독립된 선택과 현재 해석 결과 안내가 있습니다. 키보드 포커스를 확인했습니다. 테마 변경은 루트 속성/설정 표시만 변경하므로 미저장 일기나 열린 모달을 다시 생성하지 않습니다.

테마를 추가하려면 appearance.js의 허용 목록과 app.js의 설정 카드, themes.css의 light/dark 토큰, 색 대비/브라우저 검증표를 함께 추가합니다. 색 대비 테스트가 기본 팔레트를 합성해 주요 텍스트/보조 텍스트/강조/상태/CTA/태그의 4.5:1, 포커스/일반 테두리의 3:1을 확인합니다. 모든 보조 기술·모든 OS의 완전한 접근성 감사와 동등한 검증은 아닙니다.

## 기존 설정과 계정 분리

- 계정별 로컬 키: `mlp.appearance.v1.user:<UUID>`, 체험은 `.demo`, 로그인은 `.guest`. 레코드는 version/theme/colorMode만 저장합니다. 서버 동기화는 추가하지 않았습니다.
- 기존 `mlp.theme` light/dark는 삭제·덮어쓰지 않습니다. 계정 정보가 없던 전역 설정이므로 최초 로그인 계정에 한 번 인계하며 `.legacy-owner`로 귀속을 기록합니다. 이후 다른 계정은 새 기본값을 사용합니다. 로그인과 체험에서도 기존 모드를 보존합니다.
- 로그아웃은 guest, 계정 전환은 해당 UUID의 설정을 적용합니다. 현재 탭의 마지막 scope는 sessionStorage에 저장해 재방문/오프라인 안내에 마지막 유효한 외관을 적용합니다. 세션이 복원되지 않으면 로그인 화면은 guest로 전환합니다. 테마가 접근 권한을 결정하지 않습니다.
- system은 OS 변경 이벤트를 즉시 반영하되 저장값은 system으로 유지합니다. 명시적 light/dark는 OS 변경으로 덮어쓰지 않습니다. 같은 계정의 다른 탭 저장 이벤트도 반영합니다. 저장소 차단/실패 시 메모리로 동작하고 설정에서 영속 저장 실패를 표시합니다.
- 로그인 복원 중 hash 이동으로 빈 편집 화면이 먼저 노출되어 초안이 사라질 수 있는 타이밍 문제를 함께 보완했습니다. store는 초기 데이터 로드 후 화면에 공개합니다.

## 변경하지 않은 계약과 PWA

레포/폴더/운영 URL, OAuth redirect 및 SDK/session 키, Supabase 프로젝트·스키마·RLS·API, JSON `my-life-planner/v1`, 알림 tag/topic·VAPID·기기 구독·예약 시각은 유지합니다. 사용자 다운로드 파일명만 dayweave 접두사로 바꾸었습니다.

manifest의 **id/start_url/scope는 모두 기존 `./` 그대로**이며 SW 경로·scope와 `mlp-shell-` 캐시 접두사도 유지합니다. 기존 설치 앱의 정체성을 바꾸거나 SW를 unregister하지 않습니다. 아이콘 purpose any와 maskable을 분리했습니다. 온라인 index의 head 부트스트랩/CSS/모듈 URL은 빌드 버전으로 맞추며, 오프라인 문서의 공개 자원은 같은 빌드의 SW 캐시에서 제공합니다.

SW 설치는 cache:reload로 공개 자원을 새로 검증해 오래된 HTTP 캐시의 아이콘을 새 캐시에 고정하지 않습니다. SW는 공개 자원 7개(offline.html, offline.css, themes.css, appearance.js, offline.js, 일반 아이콘 2개)만 캐시합니다. 개인/공유 일정·Auth/API 응답을 캐시하지 않으며 로컬 기록·세션·푸시 구독을 캐시 갱신 과정에서 삭제하지 않습니다. 오프라인은 마지막 외관을 적용한 연결 안내이며 기록 편집은 제공하지 않습니다. 연결 후 다시 열기는 현재 문서를 명시적으로 다시 요청합니다. 기존 hash가 같은 링크로는 오프라인 문서에 머물 수 있는 문제도 보완했습니다.

## 검증과 재현

`npm test` 75개, 운영 공개 설정을 사용한 `npm run build` / `npm run verify:build`, 아래 PostgreSQL 7종 통과. DB 테스트는 PGlite의 실제 PostgreSQL 엔진에 Auth/Storage/net 모의를 사용하는 일회성 DB이며 운영 DB를 수정하지 않습니다.

```text
npm run test:rls
npm run test:owner
npm run test:google-signup
npm run test:backup
npm run test:daily-backup
npm run test:push
npm run test:groups
```

Chrome: appearance_browser_test.py(6개 조합 데스크톱/모바일, 레거시/OS/재방문/2계정/로그아웃, 키보드, 미저장 초안, 테마 전환이 푸시 권한/등록/해제 요청을 만들지 않음), 기존 browser/signup/oauth/backup/pwa/groups/group_calendar 테스트 통과. 인증/그룹/Storage/푸시 API는 모의이며 실제 Google 계정 인증이나 푸시 전달의 증거가 아닙니다. 실제 SW/manifest/오프라인/하위 경로/저장소/브라우저 렌더링을 사용했습니다. `MLP_CHROMIUM`으로 Chrome 경로, `MLP_SCREENSHOTS`로 미리보기 출력 폴더를 지정할 수 있습니다. browser_test.py는 로컬 개발 서버 또는 MLP_URL이 필요하고 나머지는 자체 임시 서버를 사용합니다.

## 운영 반영과 실제 기기 확인

1. Pages와 todo-push Edge 소스 두 곳에 Dayweave를 반영합니다. 기존 endpoint·verify_jwt=false와 함수 내부 인증 검사를 유지합니다. DB 마이그레이션이나 Google 관리자 설정 재실행은 필요하지 않습니다.
2. 기존 Android 설치를 삭제하지 않고 앱 업데이트 후 이름/아이콘·일반/마스커블 표시·설정 보존·Google 로그인·08시/테스트 푸시를 확인합니다. 설치된 앱의 이름/아이콘 갱신 시점은 브라우저/OS에 따라 다를 수 있습니다. iOS 홈 화면은 미검증입니다.
3. 실제 두 계정의 개인/공유 일정과 백업 확인은 배포 후 수행합니다. 이후 추가된 [그룹 공유 일정 백업·복원](GROUP_BACKUPS.md)은 개인 백업과 별도로 처리합니다.

## 승인된 운영 푸시 서버 검증

todo-push v3에 표시 제목만 Dayweave로 교체해 배포했습니다. 기존 배포 소스와 비교해 제목 두 문자열 외의 차이가 없음을 확인했습니다. 기존 소유자에게 연결된 활성 기기 한 대로 정상 테스트 RPC의 제한을 지켜 테스트 알림 한 건을 보냈고, 2026-12-24 09:53:36 KST 발송 후 09:53:39 KST 기기 표시 응답(displayed)을 확인했습니다. 실제 잠금 화면의 모양·클릭 이동은 사용자 확인 대상입니다.

배포 전후 계정·관리자·개인 6개 테이블·그룹/멤버/초대/공유 일정·Google identity·구독 바인딩·VAPID 구성·예약 Cron·Auth 함수·개인 RLS 지문이 동일합니다. 테스트 작업의 발송/표시 상태만 정상 갱신됐습니다. Pages는 main 반영 시 기존 CI의 Node/DB 7종/build 검증 후 배포하며 운영 주소에서 새 manifest/하위 경로/외관과 OAuth 시작 경로를 확인합니다.
