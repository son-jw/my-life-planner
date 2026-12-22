# 설계 및 확장 방향

## 현재 아키텍처

브라우저 (HTML/CSS/ESM) → store.js → Supabase Auth + PostgREST → PostgreSQL RLS.
체험은 별도 DemoStore → localStorage. 클라우드 데이터에 대한 localStorage 캐시 없음. 앱 세션은 sessionStorage이며 저장·갱신의 소유자는 CloudStore 하나입니다. Google OAuth는 공식 `@supabase/auth-js`의 로컬 번들로 PKCE를 처리합니다. SDK 임시 세션은 메모리에 두고 verifier만 탭에 보관하며, 서버 사용자/identity 검증 후 앱 세션을 저장합니다. SDK 자동 갱신·URL 자동 감지를 끄고 독립 refresh 요청도 차단합니다. 외부 CDN은 사용하지 않습니다. `core.js`는 순수 로직, `store.js`는 데이터 경계, `oauth.js`는 복귀 URL/오류 처리, `app.js`는 화면과 동작입니다. 모든 사용자 문자열은 HTML 이스케이프 적용, 스티커는 허용된 ID만 사용. SVG는 자체 제작한 벡터 리소스.

## DB (구현)

2026-12-22 개인 모드 정책은 `202612220001_private_google_owner.sql`로 준비했습니다(운영 미적용). `mlp_private.site_owner`의 비공개 지정 이메일과 고정 UUID, Auth의 실제 검증된 Google identity 및 기존 allowed_users를 모두 확인합니다. Auth INSERT guard는 지정 이메일/Google 제공자만 허용하고 singleton 행 잠금으로 소유자 설정을 직렬화합니다. identity 생성과 이메일 확인의 순서 차이는 두 Auth 트리거가 처리합니다. 기존 RLS의 user_id 조건과 업무 테이블 FK는 유지합니다. 이 마이그레이션에는 회원 삭제나 자동 소유자 이메일 설정이 없습니다.

- goals 1:N tasks (소유자 복합 FK, 목표 삭제 시 할 일 유지 및 연결 해제)
- habits 1:N habit_logs (소유자 복합 FK, 습관 삭제 시 기록 삭제)
- events / diary_entries는 날짜 단위 연결. 일기는 사용자+날짜 유일.
- 6개 public 테이블, private 허용 사용자 테이블, access-check RPC. 모든 사용자 데이터 RLS, anon 권한 제거, owner check, allowed_users 추가 검증. 실제 DB 테스트 필요.
- 장기 운영 시 현재 모든 기록을 로딩하는 방식을 연도/월별 서버 필터와 페이지별 쿼리로 변경해야 합니다. 현재는 최대 500행씩 페이지 조회하며 전체 로딩하므로 대량 데이터 성능은 검증되지 않았습니다. 다중 기기 동시 편집 충돌 방지도 추가 과제입니다.

## 후속 개발 제안 (미구현)

| 버전 | 기능 | 주요 데이터 |
|---|---|---|
| 0.2 | 커리어/자격/학력, 역량 갭, 장기→연간→월간 목표, 프로젝트 | career_records, certifications, education_records, skills, projects, goals.parent_id |
| 0.3 | 가계부/예산/자산/저축 | financial_accounts, transactions, budgets, savings_goals, balance_snapshots |
| 0.4 | 여행/갤러리/기념일 | trips, trip_itineraries, trip_bookings, albums, photos, private Storage |
| 0.5 | 사용자 정의 게시판/리치 일기/스티커 배치 | boards, board_fields, board_posts, diary_attachments |
| 0.6 | 문서 생성/AI 선택 연동 | resume_documents, verified career facts, Edge Function |
| 1.0 | 운영 안정화 | 백업 복원, 성능, 동시성, 반복 일정, 보안 회귀, 실제 기기 테스트 |

원칙: 가계부는 원 단위 정수 금액, 통화와 환율 스냅샷, 계좌간 이체 중복 집계 방지. 사진은 private bucket + 경로 소유자 검증 및 단기 서명 URL. 이력서는 저장된 사실에 근거해 생성하고 편집/확정 후 출력. AI 사용은 명시적 동의 및 서버 측 비밀 키 사용. 각 기능의 마이그레이션 및 테스트를 먼저 작성. 기본 기능에 유료 AI 의존성 금지. 추후 Vue/TypeScript 전환 검토 가능.
