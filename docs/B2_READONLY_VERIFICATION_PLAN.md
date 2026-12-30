# 실행용 B2 키·restic 읽기 전용 검증 방법

2026-12-29 작성, 12/30 진단 재실행·CLI 호환성 수정. **CLI 입력 호환성 수정 후 한국시간 09:52:33에 시작한 실제 전용 읽기 검사가 성공했습니다. API 읽기·restic 인증/메타데이터 복호화·기본 구조 검사 통과이며, 전체 데이터 무결성은 미검증입니다. 새 백업·복원·운영 변경은 하지 않았습니다.** 복구 컨테이너 7개 정지·기존 데이터/복원 자료 보존·외부 자동 예약 **OFF**·**12/30 오전 5시 점검 제외**를 유지합니다. RPO·RTO 수치 목표는 미확정이고 호스팅은 기존 GitHub Pages를 유지합니다.

## 현재 증거와 이번 준비 범위

- 과거 실제 B2 업로드/다운로드·복호화·무결성·격리 복원 성공은 [운영 기록](EXTERNAL_BACKUP_RELEASE.md)에 있습니다.
- 후속 B2 관리 화면에서 사본 메타데이터 2개와 최신 업로드 표시 시각 **2026-12-28 16:58 한국시간**을 확인했습니다. 이는 실행용 API 키나 사본 내용의 재검증이 아닙니다.
- 최초 방법 정리에서는 공식 문서, 기존 workflow/스크립트, 로컬 restic **0.20.0**의 `version`·`help snapshots`·`help check`·`help cat`만 확인했습니다. 이후 아래 전용 workflow·코드·합성 검사를 준비했습니다. 당시 키 인증·복호화는 미검증이었으며, 후속 실제 읽기 검사에서 인증·메타데이터 복호화·구조만 통과했습니다. 전체 데이터 무결성은 계속 **미검증**입니다. [검증 증거표](RECOVERY_OBJECTIVES_AND_EVIDENCE.md)를 함께 읽습니다.
- 12/30 한국시간 09:26:25에 [전용 workflow를 수동 1회 실행](https://github.com/son-jw/my-life-planner/actions/runs/52645722723)했습니다. API 읽기 단계의 `tool_failed`로 종료되어 restic 인증·구조 검사에는 도달하지 못했습니다. 당시 로그에는 세부 명령·종료 코드가 없어 원인은 미확정이며, 아래 보완으로 과거 원인을 소급 판정하지 않습니다.

## 무엇을 따로 검증할 것인가

| 단계 | 읽기 전용 검사 범위 | 성공으로 확인할 범위 | 확인하지 못하는 것 |
|---|---|---|---|
| 1. 실행용 B2 키의 읽기 접근 | 현재 실행기가 쓰는 S3 호환 경로에서 서명한 객체 목록 조회와 저장소 `config` 객체 읽기 | 해당 키·endpoint·버킷/경로에서 필요한 LIST/GET 접근 가능 | 업로드/삭제 권한·향후 백업 성공·restic 비밀번호 유효성 |
| 2. restic 인증·메타데이터 복호화 | `cat config`와 의도한 태그의 `snapshots --json` | B2 읽기 접근에 더해 저장소 비밀번호로 설정/사본 메타데이터를 열 수 있음 | 모든 백업 데이터 복호화·파일 무결성·DB 복구 가능성 |
| 3. 저장소 구조 검사 | `check` 기본 검사 | 사본·트리·인덱스·팩 참조 등 구조 검사 통과 | 실제 모든 팩 데이터를 읽어 확인한 무결성 |
| 4. 데이터 읽기·무결성 검사 | 향후 별도 범위의 `check --read-data` | 검사 범위의 실제 저장 데이터를 읽어 restic이 검증한 데이터 무결성 | **이번 workflow에는 제공하지 않음.** 파일 재구성/DB 복원·Auth/Storage 서비스 동작·운영 전환·RPO/RTO 달성과도 다름 |

B2 관리 웹 로그인, B2 API 키, restic 저장소 비밀번호는 서로 다른 인증 수단입니다. 관리 화면 로그인 성공이나 Native API 인증만으로 실행기가 사용하는 S3 읽기 접근을 대체하지 않습니다. [Backblaze Application Keys](https://www.backblaze.com/docs/cloud-storage-application-keys), [Backblaze S3 호환 API](https://www.backblaze.com/docs/cloud-storage-s3-compatible-api).

restic의 기본 `check`와 `--read-data`는 검사 범위가 다릅니다. 전체 데이터 읽기는 팩 전송량과 시간이 늘 수 있습니다. 표본 옵션 `--read-data-subset`을 사용하면 결과도 **표본 검사**로 기록하며 전체 무결성 통과로 확대하지 않습니다. [restic 저장소 검사](https://restic.readthedocs.io/en/stable/045_working_with_repos.html#checking-integrity-and-consistency).

## 키를 노출하지 않는 실행 경로의 조건

전용 수동 workflow의 첫 실패와 진단 실행 후 CLI 입력을 수정했고, 아래 후속 실제 검사에서 성공했습니다. 자격증명 공급·읽기 범위·동시 변경 방지 조건을 유지하며 추가 실행은 하지 않습니다.

| 경로 | 성립 조건·한계 |
|---|---|
| 별도 로컬 검사 프로세스 | 실계정 로컬 실행은 하지 않음. 기존 보관 수단의 키를 안전하게 공급해야 하며 실행용과 같은 키인지 불명확하면 '제공된 키' 검사로만 기록. 로컬 복구 컨테이너 기동은 필요 없음 |
| 전용 수동 workflow | 기존 `external-backup` 환경의 같은 이름 Secret 4개만 마지막 단계에 주입. 자동 트리거·작업 종류 선택·자유 인자 없음. 초기 실패 이후 진단·수정 후 검사를 각 1회 실행했고 수정 후 성공 |

- 필요한 설정은 기존 실행기의 `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, region입니다. 키·비밀번호·실제 저장소 주소를 채팅·Git·명령 인자·셸 기록·로그에 넣지 않습니다. 입력 화면이나 Secret 값을 출력하지 않습니다.
- GitHub Secrets의 존재/이름만으로 값의 유효성을 판정하지 않고, 값을 다시 읽거나 로그로 꺼내지 않습니다. GitHub 경로를 쓰게 된다면 기존 Secret을 job 환경에 주입하는 방식으로 제한합니다. [GitHub Secrets 사용](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
- 기존 키의 발급·회전·삭제·권한 확대는 하지 않습니다. 이미 있는 읽기 전용 키로 검사했다면 그 결과가 현재 백업 실행용 키의 검증과 다름을 명시합니다. 쓰기 가능한 키를 읽기 명령에 사용한 사실만으로 키 자체가 읽기 전용이라고 표현하지 않습니다.
- 자격증명을 안전하게 공급할 수 없거나 실행용 키와의 관계가 불명확하면 그 단계는 미검증으로 남깁니다. 다른 키 생성이나 암호 추측으로 넘어가지 않습니다.

## 준비한 workflow의 고정 범위

- [전용 workflow](../.github/workflows/b2-readonly-check.yml)는 `workflow_dispatch`만 사용합니다. `main`에서 다른 쓰기 작업이 없다는 수동 확인을 선택해야 하며 기본값은 false입니다. push·PR·예약·다른 workflow의 호출로 실행되지 않습니다. 저장소 반영·등록과 실제 검증 실행은 별개이며 이번 수정 후 성공을 확인했으며 **추가 수동 dispatch는 하지 않습니다**.
- 기존 백업과 같은 `external-backup` concurrency 그룹을 사용해 GitHub 작업의 동시 실행을 막습니다. 원격 `locks/` 목록을 처음과 마지막에 확인하고 잠금 객체가 있으면 실패합니다. stale lock도 자동 삭제하지 않습니다. 그룹 밖 수동 쓰기까지 배제되는 것은 아니므로 수동 확인과 변경 감지 조건을 유지합니다.
- 필요한 기존 Secrets는 `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`뿐입니다. region은 기존 `OFFSITE_REGION` 변수에서 받습니다. Supabase DB·Storage 키나 GitHub 쓰기 권한은 주입하지 않습니다. 외부 자동 예약 값이 OFF가 아니면 검사 전에 실패합니다.
- [검사 코드](../scripts/b2-readonly-check.js)는 독립 모듈입니다. 기존 백업/복원 모듈을 import하지 않으며 추가 CLI 인자를 거부합니다. AWS CLI에는 LIST/HEAD/GET만 고정하고 저장소 대상은 검증된 B2 HTTPS endpoint와 버킷으로 제한합니다. config는 크기를 먼저 제한하고 암호화된 메타데이터 객체만 임시로 읽습니다.
- restic은 SHA-256이 고정된 0.20.0을 사용하며 `cat config`, 대상 태그의 `snapshots --json`, 기본 `check`만 호출합니다. 모든 호출에 `--no-lock --no-cache`를 고정하고 전체/표본 데이터 읽기, 백업·복원·키 변경 옵션을 제공하지 않습니다.
- 자격증명은 프로세스 환경에만 주입합니다. AWS/restic 설정·명령·프로파일·프록시·디버그 환경을 무작정 상속하지 않습니다. 임시 AWS 설정은 기존 자격증명 파일에 의존하지 않도록 분리하고 작업 종료 시 검증 전용 임시 디렉터리만 정리합니다. 기존 복원 디렉터리는 접근하지 않습니다.
- 원문 stdout/stderr는 캡처하고 크기·시간을 제한합니다. 단계별 통과, 대상 사본 개수·UTC 시각, 정제된 오류 코드만 출력합니다. 사본 시각은 B2 업로드 표시 시각과 별도 필드이며 내부 DB 시점을 보장하지 않습니다. 구조 검사 후 사본 목록이 바뀌면 실패합니다. artifact·실행 결과 캐시 업로드는 없습니다.
- 코드가 읽기 명령으로 제한된 것이며 기존 API 키의 서버 권한 자체를 축소한 것은 아닙니다. 키 발급·회전·권한 변경은 하지 않습니다. [합성 테스트](../tests/b2-readonly.test.js) 13개는 고정 명령, 대상/환경 검증, 진단 필드/오류 분류, 출력 정제, 동시 변경, 임시 자료 보존을 확인했습니다. 초기 Linux 실행은 S3 API 읽기에서 실패했지만 후속 CLI 입력 수정 후 실제 키 읽기·restic 인증/구조 검사가 통과했습니다. 합성 검사와 실제 결과는 구분합니다.

## 12/30 실패 진단 정보 보완

이번 보완은 허용한 읽기 명령·대상·인자·환경을 바꾸거나 `--debug`를 켜는 변경이 아닙니다. 원문 stdout/stderr는 계속 메모리에서만 처리하고 다음 필드만 허용 목록/숫자 범위 검사를 거쳐 보고합니다.

| 진단 필드 | 허용한 내용 |
|---|---|
| `stage` | 기존 `api_read`, `metadata_authentication`, `structure`, `stability` 등 고정 단계 |
| `operation` | `api_lock_list_before/after`, `api_config_head`, `api_config_get`, `restic_config`, `restic_snapshots_before/after`, `restic_check`, 로컬 임시 작업 식별자 |
| `tool` | 실제 실행 파일 경로 대신 `aws`, `restic`, `local` |
| `exitCode`·`signal` | 유효한 숫자 종료 코드 또는 null, 허용한 종료 신호만 표시 |
| `code`·`failureSource` | 고정 오류 분류와 분류 근거(`diagnostic_pattern`, `exit_code`, `supervisor`, `validation`, `unknown`) |
| `serviceCode`·`httpStatus` | AWS 표준 오류의 허용 목록 또는 유효한 HTTP 오류 상태 숫자만 표시. 알 수 없는 서비스 문자열은 버림 |

명령 호출 직전에 위 고정 식별자와 `started`를 출력합니다. 실패 시 마지막 명령·도구 종료 코드와 분류를 연결할 수 있으며, 명령은 성공했지만 JSON/응답 검증에 실패한 경우에는 `exitCode=0`과 검증 오류를 구분합니다. 버킷/주소·키·사본 ID·인자·본문·stderr·stack·미등록 필드는 공개 출력에 복사하지 않습니다.

| 분류 예시 | 구분할 수 있는 범위 |
|---|---|
| `cli_usage_error`, `cli_input_invalid`, `cli_configuration_error` | CLI 구문·입력 JSON/파라미터·환경/설정 오류. 이를 API 키 거부로 단정하지 않음 |
| `credentials_missing/partial/expired/rejected`, `access_key_invalid`, `signature_mismatch`, `access_denied` | 자격증명 미공급·불완전·만료·거부, 키 ID·서명·권한 오류를 분리. 자동 키 변경은 하지 않음 |
| `tls_failed`, `network_dns_failed`, `network_connection_failed`, `network_timeout` | TLS·DNS·연결·시간 초과. 인증서 검증 해제나 대상 변경으로 우회하지 않음 |
| `bucket_not_found`, `object_not_found`, `region_mismatch`, `clock_skew`, `service_request_failed` 등 | 저장소/객체·요청 지역·시간·서비스 오류 범주. 이 분류만으로 백업 유실을 확정하지 않음 |
| `password_rejected`, `repository_not_found/locked/integrity_failed` | restic 비밀번호·저장소 접근/잠금·검증 불일치 범주. 복원/repair/삭제는 하지 않음 |
| `tool_failed` + `unknown` | 기존처럼 모르는 오류는 미확정으로 보존. 원문이나 임의 문자열을 추가하지 않음 |

AWS CLI의 252는 구문/파라미터, 253은 환경/설정, 254는 서비스 요청 오류, 255는 범용 실패입니다. 실제 stderr의 알려진 표식이 없으면 이 종료 코드 범위까지만 분류합니다. restic도 명령별 종료 코드 의미를 별도로 사용하며 알 수 없는 종료는 실패로 둡니다. [AWS CLI 종료 코드](https://docs.aws.amazon.com/cli/latest/userguide/cli-usage-returncodes.html), [restic 종료 코드](https://restic.readthedocs.io/en/stable/075_scripting.html#exit-codes).

진단 보완 당시 실제 재실행은 보류했으며, 아래 후속 사용자 요청으로 실제 값을 확보했습니다. **기존 첫 실행은 `api_read/tool_failed` 실패, 세부 명령·종료 코드·원인 미확정**으로 남깁니다. 검사 도구 합성 테스트 13개의 성공과 원격 검사 성공은 별도 증거입니다.

## 12/30 진단 재실행과 CLI 호환성 수정

- 한국시간 **09:46:44**에 [진단 보완 후 수동 실행](https://github.com/son-jw/my-life-planner/actions/runs/52648745237)을 1회 수행했습니다. 직전 로컬 백업 관련 프로세스·GitHub 외부 작업 0개, 복구 컨테이너 7개 정지, 저장소/환경의 외부 자동 예약 OFF, 원격 코드 일치를 확인했습니다.
- 잠금 LIST와 config HEAD 다음 **api_config_get / aws / cli_usage_error / exitCode=252 / diagnostic_pattern**에서 실패했습니다. GET 완료·restic 인증·구조 통과로 계산하지 않습니다. 첫 실행의 원인은 기존 기록대로 미확정입니다.
- AWS CLI의 [공식 구현](https://github.com/aws/aws-cli/blob/v2/awscli/customizations/cliinput.py)은 outfile을 쓰는 스트리밍 출력 명령에 cli-input-json을 등록하지 않습니다. 기존 get-object 구성은 이 조건과 충돌했습니다. 버킷은 [개별 파라미터 파일](https://docs.aws.amazon.com/cli/latest/userguide/cli-usage-parameters-file.html)에서 읽고, config 키·제한된 byte range·검증 전용 출력 경로만 고정합니다. 대상 주소·키·비밀번호의 출력이나 원격 쓰기 범위 확대는 없습니다.
- 실제 AWS CLI와 합성 자격증명을 **loopback 모의 서버에만** 연결하는 [호환성 검사](../tests/b2-readonly-aws-cli_test.mjs)를 추가했습니다. 기존 구문의 252/API 요청 0회와 수정 구문의 LIST/HEAD/GET/LIST를 비교하고, 원격 검사 전 Secrets 없는 단계에서도 실행합니다. 이 검사는 B2 인증·실제 restic 검사가 아닙니다.
- 수정 커밋 c6bcbc9의 [일반 CI·Pages 배포](https://github.com/son-jw/my-life-planner/actions/runs/52649354145)가 성공했습니다. 로컬 npm test 138개·build·소스/배포 보안 검사를 통과했고 실제 AWS CLI/loopback 검사도 CI에서 통과했습니다.
- 다시 다른 쓰기 작업 부재·정지/OFF·원격 코드 일치를 확인하고 한국시간 **09:52:33**에 시작한 [수정 후 전용 실행](https://github.com/son-jw/my-life-planner/actions/runs/52649605929)이 **성공**했습니다. API LIST/HEAD/제한된 config GET, restic 설정/사본 메타데이터 인증·복호화, 기본 check, 사본 목록 불변·원격 잠금 없음 대조를 통과했습니다.
- 대상 태그 사본 **2개**, 최신 내부 사본 메타데이터 시각 **2026-12-28T07:58:17.219Z (한국시간 16:58:17.219)**를 확인했습니다. 이는 B2 객체 업로드 시각이나 내부 DB/Storage 데이터 기준 시각과 구분합니다. RPO 달성·현재 데이터 최신성을 보장하지 않습니다.
- 전용 workflow는 기존 실패 1회 + 이번 진단 실패 1회 + 수정 후 성공 1회로 **총 3회**입니다. 전체/표본 데이터 읽기·새 백업·복원·키 변경·운영 변경은 하지 않았습니다. 전체 데이터 무결성·쓰기 권한·향후 백업·복원 성공은 미검증이며 추가 실행은 하지 않습니다.

## 원격 쓰기·복원 없이 검사하는 방법

아래는 준비한 검사 코드가 내부에서 사용하는 고정 restic 인자입니다. 코드는 출력을 정제하며, 이 명령을 따로 실행해 원문을 터미널·CI·채팅에 내보내지 않습니다. 위 전용 workflow에서 수행한 결과만 사용하며 추가 실행은 하지 않습니다.

```text
restic --no-lock --no-cache cat config
restic --no-lock --no-cache snapshots --json --tag dayweave-offsite
restic --no-lock --no-cache check
```

- `--no-lock`으로 원격 잠금 파일 생성/제거를 피하고 `--no-cache`로 기존 로컬 캐시에 의존하지 않게 합니다. 버전별 임시 파일 사용 여부도 확인하며, 검사용 로컬 임시 작업과 원격 저장소 변경을 구분합니다. 이 옵션을 원격 쓰기 권한 차단 장치로 보지는 않습니다.
- 잠금 없이 읽으므로 다른 백업·보관 정리·저장소 변경 작업이 없는 구간이어야 합니다. 자동 예약 OFF만으로 수동 작업도 없다고 가정하지 않습니다. 동시 변경을 배제할 수 없으면 중단하며 기존 lock을 삭제하거나 `unlock`하지 않습니다.
- 기존 설정의 정확한 대상과 정상 HTTPS/TLS 검증을 유지합니다. 다른 저장소로 자동 대체하거나 인증서 검증을 끄지 않습니다. RESTIC/AWS 관련 상속 환경의 다른 대상·프로파일·로그 설정도 점검합니다.
- 명령과 요청을 위의 읽기 작업으로 제한합니다. `init`, `backup`, `restore`, `forget`, `prune`, `repair`, `unlock`, 키 변경·PUT/DELETE 등 원격 변경·복원 동작은 포함하지 않습니다. 새 키·권한·자동 예약도 만들지 않습니다.
- `snapshots` 출력에는 사본 ID·호스트·경로·태그가 포함될 수 있으므로 메모리에서 필요한 개수·시각만 추립니다. `--latest`는 호스트/경로 그룹별 결과가 될 수 있어 '항상 전체에서 한 개'로 가정하지 않습니다. 대상 태그의 시각을 비교하고, 업로드 시각·사본 내부 시각·DB/Storage 기준 시각을 구분합니다.
- `check`의 원문 진행/오류 출력에도 경로·식별자가 포함될 수 있습니다. 검사 종료 코드·정제된 오류 종류·단계별 통과 여부와 확인 시각만 보고합니다. Secret masking에만 의존하지 않고 원문 stdout/stderr·디버그·artifact·캐시 업로드를 막습니다.
- `--read-data`는 기존 저장 데이터를 내려받아 검사하는 작업입니다. 복구 디렉터리에 파일을 재구성하거나 DB에 넣는 `restore`는 실행하지 않습니다. 메타데이터 검사와 전체 데이터 읽기의 전송량·시간·요청 비용 범위를 정한 뒤 단계를 선택합니다. 데이터 읽기 없이 모든 데이터의 무결성을 확인했다고 표현할 수 없습니다.

## 기존 백업 workflow를 그대로 사용하지 않는 이유

현재 `.github/workflows/offsite-backup.yml`에는 `init`, `backup`, `verify`, `drill`만 있습니다. `init`/`backup`은 원격 쓰기이고 `verify`/`drill`은 `scripts/offsite-backup.js`의 `restoreFiles()`를 통해 파일 복원을 수행합니다. 공통 `test:offsite` 단계도 합성 백업/복원을 실행합니다. 따라서 **어느 선택지도 이번 '새 백업·복원 없는 검사' 실행 수단으로 사용하지 않습니다.** 이름이 `verify`라는 이유로 실행하지 않습니다.

최초 방법 정리 이후 별도 수동 읽기 workflow를 준비했고 12/30 첫 실행은 API 읽기 단계에서 실패했습니다. 기존 백업 workflow는 실행/변경하지 않았고 기존 예약·Secrets·운영 설정도 변경하지 않았습니다. 전용 workflow에는 위 1~3단계만 있으며 4단계 전체 무결성 검사는 포함하지 않습니다. 진단 실행 후 입력 호환성을 수정했고 위 후속 검사에서 1~3단계가 통과했습니다. 추가 실행은 하지 않습니다.

## 결과 판정과 기록할 내용

| 결과 | 기록 방법 |
|---|---|
| LIST/GET 성공 | 사용한 키가 실행용과 같은지 여부와 허용된 읽기 범위만 기록. 쓰기 권한/백업 동작은 미검증 |
| 설정·사본 메타데이터 열기 성공 | restic 인증·해당 메타데이터 복호화 성공. 전체 데이터 무결성 성공과 구분 |
| 기본 `check` 성공 | 구조 검사 성공. 전체/표본 데이터 읽기를 하지 않았다면 그대로 미검증 |
| 전체 `--read-data` 성공 | 선택한 대상/검사 범위와 버전·시작/종료 시각 기록. DB/서비스 복구·전환 성공으로 확대하지 않음 |
| 인증·접근 거부·TLS·연결 실패 | 오류 종류를 정제해 기록. 이 결과만으로 백업 유실을 단정하지 않고 키·대상·네트워크 등 원인을 구분 |
| 손상·누락·무결성 불일치 | 즉시 실패로 판정하고 원본/사본 보존. 자동 repair·삭제·재백업으로 결과를 덮어쓰지 않음 |
| 데이터/키 노출 위험·동시 변경·검사 중단 | 즉시 중단하고 완료하지 못한 단계는 미검증으로 남김 |

현재 단계 1~3은 **수정 후 실제 읽기 검사 통과**, 4단계 전체 데이터 무결성은 **미검증·workflow 범위 밖**입니다. 첫 시도 실패는 원인 미확정으로 보존하며 후속 성공으로 덮어쓰지 않습니다. 문서/도움말·로컬 테스트 성공을 B2 인증이나 무결성 성공으로 대체하지 않습니다. 복구 컨테이너 정지·외부 자동 예약 OFF·12/30 오전 5시 점검 제외를 계속 유지합니다.
