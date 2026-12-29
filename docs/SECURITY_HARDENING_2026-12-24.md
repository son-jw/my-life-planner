# 보안 보완 및 운영 반영 · 2026-12-24

사용자가 README와 남은 보안 보완을 main에 반영하고 배포하도록 승인한 후 수행한 변경이다. 기존 검토 브랜치의 README/문서 커밋 `98bf144`를 함께 포함한다. 운영 DB 데이터·스키마·Google 설정·VAPID 키·Storage·RLS·예약 작업은 변경하지 않는다.

## 적용한 보완

- `.gitignore`에 `dayweave-*.json`, 비공개 백업 폴더, 개인키 파일을 추가했다. 이 규칙은 이미 추적된 파일을 소급 삭제하지 않는다. 이번 점검에서 실제 개인 백업의 Git 노출은 발견하지 않았다.
- `scripts/security-check.js`는 소스/스테이지/배포 산출물에서 알려진 비밀키·토큰·개인키 형식, 비공개 설정 경로, 백업 파일명과 이름이 바뀐 JSON 백업 형식을 검사한다. 파일/줄/규칙만 출력하며 일치 값은 출력하지 않는다. `anon` 레거시 JWT와 publishable key는 의도된 공개 설정으로 구분한다. 이미지 OCR·메타데이터·모든 고엔트로피 비밀 탐지는 범위 밖이다.
- `.githooks/pre-commit`은 커밋할 스테이지 내용만 검사한다. CI는 설치 여부와 관계없이 `security:check`, `security:dist`를 수행한다. GitHub Secret Scanning 서비스 자체를 켰다는 의미는 아니다.
- Actions 5개는 공식 `actions/*` 저장소의 해당 버전 태그가 가리키는 커밋으로 고정했다. checkout은 `persist-credentials:false`, 빌드는 contents/pages 읽기만, 배포 job만 Pages 쓰기/OIDC를 가진다. 앱의 공개 Supabase 설정과 Google 전용 배포 플래그는 유지한다.
- 문서에 `no-referrer` 메타 정책과 명시적인 frame/worker/manifest CSP를 적용했다. `security.js`는 iframe 안에서 세션 복원·초대 캡처·데이터 요청 전에 앱 시작을 중단하고 비활성 안내문만 보여준다. 일반 탭과 홈 화면 PWA는 그대로 실행된다.

## 운영 인증 설정: 승인 후 적용 완료

처음 Email OFF 저장은 자동 승인 검토에서 거절되어 취소했다. 이후 사용자가 이메일 가입·로그인만 끄도록 명시적으로 승인하여 운영 프로젝트의 Email provider만 OFF로 저장했다. Google provider와 신규 가입은 ON이며 나머지 인증 옵션은 변경하지 않았다. Auth 설정 변경이므로 SQL 마이그레이션이나 Edge 재배포는 수행하지 않았다.

운영 API에서 이메일 가입은 HTTP 400 `email_provider_disabled`, 비밀번호 로그인은 HTTP 422 `email_provider_disabled`, 이메일 OTP는 HTTP 422 `otp_disabled`로 거부됐다. 실제 사용자 대신 `.invalid` 주소를 사용했고 사용자 수는 그대로다. Google OAuth 진입의 HTTP 302와 Supabase callback, 새 Chrome 탭의 기존 Google 계정 실제 인증 완료 및 복귀 코드 제거를 확인했다. 기존 앱 탭도 새로고침 후 재로그인 없이 정상 진입했다.

저장 직후 사용자 2명·비밀번호 자격증명 0개·기존 세션 6개의 식별 지문이 같았다. 회원/identity, 개인·그룹 기록, 푸시 구독·키·cron·RLS 정책 지문도 변경 전후 일치했다. 이후 실제 Google 재로그인은 의도적으로 새 세션을 생성하는 검증으로 구분했다. 기존 두 사용자의 authenticated 역할로 개인 6개 테이블 및 개인 백업의 본인 행만 보이는 것과 접근 gate 통과를 읽기 전용 트랜잭션에서 확인했다.

푸시 Edge v3는 ACTIVE이며 활성 기기 1개가 발송 자격을 유지한다. 같은 날 앞선 테스트의 기기 표시 응답은 있으나 일일 테스트 5회 한도 때문에 Email OFF 이후 새 알림은 발송하지 않았다. 실제 추가 수신을 이번 설정 변경 후 검증한 것으로 표시하지 않는다. 구독 재등록·VAPID 변경·기존 세션 로그아웃은 수행하지 않았다.

유출 비밀번호 방지 옵션은 관리자 화면에서 Pro 이상 전용으로 표시된다. 무료 프로젝트를 임의 업그레이드하거나 비용을 발생시키지 않았으며, 이 경고를 해결했다고 보고하지 않는다. [공식 비밀번호 보안 안내](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

## 호스팅 제약: 남아 있는 항목

GitHub Pages의 현재 주소에서 임의 HTTP 응답 헤더를 설정하지 못하므로 `Content-Security-Policy: frame-ancestors`, `X-Frame-Options`, `X-Content-Type-Options` 헤더는 적용 완료로 표시하지 않는다. 지원되지 않는 meta 헤더나 효력이 없는 `_headers` 파일을 추가하지 않았다. 문서의 프레임 포함 자체가 HTTP 단계에서 차단되는 것은 아니지만 포함된 앱이 인증/데이터/사용자 조작을 시작하지 못하도록 방어한다.

HTTP 헤더를 완전히 제어하려면 별도의 호스팅/프록시 결정이 필요하다. 현재 Pages origin·하위 경로·PWA ID·Google callback·푸시 origin을 보존하기 위해 도메인/호스팅을 임의로 이전하지 않았다. 메타 Referrer 정책과 앱 실행 차단을 HTTP 헤더와 동등한 보호라고 표현하지 않는다.

12/29 후속: [Pages 보안 HTTP 헤더 적용 조건](PAGES_SECURITY_HEADERS_PLAN.md)에 공개 자원 7개의 읽기 전용 HEAD 확인, 미적용 헤더 후보, 호스팅/프록시 선택 조건과 인증·PWA·구독 보존 및 중단 조건을 정리했다. 실제 헤더 적용·이전·운영 변경은 하지 않았으며 외부 자동 예약 OFF와 12/30 오전 5시 점검 제외를 유지한다.

같은 날 선택지의 비용·보안·기기 영향을 비교한 뒤 **당분간 기존 GitHub Pages를 유지**하기로 정리했다. 별도 정적 호스팅은 향후 검토 후보이고 프록시는 현재 도입하지 않는다. 이 결정으로 HTTP 헤더 미적용 제약이 해결된 것은 아니며, 복구 컨테이너 정지·외부 자동 예약 OFF·12/30 오전 5시 점검 제외를 유지한다.

## 검증 및 데이터 보존

- Node 단위 92개: 기존 89개와 비밀정보 판정/백업 차단/프레임 진입 거부 검증 3개.
- SQL 9종: 기존 임시 PostgreSQL/Auth/Storage/net 모의 회귀. 운영 스키마에 신규 마이그레이션을 적용하지 않는다.
- 빌드 및 산출물 검사, 모바일 Chrome OAuth 회귀: 기존 Google 세션/UUID·계정 연결 회귀와 iframe의 기존 세션 악용 방지(비공개 API 요청 0건)를 검증한다. 제공자 인증 응답은 모의이며 새 실계정 인증 완료와 구분한다.
- 운영 반영 전후 회원/identity·개인/그룹 기록·푸시 구독/키·cron·RLS 정책의 집계 지문을 메모리에서만 비교한다. 실제 값·계정 식별자·개인 기록은 저장소에 쓰지 않는다.
- 운영 Google OAuth 진입·공개 인증 상태·익명 접근 거부·푸시 상태/수신 응답을 확인하며, 본인 휴대폰에서만 가능한 확인은 별도로 안내한다. 반복 테스트 발송이나 구독 재등록을 임의 수행하지 않는다.

원본 [보안 점검 보고서](SECURITY_REVIEW_2026-12-24.md)는 보완 전 상태의 기록이며 이 문서의 처리 상태와 함께 읽는다. 이메일 제공자 차단은 완료했으며 HTTP 헤더 제약은 남아 있으므로 모든 보안 항목이 완료됐다고 표시하지 않는다.
