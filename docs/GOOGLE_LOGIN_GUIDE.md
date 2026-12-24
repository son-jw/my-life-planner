# Google 자동 가입·로그인

업데이트: 2026-12-23 (Asia/Seoul). 현재 정책은 **누구나 Google로 계속하기를 누르면 가입·로그인**하는 방식입니다. 이전의 단일 Google 계정 제한은 해제했습니다. 기존 관리자 계정과 기록은 보존하며 사용자별 데이터 격리는 유지합니다. [최신 운영 검증](auth/07_PUBLIC_GOOGLE_SIGNUP.md)을 우선 따릅니다.

## 사용자 흐름

1. 운영 [My Life Planner](https://son-jw.github.io/my-life-planner/)에서 **Google로 계속하기**를 선택합니다.
2. 같은 탭에서 Google 계정 인증을 마칩니다.
3. 처음이면 Supabase Auth 계정과 Google identity가 만들어지고, 검증 완료 후 DB 트리거가 자동 등록합니다. 기존 계정이면 같은 UUID로 로그인합니다.
4. 앱 루트로 돌아와 본인 기록만 불러옵니다. 신규 사용자의 업무 기록은 빈 상태이며 체험 데이터나 관리자 기록을 복사하지 않습니다.

이메일·비밀번호 가입과 다른 이메일의 추가 연결은 운영에서 제공하지 않습니다. 동일 이메일 자동 identity 연결은 Supabase Auth가 담당하며 클라이언트가 UUID나 기록을 합치지 않습니다. 기존 일반 모드의 이메일/수동 연결 코드는 명시적인 테스트 설정으로만 회귀 검증합니다.

카카오·네이버 확장을 위한 공통 로그인/연결 코드와 기본 비활성 DB 마이그레이션을 준비했습니다. 운영 활성화·실계정 검증은 별도이며, [다중 제공자 준비 및 적용 순서](auth/08_MULTI_PROVIDER_FOUNDATION.md)를 따릅니다. 기존 Google 운영 정책은 유지합니다.

## DB 정책

- 인증 정책은 `schema.sql`(신규 프로젝트만), 기존 마이그레이션들, `20261223015555_public_google_signup.sql` 순서입니다. 이후 백업 복원 RPC는 `20261223041632_atomic_backup_restore.sql`에서 추가하며 인증 정책은 유지합니다. 기존 DB에 schema.sql 전체나 이전 정책을 다시 실행하지 않습니다. [최신 배포 절차](DEPLOY_GUIDE.md)를 참고합니다.
- Auth INSERT는 서버 제공 Google provider·비익명·이메일 조건을 요구합니다. 이후 확인된 Auth 이메일과 실제 Google identity의 이메일/검증 상태를 확인해 자동 등록합니다. 사용자 수정 metadata는 권한의 근거가 아닙니다.
- Auth 사용자 → identity → 이메일 확인 순서와 이미 확인된 사용자 → identity 순서를 모두 처리합니다. 클라이언트가 허용 목록이나 등록 함수를 호출하지 못하게 합니다.
- 여섯 업무 테이블은 기존 RLS의 `user_id=auth.uid()`와 Google 접근 검사를 모두 적용합니다. 소유자 컬럼 UPDATE 및 다른 사용자 목표/습관의 FK 연결도 차단합니다.
- 기존 `site_owner` 행은 관리자 식별 이력으로 보존합니다. 이 계정에도 타 사용자 데이터 조회 우회 권한은 부여하지 않습니다.
- 가계부 UI·테이블은 저장소에 없습니다.

## 세션과 복귀 주소

공식 `@supabase/auth-js` 2.120.1의 로컬 번들로 PKCE를 처리합니다. OAuth verifier는 기본 같은 탭의 sessionStorage에 임시 저장하며, 개인 기기 로그인 유지 선택 시 localStorage를 사용합니다. 설치 앱·푸시 클릭 복귀와 세션 유지 범위는 [PWA·푸시 안내](PWA_PUSH_GUIDE.md)를 따릅니다. 로그인 세션과 refresh는 CloudStore가 단독 관리하며 Google provider token은 저장하지 않습니다. 콜백 코드·오류·토큰은 주소에서 지우고 서버 확인 UUID가 일치해야 세션을 수용합니다.

- Google 제공자 콜백: `https://zcoqqnbqzafhhtqlsfiv.supabase.co/auth/v1/callback`
- 앱 복귀: `https://son-jw.github.io/my-life-planner/`
- 배포 플래그: `GOOGLE_ONLY=true`, `PRIVATE_GOOGLE_ONLY=false`, 회원 탈퇴 OFF.

기존 Google Client·Supabase Provider·Site URL·Redirect URLs를 반복 설정하지 않습니다. Client Secret·비밀번호·인증 링크를 소스나 채팅에 저장하지 않습니다. 현재 Google Cloud 앱은 외부/Testing이지만 기본 `email profile` 로그인만 요청하므로 [Google의 테스트 사용자 제한 예외](https://support.google.com/cloud/answer/15549945?hl=en)에 해당합니다. 테스트 목록 밖 계정의 실제 자동 가입을 확인했습니다. 이후 추가 Google API scope를 요청한다면 게시/검증 조건을 다시 검토합니다.

## 재현

```powershell
npm ci
npm test
npm run test:rls
npm run test:owner
npm run test:google-signup
npm run build
```

유효한 공개 Supabase 설정을 환경으로 전달해 빌드한 뒤 `npm run verify:build`를 실행합니다. 배포된 Auth SDK를 사용하는 하위 경로 UI 회귀는 `tests/oauth_browser_test.py`입니다. Auth는 모의이며 실제 Google 시험과 구분합니다. 운영 DB 역할 검증은 [롤백 SQL](../supabase/verify-public-google-rls.rollback.sql)을 사용합니다. 실제 계정 인증과 배포 결과는 최신 운영 검증에 기록합니다.
