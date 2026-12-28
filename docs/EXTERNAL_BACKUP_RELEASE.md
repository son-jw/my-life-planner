# B2 외부 백업 최초 운영 검증

2026-12-28. 사용자 승인 범위: main 반영, B2 저장소 최초 초기화, 운영 원본의 읽기 전용 백업, 실제 암호화 업로드·다운로드·파일 검증. 운영 DB에 복원하지 않으며 기존 계정·개인/그룹 백업·푸시·권한·예약을 변경하지 않습니다. 외부 자동 예약도 아직 OFF입니다.

- 준비 확인: GitHub `external-backup`의 필수 Secret 이름 7개와 `OFFSITE_REGION` 존재 확인. Secret 값은 읽거나 출력하지 않음. `EXTERNAL_BACKUPS_ENABLED`는 false/미설정 확인.
- 원본 보존 기준: 작업 시작 시 Auth/identity·6개 개인 테이블·그룹/멤버십/백업·푸시 설정/구독·cron·RLS의 집계/지문을 읽기 전용으로 수집. 본문/개별 식별자/키는 로그에 출력하지 않음.
- 사전 검사: 단위/회귀109개 및 소스 보안 검사 통과. 이전 합성 통합 검증은 실제 PostgreSQL17/restic로 30개 테이블·13개 복구 검사 통과. GitHub workflow도 실행 전 동일 합성 복구를 수행.
- 실제 workflow: main 반영 이후 `init` 한 번, 성공 시 `backup` + full_verification을 수동 실행. 실행 결과/URL은 확인 후 아래에 추가.
- 성공의 범위: `external_copy_saved` + `latest_snapshot_download_verified`는 DB 덤프/Storage 파일의 암호화 저장·실제 복호화·SHA-256 확인. **새 Supabase에서의 전체 DB/Auth/Storage 복구, 실제 Google 로그인·푸시 재연결 검증과는 다름.** 후자는 별도 호환 검증 환경이 필요하며 미실행.
- 오류 발생 시: 기존 사본을 삭제하거나 TLS/권한을 우회하지 않음. 정제된 실패 코드와 단계만 기록하고 원인을 해결한 뒤 재시도.

## 현재 확인 결과

- main 구현 `f11ee4a`, Linux 임시 DB 소켓 보완 `8749090`, 비밀정보 없는 실패 분류 `142a8d1` 반영.
- [main 전체 회귀/배포](https://github.com/son-jw/my-life-planner/actions/runs/52248339168): 성공. 단위/회귀110개, 기존 SQL/RLS10종, build/verify, 소스/배포 보안 검사 통과.
- Linux 합성 복구: 실제 PostgreSQL17/restic, 30개 테이블·13개 검사 통과.
- 초기 시도는 `s3_endpoint_invalid`로 중단됐으며, 사용자에게 Endpoint와 버킷 이름만 확인했습니다. 확인된 주소로 RESTIC_REPOSITORY를 libsodium sealed box로 암호화 갱신했습니다. 다른 인증키는 읽거나 변경하지 않았고 region 일치도 확인했습니다.
- [암호화 저장소 초기화](https://github.com/son-jw/my-life-planner/actions/runs/52249582458): 성공. 이미 초기화한 저장소이므로 init을 다시 실행하지 않습니다.
- [최초 실제 백업·다운로드 검증](https://github.com/son-jw/my-life-planner/actions/runs/52249722158): **성공**. `external_copy_saved`, `latest_snapshot_download_verified`. 운영 DB **63개 테이블**의 custom dump와 Storage **12개 파일**을 암호화 저장 후 다운로드·복호화·SHA-256 검사했습니다. 전체 snapshot ID는 비공개 저장소 및 workflow 성공 로그에서 확인합니다.
- 최초 업로드 로그의 `databaseRestore:not_run` 이후 별도 [실제 격리 DB 복원](EXTERNAL_RESTORE_DRILL.md)을 완료했습니다. 새 역할/카탈로그 포함 사본으로 테이블63개·파일12개, 기존2계정·접근24검사를 통과했습니다. 새 Supabase 서비스의 Google 로그인/Storage API/푸시 검증은 아직입니다.
- 외부 자동 예약은 **OFF** 유지. 실제 검증 직후에도 GitHub API에서 비활성을 확인했습니다. 기존 개인/그룹 백업 예약은 유지합니다.
- 작업 전후 운영 읽기 전용 지문 비교: Auth/identity·개인/그룹 데이터·개인/그룹 백업·푸시 키/구독·cron·RLS 변경 없음.
