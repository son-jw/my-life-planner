# Android·iPhone Dayweave 홈 화면 아이콘

두 플랫폼 모두 테마 작업에 사용한 `site/assets/brand/dayweave-source.png`에서 만든 같은 네이비/화이트/민트 심볼을 사용합니다. 새 그림이나 테마별 앱 아이콘을 만들지 않았습니다. 원본 SHA-256과 기존 파생 PNG는 그대로입니다.

Android manifest의 일반 192/512 및 마스커블 192/512를 `assets/icons/dayweave-icon-*.png` 전용 URL로 구분했습니다. iPhone HTML head는 `apple-touch-icon`, `sizes=180x180`, `assets/icons/dayweave-apple-touch-icon.png`를 지정합니다. favicon도 전용 이름을 사용합니다. `scripts/build-brand-icons.py`는 새 이름을 같은 바이트로 복제하며 기존 아이콘 URL을 지우지 않습니다. 이전 SW와 알림 payload의 참조도 계속 유효합니다.

manifest 파일 경로, id/start_url/scope, SW 등록 경로·scope·캐시 접두사, Google OAuth 주소와 사용자 세션, 푸시 구독은 유지합니다. 아이콘 때문에 재가입하거나 기기 구독을 자동으로 다시 만들지 않습니다. 마스커블 심볼은 반지름 40% 안전 영역을 검사합니다.

Android는 기존 앱의 새 버전을 실행하고 홈 화면 표시를 확인합니다. manifest 갱신과 실제 런처 아이콘 갱신은 브라우저/OS가 처리하므로 즉시 바뀐다고 보장하지 않습니다. manifest 자체의 위치를 바꾸지 않았습니다. [Chrome 공식 갱신 설명](https://web.dev/articles/manifest-updates).

iPhone은 Safari에서 홈 화면에 추가할 때 지정한 PNG를 사용하도록 설정했습니다. 기존에 추가된 아이콘까지 자동으로 바뀌는지는 실제 기기에서 확인해야 합니다. 이전 아이콘이 남는 경우 새 홈 화면 추가에서 이미지가 갱신되는지 먼저 확인하고, 기존 앱의 로그인·알림 상태는 따로 확인합니다. [Apple의 터치 아이콘 설정](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html).

Node는 원본 해시, 일반/마스커블/Apple/favicon 치수, 새/기존 PNG 바이트 동일성, 설치 식별자 보존을 검사합니다. Chrome/PWA 검사와 실제 Android·iPhone 런처 아이콘 갱신은 서로 다른 검증입니다. 실제 iPhone은 미검증입니다.
