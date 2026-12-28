# Backblaze B2: 결제정보 없이 시작하기

이 프로젝트의 선택 저장소는 **Backblaze B2 Cloud Storage**입니다. PC용 Personal Backup 구독과 다릅니다. 기존 개인·그룹 백업, 운영 DB, Google 로그인·푸시 설정을 바꾸지 않습니다. 필수 Secret 이름 7개·region 설정을 확인하고 최초 실제 암호화 백업·다운로드 검증을 완료했습니다. 운영 계정·데이터·백업·푸시·권한 지문도 동일합니다. 외부 자동 예약은 OFF로 유지하며 전체 재해 복구 연습은 아직입니다. [운영 반영 기록](EXTERNAL_BACKUP_RELEASE.md).

## 무료 범위와 검증 주기

- 공식 가입 페이지는 **No credit card required**를 안내합니다. 결제정보를 등록하지 않고 B2 계정을 만드세요. 결제나 유료 업그레이드 화면이 필수로 나오면 멈추고 제품이 B2인지 확인합니다.
- 최초 10GB 저장량 무료. 다운로드는 **월평균 저장량의 3배**까지 무료이며 초과 요금 조건이 따로 있습니다. 10GB 저장 무료와 다운로드 무제한은 다릅니다. 다른 프로젝트의 사용량도 같은 계정에서 합산됩니다.
- 매일 KST04:15: 암호화 업로드, restic 구조/인덱스 검사(`check`). 메타데이터 다운로드는 발생합니다. 모든 과거 pack을 읽는 `check --read-data`는 자동으로 실행하지 않습니다.
- 매월 **한국시간 1일**의 일일 백업: 그날 만든 **최신 snapshot 하나**를 다운로드·복호화하고 모든 포함 파일의 SHA-256을 검사합니다. 과거 전체 저장소를 다운로드하지 않습니다. 일정 지연/실패 시 수동 확인이 필요합니다. 같은 날짜의 수동 재실행도 검증을 반복하므로 무료량을 추가 사용합니다.
- 최초 연결: 수동 `backup`에서 `full_verification=true`를 선택하여 실제 다운로드까지 검증합니다. `verify`/`drill` 수동 실행도 다운로드를 사용합니다.
- 매일 로그는 `status:external_copy_saved`, `verification:metadata_checked`입니다. 월간/최초 실제 다운로드 성공은 `verification:latest_snapshot_download_verified`입니다. 둘을 전체 DB 복구 성공으로 표시하지 않으며 `databaseRestore:not_run`을 유지합니다.
- 월 1회로 줄여도 사용량·첫 달 평균 저장량·메타데이터 증가·재시도 때문에 무료 보장은 아닙니다. 계정의 **Caps & Alerts**에서 설정 가능한 저장/다운로드/요청 항목에 초과 지출 한도를 0달러로 설정하고, 저장 후 표시되는 유효 한도를 확인합니다. 0달러가 허용되지 않는 항목은 유료 한도를 임의로 올리지 마세요. 제한에 도달하면 신규 백업/검증이 차단될 수 있고 실패로 취급해야 합니다. 경고만 설정하는 것은 지출 제한과 다릅니다. Event Notifications 등 불필요한 별도 기능은 켜지 않습니다.
- 기존 snapshot 자동 삭제/forget/prune은 하지 않습니다. 10GB 접근 시 사용량과 별도 보관 정책을 검토하며, 버킷 lifecycle로 pack을 임의 삭제하지 않습니다.

## 준비 순서

1. [B2 가입](https://www.backblaze.com/sign-up/s3) → 이메일 확인 → B2 Cloud Storage 활성화 → 2단계 인증을 설정합니다. 결제정보 등록은 진행하지 않습니다.
2. B2 Cloud Storage → Buckets → Create a Bucket. 전역에서 고유한 이름(예: `dayweave-offsite-랜덤영숫자`)을 지정하고 **Private**을 선택합니다. Object Lock은 OFF, 공개 접근과 자동 만료 규칙은 추가하지 않습니다. restic이 파일을 암호화하며, 추가 서버 암호화를 고른다면 B2 관리형 SSE-B2를 사용하고 SSE-C는 선택하지 않습니다.
3. 생성 후 bucket 화면의 **Endpoint**를 보관합니다. 예: `s3.us-west-004.backblazeb2.com`. 해당 region은 `us-west-004`입니다. 예시 region을 그대로 복사하지 말고 실제 화면을 기준으로 합니다.
4. App Keys → Add a New Application Key. 이름 `dayweave-backup`, 대상은 새 bucket 하나, **Read and Write**, 파일 prefix는 비워둡니다. **Master Application Key는 사용하지 않습니다.** 생성된 `keyID`와 `applicationKey`를 비밀번호 관리자에 저장합니다. 이 값은 API key 토큰이나 bucket ID와 다릅니다.
5. Caps & Alerts를 위 무료 범위 설명에 따라 설정하고 지출/한도 경고 이메일을 확인합니다.
6. [GitHub 환경 설정](https://github.com/son-jw/my-life-planner/settings/environments)에서 **external-backup**을 생성합니다. 가능하면 main 브랜치만 허용하고, 매일 실행을 승인 대기로 막는 설정은 두지 않습니다.
7. 그 환경의 **Environment secrets → Add environment secret**에서 아래 값을 등록합니다. 기존 같은 이름이 있다면 대상 프로젝트와 버킷을 확인하고 갱신합니다. 공개 Variables에 비밀 값을 넣지 않습니다.

| Secret | 값 |
|---|---|
| `AWS_ACCESS_KEY_ID` | B2의 **keyID** |
| `AWS_SECRET_ACCESS_KEY` | B2의 **applicationKey** |
| `RESTIC_REPOSITORY` | `s3:https://실제Endpoint/실제버킷이름` |
| `RESTIC_PASSWORD` | 비밀번호 관리자로 생성한 32자 이상 무작위 암호. GitHub 밖에 별도 보관 |
| `OFFSITE_DATABASE_URL` | 원본 Supabase 프로젝트 Connect의 **Session pooler**, 5432, postgres DB, 기존 DB 비밀번호를 URL encode, `sslmode=verify-full` |
| `OFFSITE_STORAGE_KEY` | 원본 프로젝트의 백업 전용 **Secret API key (`sb_secret_…`)** |
| `OFFSITE_CA_PEM` | Supabase DB root certificate의 PEM 본문 전체. TLS를 우회하지 않음 |

R2와 마찬가지로 AWS 접두사는 S3 호환 설정 이름이며 AWS 계정은 필요 없습니다.

8. 같은 환경의 **Environment variables → Add environment variable**에 `OFFSITE_REGION`을 등록합니다. 값은 Endpoint의 실제 region(예: `us-west-004`)입니다. 이 값은 비밀 키가 아니므로 Variable입니다. 기존 R2용 `auto`를 사용하지 않습니다.
9. 대상 원본 Supabase는 **my-life-planner / zcoqqnbqzafhhtqlsfiv**만 사용합니다. Settings → API Keys → **Publishable and secret API keys** → Secret keys에서 `dayweave-offsite-backup` 이름의 키를 추가하고 `sb_secret_…` 값 전체를 `OFFSITE_STORAGE_KEY`에 저장합니다. 신규 키가 아직 없는 프로젝트는 **Create new API keys**로 새 키 체계를 먼저 생성합니다. 기존 키를 재설정/폐기하지 않습니다. 백업은 `apikey` 헤더만 사용하며 secret을 JWT Bearer로 보내지 않습니다. DB SSL root certificate도 위 Secrets에 저장합니다.
10. Repository Variable **EXTERNAL_BACKUPS_ENABLED**는 아직 만들지 않거나 `false`로 둡니다. 설정 완료 사실만 알리고 키/비밀번호/Secrets 화면은 채팅으로 보내지 않습니다.

## 준비 이후 실행

main 반영 후 수동 `init` 한 번 → 수동 `backup` + **full_verification 체크** → B2 실제 저장/다운로드 검증 → 별도 호환 Supabase 환경 복구 검증 → Repository Variable `EXTERNAL_BACKUPS_ENABLED=true`로 예약을 켭니다. 초기화는 이미 초기화한 repository에서 반복하지 않습니다.

로컬은 `OFFSITE_FULL_VERIFY=auto`(기본)/`true`/`false`로 백업의 다운로드 검증을 선택할 수 있습니다. `false`도 매일 구조 검사는 유지합니다. 수동 `verify`/`drill` 명령은 명시적인 전체 최신 snapshot 다운로드 요청입니다.

검증 범위와 재해 복구 제한은 [전체 백업/복구 안내](EXTERNAL_BACKUP_RECOVERY.md)를 참고하세요. B2 실계정에서 운영 DB63개 테이블 덤프·Storage12개 파일의 암호화 저장과 다운로드/복호화/파일 무결성 검증을 완료했습니다. 실제 전체 DB 복원과는 구분합니다.

키 전환은 외부 백업 도구에 한정합니다. 기존 Edge Functions의 legacy 환경 변수 사용은 별도 이관 대상이며, 이 작업만으로 프로젝트 전체의 legacy 제거가 끝난 것은 아닙니다. 기존 키를 OFF로 바꾸면 운영 기능에 영향을 줄 수 있습니다.

실패 분류 보완 후 단위/회귀110개와 build/verify·보안 검사 통과. 합성 HTTP에서 apikey-only 전송·잘못된 키/Authorization 부재를 검증했고, 실제 PostgreSQL17/restic의 30개 테이블·13개 복구 검사도 통과했습니다. 실제 Supabase의 새 Secret key 인증과 B2 전송도 최초 실행에서 확인했습니다. 키는 채팅으로 받지 않으며 GitHub Environment Secret에만 등록합니다. [공식 새 키 이관 안내](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys).

공식 근거: [요금](https://www.backblaze.com/cloud-storage/pricing), [비공개 버킷](https://www.backblaze.com/docs/cloud-storage-create-and-manage-buckets), [표준 앱 키](https://www.backblaze.com/docs/cloud-storage-application-keys), [사용량 한도와 경고](https://www.backblaze.com/docs/cloud-storage-data-caps-and-alerts).
