# JSON 백업 병합 복원

업데이트: 2026-12-23 (Asia/Seoul). 기존 `my-life-planner/v1` 내보내기를 유지하면서 파일 가져오기·검증·미리보기·병합 복원을 구현했습니다. 기존 Google 자동 가입/로그인과 사용자별 데이터 격리는 유지합니다. 실제 계정/개인 백업은 저장소에 포함하지 않습니다.

## 동작과 범위

- 설정 → 백업 JSON 가져오기 → 복원 계정/추가·유지 건수 미리보기 → 없는 기록 추가하기. 미리보기 취소는 무변경입니다. 현재 기록 내보내기도 제공합니다.
- 목표·할 일·일정·일기·습관·실천 여섯 목록이 있는 v1 파일, 최대 10MB/10,000행을 지원합니다. 형식/날짜/타입/범위/중복 ID·날짜/빠진 부모 연결/예상 밖 필드/소유자·인증 필드를 검사합니다.
- 기존 ID 또는 이미 복원한 ID가 본인에게 있으면 현재 내용을 유지합니다. 같은 날짜의 일기·같은 습관/날짜의 실천도 유지합니다. 목표/습관의 대상 ID를 자식에 매핑합니다.
- 현재 계정 UUID·테이블·파일 원본 UUID로 안정적인 대상 ID를 생성합니다. 반복·응답 유실 후 재시도·복원 이후 편집에도 중복 추가/덮어쓰기를 하지 않습니다. ID는 식별용이며 권한 검사는 RLS가 담당합니다.
- 백업은 Auth 계정/세션/Google identity를 포함하지 않습니다. 다른 계정에서 내려받은 파일도 파일 내용을 현재 계정에 복사할 뿐 원래 서버 기록을 조회하거나 계정을 합치지 않습니다. user_id는 입력할 수 없으며 생성/수정 시각은 복원 시각을 사용합니다.
- 현재 시점의 기록을 삭제하는 전체 교체/과거 시점 복원, 수정된 기록 덮어쓰기, 예약 자동 백업, 사진·Auth 복원은 제공하지 않습니다. 파일 최대 크기를 넘는 백업의 분할 복원도 이번 범위 밖입니다.

## 구현

| 파일 | 책임 |
|---|---|
| `site/src/backup.js` | 파일 파싱/검증·내보내기 필드 제한·정규화·관계 매핑·건수 미리보기 |
| `site/src/store.js` | 체험의 전체 상태 단일 저장과 변경/저장 공간 오류 처리, 클라우드의 단일 RPC와 안전한 오류 안내 |
| `site/src/app.js` | 파일 선택·미리보기·취소·확정·중복 제출/닫기 방지·복원 결과 및 조회 실패 구분 |
| `20261223041632_atomic_backup_restore.sql` | 서버 독립 검증과 원자적 INSERT-only 병합, 현재 사용자의 RLS/FK/컬럼 권한 적용 |
| `verify-backup-restore.rollback.sql` | 운영 두 Google UUID의 DB 역할 검증. 모든 가상 기록/편집은 ROLLBACK |

RPC는 SECURITY INVOKER, 빈 search_path이며 anon/PUBLIC 실행은 차단하고 authenticated만 허용합니다. 처음에 Google 접근 검사를 수행하고 모든 INSERT는 기존 RLS의 auth.uid()로 소유됩니다. SECURITY DEFINER/서버 키나 기존 정책 완화는 없습니다. 오류는 전체 트랜잭션을 롤백하며 네트워크 응답 유실의 경우 성공 여부를 단정하지 않고 재조회/안전한 재시도를 안내합니다.

체험은 새 전체 상태를 준비해 localStorage 한 키에 기록합니다. 준비 중 다른 변경 감지/QuotaExceededError 시 덮어쓰지 않습니다. 여러 기기의 동시 편집 전반을 해결하는 기능은 아닙니다.

## 운영 적용과 보존

운영 `my-life-planner`에 RPC 마이그레이션을 적용했습니다. 운영 이력 `20261223043234_atomic_backup_restore`는 로컬 `20261223041632_atomic_backup_restore.sql`과 대응합니다. 기존 버전 차이와 함께 CLI 전체 push 전 이력 정리가 필요합니다. 적용 전후 기존 Auth UUID/이메일/확인 상태·소유자 설정·여섯 업무 테이블의 전체 행 내용 비교값이 동일했고 RLS는 계속 활성 상태였습니다. 실제 기존 일기도 보존했습니다.

## 검증

| 검증 | 결과와 한계 |
|---|---|
| Node | 56/56 통과. 기존 48개 + 복원 형식/한도/관계·기존 기록 보존·반복 후 편집·소유자 제거·체험 저장 실패/동시 변경·단일 RPC/오류 정제 |
| PostgreSQL | `npm run test:backup` 통과. PGlite/Auth 스텁. 여섯 테이블/ID·부모 관계, 반복 후 편집, 날짜 충돌, 검증 실패와 마지막 테이블 강제 실패 시 전체 롤백, 타 사용자 원본 ID 파일 복사/격리, 소유자 필드 거부, 미인증·anon 거부, 기존 기록 보존, 운영 롤백 SQL 재현 |
| 운영 DB | `verify-backup-restore.rollback.sql` 통과. 실제 두 Google UUID의 authenticated 역할로 여섯 테이블 복원·연결·반복 후 편집 보존·소유자 위조 거부·상대 기록 조회/수정/삭제 차단·anon 거부. 전체 ROLLBACK. 실제 브라우저 HTTP 복원과 구분 |
| 브라우저 | Chrome `backup_browser_test.py` 통과. 실제 체험의 파일 선택/검증/미리보기/취소/병합/일기 보존/관계/재복원/새로고침/모바일. 클라우드는 모의 Auth/RPC로 실패·재시도·실행 중 닫기/중복 제출 차단·안전한 오류 안내 |
| 기존 회귀 | Node, 기존 가입/개인 정책/공개 Google 정책 PostgreSQL, Chrome 이메일·탈퇴/OAuth 회귀 통과 |
| 빌드 | 공개 설정 build/verify:build 통과. 복원 모듈 및 스타일시트에도 같은 배포 버전 적용, CSP/Pages 경로·서버 소스 제외 유지 |
| Pages·실제 HTTP | [Node 22 CI·Pages 배포 성공](https://github.com/son-jw/my-life-planner/actions/runs/51248727156). 기존 Google 계정으로 운영 UI에 로그인하여 합성 파일 미리보기 6개 추가 → 실제 HTTP/RPC 복원 완료 → 재선택 0개 추가/6개 유지·실행 버튼 비활성 확인. DB에서 여섯 행과 목표/습관 부모 연결을 확인한 뒤 해당 합성 ID·표식에 일치하는 6행만 정리. 최종 Auth/소유자 설정/여섯 테이블 전체 행 비교값이 작업 전과 동일하여 실제 일기 보존 확인 |

재현: `npm test`, `npm run test:backup`, `npm run test:rls`, `npm run test:owner`, `npm run test:google-signup`. 공개 설정 빌드 후 `npm run verify:build`. Python/Playwright/Chrome이 있는 환경에서는 `tests/backup_browser_test.py`를 실행합니다. 이 스크립트는 실제 계정·Google·운영 Supabase로 통신하지 않습니다.

시스템 Chrome을 사용하는 Windows PowerShell에서는 `$env:MLP_CHROMIUM='C:\Program Files\Google\Chrome\Application\chrome.exe'`를 설정한 뒤 `python tests/backup_browser_test.py`를 실행했습니다. 이 변수가 없으면 Playwright 관리 Chromium 설치가 필요합니다.
