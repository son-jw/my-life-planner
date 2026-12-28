# B2 외부 백업 최초 운영 검증

2026-12-28. 사용자 승인 범위: main 반영, B2 저장소 최초 초기화, 운영 원본의 읽기 전용 백업, 실제 암호화 업로드·다운로드·파일 검증. 운영 DB에 복원하지 않으며 기존 계정·개인/그룹 백업·푸시·권한·예약을 변경하지 않습니다. 외부 자동 예약도 아직 OFF입니다.

- 준비 확인: GitHub `external-backup`의 필수 Secret 이름 7개와 `OFFSITE_REGION` 존재 확인. Secret 값은 읽거나 출력하지 않음. `EXTERNAL_BACKUPS_ENABLED`는 false/미설정 확인.
- 원본 보존 기준: 작업 시작 시 Auth/identity·6개 개인 테이블·그룹/멤버십/백업·푸시 설정/구독·cron·RLS의 집계/지문을 읽기 전용으로 수집. 본문/개별 식별자/키는 로그에 출력하지 않음.
- 사전 검사: 단위/회귀109개 및 소스 보안 검사 통과. 이전 합성 통합 검증은 실제 PostgreSQL17/restic로 30개 테이블·13개 복구 검사 통과. GitHub workflow도 실행 전 동일 합성 복구를 수행.
- 실제 workflow: main 반영 이후 `init` 한 번, 성공 시 `backup` + full_verification을 수동 실행. 실행 결과/URL은 확인 후 아래에 추가.
- 성공의 범위: `external_copy_saved` + `latest_snapshot_download_verified`는 DB 덤프/Storage 파일의 암호화 저장·실제 복호화·SHA-256 확인. **새 Supabase에서의 전체 DB/Auth/Storage 복구, 실제 Google 로그인·푸시 재연결 검증과는 다름.** 후자는 별도 호환 검증 환경이 필요하며 미실행.
- 오류 발생 시: 기존 사본을 삭제하거나 TLS/권한을 우회하지 않음. 정제된 실패 코드와 단계만 기록하고 원인을 해결한 뒤 재시도.

실행 상태: 최초 배포/수동 실행 진행 중.
