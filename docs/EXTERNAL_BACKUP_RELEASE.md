# B2 외부 백업 최초 운영 검증

2026-12-28. 사용자 승인 범위: main 반영, B2 저장소 최초 초기화, 운영 원본의 읽기 전용 백업, 실제 암호화 업로드·다운로드·파일 검증. 운영 DB에 복원하지 않으며 기존 계정·개인/그룹 백업·푸시·권한·예약을 변경하지 않습니다. 외부 자동 예약도 아직 OFF입니다.

## 12/29 현재 상태

- 실제 B2 사본의 격리 DB 복원 이후 로컬 Docker Supabase에서 Storage 12개 파일의 API 재적재·다운로드, 기존 Google 계정 UUID 유지·실제 세션 갱신·다운로드 권한을 확인했습니다. 새 PC 브라우저 푸시는 발송·표시·클릭 누적 **2/2/2**입니다. [실제 완료 기록과 범위](LOCAL_DOCKER_RECOVERY.md)를 따릅니다.
- 후속 네이티브 합성 PostgreSQL 17.12/restic 검증은 최신 할 일 알림 스키마를 포함해 **30개 테이블·17검사**를 통과했습니다. 실제 사본 복원 및 아래 12/28 합성 13검사 기록과 구분합니다.
- 외부 자동 예약은 **OFF** 유지이며 실제 예약 실행·운영 장애 전환·시점 복구·iPhone 실기기 PWA/푸시는 미검증입니다. 12/30 오전 5시 정규 알림 점검은 이번 후속 작업에서 제외했습니다.
- iPhone 실기기 검증은 **미실행·보류**로 정리했습니다. 앞선 완료 보고는 검증 근거에서 제외하며 [상태 정리와 체크리스트](PWA_PUSH_GUIDE.md#1229-상태-정리-미실행보류)를 따릅니다.
- B2 수동 연동·실제 업로드/다운로드·격리 복원은 과거 검증 완료입니다. Docker 복구 컨테이너 7개는 별도 로컬 검증 환경이며, 이를 정지한 것은 B2 연결 해제나 사본 삭제가 아닙니다. 외부 자동 예약 OFF와 현재 원격 연결/사본 최신성의 미재검증은 [복구 목표·증거표](RECOVERY_OBJECTIVES_AND_EVIDENCE.md)에 구분했습니다.

## 지금 진행할 수 있는 후속 작업

2026-12-29 후속 상태입니다. 과거 복구·푸시·합성 검사 성공을 새 실행 결과로 계산하지 않습니다.

1. **완료: 복구 컨테이너 종료 이력 읽기 전용 조사.** [조사 근거와 한계](LOCAL_DOCKER_RECOVERY.md#1229-최초-종료-원인-읽기-전용-조사)를 기록했습니다. Windows 재시작 영향이 유력하나 최초 종료 원인은 **미확정**입니다. 재시작·초기화·재복원·삭제는 하지 않았습니다.
2. **문서 작성 완료: 운영 장애 전환 사전 절차와 복구 목표 선택지.** [전환 전 확인·검증·중단·복귀 조건](OPERATIONS_FAILOVER_PLAN.md) 및 [RPO·RTO 목표안·기존 검증/미검증 증거표](RECOVERY_OBJECTIVES_AND_EVIDENCE.md)를 정리했습니다. 수치 목표는 미합의이고 실제 전환·시점 복구·복구 시간은 미검증입니다. 다음은 허용할 손실·중단 시간, 대상·담당자·필수 복구 범위를 검토하는 단계이며 운영 설정을 바꾸지 않습니다.
3. **비교·방향 정리 완료: 당분간 GitHub Pages 유지.** [비용·보안·PWA/로그인/푸시 영향과 유지 결정](PAGES_SECURITY_HEADERS_PLAN.md)을 반영했습니다. 별도 정적 호스팅은 향후 검토 후보이며 프록시는 현재 도입하지 않습니다. 보안 HTTP 헤더 제약은 남아 있고 실제 헤더 적용·후보 환경 회귀·이전은 미실행입니다. 복구 컨테이너 정지와 기존 운영을 유지합니다.

외부 자동 예약은 **OFF 유지**하므로 실제 자동 예약 실행 검증은 보류합니다. iPhone은 실기기 확인 전까지 보류하고 **12/30 오전 5시 정규 알림 점검은 계속 제외**합니다. 기존 계정·업무 데이터·푸시 구독·개인/그룹 예약·복원 자료를 보존합니다.

## 12/28 최초 검증 범위

- 준비 확인: GitHub `external-backup`의 필수 Secret 이름 7개와 `OFFSITE_REGION` 존재 확인. Secret 값은 읽거나 출력하지 않음. `EXTERNAL_BACKUPS_ENABLED`는 false/미설정 확인.
- 원본 보존 기준: 작업 시작 시 Auth/identity·6개 개인 테이블·그룹/멤버십/백업·푸시 설정/구독·cron·RLS의 집계/지문을 읽기 전용으로 수집. 본문/개별 식별자/키는 로그에 출력하지 않음.
- 사전 검사: 단위/회귀109개 및 소스 보안 검사 통과. 이전 합성 통합 검증은 실제 PostgreSQL17/restic로 30개 테이블·13개 복구 검사 통과. GitHub workflow도 실행 전 동일 합성 복구를 수행.
- 실제 workflow: main 반영 이후 `init` 한 번, 성공 시 `backup` + full_verification을 수동 실행. 실행 결과/URL은 확인 후 아래에 추가.
- 당시 성공의 범위: `external_copy_saved` + `latest_snapshot_download_verified`는 DB 덤프/Storage 파일의 암호화 저장·실제 복호화·SHA-256 확인. 이 최초 실행에서는 새 Supabase의 DB/Auth/Storage 서비스·Google 로그인·푸시 재연결을 검증하지 않았습니다. 이후 로컬 검증 결과는 위 현재 상태를 따릅니다.
- 오류 발생 시: 기존 사본을 삭제하거나 TLS/권한을 우회하지 않음. 정제된 실패 코드와 단계만 기록하고 원인을 해결한 뒤 재시도.

## 12/28 최초 실행 결과

- main 구현 `f11ee4a`, Linux 임시 DB 소켓 보완 `8749090`, 비밀정보 없는 실패 분류 `142a8d1` 반영.
- [main 전체 회귀/배포](https://github.com/son-jw/my-life-planner/actions/runs/52248339168): 성공. 단위/회귀110개, 기존 SQL/RLS10종, build/verify, 소스/배포 보안 검사 통과.
- Linux 합성 복구: 실제 PostgreSQL17/restic, 30개 테이블·13개 검사 통과.
- 초기 시도는 `s3_endpoint_invalid`로 중단됐으며, 사용자에게 Endpoint와 버킷 이름만 확인했습니다. 확인된 주소로 RESTIC_REPOSITORY를 libsodium sealed box로 암호화 갱신했습니다. 다른 인증키는 읽거나 변경하지 않았고 region 일치도 확인했습니다.
- [암호화 저장소 초기화](https://github.com/son-jw/my-life-planner/actions/runs/52249582458): 성공. 이미 초기화한 저장소이므로 init을 다시 실행하지 않습니다.
- [최초 실제 백업·다운로드 검증](https://github.com/son-jw/my-life-planner/actions/runs/52249722158): **성공**. `external_copy_saved`, `latest_snapshot_download_verified`. 운영 DB **63개 테이블**의 custom dump와 Storage **12개 파일**을 암호화 저장 후 다운로드·복호화·SHA-256 검사했습니다. 전체 snapshot ID는 비공개 저장소 및 workflow 성공 로그에서 확인합니다.
- 최초 업로드 로그의 `databaseRestore:not_run` 이후 별도 [실제 격리 DB 복원](EXTERNAL_RESTORE_DRILL.md)을 완료했습니다. 새 역할/카탈로그 포함 사본으로 테이블63개·파일12개, 기존2계정·접근24검사를 통과했습니다. 이 단계에서는 새 Supabase 서비스의 Google 로그인/Storage API/푸시가 미검증이었고, 12/29 로컬 서비스 검증에서 후속 확인했습니다.
- 외부 자동 예약은 **OFF** 유지. 실제 검증 직후에도 GitHub API에서 비활성을 확인했습니다. 기존 개인/그룹 백업 예약은 유지합니다.
- 작업 전후 운영 읽기 전용 지문 비교: Auth/identity·개인/그룹 데이터·개인/그룹 백업·푸시 키/구독·cron·RLS 변경 없음.
