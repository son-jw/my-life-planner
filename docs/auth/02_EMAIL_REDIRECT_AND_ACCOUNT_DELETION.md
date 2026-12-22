# 이메일 인증 복귀 수정과 회원 탈퇴 구현 준비

2026-12-21 후속: 아래는 12월 11일 당시의 기록입니다. 이후 Google 로그인·연결을 구현했으며 [현재 결과](04_GOOGLE_OAUTH_RELEASE.md)를 따릅니다. 탈퇴는 기본 OFF를 유지하고 운영 배포·실검증은 수행하지 않았습니다.

작성일: 2026-12-11 (Asia/Seoul).

사용자가 이메일 인증 복귀 오류의 소스 수정·테스트와 이후 회원 탈퇴 추가를 요청했다. 이메일 복귀 수정과 탈퇴 기능의 브라우저·서버 소스를 준비했다. **운영 배포·활성화·실제 탈퇴 검증은 아직 하지 않았다.** Google 로그인·계정 연결은 계속 미구현이다.

## 1. 이메일 인증 복귀 수정

보고된 인증 메일은 `redirect_to=https://son-jw.github.io/`를 포함하여 `/my-life-planner/` 경로가 빠져 있었다. 과거 오류 링크에는 `otp_expired`도 있었으나, 링크 유효성 문제와 복귀 경로 누락은 구분한다.

기존 `CloudStore.signUp()`은 복귀 주소를 지정하지 않았다. Supabase는 명시된 복귀 주소가 없으면 허용된 Referer를 선택하고, 이후 Site URL로 돌아갈 수 있다. 따라서 Site URL을 저장하는 것만으로 하위 경로 복귀가 보장된다고 안내한 것은 불충분했다. 근거: [Supabase Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [Auth GetReferrer 구현](https://github.com/supabase/auth/blob/master/internal/utilities/request.go).

변경:

- `site/src/app.js`의 `submitAuth()`가 `new URL('./', location.href).href`로 현재 앱 루트를 계산한다. 화면 hash와 query를 인증 복귀 주소에 포함하지 않는다.
- `site/src/store.js`의 `signUp(email, password, redirectTo)`가 `redirect_to` query를 명시한다. 복귀 주소는 필수이며 HTTPS 또는 HTTP loopback만 허용한다. 사용자 정보·query·hash를 포함한 주소는 거부한다.
- 운영 예상값은 `https://son-jw.github.io/my-life-planner/`, 로컬은 현재 개발 서버의 루트다. 로컬을 운영 주소로 강제하지 않는다.
- 가입 후 자동 로그인하지 않고 기존 이메일 인증·명시적 로그인 흐름을 유지한다.

실제 반영 후 검증 순서:

1. Supabase의 Site URL과 허용 복귀 주소에 전체 운영 경로를 확인한다. 로컬 주소는 필요할 때만 별도 허용한다.
2. 승인된 소스를 Pages에 배포한다. 현재 변경은 작업 브랜치에서 관리하며 운영에 반영되지 않았다.
3. 변경된 사이트에서 새로 발송한 인증 메일의 `redirect_to`에 `/my-life-planner/`가 있는지 확인한다. 기존 메일은 자동 갱신되지 않는다.
4. 본인 브라우저에서 인증·복귀·기존 비밀번호 로그인을 확인한다. 실제 링크나 토큰은 문서·채팅에 남기지 않는다.

메일 템플릿의 기본 `{{ .ConfirmationURL }}`를 실제 토큰이나 오류 URL로 교체하지 않는다. `otp_expired`가 계속되면 이미 사용된 링크·만료·메일 보안 도구의 선행 접근 등을 Auth 로그로 별도 조사한다. 이번 코드 수정이 만료된 링크를 복원하는 것은 아니다.

## 2. 회원 탈퇴의 동작과 범위

현재 이메일·비밀번호 계정을 대상으로 한다. 설정에서 활성화된 경우에만 회원 탈퇴 버튼이 나타난다. 사용자에게 영구 삭제 범위를 안내하고 JSON 내보내기, 현재 비밀번호, `회원 탈퇴` 확인 문구를 제공한다.

| 구성 | 파일·함수 | 동작 |
|---|---|---|
| 설정·확인 화면 | `site/src/app.js`: `accountDeletionPanel()`, `openDeleteAccount()`, `submitDeleteAccount()` | 기본 숨김, 취소 가능, 처리 중 중복 제출 방지, 실패 시 비밀번호 입력 제거 |
| 브라우저 요청 | `CloudStore.deleteAccount()` | 현재 사용자 JWT와 비밀번호·확인 문구만 전송. 대상 UUID를 받지 않음. 삭제 요청 자동 재시도 없음 |
| 서버 진입점 | `supabase/functions/delete-account/index.ts` | 서버 환경에서 설정을 읽고 handler 실행. `site/`에서 import하지 않음 |
| 서버 권한·삭제 | `handler.js`: `createDeleteAccountHandler()` | Auth 서버에서 본인 확인 → 해당 이메일의 비밀번호 재검증 → 두 사용자 ID 일치 확인 → 그 사용자만 Admin API로 삭제 |
| Gateway 검사 | `supabase/config.toml` | `delete-account`의 `verify_jwt=true` 유지. handler에서도 `/auth/v1/user`로 확인 |
| 기본 비활성화 | 공개 설정·서버 환경 | 양쪽 활성화가 필요. 이번에는 기본 OFF |

Auth 사용자 삭제는 서버 권한이 필요하다. 관리자 키를 브라우저나 GitHub Pages에 넣지 않는다. 클라이언트가 전달한 사용자 ID나 metadata로 삭제 대상을 결정하지 않는다. 근거: [Auth Admin deleteUser](https://supabase.com/docs/reference/javascript/auth-admin-deleteuser).

## 3. 삭제 범위와 안전성

- 기존 `schema.sql`은 여섯 업무 테이블의 `user_id`와 private 허용 명단을 `auth.users(id) ON DELETE CASCADE`로 연결한다. **운영 FK가 이 정의와 일치해야** Auth 삭제 시 해당 사용자의 기록이 함께 삭제된다.
- 사용자 기록을 브라우저에서 테이블별로 먼저 지우는 방식은 사용하지 않는다. Auth 삭제 전 단계에서 다른 사용자의 데이터에 접근하지 않는다.
- RLS·스키마·기존 마이그레이션을 변경하지 않았다. 운영 적용 전 실제 객체·권한 확인은 [사전 준비 문서 6절](01_GOOGLE_AUTH_PREPARATION.md#6-운영-db-확인용-읽기-전용-sql)로 진행한다.
- 비밀번호 재검증으로 생성된 임시 세션은 성공·실패 시 로그아웃을 시도한다. 기존 브라우저 세션은 삭제 성공 응답을 확인한 뒤에만 지운다.
- 검증된 MFA factor가 있는 계정은 비밀번호만으로 삭제하지 않고 거부한다. OAuth 전용 계정·MFA 탈퇴 흐름은 후속 설계 대상이다.
- Storage 객체 소유권 때문에 Auth 삭제가 실패할 수 있다. 현재 앱에는 Storage 기능이 없지만 운영의 실제 객체 유무는 미확인이다. 실패 시 임의로 파일이나 업무 테이블을 추가 삭제하지 않는다.
- Auth 삭제 후 이미 발급된 JWT가 즉시 무효화되는 것은 아니다. 현재 설계는 허용 명단·Auth 사용자 확인 게이트와 FK로 삭제 계정의 신규 데이터 접근을 제한한다. 운영의 RLS 정의가 달라졌다면 별도 검토가 필요하다.
- 내보낸 JSON, 외부 백업, 다른 탭에 이미 표시된 메모리 내용까지 지우는 기능은 아니다. 현재 탭의 인증 세션·화면 데이터를 정리한다.
- 삭제 후 통신 장애가 나면 실제 삭제 여부를 확인하지 못할 수 있다. 성공으로 표시하거나 자동 재시도하지 않고 계정 상태 확인을 안내한다.

근거: `supabase/schema.sql`, 지정 verified-signup 마이그레이션, [Supabase 사용자 삭제·Storage·JWT 주의점](https://supabase.com/docs/guides/auth/managing-user-data#deleting-users).

## 4. 서버 설정과 후속 적용 순서

다음은 **향후 사용자 승인 후 수행할 절차**다. 이번 작업에서 배포·서버 설정 저장·실제 삭제를 실행하지 않았다.

1. 이메일 복귀 수정부터 반영하고 새 메일의 운영 복귀·로그인을 확인한다. 탈퇴 UI 설정은 OFF로 유지한다.
2. 운영 DB의 기존 스키마·RLS·여섯 업무 테이블과 허용 명단의 FK를 읽기 전용 SQL로 확인한다. SQL 미적용·누락이 발견되면 별도 최소 변경안과 적용 승인을 받는다.
3. 별도 테스트 프로젝트의 가상 계정으로 실제 Auth 삭제·cascade·다른 사용자 데이터 보존을 검증한다. 실제 기존 사용자에게 시험하지 않는다.
4. Edge Function은 `delete-account` 폴더의 두 파일과 `supabase/config.toml`을 사용한다. 기존 CLI가 있는 경우 아래는 배포 명령 예시다. 키·토큰을 명령에 직접 적지 않는다.

   ```text
   supabase functions deploy delete-account --project-ref zcoqqnbqzafhhtqlsfiv
   ```

5. 서버의 기본 제공 환경 변수 `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`의 제공 여부만 관리자가 확인한다. 키 값은 출력하거나 문서에 기록하지 않는다. 필요한 환경이 없으면 handler는 503으로 거부한다. 다른 키 체계를 사용하는 프로젝트라면 먼저 별도 호환 검토를 한다.
6. 서버 활성화 전에는 `MLP_ACCOUNT_DELETION_ENABLED`를 미설정 또는 `false`로 둔다. 승인된 운영 검증 이후에만 `true`로 설정한다.
7. 서버의 `MLP_ALLOWED_ORIGINS` 기본값은 `https://son-jw.github.io`다. 로컬 테스트용 별도 프로젝트에서만 실제 `http://127.0.0.1:<port>` 원본을 추가한다. 와일드카드를 쓰지 않는다.
8. 서버의 인증·비밀번호·대상 사용자 ID 검증과 실제 cascade 검증을 완료한 후 GitHub Actions **Repository Variable** `ACCOUNT_DELETION_ENABLED=true`를 설정하고 승인된 빌드·배포를 진행한다. 이 값은 공개 UI 제어값이며 비밀키가 아니다. `.env.example`은 자동 로드되지 않는다.
9. 로컬 화면 확인에는 Git에서 제외되는 `site/src/config.js`에 `accountDeletionEnabled: true`를 명시할 수 있다. 실제 서버 기능을 사용하려면 별도 테스트 서버도 준비되어야 한다. 모의 브라우저 검증은 코드의 fake 설정과 응답만 사용한다.

서버와 공개 빌드 설정의 차이:

| 설정 | 위치 | 기본값·의미 |
|---|---|---|
| `ACCOUNT_DELETION_ENABLED` | Actions Variable / 공개 빌드 환경 | `false`. 빌드된 `config.accountDeletionEnabled` 제어. `true`·`false` 외의 문자열은 빌드 실패 |
| `MLP_ACCOUNT_DELETION_ENABLED` | Supabase Edge Function 환경 | 미설정은 OFF. 서버에서 실제 요청 수락 여부 제어 |
| `MLP_ALLOWED_ORIGINS` | Supabase Edge Function 환경 | 운영 브라우저 원본 기본값. 필요 시 쉼표 구분 |
| Supabase 관리자 키 | Edge Function 기본 환경에만 존재 | 브라우저·빌드·Actions 공개 Variables로 전달 금지 |

환경 변수·Gateway 근거: [Edge Function secrets](https://supabase.com/docs/guides/functions/secrets), [Authorization headers](https://supabase.com/docs/guides/functions/auth-headers).

## 5. 검증 결과와 한계

| 검증 | 결과 |
|---|---|
| `npm test` | 33개 통과. 가입 복귀 주소·세션 회귀, 탈퇴 활성화 게이트·인증·다른 대상 주입 거부·비밀번호·MFA·삭제 실패·비밀값 비노출 검사 |
| `tests/signup_browser_test.py` | 시스템 Chrome으로 통과. 하위 경로와 query/hash 제거, 기존 인증·로그인, 모바일 탈퇴 취소·문구 검증·실패 세션 유지·성공 정리·중복 제출·체험 모드 확인 |
| `npm run build` 및 공개 결과물 검사 | 기본 OFF 빌드와 가상 공개 설정을 사용한 ON 빌드 성공. 최종 결과물은 OFF로 복원. 서버 handler·관리 API 경로·관리 키 환경 변수명이 `dist/`에 포함되지 않음을 확인 |
| 변경 파일·문서 검사 | 실제 자격 증명 패턴·깨진 상대 링크·공백 오류 없음. 앱 소스와 기존 SQL 변경 범위에서 기존 DB/RLS 마이그레이션 파일은 수정하지 않음 |
| Deno·실제 Edge Function 실행 | 미검증. 로컬 Deno 미설치. Node에서 순수 handler를 모의 fetch로 검증한 결과와 구분 |
| 실제 이메일 발송·복귀 | 수정된 버전의 운영 배포 후 사용자 확인 필요 |
| 실제 탈퇴·데이터 cascade·다른 사용자 격리 | 미검증. 운영·테스트 프로젝트에서 실제 삭제 요청을 실행하지 않음 |

테스트 격리 이슈: 최초 하위 경로 브라우저 테스트에서 로컬 경로 매핑이 모의 config를 덮어 실제 Supabase로 테스트 주소의 가입 요청이 전송됐고 이메일 주소 오류가 반환됐다. 이후 config 모킹 우선순위를 수정하고 다른 Supabase 호스트 호출을 차단했다. 수정 후 브라우저 테스트는 모의 응답으로 통과했다. 최초 거부 요청의 운영 이력은 관리자 Auth 로그에서 별도 확인할 수 있으며, 실제 계정 생성 성공으로 보고하지 않는다.

실제 인증 링크·토큰·비밀번호·키는 테스트 결과나 이 문서에 기록하지 않았다. 테스트의 계정·비밀번호·토큰은 가상 fixture다.

## 6. 남은 작업 및 판정

다음 실행 절차와 결과 양식은 [배포·탈퇴 검증 체크리스트](03_ACCOUNT_DELETION_RELEASE_CHECKLIST.md)를 사용한다. [탈퇴 전용 SQL](../../supabase/verify-account-deletion.readonly.sql)은 실제 소유 FK·추가 참조·트리거를 카탈로그에서 읽는다. 운영 적용이나 삭제를 수행하지 않으며 실제 PostgreSQL 실행은 미검증이다.

- [ ] 변경 소스 검토 및 이메일 복귀 수정의 배포 승인.
- [ ] 배포 후 새 인증 메일의 전체 앱 경로 복귀·로그인 확인.
- [ ] 운영 DB 마이그레이션·RLS·권한·FK·등록 누락 확인.
- [ ] 별도 테스트 프로젝트에서 실제 탈퇴·cascade·세션·다른 사용자 보존 확인.
- [ ] Edge Function 환경·Gateway·CORS·비밀값 비노출 확인.
- [ ] 승인 후 서버 활성화, 마지막에 공개 UI 활성화 및 배포.

이메일 복귀 수정은 소스·모의 검증 완료이며 운영 반영 대기다. 회원 탈퇴는 소스 준비 완료·기본 비활성화 상태다. **운영 탈퇴 활성화는 NO-GO**이며, 실DB와 Edge Function 검증 및 사용자 배포 승인이 선행되어야 한다.
