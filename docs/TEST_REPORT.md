# v0.1.0 검증 보고서

## 2026-12-28 열린 앱의 관리자 알림 이동

사용자는 닫힌 앱에서 알림 클릭→설정 이동을 확인했으므로 열린 앱 재사용 경로를 보완했다. Node **101/101**, 모바일 Chromium의 실제 서비스 워커/WindowClient/MessageChannel로 기존 홈·투두→설정의 DOM 반영과 문서 새로고침 없음, 일반 TODO 역방향 이동, 이전 화면 query fallback, 미저장 일기·편집창 보존, 세션·데이터 유지, OAuth 제공자 브라우저 회귀와 운영 공개 설정 build/verify:build를 검증했다. 알림 클릭 이벤트·Auth/API는 합성이다. 일반 사용자 권한은 그대로이며 DB/Edge 재배포는 필요 없다. 실제 Android에서 열린 앱 상태의 클릭은 새 워커 적용 후 별도 사용자 확인이 필요하다. [상세](OPERATIONS_MONITOR.md).

## 2026-12-28 관리자 테스트 하루 5회

승인된 정책 변경으로 기존 시험 사용량을 보존하며 한국 날짜 기준 5회/최소 1분 간격으로 변경했다. Node **98/98**, 운영 점검 SQL에서 이전 1회 보존·5회까지 허용·간격/6번째 거부·상태 응답·권한·실제 실패 알림 중복 방지 검증을 통과했다. 오늘 사용량 표시와 한도 도달 시 테스트 버튼만 비활성화하는 UI를 검증한다. 실제 새 알림의 수신/표시/이동 확인은 발송 후 별도 기록한다.

운영 재검증: 11:04:21 KST 새 요청 → 11:04:31 `displayed` 응답 기록. 관리자 실제 기기 표시 응답이 정상 도착했으며 사용량 2/5, 활성 기기 1개다. 기존 계정·개인/그룹 데이터·구독·키·예약/RLS 지문은 동일하다. 실계정 Chrome에서 새 사용량 화면과 기존 로그인 유지도 확인했다. 휴대폰에서 클릭 후 설정 화면이 열리는지는 별도 사용자 확인 대상이다. 추가 시험은 발송하지 않았다.

## 2026-12-28 관리자 알림 이동·표시 응답 호환 보완

기존 관리자 테스트의 실제 수신·클릭은 사용자 확인, 서버 상태는 `accepted`로 구분했다. 구버전 워커의 TODO 고정 이동/receipt 주소 제한과 일치해 호환 주소·서버 receipt 분기, 활성 워커 기능 확인과 업데이트 감지, 설정 이동·표시 응답 제한 재시도를 추가했다. 기존 TODO receipt 함수는 private 원본을 보존했고 관리자 응답은 기존 기기 상태를 수정하지 않는다.

Node **97/97**, 운영 점검 PostgreSQL 회귀(위조/교차 capability·만료·권한·기존 기기 보존 포함), 실제 모바일 Chromium의 구버전 워커 테스트 차감 방지→업데이트→기능 확인→요청 1건과 기존 세션/TODO 보존을 통과했다. 외부 인증/푸시는 모의다. 운영 실제 표시 응답은 새 기기 응답이 도착하기 전까지 미검증이며 기존 건을 수동 성공 처리하거나 테스트 한도를 초기화하지 않는다. [상세](OPERATIONS_MONITOR.md).

## 2026-12-28 운영 상태 점검·관리자 실패 알림

Node **95/95**, 임시 PostgreSQL **10종**(기존 9종 + 운영 점검), 모바일 Chromium 운영 카드 및 OAuth 제공자 회귀, 운영 공개 설정 build/verify:build, 보안 패턴 검사 통과. UI·OAuth의 외부 응답은 모의이며 실제 운영 검증과 구분한다.

운영에는 전용 `ops-alerts v1`, `operations_monitor` 마이그레이션, 5분 간격 점검 cron을 추가했다. 기존 세 cron과 백업/푸시 함수·사용자 구독·키는 변경하지 않았다. 첫 실제 점검은 개인 백업 2/2, 그룹 백업 1/1, 아침 푸시 1건 표시 확인으로 모두 정상이며 실패 알림은 생성하지 않았다. 기존 계정/identity·개인/그룹 데이터·푸시 구독/키·RLS 지문 일치를 확인했다. 실제 두 사용자 UUID의 service 역할 검증에서 관리자 집계 상태 조회 성공, 일반 사용자 조회/발송 거부를 확인했다. 새 public RPC는 anon/authenticated 실행 불가, private 4개 테이블 RLS 활성이고 신규 보안 advisor 경고는 없다.

실제 관리자 테스트 알림과 Pages 배포 후 확인은 [운영 점검 기록](OPERATIONS_MONITOR.md)에 별도로 기록한다. 실제 사용자 작업을 고의로 실패시키지 않는다.

## 2026-12-24 운영 이메일 인증 차단

명시적 승인 후 Email provider만 OFF로 저장했고 Google와 신규 가입 ON을 유지했다. 운영 API에서 이메일 가입·비밀번호 로그인·OTP 거부를 확인했다. 기존 Chrome 세션의 새로고침 복원, 새 탭의 기존 Google 계정 실제 로그인·콜백 정리, 기존 두 사용자의 authenticated 역할에서 본인 개인 기록/백업만 접근 가능한 RLS 검증을 통과했다. 저장 직후 기존 계정·identity·세션·개인/그룹 데이터·푸시 구독/키·예약 작업·정책 지문은 모두 동일했다. 새 로그인으로 생성된 세션은 보존 비교 이후의 의도된 결과다.

Node 단위 테스트 **92/92**, 운영 공개 설정을 사용한 build/verify:build, 소스·배포 산출물 보안 검사와 diff 공백 검사를 다시 통과했다. 푸시 발송 자격과 활성 기기는 유지하며 앞선 테스트의 표시 응답이 존재한다. 오늘 테스트 한도 때문에 변경 후 새 알림은 보내지 않았다. 자세한 범위와 남은 호스팅 제약은 [보완 기록](SECURITY_HARDENING_2026-12-24.md)을 참고한다.

## 2026-12-24 README 정비·읽기 전용 보안 점검

최신 기준 main `1d5b261`. 이번 세션에서 Node 24.24.0으로 단위 테스트 **89/89**, 임시 PostgreSQL 실행 항목 **9종**, 가상 공개 설정의 Google 전용 build/verify:build, 모바일 Chrome `auth_providers_browser_test.mjs`를 재실행해 통과했습니다. 브라우저는 실제 로컬 Auth SDK/렌더링을 사용하지만 Google·카카오·네이버 응답은 모두 모의이며 실제 계정 인증 결과가 아닙니다. Python 기반 브라우저 전체 회귀는 재실행하지 않았습니다.

운영은 두 기존 사용자의 authenticated DB 역할에서 개인/백업/Storage 읽기 격리를 확인했고, 공개 소스·Git 이력·실제 Pages 산출물·Auth/RLS/ACL/Edge 내부 인증을 읽기 전용으로 점검했습니다. 실제 비밀키·개인 백업 노출은 발견하지 못했으며 이메일 제공자·Git 제외 규칙·헤더 보완과 미검증 범위는 [별도 보안 보고서](SECURITY_REVIEW_2026-12-24.md)에 구분했습니다. `npm audit`는 알려진 취약점 0건입니다. 운영 변경·새 로그인·알림 발송은 하지 않았고 기존 Android 재등록 이후 표시 응답만 재확인했습니다.

아래 테스트 수와 대기 항목은 각 과거 릴리스 당시 기록입니다. 현재 기능·설정은 [README](../README.md), 공통 OAuth 및 푸시 후속 상태는 [최신 인증 기록](auth/08_MULTI_PROVIDER_FOUNDATION.md)을 우선합니다.

## 그룹 일정 백업·복원 및 플랫폼 아이콘

Node **79/79**, 신규 PostgreSQL `test:group-backup` 및 모바일 Chrome 그룹 백업 검증 통과. 그룹장/일반 멤버/미검증/제외·교차 그룹 권한, 원본 파일 무결성·20MB 한도, 활성 항목 보존·최신 삭제 내용 복구·중복 방지·오래된 미리보기 차단·원자적 한도 실패, 7개 보관과 파일 복원, 자동 작업 멱등성을 검증했습니다. 기존 그룹·공유 캘린더·개인 백업·PWA 회귀도 통과했습니다. 운영의 두 기존 계정으로 임시 데이터만 사용한 권한/백업/복원 시험을 전부 롤백했고 기존 개인/공유 기록·개인 백업·Storage·구독·키·기존 예약/RLS 지문이 같습니다. [상세](GROUP_BACKUPS.md). 플랫폼 아이콘은 같은 원본 파생 PNG의 새 URL로 연결했으며 Android/iPhone 실제 런처 갱신은 사용자 확인 대상입니다.

## Dayweave 리브랜딩·테마

Node **75/75**, PostgreSQL 7종, Chrome 8종, 운영 공개 설정 build/verify:build 통과. 6개 테마/모드, 계정별 로컬 설정과 구형 모드 보존, 시스템 변경, 키보드·색 대비, 미저장 일기·모달, 오프라인 마지막 외관·온라인 복귀, 원본 PNG 해시·파생 크기·마스커블 안전 영역을 검증했습니다. 실제 Google/푸시 API는 모의이며 기존 설치 기기 업데이트·실계정 인증·실제 수신은 미검증입니다. DB/계정 설정은 변경하지 않았으며 Pages·푸시 Edge 운영 반영은 사용자 승인을 받아 진행합니다. [파일·재현·남은 작업](DAYWEAVE_REBRAND.md).

## 2026-12-23 그룹 공유 캘린더

Node **70/70**, 확장된 `test:groups` PostgreSQL 검증 통과. 공유 CRUD·그룹장/작성자 권한·비회원/탈퇴/제외/미검증/교차 그룹 차단, 소유권 조작 차단, 생성 재시도·삭제 재생성 방지, 버전 충돌, 날짜/시간 검증·월 상한을 확인했습니다. Chrome 두 모의 인증 세션에서 CRUD·월 이동·권한별 버튼·동시 편집 충돌/초안 보존·모바일/XSS·개인 캘린더 분리, 기존 그룹·OAuth·PWA 회귀 통과. 운영 두 계정의 임시 그룹에서는 서비스 역할로 같은 권한/CRUD·버전 검사를 수행한 뒤 전부 롤백했으며 계정·관리자·개인 기록·기존 그룹/멤버/초대 지문 일치를 확인했습니다. 실제 두 휴대폰 공유는 미검증입니다. [범위와 백업 제한](GROUP_CALENDAR.md).

## 2026-12-23 가족·친구 그룹

Node **69/69**, 신규 `test:groups`, 운영 설정 build/verify:build 통과. 그룹 PostgreSQL 테스트는 비회원/미검증 계정/일반 멤버의 관리 작업 차단, 생성/수락 재시도, 토큰 해시 저장·만료·취소·재사용 차단, 탈퇴/제외, 교차 그룹 초대 취소 방지, 인원/초대 상한, 개인 6개 테이블 보존을 검증합니다. Chrome 그룹·OAuth·PWA 회귀 통과(Auth/API는 모의). 실제 SDK의 그룹 초대 PKCE 복귀와 기존 일기·TODO·일정·습관·백업·테마·모바일·로그아웃 회귀도 통과했습니다. 운영 DB에서는 실제 두 기존 계정의 그룹 작업/권한을 롤백 트랜잭션으로 검증했고 기존 계정·관리자·개인 기록 지문 일치를 확인했습니다. 실제 가족의 휴대폰 수락은 미검증입니다. [상세 범위](FAMILY_GROUPS.md).

## 2026-12-23 PWA와 오전 8시 개인 TODO 푸시

Node **64/64**, 신규 `test:push` 및 기존 다섯 PostgreSQL 회귀, 공개 설정 build/verify:build 통과. 실제 Chrome의 서비스 워커/manifest/하위 경로/공개 자원 네 개만 캐시/오프라인 안내/모바일/개인 기기 로그인 유지·로그아웃을 검증했습니다. 푸시 구독/provider는 모의입니다. 기존 Chrome 백업·OAuth·이메일/탈퇴 회귀도 통과했고 Google 인증 복귀 시 원래 화면을 유지하는 동작을 반영했습니다.

운영 SQL·Edge 배포 후 서버에서 VAPID를 생성해 private 설정에 보관하고 일회용 초기화 작업 완료를 확인했습니다. 한국시간 08시 예약 활성화, anon/authenticated의 키/기기/작업 직접 접근·서버 RPC 실행 거부 및 기존 Auth/소유자/여섯 업무 테이블 내용 보존을 확인했습니다. 실제 Android 설치·Google 복귀·알림 수신/클릭은 사용자 휴대폰 확인이 필요하며 완료로 표시하지 않습니다. [상세 절차와 검증 범위](PWA_PUSH_GUIDE.md)를 참고합니다.

[Node 22 CI·Pages 배포](https://github.com/son-jw/my-life-planner/actions/runs/51280569304)도 성공했습니다. 운영 실제 Google 로그인은 같은 UUID와 `#tasks` 복귀를 확인했고 설정의 푸시 서버 상태·기기 연결 버튼·기존 백업 표시도 정상입니다. 내장 검증 브라우저의 권한 요청은 완료하지 못해 실제 기기 수신은 미확인입니다. 기존 Chrome 다섯 스크립트 및 DB 다섯 회귀, 신규 push DB 검증을 모두 통과했습니다. 운영 API는 미인증/위조 작업을 차단했습니다. 사용자 Android 설치/수신/클릭과 다음 정규 08시 실행 경과만 별도로 확인합니다.

## 2026-12-23 서버 자동 백업

Node **60/60**, 신규 `test:daily-backup`과 기존 네 PostgreSQL 회귀, Chrome 네 스크립트 및 공개 운영 설정 빌드/결과물 검증을 통과했습니다. 운영 Cron→pg_net→Edge→비공개 Storage가 실제 실행되어 두 계정에 각각 백업 1개를 생성했고 HTTP 200과 완료 상태를 확인했습니다. 매일 한국시간 03시 및 미완료 재시도를 활성화했고 검증용 매분 작업은 제거했습니다. 실제 두 UUID 역할의 메타데이터/파일 격리·익명 거부·클라이언트 쓰기/worker 호출 거부도 롤백 검증했습니다. 기존 Auth/소유자 설정/여섯 업무 테이블 내용 비교값은 적용 전과 동일합니다. [자동 백업 상세 검증](AUTOMATIC_BACKUPS.md)에 실제 UI 결과와 모의 범위를 구분합니다.

[Node 22 CI·Pages 배포](https://github.com/son-jw/my-life-planner/actions/runs/51257514872) 성공 후 두 실제 Google 계정 각각의 목록 1개 표시, 비공개 JSON 다운로드 및 유효한 파일, 서버 백업 복원 미리보기의 빈 계정 0추가/0유지·기존 일기 계정 0추가/1유지와 실행 차단을 확인했습니다. 서버 목록에서 실제 양수 재삽입은 기존 기록을 삭제하지 않기 위해 수행하지 않았고, 모의 UI에서는 누락 목표 1개 추가/기존 5개 보존까지 검증했습니다. 기존 복원 엔진의 실제 6행 검증은 아래 이전 결과입니다. 새벽 3시의 다음 날짜 경과 관찰은 아직이며 동일 명령의 임시 Cron으로 전체 경로를 확인했습니다. 최종 원본 데이터 비교값은 동일하고 예약만 활성 상태입니다.

## 2026-12-23 JSON 백업 병합 복원

Node **56/56**, 새 `test:backup` PostgreSQL/Auth 스텁, 기존 DB/인증 회귀, 새 Chrome 백업 UI 테스트와 공개 설정 빌드를 통과했습니다. 운영에는 SECURITY INVOKER 복원 RPC를 적용했고 Auth/소유자 설정/여섯 업무 테이블의 내용 보존을 확인했습니다. 운영 두 실제 Google UUID의 역할 검사로 여섯 테이블 복원·관계·반복 후 편집 유지·소유자 위조/상호 접근·anon 차단을 확인하고 모두 롤백했습니다. [백업 복원 상세 검증](BACKUP_RESTORE.md)에서 실제 HTTP/배포 결과와 모의 범위를 구분합니다.

[Node 22 CI와 Pages 배포](https://github.com/son-jw/my-life-planner/actions/runs/51248727156) 성공 후 기존 Google 계정으로 운영 UI의 합성 JSON 파일 미리보기·6건 실제 복원·재선택 시 0건 추가/6건 유지 및 실행 차단을 확인했습니다. DB에서 부모 연결까지 확인하고 합성 ID/표식 6행만 정리했습니다. 최종 계정/소유자 설정/모든 업무 행 내용 비교값은 작업 전과 동일하며 실제 기존 일기를 보존했습니다. 검증 탭은 로그아웃했습니다. 사용자 가이드·설계·배포 가이드의 과거 이메일 가입/단독 Google 계정 설명도 현재 공개 Google 자동 가입 정책에 맞게 정리했습니다.

## 2026-12-23 공개 Google 자동 가입 전환

사용자 요청에 따라 단일 계정 제한을 해제했습니다. 운영 DB 마이그레이션 적용 전후 관리자 Auth/identity/소유자 설정 및 여섯 업무 테이블의 내용 보존을 확인했습니다. 운영 두 가상 Google 계정의 자동 등록, 관리자 접근, 여섯 테이블 양방향 CRUD/데이터 격리·소유권/FK 보호·identity 취소/anon 차단은 ROLLBACK 시험을 통과했습니다.

Node **48/48**, 기존 RLS·개인 정책·새 공개 가입 PostgreSQL 검증, Chrome 세 회귀 스크립트, 공개 설정 빌드/결과물 검증 통과. Node 22 CI와 Pages 배포도 성공했습니다. 실제 Google HTTP에서 기존 관리자 로그인과 다른 계정의 첫 자동 가입/재로그인·UUID 유지, 두 계정 목표 저장·상호 비공개·새로고침/재로그인 유지까지 통과했습니다. 실제 두 UUID의 역할 검사로 상대 목표 수정/삭제 거부도 확인했습니다. 임시 목표 2개만 정리했으며 최종 계정/Google identity/허용 목록은 각각 2개입니다. 현재 정책과 상세 범위는 [공개 가입 전환 문서](auth/07_PUBLIC_GOOGLE_SIGNUP.md)를 우선 따릅니다. 아래 단독 계정 제한/차단 성공 기록은 이전 정책 당시 결과입니다.

## 2026-12-22 실제 Google 로그인 이후 운영 검증

최신 결과: **소유자 계정 1개 연결, 실제 업무 기록 저장/수정, 새로고침, 로그아웃/재로그인 후 유지 통과**. Auth 사용자/검증된 Google identity/소유자 허용 목록은 각각 1개입니다. 이전 콜백 URI 및 Client Secret 오류는 해결됐습니다. 운영 UI에서 목표·연결 할 일·일정·일기·습관·습관 기록을 작성하고 수정했으며 재로그인 후 같은 계정과 수정 값을 확인했습니다.

운영 PostgreSQL에서 여섯 테이블 소유자 컬럼 변경 거부, 미등록 UUID/anon 접근 거부, 추가 Google 이메일 가입 guard 거부를 확인했습니다. 역할 시뮬레이션과 실제 브라우저 인증을 구분합니다. 검증용 6행만 정리해 각 업무 테이블은 시작 상태인 0행이며 계정·identity·허용 목록은 보존했습니다.

이번 실행: `npm test` **47/47**, `npm run test:rls`, `npm run test:owner`, 공개 설정을 사용한 운영 빌드와 `npm run verify:build` 통과. 후속 실제 다른 Google 계정 인증은 운영 Auth 콜백의 `42501 / Private Google account required` 거부와 계정/identity/허용 목록 각 1개 유지로 차단을 확인했습니다. **15:00:04 한국시간 실제 refresh_token 요청 HTTP 200, 기존 세션 갱신·이전 토큰 폐기·소유자 UUID 유지도 확인했습니다.** 15:13 다른 계정의 재시도도 동일한 소유자 guard로 거부됐습니다. 만료 후 별도 테스트 탭의 UI 재조회는 미수행이며 실제 갱신은 운영 Auth/DB로 확인했습니다. [상세 범위와 결과](auth/06_PRODUCTION_ACCEPTANCE.md)를 우선 따릅니다. 아래는 각 단계 당시의 과거 기록이며 현재 미완료 목록이 아닙니다.

## 2026-12-22 운영 관리 연결 후

추가 확인: 커밋 `2e525e1`을 main에 반영했고 [GitHub Actions](https://github.com/son-jw/my-life-planner/actions/runs/50967251291)의 Node 22 테스트·빌드·Pages 배포가 모두 성공했습니다. 운영 UI의 개인 Google 로그인 버튼을 확인하고 인증을 시작했으나 Google의 **400 redirect_uri_mismatch**에서 중단됐습니다. Google OAuth 클라이언트의 승인된 콜백 URI 정합성 확인이 필요합니다. Auth 사용자/identity/세션 0건과 소유자 UUID 미고정을 재확인했으며, 실제 Google 가입/본인 CRUD는 미완료입니다.

의도한 `my-life-planner` 프로젝트의 정상 상태와 실제 Auth/업무 스키마를 확인했습니다. 개인 소유자 정책을 적용하고 사용자 요청에 따라 기존 3명의 Auth 계정·identity·세션/갱신 토큰·허용 목록·일기 1건·일정 1건을 초기화했습니다. 각 잔여 건수는 0으로 재확인했습니다. Storage와 추가 비-CASCADE 영향은 사전 점검했습니다. 지정 이메일 private 설정은 1행이고 첫 Google 인증 대기입니다.

실제 운영 PostgreSQL에서 미등록 authenticated UUID/anon의 접근 거부, 쓰기 차단, private 설정/소유자 확정 함수 차단, 관리 연결 역할의 다른 Google 이메일 INSERT 거부를 ROLLBACK 테스트로 검증했습니다. Auth 서비스 역할로 전환하는 SQL은 권한 거부되어 미검증입니다. 이 결과를 실제 Google 인증 성공·본인 CRUD 성공으로 표시하지 않습니다. 상세 실행 범위와 migration history 대응은 [운영 기록](auth/05_ACCOUNT_RESET_BOOTSTRAP.md)을 참조합니다.

## 2026-12-22 개인 Google 계정 전용 준비

사용자가 관리자 Google 이메일과 단독 계정 정책을 확정했습니다. 이메일은 Git 제외 서버 설정에만 기록했습니다. **운영 삭제·DB 정책 적용·Google 실인증·배포는 미실행**입니다. Supabase 관리 연결이 아직 없습니다.

`npm test` 47개 통과, `npm run test:rls` 통과, 새 `npm run test:owner` 통과. 후자는 임시 PostgreSQL + Auth 스텁에서 새 정책 재적용·기존 데이터 미삭제, 지정 이메일/Google 제공자/검증 identity/고정 UUID 조건, 미설정·위조·타인·익명 거부, 여섯 테이블 CRUD/RLS, identity 변경 시 접근 차단, private 설정 권한, Auth 생성 순서 및 임시 계정 재생성을 검증했습니다.

시스템 Chrome의 기존 플래너·이메일/탈퇴·OAuth 테스트도 통과했습니다. 기존 일반 모드 회귀와 함께 개인 Google 전용 UI 및 백엔드 거부 시 세션 정리를 모의 Auth로 검증했습니다. 공개 설정으로 빌드/배포 결과물 검증 통과(Google 전용 ON, 탈퇴 OFF). 실제 운영 연결·동시 경쟁·Google 인증 결과와 구분합니다. 현재 실행 절차는 [개인 모드 초기화 문서](auth/05_ACCOUNT_RESET_BOOTSTRAP.md)를 따릅니다.

## 2026-12-21 Google OAuth 구현 후 실행

환경: Node.js v24.24.0, Windows, 시스템 Chrome + Python Playwright. CI는 Node 22로 설정했으며 이번에 GitHub Actions를 실제 실행하지는 않았습니다.

| 검증 | 결과와 한계 |
|---|---|
| `npm ci` | lockfile 설치 성공. 설치 감사에서 취약점 0개. esbuild postinstall 미승인 경고가 있었으나 설치된 플랫폼 바이너리로 번들 생성 성공 |
| `npm test` | 45/45 PASS. 기존 33개 + OAuth 12개. PKCE·복귀 경로·자동 연결 결과 수용·다른 이메일 연결·신규 UUID·취소/충돌·사용자 검증·동시 중복 콜백·처리 중 취소·갱신 UUID 유지 |
| `npm run test:rls` | PASS. PGlite PostgreSQL 엔진에서 기존 schema/signup 마이그레이션 반복 적용, trusted Auth 필드 기반 Google 가입·미인증 거부, 여섯 테이블 본인 CRUD/타인 접근 차단/소유권 변경 거부, 기존 UUID·이메일·전체 행 내용 보존. Auth는 스텁이며 실제 Google identity 연결 검증은 아님 |
| 운영 읽기 전용 SQL | 새 `verify-google-auth.readonly.sql`을 위 임시 DB에서 실행 PASS. 운영에서는 미실행 |
| `tests/browser_test.py` | 실제 Chrome PASS. 일기 저장/새로고침, 목표/할 일, 일정, 습관, 테마, JSON, 모바일, 로그아웃. 체험 데이터만 사용 |
| `tests/signup_browser_test.py` | 실제 Chrome PASS. Auth 모의. 이메일 가입/하위 경로/인증/로그인, 기존 탈퇴 게이트·취소·실패/성공·중복 제출·세션 보존, 모바일/체험 회귀 |
| `tests/oauth_browser_test.py` | 실제 Chrome PASS. dist를 `/my-life-planner/`로 제공하고 공식 SDK 실행. Auth/Google은 모의하며 기타 외부 통신 차단. 연결 전후 여섯 데이터 JSON 동일, 같은/다른 이메일·신규 사용자, 취소/충돌/다른 UUID, 재사용 코드/다른 탭 거부, 갱신·테마·모바일·체험 검증 |
| 운영 공개 설정 빌드 | Git에서 제외된 기존 로컬 공개 설정을 환경 변수로 전달해 성공. 값은 출력하지 않음. `npm run verify:build` PASS: config 유효성, 탈퇴 OFF, Pages 상대 경로/.nojekyll, 로컬 SDK/라이선스, CSP, 서버 소스 제외 |
| 배포·운영 DB·실계정 | 미실행/미검증. 관리자 설정은 사용자 완료 보고 상태를 사용하고 다시 저장하지 않음. DB 변경·운영 배포·실제 Google 인증은 수행하지 않음 |
| 가계부 | 저장소에 UI/테이블 없음. 보존 검증 불가 |

SDK는 로컬 번들로 배포하며 CloudStore가 앱 세션/갱신을 단독 소유합니다. 기존 SQL·RLS 정의·업무 데이터는 수정하지 않았고 새 운영 마이그레이션은 필요하다고 가정하지 않습니다. 실제 적용 상태·실계정 시험과 남은 승인 범위는 [OAuth 출시 검증](auth/04_GOOGLE_OAUTH_RELEASE.md)을 따릅니다.

아래는 2026-12-10 당시의 과거 검증 기록입니다.

검증일: 2026-12-10. Node.js v22.15.0, 실제 Chrome 및 Playwright 사용. 실제 운영 데이터 미사용.

| 검증 | 결과 | 범위 |
|---|---|---|
| `npm test` | PASS 21/21 | 기존 날짜/저장소 테스트, fetch 호출 대상, 회원가입 요청·응답, 이메일 인증 필요/불필요 응답, 입력 검증, 오류 코드, 인증 토큰 확인 및 세션 미저장 |
| `npm run build` | PASS | dist 정적 파일 생성 및 .nojekyll |
| HTTP smoke | PASS | 로컬 HTTP 서버 index.html, app.js, happy.svg 응답 확인 |
| JavaScript/Python 문법 검사 | PASS | JS 소스, Python E2E 테스트 구문 확인 |
| 기존 Playwright UI | PASS | 일기 저장·새로고침, 목표/할 일 연결, 캘린더, 습관, 테마, JSON 백업, 모바일, 로그아웃 |
| 회원가입 Playwright UI | PASS / Auth 응답 모의 | 화면 전환, 비밀번호 불일치, 오류 후 재시도, 중복 제출 차단, 이메일 인증 콜백 및 URL 토큰 제거, 접근 거부·로그인, 모바일 가로 넘침 없음 |
| PostgreSQL 마이그레이션 / RLS | PASS / Auth 스키마 모의 | PGlite의 PostgreSQL 엔진에서 마이그레이션 반복 적용, 기존 인증 계정 등록, Auth 관리자 역할의 신규 가입·인증 트리거, 여섯 테이블의 타 계정 읽기·수정·삭제 차단, 소유자 위조·복합 FK 차단, 미인증·익명 계정 거부, 기존 기록 보존. 운영 DB 검증과 구분 |
| Supabase 운영 설정 조회 | PASS / 읽기 전용 | 이메일 로그인·회원가입 활성, 이메일 인증 필요, 익명 로그인 비활성 확인. 실계정 생성·메일 발송은 실행하지 않음 |
| Supabase 운영 DB 마이그레이션 | PENDING | 관리자 앱 연결 후 `202612100001_verified_signup.sql` 적용 및 실계정 간 분리 확인 필요 |
| GitHub Pages | 기존 배포 확인 | 이전 배포의 공개 설정과 사이트 응답 정상. 이번 회원가입 변경의 배포 결과는 Actions에서 확인 |

## 사용자 환경에서 실행할 테스트

1. Node 테스트: `npm test` 및 `npm run build`.
2. 브라우저: Python 설치 후 `python -m pip install playwright` 및 `python -m playwright install chromium`.
3. 터미널 A에서 `npm start`, 터미널 B에서 `python tests/browser_test.py`.
4. 시스템 Chromium 사용 시 `MLP_CHROMIUM` 지정 가능. 다른 포트인 경우 `MLP_URL` 지정.
5. 회원가입 UI: `python tests/signup_browser_test.py`. 자체 로컬 서버와 모의 Auth 응답을 사용하며 실계정이나 인증 메일을 생성하지 않습니다.
6. SQL/RLS: 선택적 테스트 의존성 `npm install --no-save --package-lock=false @electric-sql/pglite` 설치 후 `node tests/signup_rls_test.mjs`. 실제 PostgreSQL 엔진을 메모리에서 실행하고 Auth 스키마는 모의합니다. 제품 실행에는 이 의존성이 필요하지 않습니다.
7. 실제 Supabase DB: 신규 프로젝트만 schema.sql 실행 → 기존/신규 모두 verified_signup 마이그레이션 적용 → 두 계정 회원가입·이메일 인증 → `verify-rls.example.sql`을 로컬 `verify-rls.sql`로 복사하고 UUID 입력 후 실행 → 본인 기록 CRUD와 타 계정 접근 차단 확인.

## 출시 승인 게이트

- 브라우저 저장/수정/삭제/새로고침, 모바일 UI, 로그아웃 정상 확인.
- RLS 이메일 미인증·익명·타 계정 요청 차단, 소유권 변경 불가 확인.
- GitHub Pages에 개인 데이터/비밀 키가 없는지 확인.
- 장기 운영 전 백업 복원 시험, 성능 및 동시 편집 검증 필요.

모의 Auth 응답과 로컬 PostgreSQL 검증을 실계정 가입·메일 전송·운영 DB 검증으로 간주하지 않습니다. 운영 프로젝트의 마이그레이션과 두 실계정 검증이 남아 있습니다.
