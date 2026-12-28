# 외부 암호화 백업과 복구 검증

> 현재 선택은 **Backblaze B2**입니다. [결제정보 없는 가입·비공개 버킷·Secrets 순서](BACKBLAZE_B2_SETUP.md)를 따르세요. 아래 R2 예시는 대체 저장소 참고입니다. 매일 전체 다운로드하던 초기 방식은 **매일 구조 검사 + 매월 KST1일 최신 snapshot 다운로드**로 변경했습니다.

2026-12-28. 기존 개인 JSON/일일 Storage 백업과 그룹 백업은 유지합니다. 별도 실행기가 읽기 전용 DB 스냅샷과 Storage 파일을 모아 **restic 암호화 저장소**에 보관합니다. 사용자 앱에는 관리자 자격증명이나 전체 백업 다운로드 기능을 추가하지 않습니다.

**실제 B2 백업·다운로드·복호화·파일 무결성과 별도 임시 DB 복원 검증을 완료했고, 외부 예약은 비활성입니다.** 실제 운영 DB63개 테이블·Storage12개 파일과 접근 권한24검사를 검증했습니다. 새 Supabase 서비스의 Google 로그인/Storage API/푸시까지 검증한 것은 아닙니다. [실제 복원 기록](EXTERNAL_RESTORE_DRILL.md) · [운영 반영 기록](EXTERNAL_BACKUP_RELEASE.md).

## 보관 범위

| 대상 | 외부 사본 |
|---|---|
| 개인 기록·개인 백업 목록 | `public` 스키마·데이터·RLS·제약·트리거·소유자·ACL |
| 그룹·멤버십·초대·일정·백업 payload/digest | `mlp_private` 전체; 그룹장 권한과 원래 UUID 보존 |
| Auth UUID·Google identity·세션 | `auth` 스키마·데이터. 민감한 인증 자료를 포함하므로 암호화 저장소만 허용 |
| Storage | `storage` 메타데이터 + 모든 객체의 실제 파일 바이트. DB 덤프만으로는 파일이 복구되지 않음 |
| 마이그레이션 | `supabase_migrations` 스키마·데이터 |
| 복구 점검표 | 역할 이름/BYPASSRLS·멤버십, 확장 이름/버전, cron 예약 정의, 파일 크기/SHA-256, 테이블 행 수/일관성 지문, 권한 정의 지문 |

`cron`/`net`/`vault`/`realtime` 등 관리 스키마의 전체 데이터와 확장 바이너리는 덤프 대상이 아닙니다. cron 정의는 암호화 manifest에 참고용으로 저장하며 **복구 시 자동 실행하지 않습니다.** OAuth 콘솔 설정·Supabase Auth 설정·Edge 배포/Secrets·GitHub 설정은 DB 외부의 구성입니다. 소스/기존 배포 문서와 비밀번호 관리자에 별도로 보관해야 합니다. 관리형 서비스가 포함된 Supabase 프로젝트를 이 파일 하나로 바로 새 프로젝트에 덮어쓰는 방식은 지원하지 않습니다.

## 실행 방식

- GitHub Actions `Encrypted external backup`: 매일 **한국시간 04:15** 예정. 기존 개인 03:00/그룹 03:15 백업 이후입니다. Actions 지연이나 비활성화로 정각 실행을 보장하지 않습니다.
- 기본 비활성: Repository Variable `EXTERNAL_BACKUPS_ENABLED=true`를 설정하기 전에는 예약 job을 건너뜁니다. 수동 실행은 `main`에서만 허용합니다.
- DB 연결은 의도한 프로젝트의 direct/session pooler **5432**만 받습니다. transaction pooler 6543, 다른 프로젝트, TLS 검증 해제는 거부합니다.
- `REPEATABLE READ READ ONLY`의 exported snapshot을 `pg_dump`와 테이블 검증이 공유합니다. DB에 INSERT/UPDATE/DELETE/DDL을 실행하지 않습니다.
- Storage는 DB 트랜잭션과 원자적이지 않습니다. 읽기 전후 객체 목록/metadata 비교, eTag 조건(존재할 때), 크기 검사를 수행합니다. 변경·누락·크기 불일치 시 새 백업을 실패 처리합니다. 임의로 덮어쓰는 같은 크기의 파일까지 완벽히 감지하는 cross-service snapshot은 아닙니다. 현 일일 백업의 완료된 UUID 경로는 변경하지 않는 운영 계약을 유지하세요.
- 전체 Storage 2GiB, 객체 하나 512MiB까지입니다. 초과 시 실패합니다. 규모가 커지면 한도·메모리·전송량과 일관성 검사를 검토하세요.
- 원본 준비 → 파일 SHA-256 확인 → restic 저장 → 구조/인덱스 `check`를 매일 수행합니다. 매월 KST1일 또는 최초 수동 full_verification 요청 시 최신 snapshot을 다운로드/복호화하고 SHA-256을 재확인합니다. 매일 결과는 metadata_checked이며 실제 다운로드 성공과 구분합니다. 실패를 성공으로 표시하지 않습니다.
- 초기화는 별도 `init` 작업입니다. 기존 저장소를 자동 초기화하거나 `forget/prune`하지 않으며 기존 스냅샷은 보존합니다. 보관 용량은 계속 늘어나므로 첫 실복구 검증 후 별도 보관 주기를 결정해야 합니다. restic 내부의 잠금 해제를 위해 lock 객체 삭제 권한은 필요할 수 있습니다.
- 평문 덤프는 저장소 **밖의 비공개 임시 폴더**에서만 만들고 finally에서 정리합니다. 실행 중 강제 종료 시 잔여 파일을 점검하세요. GitHub hosted runner는 일회용이며 백업 artifact/cache 업로드를 사용하지 않습니다. 로컬 실행은 암호화된 디스크·제한된 폴더 권한을 사용하세요.
- 파일명/본문/이메일/UUID/접속 URL·키를 실행 로그에 출력하지 않습니다. 성공 로그는 상태·restic snapshot ID·테이블/파일 개수만 표시합니다.

## 직접 준비할 항목

### 1. 별도 비공개 저장소

S3 호환 객체 저장소가 무인 실행에 적합합니다. 예를 들어 [Cloudflare R2 시작 안내](https://developers.cloudflare.com/r2/get-started/)에 따라 계정/R2 구독과 **비공개** `dayweave-offsite` 버킷을 만듭니다. 공개 URL·커스텀 공개 도메인은 연결하지 않습니다. R2는 무료 포함량이 있지만 구독/결제 절차와 사용량 과금이 있으므로 콘솔의 조건을 확인하세요.

[R2 토큰 안내](https://developers.cloudflare.com/r2/api/tokens/)에서 이 버킷에만 적용되는 **Object Read & Write** 자격증명을 생성합니다. Access Key ID/Secret Access Key와 계정의 S3 endpoint를 비밀번호 관리자에 저장합니다. 버킷 생성·전체 계정 관리 권한은 실행기에 필요하지 않습니다. 백업용 계정과 Supabase 계정의 MFA·복구 수단을 서로 독립적으로 유지하세요.

### 2. GitHub Environment Secrets

저장소 Settings → Environments → **`external-backup`**을 생성하고 deployment branch를 `main`으로 제한합니다. 공개 Repository Variables나 Pages 설정에 비밀 키를 넣지 마세요. 매일 무인 실행하려면 Environment의 수동 승인 요구가 예약 실행을 대기시키지 않는지 확인하세요.

| Environment Secret | 등록할 값 |
|---|---|
| `RESTIC_REPOSITORY` | R2 예: `s3:https://ACCOUNT_ID.r2.cloudflarestorage.com/dayweave-offsite` (관할별 endpoint는 해당 계정 콘솔 기준) |
| `RESTIC_PASSWORD` | 비밀번호 관리자에서 생성한 32자 이상의 무작위 암호. Secrets와 별개로 복구용 사본 보관; 분실 시 복구 불가 |
| `AWS_ACCESS_KEY_ID` | 버킷 전용 S3 Access Key ID |
| `AWS_SECRET_ACCESS_KEY` | 버킷 전용 S3 Secret Access Key |
| `OFFSITE_DATABASE_URL` | Supabase Connect의 direct 또는 **session pooler** PostgreSQL URL, 대상 `zcoqqnbqzafhhtqlsfiv`, port5432, DB=`postgres`; 기존 DB 비밀번호를 URL encode하고 `sslmode=verify-full` 사용 |
| `OFFSITE_STORAGE_KEY` | 해당 Supabase 프로젝트의 백업 전용 **Secret API key (`sb_secret_…`)**. Settings → API Keys의 Publishable and secret API keys에서 생성. publishable/anon/legacy JWT는 이 실행기에서 거부 |
| `OFFSITE_CA_PEM` | Supabase DB root certificate PEM. 시스템 신뢰 저장소로 검증되지 않는 연결에 등록. TLS 오류를 우회하지 않음 |

Environment Variable `OFFSITE_REGION`을 설정하세요. B2는 실제 endpoint의 region이며, R2를 선택할 때는 `auto`입니다. 원본 DB 비밀번호를 모르면 기존 보관본부터 확인하세요. 다른 서비스의 연결에 영향을 줄 수 있는 비밀번호 재설정을 무작정 진행하지 않습니다.

**이 값들을 채팅·스크린샷·소스·이슈에 보내지 마세요.** 기존 Google Client Secret/VAPID 키를 바꿀 필요는 없습니다.

### 3. 최초 실제 외부 백업 활성화

코드를 검토한 후 main에 반영하면 Actions에서 workflow가 나타납니다.

1. Actions → Encrypted external backup → Run workflow → `init`을 **한 번만** 실행합니다.
2. `backup`을 **full_verification 체크**로 수동 실행합니다. `external_copy_saved`, `verification:latest_snapshot_download_verified`와 snapshot ID가 나오면 암호화 저장·다운로드·파일 검증까지 성공입니다. `metadata_checked`는 구조 검사만 성공한 상태입니다. `databaseRestore:not_run`은 실제 DB 복구 미실행을 명시합니다.
3. 복구용 비밀번호를 보관한 별도 환경에서 해당 ID로 `verify`를 실행합니다. 준비된 저장소에 대한 복호화·파일 검증이 됩니다.
4. 별도 호환 환경에서 DB 복구까지 검증합니다(아래). 성공 전에는 “운영 전체 복구 검증 완료”로 기록하지 않습니다.
5. Repository Variable **`EXTERNAL_BACKUPS_ENABLED=true`**로 매일 실행을 켭니다. GitHub Actions 실패 알림을 받을 이메일/모바일 알림 설정을 확인하고 최초 예약 실행도 점검합니다. 이 실행기는 기존 Supabase 내부 관리자 푸시 감시와 별개이며 외부 실행 실패를 기존 푸시로 통보하지 않습니다.

## 격리 복구 명령

Node22+, PostgreSQL17+의 서버/클라이언트(`initdb`, `pg_ctl`, `pg_dump`, `pg_restore`), restic0.20.0이 필요합니다. Windows에서는 PostgreSQL 서버 배포본과 작업 경로를 **ASCII 경로**에 두세요. command-line-tools만 설치하면 `initdb`에 필요한 share 파일이 없습니다.

서버 환경 변수는 보안 저장소에서 주입하며 아래 명령에 실제 비밀번호를 인라인으로 넣지 않습니다. `.env` 자동 로드는 제공하지 않습니다.

```text
npm ci
npm run test:offsite
node scripts/offsite-backup.js init
npm run backup:offsite
# OFFSITE_SNAPSHOT_ID에 성공 로그의 ID를 지정한 후:
npm run backup:offsite:verify
npm run backup:offsite:drill
```

로컬은 추가로 `OFFSITE_WORK_DIR`을 저장소 밖 비공개 절대 경로로 지정합니다. `drill`은 **새 폴더에 새 localhost PostgreSQL 클러스터**를 생성하며 원격 복원 DB URL을 받지 않습니다. 복구 후 테이블의 모든 행 지문·RLS·ACL·함수 소유자/SECURITY DEFINER·제약·트리거를 비교하고 종료합니다. 테스트 코드에서는 UUID·개인 데이터 격리·그룹원/외부인 접근·그룹장 전용 백업 권한도 실제 SQL로 확인합니다.

관리형 Supabase dump에 필요한 확장/타입이 순정 PostgreSQL에 없으면 `drill`은 **실패**합니다. 이를 건너뛰거나 일부 테이블만 복구한 결과를 성공으로 바꾸지 않습니다. 프로덕션 파일의 최종 복구 연습에는 원본과 호환되는 **별도 Supabase 프로젝트 또는 격리된 Supabase 환경**이 필요합니다. 과금되는 새 프로젝트 생성과 실제 Auth/Storage 자료 복원은 대상 환경을 정한 뒤 진행합니다. 운영에 대한 `pg_restore --clean`, 전체 마이그레이션 재적용, 회원 재생성을 실행하지 마세요.

새 Supabase로 복구하는 최종 절차에서는 [공식 백업/복구 가이드](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)에 맞게 관리형 auth/storage 스키마 충돌과 사용자 정의 변경을 대조해야 합니다. Storage API 업로드는 새 메타데이터를 생성하므로 기존 `storage.objects` 행을 그대로 넣고 파일을 재업로드하는 단순 절차를 사용하지 않습니다. 복원용 스테이징에서 파일 경로/바이트를 먼저 확보하고, 실제 Auth UUID·개인/그룹 RLS·기존 앱 JSON 복원·Google 재로그인·새 푸시 구독·예약 작업을 검증한 후에만 서비스 전환합니다. 기존 세션/푸시 endpoint는 환경 이동 시 재인증·재등록이 필요할 수 있습니다.

## 검증 기록

검증은 로컬 합성 데이터, 현재 운영 읽기 전용 보존 점검, 실제 외부 저장소 검증으로 구분합니다. 세 가지를 확인했으며, 실제 백업의 새 Supabase 전체 복원은 별도 검증 환경을 준비한 뒤 진행합니다.

| 실행한 검사 | 결과 |
|---|---|
| `npm test` | Secret API key 전환/실패 분류 보완 후 110/110 통과 |
| 기존 SQL/RLS 테스트 | 10종 통과: 가입·개인/그룹 격리·개인/그룹 백업·푸시·운영 점검 |
| 실제 PostgreSQL17.12 + restic0.20.0 합성 복구 | 13개 복구 검사 통과, 30개 테이블의 행/권한 지문 일치, UUID·개인/그룹 권한·Storage 파일 바이트 복구, 손상/암호 오류/누락 거부, 실제 신규 권한 부여 감지 |
| 운영 공개 설정으로 build/verify·소스/배포 보안 검사 | 통과; Google만 활성, 추가 연결/회원탈퇴 OFF 유지 |
| 운영 읽기 전용 전후 지문 | Auth/identity·개인/그룹 데이터·백업·기기/푸시 키·cron·RLS 변경 없음 |
| 실제 B2 업로드/다운로드·복호화·SHA-256 검사 | 성공: 운영 DB63개 테이블 덤프·Storage12개 파일 |
| 실제 백업의 격리 DB 복원 | 성공: 테이블63개 데이터/권한, 기존2계정·접근24검사, 파일12개 무결성 |
| 새 Supabase 서비스 전체 복구 | 미실행: Auth OAuth·Storage API·Edge·실푸시 검증 환경 필요 |

- 단위: 연결 대상/TLS 제한, Storage 경로·누락·크기 검사, 손상된 백업/경로 탈출 차단, 암호화 저장소 설정 검사.
- 통합: 로컬 PostgreSQL17의 실제 custom dump/restore와 실제 restic 암호화/check/restore. Storage는 합성 HTTP fixture. 원본 데이터/권한 지문 불변·복구 후 Auth UUID/개인/그룹 권한·파일 바이트·이전 백업 유지 검사.
- 기존 앱: `npm test`, DB 권한 테스트10종, 운영 공개 설정 빌드/산출물·보안 검사. 사용자 UI·서비스 워커·운영 마이그레이션·Edge 코드는 변경하지 않습니다.
- 남은 실제 검증: 별도 호환 Supabase에서 DB·Storage·Google·푸시까지 전체 복구 연습 → 외부 예약 활성화/실행 확인. 최초 외부 backup/verify는 완료했습니다. 운영 계정으로 재로그인하거나 앱 업데이트할 필요는 현재 없습니다.

근거: [Supabase 백업의 Storage 제외 및 Free tier 외부 사본 권고](https://supabase.com/docs/guides/platform/backups), [restic 저장소·암호 보관](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html), [PostgreSQL 공식 설치](https://www.postgresql.org/download/).
