# 공개 Google 자동 가입 전환

업데이트: 2026-12-23 (Asia/Seoul). 사용자가 기존 단독 계정 제한을 해제하고 누구나 Google로 자동 가입하도록 변경을 요청했습니다. 기존 관리자 UUID·계정·기록은 유지하며 사용자 간 데이터 접근은 허용하지 않습니다. 이전 개인 모드 문서보다 이 문서를 우선합니다.

## 구현과 적용

- UI: Google 버튼만 제공하며 최초 이용 시 자동 가입되는 것을 안내합니다. 기본 `googleOnly:true`, `privateGoogleOnly:false`. 이메일 가입/비밀번호 로그인/추가 identity 연결은 요청 전 차단합니다. 기존 개인 모드·일반 이메일 모드는 회귀용 명시 설정으로 유지합니다.
- DB: 새 `20261223015555_public_google_signup.sql`로 단독 소유자 guard를 Google 가입 guard로 바꾸고, 확인된 Auth 필드와 실제 검증된 Google identity를 기준으로 자동 등록합니다. 이메일/익명 가입과 metadata 위조는 거부합니다.
- 기존 여섯 테이블의 소유자 RLS·복합 FK·소유자 컬럼 보호는 그대로 유지합니다. `is_allowed()`는 현재 Google identity 상태도 검사하므로 identity 검증이 취소/삭제되면 기존 세션도 접근하지 못합니다.
- 기존 `site_owner` 설정은 보존합니다. 관리자도 타 사용자 기록을 조회하는 범용 관리자 권한은 없습니다. 신규 회원 UUID를 이 설정에 덮어쓰거나 기존 기록을 이전하지 않습니다.
- 배포는 `GOOGLE_ONLY=true`, `PRIVATE_GOOGLE_ONLY=false`, 회원 탈퇴 OFF를 사용합니다. Pages의 PKCE 복귀/세션 처리는 재사용하며 비밀 인증값을 추가하지 않습니다.
- 기존 브라우저 캐시에 이전 private 설정이 남는 것을 운영에서 확인해, 빌드 시 앱 진입 모듈과 config/store/OAuth/SDK 등 모든 로컬 모듈 import에 같은 배포 버전을 붙입니다. `verify:build`가 버전 일치도 검사합니다. 새로고침 시 이전 인증 정책 코드가 섞이지 않도록 합니다.

운영 `my-life-planner`에 마이그레이션을 적용했습니다. 운영 이력 버전은 `20261223020115_public_google_signup`이며 위 로컬 파일과 대응합니다. 이전 개인 정책도 로컬/운영 버전이 다르므로 CLI 전체 push 전 이력을 조정해야 합니다. 기존 마이그레이션을 다시 적용해 새 함수를 덮어쓰지 않습니다.

운영 적용 전후의 비교값으로 관리자 Auth UUID/이메일/확인 상태, Google identity, 소유자 설정, 여섯 업무 테이블의 전체 행 내용 보존을 확인했습니다. 당시 Auth 사용자는 1명이며 업무 테이블은 모두 0행이었습니다. 사용자·identity·세션을 초기화하거나 실제 기록을 삭제하지 않았습니다.

## 검증 결과

| 검증 | 결과와 한계 |
|---|---|
| Node | 48/48 통과. Google-only 기본값, 비밀번호/추가 연결 요청 전 거부, 기존 PKCE/UUID/세션 회귀 |
| 기존 RLS/개인 정책 | `test:rls`, `test:owner` 통과. 과거 정책의 회귀이며 현재 공개 가입 정책과 구분 |
| 공개 Google PostgreSQL | `test:google-signup` 통과. PGlite/Auth 스텁, 재적용·관리자/과거 기록 보존, 두 Auth 생성 순서, 검증 누락·익명·이메일/metadata 위조 거부, 세 사용자 여섯 테이블 CRUD/상호 격리·소유권/FK·identity 취소·private ACL 검증 |
| 운영 PostgreSQL | [롤백 점검](../../supabase/verify-public-google-rls.rollback.sql) 통과. 관리 연결의 가상 Auth 쓰기와 실제 authenticated 역할로 두 신규 사용자의 자동 등록, 관리자 접근 유지, 여섯 테이블 양방향 CRUD/격리·위조 소유권/FK 거부, identity 취소/anon 차단. 전체 ROLLBACK, 계정/기록 잔여 없음. 실제 Google HTTP 가입을 대체하지 않음 |
| 브라우저 회귀 | 시스템 Chrome에서 기존 플래너·이메일/탈퇴 회귀·배포 하위 경로 OAuth 회귀 통과. 새 Google-only 신규 UUID의 빈 기록/새로고침 유지/추가 연결 없음도 확인. Google/Auth 응답은 모의 |
| 운영 빌드 | 공개 설정 환경으로 build 및 verify:build 통과. SDK/CSP/Pages 경로/서버 소스 제외 확인 |
| 운영 배포·실제 Google 가입 | 화면 배포 후 실제 계정 인증과 신규 UUID/allowlist/데이터 격리 결과를 후속 확인 |

프로젝트의 보안 점검은 완료했습니다. private 테이블 두 개의 RLS/no-policy 정보 항목은 클라이언트 접근 차단 의도입니다. 기존 leaked-password 경고는 비밀번호 제공자 관련 설정이며 이번 Google 가입 변경에서 새로 생긴 권한 문제는 아닙니다.

## 실제 계정 시험

1. 기존 관리자 계정으로 로그인해 이전 UUID와 기록이 유지되는지 확인합니다.
2. 별도 탭에서 다른 Google 계정으로 계속하기를 선택합니다. 최초 인증은 계정 1개와 Google identity/허용 목록을 생성하고 빈 개인 공간으로 복귀해야 합니다.
3. 두 계정으로 각각 기록을 만들고 새로고침/재로그인합니다. 다른 계정의 기록이 보이거나 변경되는 경우 실패입니다. 운영 역할 SQL의 상호 수정/삭제·위조 소유권·다른 사용자 FK 거부도 함께 확인합니다.
4. 같은 신규 계정으로 다시 로그인해 UUID가 바뀌거나 중복 계정이 만들어지지 않는지 확인합니다.

비밀번호·2단계 인증·새 동의가 필요하면 사용자가 직접 완료합니다. Google Cloud 앱의 Testing/게시 상태에 따른 대상 사용자 제한은 DB 가입 허용과 별개이므로 외부 계정에서 Google 자체가 거부하는지 확인합니다.
