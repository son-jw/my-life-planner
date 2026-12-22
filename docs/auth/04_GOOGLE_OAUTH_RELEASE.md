# Google OAuth 구현 및 출시 검증

2026-12-22 변경: 지정 Google 계정 한 개만 사용하는 정책을 운영에 적용했고 실제 로그인·업무 저장·재로그인 검증을 완료했습니다. **현재 결과는 [최신 운영 검증](06_PRODUCTION_ACCEPTANCE.md)을 우선 따릅니다.** 아래는 다중 사용자 OAuth 구현 당시의 과거 기록입니다. 초기화 이력은 [개인 모드 전환](05_ACCOUNT_RESET_BOOTSTRAP.md)에 남겼으며 다시 실행하지 않습니다. 공개 UI는 Google 전용이며 이전 일반 가입·다른 이메일 연결은 회귀 검증용 코드로 유지합니다.

작성일: 2026-12-21 (Asia/Seoul).

## 현재 결과

| 항목 | 상태 |
|---|---|
| 관리자 OAuth 설정 | 사용자 완료 보고. 이번 작업에서 설정 변경 없음 |
| 로그인·다른 이메일 연결·신규 사용자 | 소스 구현, 모의 Auth 검증 완료 |
| 같은 이메일 자동 연결 | Supabase에 위임. 동일 UUID 수용·기록 보존 검증, 실제 자동 연결 미검증 |
| Node | 45/45 통과 |
| PostgreSQL | PGlite 엔진 + Auth 스텁. 마이그레이션 반복 적용, Google 신규 등록/미인증 거부, 여섯 테이블 RLS/소유권, 기존 UUID·이메일·행 내용 보존 통과 |
| Chrome OAuth | dist의 하위 경로에서 공식 SDK 실행. Auth는 모의. 여섯 데이터 JSON 동일성·취소·충돌·다른 UUID 거부·중복/다른 탭 복귀·갱신·모바일/테마/체험 분리 통과 |
| 기존 플래너·이메일 회귀 | TEST_REPORT의 2026-12-21 실행 결과 참조 |
| 운영 DB·실제 Google·실제 신규 가입 | 미검증. 운영 변경·실계정 생성·인증 없음 |
| 가계부 | 저장소에 기능/테이블 없음. 보존 검증 불가 |
| 운영 배포 | 미실행. 변경은 로컬 작업 트리에 있음 |

## 배포 전

1. 관리자가 의도한 운영 프로젝트인지 확인하고 `supabase/verify-google-auth.readonly.sql`의 모든 SELECT 결과를 확인합니다. 객체 누락 시 후속 쿼리를 실행하지 말고 차이를 검토합니다. SQL은 읽기 전용이고 마지막에 ROLLBACK합니다.
2. 기대값: 여덟 객체 존재, signup 트리거 활성화, trusted Auth 필드 검사, SECURITY DEFINER/빈 search_path 및 anon/client 직접 실행 금지, 여섯 테이블의 소유자+허용목록 RLS, `eligible_missing_allowlist=0`, 소유자 UPDATE와 anon SELECT 모두 false입니다. 추가 트리거·정책도 검토하며 이름/건수만으로 전체 보안 통과를 판정하지 않습니다.
3. 누락 시 운영 수정은 실행하지 않고 기존 signup 마이그레이션의 영향과 최소 적용 범위에 별도 승인을 받습니다.
4. Node 22+에서 `npm ci`, `npm test`, `npm run test:rls`, `npm run build`를 확인합니다. 유효한 공개 Supabase 설정으로 빌드 후 `npm run verify:build`를 실행합니다. Actions에도 설치·RLS·배포 파일 검증 단계를 추가했으며 DB 마이그레이션은 실행하지 않습니다.
5. 기존 Pages 변수 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`를 사용합니다. Client Secret은 브라우저·Actions Variables·저장소에 추가하지 않습니다. 탈퇴 활성화 변수는 기존 OFF를 유지합니다.
6. 검토 후 사용자 승인 범위에 따라 main 반영/Pages 배포를 진행합니다. 이 문서는 배포 승인 자체가 아닙니다.

## 사용자가 수행할 실제 인증 시험

운영 주소: `https://son-jw.github.io/my-life-planner/`. Supabase가 재개되어 정상 작동해야 합니다. Google 인증은 본인 브라우저의 같은 탭에서 진행합니다. 시험용 계정·가상 기록을 우선 사용합니다.

| 시험 | 절차와 기대 결과 |
|---|---|
| 기준 기록 | 기존 이메일 로그인 → 설정에서 계정 ID 확인 → JSON 내보내기. 본인 화면에서 건수·내용 비교용 보관 |
| 같은 이메일 | 로그아웃 → Google로 계속하기 → 같은 이메일 선택 → 같은 UUID·같은 기록. 이메일 재로그인도 동일 |
| 다른 이메일 | 기존 이메일 로그인 → 설정 → Google 계정 연결 → 다른 Google 이메일 → 기존 UUID, 연결 이메일 별도 표시, JSON 내용 동일 |
| 연결 후 로그인 | 로그아웃 → 연결한 Google로 로그인 → 기존 UUID·기록 유지. 이메일 로그인도 재확인 |
| 신규 Google | 별도 새 Google 계정 → 새 UUID, 기존 여섯 테이블 기록 미노출. 가상 일기/일정 저장·새로고침 가능 |
| 취소 | 기존 로그인에서 연결 시작 → Google 취소/뒤로 → 기존 세션·기록 유지, 다시 시도 가능 |
| 충돌 | 별도 테스트 계정에 이미 연결된 Google identity로 연결 시도 → 오류, 기존 계정 유지. 운영 실사용자 identity를 시험용 변경하지 않음 |
| 복귀·새로고침 | 전체 앱 하위 경로 복귀, 인증 query/hash 제거, 새로고침 정상, 재사용 코드 중복 교환/계정 교체 없음 |
| 실제 RLS | 별도 승인한 테스트 환경의 두 계정으로 본인 CRUD, 타인 조회·수정·삭제·소유자 위조 거부. 로컬 SQL 통과와 구분 |

이미 서로 다른 UUID에 저장된 두 계정의 기록을 합치는 기능은 없습니다. 예상과 다른 UUID가 보이면 기록을 옮기거나 기존 계정을 삭제하지 말고 인증 흐름을 확인합니다.

## 결과 회신

UUID·이메일·JSON·토큰 원문 없이 다음 상태만 공유하면 됩니다.

```text
운영 DB 읽기 전용 점검: 미실행 / 차이 없음 / 차이 있음(객체 종류)
Pages 배포: 미실행 / 완료
같은 이메일: UUID 동일 여부, 기록 동일 여부
다른 이메일 연결: UUID 동일 여부, Google 이메일 표시 여부, 기록 동일 여부
신규 Google: 새 UUID 여부, 기존 기록 미노출, 저장/새로고침 여부
취소/충돌: 기존 세션·기록 유지 여부
이메일·Google 재로그인: 통과 / 실패
실제 RLS: 미검증 / 승인 환경에서 통과 / 실패 항목
오류: 오류 코드 또는 한국어 안내만
```

소스·모의 검증은 완료했습니다. 운영 DB 적용 상태와 Google 실계정 시험이 끝나기 전에는 운영 연동 전체를 완료로 표시하지 않습니다.

## 변경 파일

- 인증/UI: `site/src/store.js`, `site/src/app.js`, `site/src/oauth.js`, `site/src/oauth-client.js`, `site/src/vendor/supabase-auth.js`, `site/src/vendor/supabase-auth.LICENSE`, `site/assets/style.css`.
- 빌드/배포: `package.json`, `package-lock.json`, `scripts/build-auth.js`, `scripts/build.js`, `scripts/verify-build.js`, `.github/workflows/deploy.yml`, `start.cmd`.
- 검증: `tests/oauth.test.js`, `tests/oauth_browser_test.py`, `tests/google_rls.sql`, `tests/signup_rls.sql`, `tests/signup_rls_test.mjs`, `supabase/verify-google-auth.readonly.sql`.
- 문서: `README.md`, `docs/GOOGLE_LOGIN_GUIDE.md`, `docs/DEPLOY_GUIDE.md`, `docs/ARCHITECTURE.md`, `docs/TEST_REPORT.md`, `docs/auth/01_GOOGLE_AUTH_PREPARATION.md`, `02_EMAIL_REDIRECT_AND_ACCOUNT_DELETION.md`, `03_ACCOUNT_DELETION_RELEASE_CHECKLIST.md`, 본 문서.

기존 schema·signup 마이그레이션·Edge Function·실제 로컬 config는 수정하지 않았습니다. 커밋·푸시·main 병합·배포도 실행하지 않았습니다.
