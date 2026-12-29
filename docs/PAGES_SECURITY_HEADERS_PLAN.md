# Pages 보안 HTTP 헤더 적용 조건

2026-12-29 작성. **조건과 검증 절차만 정리했으며 헤더 적용·호스팅/프록시 이전·운영 변경은 하지 않았습니다.** 외부 자동 예약은 **OFF 유지**, **12/30 오전 5시 정규 알림 점검은 계속 제외**합니다. 종료된 로컬 복구 컨테이너도 시작하지 않습니다.

## 현재 상태와 확인 범위

같은 날 한국시간 **16:26:05**부터 기존 공개 주소의 아래 자원에 인증·쿠키 없이 `HEAD` 요청만 수행했습니다. 모두 HTTP 200이었으며 개인 API·계정·DB·구독·예약은 조회하거나 변경하지 않았습니다.

| 공개 경로 | 관측된 Content-Type |
|---|---|
| `/my-life-planner/`, `index.html`, `offline.html` | `text/html; charset=utf-8` |
| `sw.js`, `src/app.js` | `application/javascript; charset=utf-8` |
| `manifest.webmanifest` | `application/manifest+json; charset=utf-8` |
| `assets/style.css` | `text/css; charset=utf-8` |

7개 응답 모두 `Strict-Transport-Security: max-age=31556952`, `Cache-Control: max-age=600`이 있었습니다. `Content-Security-Policy`, `Content-Security-Policy-Report-Only`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` HTTP 헤더는 없었습니다. 이 결과는 조회 시점의 공개 응답 범위이며 브라우저·캐시·전체 경로의 안전성 검증을 뜻하지 않습니다.

현재 소스 `site/index.html`에는 CSP와 `no-referrer` 메타가 있고, `site/src/security.js`는 프레임 안에서 인증·개인 데이터 작업 전에 앱 실행을 차단합니다. `site/offline.html`에는 같은 메타/앱 차단 코드가 없습니다. 기존 방어는 보존하며, 모든 HTML이 같은 방어를 가진 것으로 확대하지 않습니다. [기존 보안 반영 기록](SECURITY_HARDENING_2026-12-24.md)을 함께 읽습니다.

## 필요한 헤더와 적용 전제

아래 값은 **미적용 후보**입니다. 서버/프록시 설정 파일을 추가하거나 운영 응답을 변경하지 않았습니다.

| 헤더 후보 | 대상·의도 | 적용 조건 |
|---|---|---|
| `Content-Security-Policy: frame-ancestors 'none'` | 앱·오프라인·오류 HTML의 외부 프레임 포함 차단 | 실제 문서 응답에 추가. 현재 로딩 제한 CSP 메타와 함께 유지할 수 있는 보완 정책이며 전체 CSP의 대체물이 아님 |
| `X-Frame-Options: DENY` | 프레임 차단 호환성 보완 | `frame-ancestors 'none'`과 일관된 값 사용. 메타로 추가하지 않음 |
| `X-Content-Type-Options: nosniff` | 정적 자원의 MIME 오인 방지 | HTML·JS 모듈·SW·CSS·manifest의 실제 MIME과 정상/오류 응답을 먼저 확인. JS/CSS 경로에 HTML fallback을 반환하지 않음 |
| `Referrer-Policy: no-referrer` | 요청의 referrer 정보 제한 | 기존 메타 정책과 일치시키고 외부 링크·인증 복귀 회귀 확인. URL·서버 로그의 민감값 노출 전체를 해결하는 정책은 아님 |
| 기존 HSTS | HTTPS 사용 유지 | 현재 값을 관측 사실로 보존. 새 도메인은 인증서·복구 경로부터 검증하고 장기 `max-age`·`includeSubDomains`·preload를 임의 적용하지 않음 |

`frame-ancestors`와 X-Frame-Options는 메타로 대체할 수 없습니다. `frame-src 'none'`은 앱이 불러올 프레임 제한이며 앱 자체의 포함 차단과 다릅니다. [MDN frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors), [MDN X-Frame-Options](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Frame-Options).

헤더와 메타 CSP를 함께 쓰면 모두 적용되므로, 추가 헤더로 기존 정책을 완화할 수 있다고 가정하지 않습니다. 전체 CSP를 헤더로 옮기는 경우 기존 `script-src`·`style-src`·`connect-src`·`worker-src`·`manifest-src` 등을 대조하고 별도 회귀를 거칩니다. 보고 전용 정책은 강제 차단이 아니며 보고 수집 주소도 이번에 만들지 않습니다. [MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy).

`nosniff`는 잘못된 JS/CSS MIME 응답을 차단할 수 있습니다. Referrer 정책은 HTML 메타와 HTTP 헤더 양쪽으로 지정할 수 있습니다. HSTS는 경로가 아닌 호스트에 적용되므로 공유 호스트나 다른 서브도메인에 미치는 범위를 확인해야 합니다. [MDN nosniff](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Content-Type-Options), [MDN Referrer-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy), [MDN HSTS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security).

COOP·COEP·Permissions-Policy 등 추가 정책은 이번 후보에 일괄 포함하지 않습니다. 필요한 기능과 인증 동작의 호환성을 확인한 후 별도로 검토합니다.

## 호스팅·프록시 결정 조건

현재 배포 구성에는 Pages 응답 헤더를 직접 설정하는 수단이 없습니다. GitHub Community에도 해당 기능 요청이 남아 있으나 이는 공식 지원 보증이 아닙니다. 다른 호스팅의 `_headers` 파일이나 지원되지 않는 메타를 저장소에 넣는 것만으로 Pages 헤더가 설정된다고 판정하지 않습니다. [GitHub Community 기능 요청](https://github.com/orgs/community/discussions/54257).

| 선택 범위 | 성립 조건 | 현재 판단 |
|---|---|---|
| 현 Pages 주소 유지 | 현재 메타·앱 방어를 유지하고 헤더 미적용을 공개 상태로 기록 | 운영 변경 없이 유지 가능. 헤더 보완 완료는 아님 |
| 소유 도메인의 프록시 + Pages 원본 | 소유·DNS·TLS·헤더 제어·비용·장애 대응·캐시·로그 접근을 확정 | 미선정·미구축. 기존 `son-jw.github.io`의 DNS/응답을 프로젝트가 제어하는 방식은 아님 |
| 헤더 제어가 가능한 별도 정적 호스팅 | 도메인·빌드/배포 권한·HTTPS·헤더 규칙·복귀 경로를 확정 | 미선정·미이전. 제공자별 현재 지원과 비용은 선택 시 확인 |

사용자 소유 도메인 연결은 URL을 바꾸는 결정이며, 그 자체로 헤더 제어 기능이 생기는 것은 아닙니다. 새 프록시 주소에서만 헤더를 설정해도 기존 Pages 주소의 응답은 자동으로 보호되지 않습니다. 기존 주소·PWA 이용자와 직접 원본 접근을 어떻게 다룰지 결정하기 전에는 전체 경로가 보호됐다고 보고하지 않습니다. [GitHub custom domain 안내](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages).

## 반드시 보존·검토할 경계

- **주소와 기기 상태:** 현재 HTTPS origin과 `/my-life-planner/` 하위 경로, manifest `id/scope/start_url=./` 및 SW 경로를 기준으로 변경 영향을 비교합니다. 새 origin에 기존 로그인 유지 저장소·PWA 설치·알림 권한·구독이 그대로 옮겨진다고 보장하지 않습니다. [동일 출처와 저장소](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy), [SW 등록의 동일 출처 조건](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register).
- **인증:** 앱의 복귀 URL, Supabase Redirect 허용 목록, Google 승인 origin/callback을 각각 대조합니다. 기존 UUID·identity·세션을 보존하고 재로그인이 필요하면 정상 인증 절차를 사용합니다. 세션·토큰을 URL·공유 파일로 복사하지 않습니다. 헤더 검토를 이유로 기존 OAuth 설정을 바꾸지 않습니다.
- **개인 데이터와 로그:** 프록시는 공개 정적 자원만 대상으로 검토합니다. Supabase Auth/REST/Storage/Edge를 임의로 프록시하거나 캐시하지 않습니다. URL의 인증 code·query·개인정보 및 Authorization/Cookie를 접근 로그·CSP 보고·분석 서비스로 수집하지 않도록 범위를 정합니다.
- **업데이트:** HTML·SW·manifest와 JS/CSS의 캐시·MIME·버전 일관성을 확인합니다. CDN 캐시나 오프라인 SW 응답에 예전 헤더가 남을 수 있으므로 네트워크 응답과 저장된 응답을 구분합니다. 기존 사이트 데이터·세션·구독 삭제를 검증의 전제나 해결책으로 삼지 않습니다.
- **기존 운영:** DB·RLS·허용 목록·복합 FK·키·구독·개인/그룹 예약은 유지합니다. 헤더를 붙이는 작업과 서비스/DB 장애 전환은 별개입니다. [장애 전환 사전 절차](OPERATIONS_FAILOVER_PLAN.md)를 실행하지 않습니다.

## 향후 적용 전 검증과 중단 조건

아래는 **미실행 체크리스트**입니다. 운영 적용과 이전은 대상·범위·비용·복귀 방법이 결정된 뒤 별도 진행합니다.

- [ ] 후보 환경에서 인증 없는 공개 자원의 실제 GET/HEAD 응답, 리디렉션 최종 응답, index·offline·404, JS/CSS·SW·manifest의 헤더와 MIME을 확인합니다. 확인하지 않은 경로·304/캐시 응답은 미검증으로 남깁니다.
- [ ] 기존 메타 CSP와 헤더 CSP를 함께 검증하고, 다른 origin과 같은 origin의 iframe 포함이 차단되는지 확인합니다. 앱 JavaScript만 중단된 결과를 HTTP 프레임 차단 성공으로 처리하지 않습니다.
- [ ] 일반 브라우저·기존 설치 PWA에서 앱 로딩, 업데이트/오프라인 안내, Google 복귀·로그인 유지, 본인 데이터 조회·실제 저장/재조회·타인 접근 차단을 검증합니다. 검증용 데이터는 기존 기록을 덮어쓰지 않도록 별도로 정합니다.
- [ ] 새 origin이 필요한 경우 별도 검증 기기의 동의하에 알림 허용·시험 표시·이동·서버 응답을 확인합니다. 운영 receipt의 `displayed`와 사용자 클릭 보고를 구분합니다. iPhone은 실기기 확보 전 미실행으로 유지합니다.
- [ ] 인증 실패·저장 실패·개인정보 노출·업데이트 불가·프레임 차단 누락·원인 불명 구독 손상이 있으면 적용을 중단합니다. 개인정보 접근 가능·실제 저장 실패·백업 유실은 즉시 실패입니다.
- [ ] 이전을 결정한다면 기존 주소의 이용자 안내와 원본 접근 처리, 헤더 규칙·배포·DNS/TLS의 되돌릴 범위를 확정합니다. 새 origin에 작성된 데이터를 확인하지 않고 주소만 되돌리지 않습니다. HSTS/preload는 설정 제거만으로 즉시 해제된다고 가정하지 않습니다.

완료 판정에는 대상 응답과 브라우저 동작의 증거가 모두 필요합니다. 현재 완료한 것은 문서 작성·공개 HEAD 기준 확인뿐이며, 실제 헤더 적용과 후보 환경 회귀는 **미실행**입니다. 외부 자동 예약 **OFF 유지**, **12/30 오전 5시 점검 제외**는 향후 검증에서도 유지합니다.
