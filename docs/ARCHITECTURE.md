# 설계 및 확장 방향

> 2026-12-24 현재 인증 게이트는 [공통 OAuth 기반](auth/08_MULTI_PROVIDER_FOUNDATION.md)의 `oauth_account_allowed()`입니다. Google만 활성화했고 개인 소유권·그룹 멤버/그룹장 경계를 유지합니다. 일반 설정의 서버 자동 백업 관리는 숨겼으며 예약·보관·RLS는 유지합니다. 아래의 이전 릴리스 설명과 실제 운영 상태는 [README](../README.md), [보안 점검](SECURITY_REVIEW_2026-12-24.md)을 함께 확인하세요.

## 현재 아키텍처

그룹 백업은 개인 백업과 별도 private JSONB 스냅샷/원본 다이제스트를 저장하고 전용 `group-backups` Edge에서 검증한 actor를 서버 전용 RPC로 전달합니다. 현재 그룹장만 전체 백업을 관리하며, 삭제 복구는 최신 tombstone 내용과 증가하는 버전을 보존합니다. 원본 파일도 현재 권한·서버 원본 다이제스트·미리보기 상태를 재검사합니다. [백업·보관·복원 경계](GROUP_BACKUPS.md).

Dayweave 외관은 동기 head 스크립트 `appearance.js`와 의미 토큰 `themes.css`로 구성합니다. 디자인 테마(생산성/감성/고양이)와 컬러 모드(light/dark/system)를 분리하고 기존 data-theme는 해석된 컬러 모드로 유지합니다. 계정별 로컬 환경 설정만 추가하며 업무 store/그룹 권한과 결합하지 않습니다. [기존 설정 인계·PWA 식별 보존·검증](DAYWEAVE_REBRAND.md).

공유 일정은 개인 `public.events`와 별도인 `mlp_private.family_events`에 저장합니다. `group-calendar.js` → CloudStore → 기존 그룹 Edge → 서비스 전용 `mlp_family_calendar` RPC에서 현재 활성 멤버와 작성자/그룹장 권한을 검사합니다. 버전 비교로 오래된 수정·삭제를 거절하며 회원 자격 변경과 같은 그룹 잠금을 사용합니다. [공유 캘린더 상세](GROUP_CALENDAR.md).

가족·친구 그룹은 별도 `groups.js` → CloudStore → `family-groups` Edge → 서비스 역할 전용 RPC → RLS가 켜진 private 그룹/멤버/초대 테이블 경로를 사용합니다. Auth에서 확인한 사용자만 actor로 전달하고 모든 작업에서 활성 멤버/그룹장 권한을 검증합니다. 개인 6개 테이블과 권한은 유지합니다. [그룹 설계·제한·검증](FAMILY_GROUPS.md).

브라우저 (HTML/CSS/ESM) → store.js → Supabase Auth + PostgREST → PostgreSQL RLS.
체험은 별도 DemoStore → localStorage. 클라우드 데이터에 대한 localStorage 캐시 없음. 앱 세션은 기본 sessionStorage, 개인 기기 로그인 유지에 동의한 경우만 localStorage이며 저장·갱신의 소유자는 CloudStore 하나입니다. Google OAuth는 공식 `@supabase/auth-js`의 로컬 번들로 PKCE를 처리합니다. SDK 임시 세션은 메모리에 두고 verifier만 선택한 인증 저장소에 임시 보관하며, 서버 사용자/identity 검증 후 앱 세션을 저장합니다. SDK 자동 갱신·URL 자동 감지를 끄고 독립 refresh 요청도 차단합니다. 외부 CDN은 사용하지 않습니다. `core.js`는 순수 로직, `store.js`는 데이터 경계, `oauth.js`는 복귀 URL/오류 처리, `app.js`는 화면과 동작입니다. 모든 사용자 문자열은 HTML 이스케이프 적용, 스티커는 허용된 ID만 사용. SVG는 자체 제작한 벡터 리소스.

## DB (구현)

현재 운영 정책은 `20261223015555_public_google_signup.sql`에 따른 공개 Google 자동 가입입니다. Auth 사용자와 실제 Google identity의 이메일 확인·비익명 조건을 검사해 자동 등록하며 user_metadata를 권한 근거로 사용하지 않습니다. 사용자/identity 생성·이메일 확인 순서 차이는 두 트리거가 처리합니다. 기존 `site_owner` 설정과 관리자 UUID는 보존하지만 단독 계정 제한이나 타 사용자 데이터 조회 우회 권한은 없습니다. [운영 적용/실계정 검증](auth/07_PUBLIC_GOOGLE_SIGNUP.md)을 참조합니다. 과거 개인 모드 마이그레이션을 마지막에 재실행하지 않습니다.

- goals 1:N tasks (소유자 복합 FK, 목표 삭제 시 할 일 유지 및 연결 해제)
- habits 1:N habit_logs (소유자 복합 FK, 습관 삭제 시 기록 삭제)
- events / diary_entries는 날짜 단위 연결. 일기는 사용자+날짜 유일.
- 6개 public 테이블, private 허용 사용자 테이블, access-check RPC. 모든 사용자 데이터는 `user_id=auth.uid()` RLS와 현재 검증된 Google identity 조건을 요구합니다. anon 직접 접근·소유자 컬럼 변경·타 사용자 FK 연결을 거부합니다. 운영 DB와 실제 두 Google 계정에서 격리를 확인했습니다.
- 장기 운영 시 현재 모든 기록을 로딩하는 방식을 연도/월별 서버 필터와 페이지별 쿼리로 변경해야 합니다. 현재는 최대 500행씩 페이지 조회하며 전체 로딩하므로 대량 데이터 성능은 검증되지 않았습니다. 다중 기기 동시 편집 충돌 방지도 추가 과제입니다.

## 백업 복원 (구현)

- `backup.js`: 기존 v1 JSON 형식의 검증/정규화, 계정·인증/예상 밖 필드 거부, 10MB/10,000행 제한, UUID·날짜·상태·텍스트 길이·파일 내부 중복·부모 연결 검사, 기존 내용 유지 및 추가 건수 미리보기.
- `CloudStore.restoreBackup()`: 정규화된 파일만 단일 `mlp_restore_backup(jsonb)` RPC로 전송합니다. 서버는 독립 검증 후 한 트랜잭션에서 INSERT만 수행합니다. SECURITY INVOKER/빈 search_path, authenticated만 EXECUTE, 기존 RLS/FK/컬럼 권한을 그대로 사용하며 서비스 키나 SECURITY DEFINER가 필요하지 않습니다.
- 기존 ID와 이미 복원한 대상 ID가 현재 계정에 있으면 유지합니다. 일기 날짜·습관/날짜 충돌도 현재 내용을 유지합니다. 새 ID는 현재 auth.uid/테이블/원본 UUID를 이용한 안정적인 매핑으로 생성해 재시도·복원 후 편집에도 중복을 방지합니다. 목표/습관 매핑을 자식에 적용합니다. 이 ID 매핑은 식별용이며 권한은 RLS가 담당합니다.
- 다른 계정의 원본 UUID가 파일에 있어도 그 서버 기록을 조회하거나 수정하지 않고 파일 내용을 현재 계정의 새 ID로 복사합니다. user_id 입력은 거부하며 생성/수정 시각은 서버 기본값을 사용합니다.
- `DemoStore.restoreBackup()`: 새 전체 상태를 준비한 뒤 localStorage 한 키에 저장합니다. 준비 중 다른 변경을 감지하거나 저장 공간이 부족하면 이전 상태를 덮어쓰지 않습니다. 클라우드의 트랜잭션 보장과 구분합니다.
- 미리보기 취소는 무변경, 실행 중 재제출/닫기 차단, 서버 응답 이후 조회 실패와 응답 자체 불명확을 구분합니다. 결과 불명확 시에도 같은 파일 재시도는 안전합니다. 덮어쓰기/과거 시점 복원·Auth 계정 복원은 범위 밖입니다.
- 로컬 PostgreSQL/Auth 스텁과 실제 운영 결과는 [백업 복원 검증](BACKUP_RESTORE.md)에 구분해 기록합니다.

## 서버 자동 백업 (구현)

서버 자동 JSON 백업은 현재 구현했습니다. Cron → 일회용 작업 토큰 → Edge의 서비스 전용 INVOKER RPC → 사용자별 비공개 Storage 순서이며, 메타데이터/파일 모두 본인 읽기 전용 RLS를 적용합니다. 설정의 상태/다운로드는 CloudStore를 통해 처리하고 복원은 기존 미리보기/원자적 병합을 재사용합니다. [상세 구조·운영 검증](AUTOMATIC_BACKUPS.md)을 참조합니다.

## 후속 개발 제안 (미구현)

PWA 설치·안전한 오프라인 안내·개인 기기 세션 유지 선택과 08시 개인 TODO 푸시를 구현했습니다. 구독/작업/키는 private 테이블, 사용자 요청은 Edge의 Auth+기존 접근 검사, 예약 작업은 일회용 토큰을 사용합니다. 현재 범위와 실제 기기 검증은 [PWA·푸시 안내](PWA_PUSH_GUIDE.md)를 따릅니다. 그룹 공유 일정과 그룹장 전용 백업도 구현했으며 채팅은 후속입니다.

| 버전 | 기능 | 주요 데이터 |
|---|---|---|
| 0.2 | 커리어/자격/학력, 역량 갭, 장기→연간→월간 목표, 프로젝트 | career_records, certifications, education_records, skills, projects, goals.parent_id |
| 0.3 | 가계부/예산/자산/저축 | financial_accounts, transactions, budgets, savings_goals, balance_snapshots |
| 0.4 | 여행/갤러리/기념일 | trips, trip_itineraries, trip_bookings, albums, photos, private Storage |
| 0.5 | 사용자 정의 게시판/리치 일기/스티커 배치 | boards, board_fields, board_posts, diary_attachments |
| 0.6 | 문서 생성/AI 선택 연동 | resume_documents, verified career facts, Edge Function |
| 1.0 | 운영 안정화 | 외부 백업/시점 복원, 성능, 동시성, 반복 일정, 보안 회귀, 실제 기기 테스트 |

원칙: 가계부는 원 단위 정수 금액, 통화와 환율 스냅샷, 계좌간 이체 중복 집계 방지. 사진은 private bucket + 경로 소유자 검증 및 단기 서명 URL. 이력서는 저장된 사실에 근거해 생성하고 편집/확정 후 출력. AI 사용은 명시적 동의 및 서버 측 비밀 키 사용. 각 기능의 마이그레이션 및 테스트를 먼저 작성. 기본 기능에 유료 AI 의존성 금지. 추후 Vue/TypeScript 전환 검토 가능.
