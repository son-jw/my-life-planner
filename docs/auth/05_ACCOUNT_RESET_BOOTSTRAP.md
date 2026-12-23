# 개인 Google 계정 전용 전환과 회원 초기화

현재는 [공개 Google 자동 가입](07_PUBLIC_GOOGLE_SIGNUP.md) 정책을 따릅니다. 아래는 과거 단독 계정 전환·초기화 기록입니다. 현재 계정이나 데이터를 초기화하지 않습니다.

업데이트: 2026-12-22 (Asia/Seoul).

## 확정된 요청과 상태

사용자는 기존 회원 관련 데이터 전체 초기화와 본인 Google 계정 하나만 허용하는 정책을 요청했습니다. 관리자 Google 이메일도 제공했습니다. 이메일은 공개 문서/프런트/마이그레이션에 쓰지 않고 Git에서 제외되는 `supabase/provision-site-owner.local.sql`에만 넣었습니다. 비밀번호·Client Secret·관리자 키는 요청하거나 저장하지 않았습니다.

Supabase 연결 후 운영 `my-life-planner`의 프로젝트 ID와 정상 상태를 확인했습니다. **운영 회원 초기화·개인 정책·지정 이메일 설정·본인 Google 계정 생성과 UUID 고정을 완료했습니다.** 현재 Auth 사용자/Google identity/소유자 허용 목록은 각각 1개입니다. 실제 저장·수정·새로고침·재로그인 검증까지 마쳤으며 [최신 운영 검증](06_PRODUCTION_ACCEPTANCE.md)을 우선 따릅니다. 계정 초기화를 다시 실행하지 않습니다.

## 2026-12-22 운영 실행 기록

운영 UI는 커밋 `2e525e1`로 main에 반영했고 [Actions 실행 8](https://github.com/son-jw/my-life-planner/actions/runs/50967251291)의 build/deploy가 모두 성공했습니다. Node 22 CI에서 테스트 47개·기존 RLS·소유자 정책·빌드·배포 결과물 검증을 통과했습니다. 운영 주소에서 개인 Google 로그인 버튼을 확인했습니다. 브랜치의 PR 생성은 GitHub 연결 권한 403으로 실패했고 기존 Git 권한의 정상 fast-forward push로 main을 반영했습니다.

초기 인증에서 **400 redirect_uri_mismatch**를 확인한 뒤 Google OAuth 웹 클라이언트의 승인된 리디렉션 URI를 `https://zcoqqnbqzafhhtqlsfiv.supabase.co/auth/v1/callback`으로 수정했습니다. 이후 `invalid_client`는 사용자가 Supabase Client Secret을 직접 수정해 해결했습니다. 재시도한 실제 Google 인증과 Pages 루트 복귀, 소유자 UUID/identity/허용 목록 생성에 성공했습니다. 이전 오류와 초기화 직후 0건은 아래의 과거 실행 상태입니다. Provider·Secret·Manual linking·앱 복귀 설정을 다시 변경하지 않습니다.

- 초기 상태: Auth 사용자 3명, identity 3개, 세션/refresh token 각각 5개, 허용 목록 3행, 일기 1건, 일정 1건. 나머지 네 업무 테이블은 0건. Storage 객체·SCIM·OAuth authorization/consent·MFA·미완료 flow_state는 0건.
- 기존 가입 함수·여섯 테이블 RLS·보호 컬럼 권한·삭제 FK 및 관련 트리거를 읽기 전용으로 점검했습니다. 업무 테이블은 예상 CASCADE 소유 관계였고 추가 업무 테이블은 없었습니다.
- 개인 소유자 마이그레이션을 관리 연결로 적용했습니다. 운영 migration history는 `20261222034631_private_google_owner`이며 로컬 파일 `202612220001_private_google_owner.sql`과 대응합니다. CLI로 전체 push하기 전에 이 이력 차이를 조정해야 합니다.
- 설정 없는 가입 guard와 접근 거부를 먼저 확인했습니다. 검토한 계정/기록 건수가 그대로인지 검사하고 Auth 사용자 테이블을 잠근 단일 트랜잭션에서 3명을 삭제했습니다. CASCADE로 identity·세션·refresh token·허용 목록·일기·일정이 정리되었고 각각 0건을 확인했습니다. DROP/TRUNCATE, Storage 메타데이터 삭제, 다른 프로젝트 변경은 하지 않았습니다.
- 초기화 직후 지정 이메일을 관리 SQL로 private 설정에 넣었습니다. 당시 설정 1행·UUID 미고정·Auth 사용자 0명이었고, 이후 첫 본인 Google 인증으로 계정을 생성하고 UUID를 고정했습니다.
- 운영 DB에서 authenticated 역할과 미등록 UUID의 여섯 테이블 조회/쓰기 및 private 설정/함수 접근 거부, anon의 RPC/테이블 접근 거부를 ROLLBACK 테스트로 검증했습니다. 관리 연결 역할의 다른 Google 이메일 INSERT도 guard의 예상 오류로 거부됐고 롤백했습니다. `SET ROLE supabase_auth_admin`은 관리 연결에서 권한 거부되어 실제 Auth 서비스 역할을 가장한 SQL 검증은 수행하지 못했습니다. Google OAuth HTTP 실인증은 아직 별도입니다.
- 변경 후 보안 점검의 private 테이블 두 개에 대한 'RLS 활성·정책 없음' 정보 항목은 의도된 클라이언트 직접 접근 차단입니다. 기존 SECURITY DEFINER 함수의 비공개 스키마·빈 search_path·제한된 실행 권한을 확인했습니다. [정보 항목 설명](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy).
- 플랫폼 감사 로그와 외부 백업까지 삭제했다고 주장하지 않습니다. 실행 결과 기록에는 개인별 UUID·메일·기록 본문·토큰을 포함하지 않았습니다.

이 앱에서 관리자는 단독 소유자입니다. 다른 사용자 기록을 읽는 범용 관리자 역할이나 RLS 우회 권한을 만들지 않습니다. 계정은 첫 Google 인증 성공 때 Supabase Auth가 생성하고 identity를 연결합니다. 미리 임의의 비밀번호나 auth.users/identities 행을 만들어 두지 않습니다.

## 구현

| 계층 | 동작 |
|---|---|
| 화면 | 기본 `privateGoogleOnly:true`. Google 로그인만 표시. 이메일 가입·비밀번호 로그인·다른 identity 연결 버튼 제거. 체험은 별도 로컬 저장소 |
| 저장소 | 개인 모드의 이메일 가입/로그인/추가 연결 요청을 네트워크 전송 전에 거부. 일반 OAuth 시작·PKCE 복귀는 유지 |
| 배포 | `PRIVATE_GOOGLE_ONLY=true`를 workflow에 고정. verify:build가 개인 모드와 유효한 공개 설정을 확인. 공개 설정에 소유자 이메일 없음 |
| DB 설정 | private 스키마의 singleton `site_owner`: 지정 Google 이메일과 인증 완료 후 고정한 UUID. 브라우저·anon·Auth 관리자 역할의 직접 테이블 접근 차단 |
| 가입 guard | Auth INSERT 전 지정 이메일 + 서버 제공 google provider + 비익명 조건 검사. 설정 없거나 이미 소유자 UUID가 있으면 신규 생성 거부. singleton 행 잠금으로 직렬화 |
| 소유자 확정 | Auth users/identities 트리거가 실제 Google identity의 이메일·email_verified와 Auth 이메일 확인 상태를 검사. 올바른 계정만 UUID 고정/허용 목록 등록 |
| RLS | 기존 user_id 조건 유지. 추가로 고정 UUID + 허용 목록 + 실제 검증된 Google identity 검사. 이전 계정/identity 제거·변경 후 접근 거부 |

DB 제한은 [202612220001_private_google_owner.sql](../../supabase/migrations/202612220001_private_google_owner.sql)로 준비했습니다. 이 파일에는 데이터 삭제나 개인 이메일이 없으며 기존 업무 정책/FK를 완화하지 않습니다. 설정이 없으면 접근을 차단하므로 단독 실행 후 그대로 운영하지 않습니다. 이전 verified_signup 마이그레이션을 뒤에 다시 실행하면 새 접근 함수가 덮어써지므로 적용 순서를 지킵니다.

지정 이메일 설정의 공개 템플릿은 [provision-site-owner.example.sql](../../supabase/provision-site-owner.example.sql)입니다. 실제 이메일을 채운 local 파일은 .gitignore로 제외했으며 Pages에도 포함하지 않습니다. 이미 UUID가 고정된 설정은 이 파일로 덮어쓰지 못합니다.

## 받은 화면과 추가 점검

받은 화면은 `6_owner_permissions`뿐입니다. 여섯 테이블의 소유자 UPDATE와 anon SELECT가 false인 것은 정상이며, 트리거·전체 RLS·등록 누락·삭제 영향까지 검증한 것은 아닙니다.

[prepare-account-reset.readonly.sql](../../supabase/prepare-account-reset.readonly.sql)은 열 개 섹션을 한 결과 표에 표시합니다. Auth 사용자·identity·세션/여섯 업무 테이블·허용 목록의 건수, Auth 트리거·접근 함수·RLS·등록 누락·소유권, 삭제 의존성과 트리거, Storage 메타데이터를 확인합니다. 읽기 전용이며 계정을 생성/삭제하지 않습니다. Storage 소유 객체 건수는 별도 확인이 필요합니다.

## 초기화 당시 실행 순서 (재실행 지침 아님)

1. 의도한 운영 프로젝트인지 관리 연결에서 확인하고 읽기 전용 미리보기를 실행합니다. 추가 테이블·FK·커스텀 트리거의 삭제 영향을 검토합니다. 현재 저장소에 가계부는 없으며 운영에 별도 테이블이 있으면 영향 범위에 포함해 확인합니다.
2. Storage 소유 파일이 있으면 지원되는 Storage 경로로 처리합니다. storage.objects 메타데이터를 SQL로 지우지 않습니다. 파일 처리가 필요한지 확인되지 않은 상태에서 회원 삭제를 시도하지 않습니다.
3. 검토한 private-owner 마이그레이션을 적용합니다. 빈 소유자 설정 상태에서는 새 회원과 데이터 접근이 차단되며, 초기화 중 다른 계정이 새로 등록되지 않습니다.
4. 확인한 대상 프로젝트의 기존 Auth 계정과 연결 기록을 요청 범위대로 초기화합니다. Auth·identity·세션·여섯 테이블·허용 목록 및 추가 영향 테이블의 잔여 상태를 확인합니다. 관계없는 스키마를 DROP/TRUNCATE하지 않습니다. 이 작업용 무조건 전체 DELETE 파일은 저장소에 넣지 않았습니다.
5. 기존 계정이 정리된 뒤 지정 이메일을 담은 Git 제외 local 설정 SQL을 실행합니다. 이는 이메일 설정이며 아직 Auth 계정 생성은 아닙니다.
6. 개인 모드 소스를 검토·배포하고 사용자가 본인 브라우저의 같은 탭에서 지정 Google 계정으로 인증합니다. Auth가 새 계정·identity를 생성하고 트리거가 단독 소유자 UUID를 고정합니다. Supabase의 신규 가입 허용을 첫 로그인 전에 일괄 끄면 이 계정도 만들 수 없으므로 기존 설정을 임의로 바꾸지 않습니다. DB guard가 다른 이메일/제공자를 거부합니다.
7. 소유자 UUID·Google identity·저장/새로고침, 다른 계정의 가입/접근 거부를 실제 환경에서 검증합니다. 고정되지 않은 상태를 성공으로 표시하지 않습니다.

기존 Google Cloud Client·Provider·Manual linking·복귀 URL을 반복 설정하지 않습니다. 별도 Auth hook을 추가하는 방식도 아닙니다. DB 트리거 거부는 Auth의 일반 signup/OAuth 오류로 표시될 수 있습니다. 본인 Auth 동작과 운영 DB 접근 제한은 검증했고 다른 Google 실계정의 HTTP 거부 시험은 남아 있습니다.

Auth의 사용자 생성 → identity 생성 → 이메일 확인 순서는 [공식 Auth 구현](https://github.com/supabase/auth/blob/master/internal/api/external.go)을 참고했고 임시 DB에서 재현했습니다. [Google identity](https://supabase.com/docs/guides/auth/identities), [Auth 사용자 삭제](https://supabase.com/docs/guides/auth/managing-user-data#deleting-users)도 참고합니다.

## 검증 결과와 재현

- `npm test`: 47개 통과. 개인 모드 기본 ON, 이메일 가입/로그인/추가 연결의 요청 전 거부, 개인 이메일을 포함하지 않는 PKCE 시작 포함.
- `npm run test:rls`: 기존 일반 모드 마이그레이션/RLS/보존과 읽기 전용 미리보기 통과.
- `npm run test:owner`: PGlite + 최소 Auth 스텁. 정책 재적용·데이터 미삭제, 미설정 거부, 다른 이메일/제공자/익명/metadata 위조 거부, 검증된 Google identity와 두 가지 생성 순서, UUID 하나 고정, private 설정 ACL, 여섯 테이블 CRUD/소유권·이전 계정 거부, identity 변경 즉시 차단, 임시 DB에서 소유자 삭제 후 재인증 시 새 UUID 고정 통과. 실제 동시 연결 경쟁은 미검증이며 운영 Auth 성공 결과는 최신 운영 검증에 별도 기록했습니다.
- 시스템 Chrome의 기존 플래너/이메일·탈퇴/OAuth 브라우저 테스트 통과. 이전 일반 모드는 명시적 false 설정으로 회귀하며, 개인 모드의 이메일 UI 제거·Google 로그인·추가 연결 제거·백엔드 거부 시 세션 정리도 검증. Auth·Google은 모의이며 운영 호출하지 않음.
- 기존 공개 설정을 환경으로 전달한 운영 빌드와 `verify:build` 통과. Google 전용 ON·탈퇴 OFF. 로컬 빌드 검증과 위에 기록한 실제 Pages 배포 성공을 구분합니다.

UI 플래그만으로 다른 계정의 접근을 차단했다고 판단하지 않습니다. 운영 DB 정책과 실제 Google 인증/기록 유지를 함께 확인했습니다. 검증 범위와 세션 자동 갱신 등 남은 항목은 [최신 운영 검증](06_PRODUCTION_ACCEPTANCE.md)에 기록했습니다.
