# ARCHITECTURE.md

## 문서 정보

2026-11-23 · 개정 v1.2 기술 계약.

## 설계 목표

입력 판정과 탭 동작 실행을 분리. 일반 우클릭을 보존하고, 동작당 복수 제스처(1:N), 드래그 표시 제어, 무권한 탭 액션 확장, 로컬 JSON 백업/복원을 단일 `storage` 권한 안에서 관리.

## 관련 요구사항과 ASR

| ID | 설계 조건 | 요구사항 |
| --- | --- | --- |
| ASR-001 | Chrome 네이티브 우클릭과 드래그 구분. 단일 명령과 제한된 궤적 수명. | FR-001 |
| ASR-002 | 시작 탭·창 또는 최상위 문서로 대상 제한. | FR-002~005 |
| ASR-003 | 등록과 실제 실행이 동일한 인식 규칙 사용. 저장 직후 반영. | FR-006~007 |
| ASR-004 | 사이트 접근 용도 명시와 발신자 검증. 환경 내 설정 보존. | FR-007, SEC-001 |

## 현재 구조

`pb-mouse-gestures` 루트 아래 `extension/`(MV3 확장 v1.0.0)과 `tests/gesture.test.mjs`(Node.js 자동 단위 테스트 23건)가 구현 완료된 상태. 빌드 단계와 외부 패키지 의존성 없음. 공용 모듈(`extension/shared/gesture.js`, `settings.js`)은 `web_accessible_resources` 노출 없이 `globalThis.PBMouseGesturesShared` + CommonJS(`module.exports`) 겸용 단일 소스로 콘텐츠 스크립트·서비스 워커·옵션·Node.js 테스트에서 재사용하며, `extension/options/options.js`의 순수 판정 헬퍼(`evaluateDraftForBindings`, `evaluateUndoRestore`, `parseImportedSettingsText`)도 `module.exports`로 단위 테스트에 직접 노출(Node 환경에서 DOM 부트스트랩 스킵).

## 변경 후 구조

최상위 콘텐츠 스크립트가 제스처, Shadow DOM 격리 궤적·HUD, 최상위 문서 스크롤을 담당. 브라우저 동작은 확장 서비스 워커가 발신 탭에서 실행. 옵션과 콘텐츠 스크립트가 공용 인식 모듈(`shared/gesture.js`)과 설정 계약(`shared/settings.js`)을 공유.

## 기술 스택

| 분류 | 기술·버전 | 역할 | 근거 상태 | 결정·근거 |
|---|---|---|---|---|
| 실행 환경 | Windows 데스크톱 Chrome | 개인 로컬 설치와 브라우저 수동 검증 | RECOMMENDED | 현재 작업 환경과 개인 로컬 설치 선택을 바탕으로 Windows 우선 |
| 최소 버전 | Chrome 최소 버전 미정 | 배포 호환성 기준 | UNRESOLVED | 구현 후 검증 안정판의 실제 버전을 기록 |
| 확장 플랫폼 | Manifest V3 | 웹페이지 입력 주입과 서비스 워커 수명주기 | RECOMMENDED | 데스크톱 Chrome 확장 프로그램용 공식 구조 |
| 언어·검증 | JavaScript·HTML·CSS, Node.js 내장 테스트 러너 | 빌드 없는 실행, 옵션, 순수 방향 판정 검사 | RECOMMENDED | 초기 소규모 구성에 브라우저 표준 API 사용 |
| 프로필 저장소 | Chrome Storage API의 local | 매핑·사이트 예외 보존과 변경 통지 | RECOMMENDED | 브라우저 프로필 내 사용자 설정 저장 |

[콘텐츠 스크립트](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts) · [Chrome Tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs) · [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)

## 디렉터리 구조

구현 및 검증 작업의 파일 범위 기준(구현 완료).

```text
extension/                       # Chrome에 로드할 확장 프로그램 폴더 (manifest.json 위치)
├─ manifest.json                  # MV3 진입점(v1.0.0), HTTP(S) 최상위 주입, storage 단일 권한, 공식 아이콘 선언
├─ icons/                         # 확장·툴바·옵션 페이지 공식 아이콘 에셋
│  ├─ icon16.png                  # 툴바 소형 아이콘 (16x16)
│  ├─ icon32.png                  # 고해상도 툴바 아이콘 (32x32)
│  ├─ icon48.png                  # chrome://extensions 목록 아이콘 (48x48)
│  ├─ icon128.png                 # 확장 카드·스토어 규격 아이콘 (128x128)
│  └─ icon.svg                    # 옵션 페이지 파비콘·헤더 로고용 벡터 아이콘
├─ content.js                     # 우클릭 수명주기, Esc·정지 타임아웃·이탈 고착 방지, Shadow DOM 궤적/HUD, iframe 투명 막, 최상위 스크롤
├─ service-worker.js              # 발신 탭 검증, 허용 11개 탭 명령, 툴바 아이콘 클릭 시 옵션 열기
├─ shared/                        # 콘텐츠 스크립트·서비스 워커·옵션·테스트 공용 계약 (PBMouseGesturesShared)
│  ├─ gesture.js                  # 4방향 인식, 커스텀 임계값(16~48px), 직각 전환 보정, 꺾임 노드 기록
│  └─ settings.js                 # 13개 동작, 1:N 매핑, display·recognition·호스트(도메인/IPv4/Punycode)·JSON 검증
└─ options/                       # 제스처 1:N 등록, 인식·표시 미리보기, JSON 백업, 호스트 예외 관리
   ├─ options.html                # 확장 프로그램 옵션 진입점
   ├─ options.js                  # 순수 판정 헬퍼(module.exports)·그리기·저장·Undo·미리보기·JSON 백업/복원·예외 편집
   └─ options.css                 # 라이트/다크 시맨틱 토큰 기반 옵션 스타일
tests/gesture.test.mjs            # 방향 판정·설정 검증·컨트롤러·서비스 워커·옵션 순수 로직 자동 단위 테스트(23건)
.gitignore                        # 비런타임 UI 시안(outputs/) 및 OS 메타데이터 제외
```

## C4 모델

- 컨텍스트 · 사용자 → Windows Chrome → 확장 프로그램 ↔ 지원 웹페이지.
- 컨테이너 · 콘텐츠 스크립트 → 내부 메시지 → 서비스 워커 → Chrome Tabs API. 옵션 → 프로필 로컬 저장소 → 옵션과 콘텐츠 스크립트의 변경 이벤트.
- 구성요소 · 방향 판정, 입력 수명주기와 궤적, 설정 검증·적용, 발신자와 명령 검증.

## 컴포넌트 책임

| 화면·컴포넌트 | 책임과 상태 |
| --- | --- |
| 웹페이지 제스처 입력 | 현재 탭에서 우클릭 드래그를 동작으로 실행한다. 설정에 따라 제스처 궤적 선과 방향·동작 안내를 표시하거나 숨긴다. 일반 우클릭 메뉴는 Chrome 기본 제공. 상태는 대기 → 이동 임계값 전 → 제스처 추적 → 실행 또는 취소 → 호스트 예외로 비활성. |
| 확장 프로그램 옵션 | 13개 동작의 1:N 복수 제스처 매핑, 드래그 화면 표시 ON/OFF, 사이트 예외, JSON 설정 내보내기/가져오기를 관리한다. 동작 목록과 등록 제스처 칩, 그리기 영역, 추가·개별 삭제·취소·기본값 복원, 표시 스위치, 호스트명 추가·삭제, 파일 백업/복원 및 저장·오류 상태. 상태는 로딩 → 대기 → 그리기 → 확인 → 저장 중 → 저장 실패. |
| 서비스 워커 | 내용 스크립트 메시지 검증, 탭·창 ID 확인, 허용된 11개 탭 명령 호출 |
| 공용 모듈 | 콘텐츠 스크립트와 옵션이 사용하는 방향열 판정 및 기본 설정·1:N 매핑·JSON 검증 |

## 데이터 흐름

- **일반 웹페이지에서 명령 실행** · 오른쪽 버튼을 누른다. 설정된 임계값(`recognition.thresholdPx`, 기본 24 CSS px)에 도달하면 `display` 설정(`showTrail`, `showHud`, `trailColor`, `trailWidth`)에 따라 궤적과 방향 안내를 표시하거나 숨긴 채 추적한다. `recognition.cancelTimeoutMs > 0`이면 정지 시 자동 취소한다. 버튼을 놓으면 인식한 방향열을 13개 동작의 매핑 배열에서 조회해 한 번 실행한다. 짧은 우클릭은 Chrome 메뉴를 유지한다. 미등록·초과·취소 입력은 명령을 만들지 않는다. 제외 호스트와 미지원 페이지에서는 입력을 가로채지 않는다.
- **동작 제스처 추가·삭제 및 인식·표시 설정 변경** · 옵션에서 동작을 선택하고 그리기 영역에 입력해 방향열을 확인한다. 추가하면 기존 매핑을 유지한 채 배열에 새 방향열을 저장하고 개별 삭제(실행 취소 지원)도 가능하다. 같은 동작 내 중복·타 동작 중복·무효 입력은 저장하지 않는다. 인식·표시 설정(`showTrail`, `showHud`, `trailColor`, `trailWidth`, `thresholdPx`, `cancelTimeoutMs`)은 실시간 미리보기 후 단일 쓰기로 저장해 열린 문서에 즉시 반영한다. 저장 실패 시 초안을 유지하고 재시도할 수 있게 한다.
- **사이트 예외 및 JSON 백업/복원** · 옵션에서 정확한 호스트명을 추가·삭제하거나 현재 설정 전체를 `pb-mouse-gestures-settings.json` 파일로 내보낸다. JSON 가져오기 시 `validateSettings`를 통과한 유효 설정만 단일 쓰기로 적용하고, 형식 오류·중복 제스처·범위 밖 설정·무효 호스트가 포함되면 기존 설정을 보존한 채 거부한다.

오른쪽 버튼 해제 이벤트에서 등록된 유효 드래그를 한 번 확정. 해당 드래그에 이어지는 문맥 메뉴만 억제(400ms 안전 해제 TTL). `Esc` 또는 정지 타임아웃(`idle_timeout`) 취소 시 오버레이를 즉시 제거하고 이후 포인터 이동에서 재렌더하지 않으며, `Esc` 취소 후 400ms 초과 해제에도 `mouseup` 시점에 메뉴를 1회 억제. 뷰포트 외부에서 `mouseup`이 누락된 상태(`(e.buttons & 2) === 0`)는 다음 `mousemove`에서 감지해 고착 세션을 자동 정리. 궤적 레이어는 웹페이지 클릭·포인터 입력을 가로채지 않도록 처리. 별도의 투명 막(`data-mg-shield`)은 유효 드래그 동안에만 문서를 덮어 iframe이 `mousemove`·`mouseup`·`contextmenu`를 가져가지 않게 하며, 표시 설정과 무관하게 동작. `mouseup` 직후의 `contextmenu`까지 받아야 하므로 메뉴 억제 종료 시점(최대 400ms) 또는 고착 세션 감지 시 제거.

## API·이벤트 계약

| 인터페이스 | 입력 | 출력·실패 |
| --- | --- | --- |
| `execute_tab_action` | 형식 `{type: 'execute_tab_action', action}`. `action`은 `back`, `forward`, `newTab`, `closeTab`, `previousTab`, `nextTab`, `reload`, `duplicateTab`, `togglePinTab`, `toggleMuteTab`, `hardReload` 중 하나(총 11개). 대상 ID는 `sender.tab`에서 해석한다. | 성공·경계 no-op·거부 여부를 구조화된 결과로 반환한다. 방문 기록 또는 페이지 정보는 반환하지 않는다. 실패·경계는 지원되지 않는 발신 프레임, 알 수 없는 action, 종료된 탭·창, 브라우저 API 거부. |
| `settings` | `chrome.storage.local`의 `settings` 값 전체를 기본값에 맞춰 검증하고 저장한다. | `chrome.storage.onChanged` 수신 후 새 제스처 매핑·표시 설정·예외 목록을 적용한다. 실패·경계는 초기 없음, 형식 또는 값 오류, 쓰기 실패. |

서비스 워커는 시작 탭의 `windowId`를 사용. 이전·다음 탭은 같은 창 내 `index` 순서를 기준으로 선택. `duplicateTab`은 `chrome.tabs.duplicate(sender.tab.id)`, `togglePinTab`은 `chrome.tabs.update(id, {pinned: !tab.pinned})`, `toggleMuteTab`은 `chrome.tabs.update(id, {muted: !tab.mutedInfo?.muted})`, `hardReload`는 `chrome.tabs.reload(id, {bypassCache: true})`로 추가 권한 없이 실행. 앞뒤 기록이 없거나 시작 탭이 사라지면 오류를 현재 문서 입력 처리와 격리. 앱 내부 상태 코드 `ok`, `noop`, `rejected`, `failed`로 결과 분류.

## 데이터 모델

- **Settings** · `version`: `1`, `bindings`: 13개 동작별 방향열 배열(`Record<ActionId, string[]>`), `display`: `{ showTrail: boolean, showHud: boolean, trailColor: string, trailWidth: number }`, `recognition`: `{ thresholdPx: number, cancelTimeoutMs: number }`, `excludedHosts`: 정규화한 호스트명 배열(`string[]`).
- **display 검증 규칙**: `showTrail`/`showHud`는 불리언(기본 `true`), `trailColor`는 `#RRGGBB` 6자리 HEX(기본 `#1668dc`), `trailWidth`는 정수 `2~8` px(기본 `3`).
- **recognition 검증 규칙**: `thresholdPx`는 짝수 정수 `16~48` CSS px(기본 `24`), `cancelTimeoutMs`는 허용 집합 `{0, 1000, 1500, 2000, 3000}` ms(기본 `0`).
- 방향열은 `U`/`D`/`L`/`R` 문자 1~4개이며 같은 방향이 인접하지 않는다. **하나의 동작에 0개 이상 여러 방향열을 등록할 수 있으며(1:N)**, **서로 다른 동작 간 동일 방향열 중복 할당은 금지**한다.
- 단일 문자열(`string`) 형태로 저장된 구 `bindings` 값은 로드·가져오기 검증 단계에서 1원소 배열(`[seq]`)로 안전 정규화하며, 누락된 `display`/`recognition` 필드는 기본값으로 보완한다.
- 호스트명은 하위 도메인과 포트를 포함하는 출처 문자열 대신 정확한 호스트명(도메인, `localhost`, 유효 IPv4 `0~255` 4옥텟, Punycode TLD `xn--...`)만 비교한다. 좌표는 현재 드래그 동안만 메모리에 유지한다.

매핑 복원은 9개 기본 동작의 기본 방향열(`[defaultGesture]`)과 4개 확장 동작의 빈 배열(`[]`)만 교체하고 `display`, `recognition`, `excludedHosts`를 유지. 옵션의 별도 `표시·인식 기본값` 복원은 `display`와 `recognition`만 기본값으로 되돌린다. 정확한 호스트 비교는 소문자와 브라우저 정규화된 호스트명으로 수행하며 경로·포트·와일드카드 입력을 예외 규칙으로 받지 않음. 유효 설정을 통째로 저장하고 읽기 실패에는 기본값으로 복구. 초기 설정 확인 전 콘텐츠 입력은 비활성.

## 인증·권한·보안

- 로컬 Chrome 프로필에서 사용. 원격 인증·외부 요청·텔레메트리가 필요 없는 구조.
- 콘텐츠 스크립트는 HTTP(S) 최상위 문서에만 선언. Chrome이 허용한 사이트 접근을 사용하고 보호 경로와 프레임에는 입력을 적용하지 않음.
- `storage` 단일 권한만 선언(`sessions`·`tabs` 호스트 외부 민감 권한 및 `web_accessible_resources` 미사용). Chrome이 제공하는 발신자 확장 ID, 프레임 ID, HTTP(S) 문서 여부, 탭 ID와 11개 명령 허용 목록 검사.
- 옵션이 저장·내보내는 데이터(`pb-mouse-gestures-settings.json`)는 방향 매핑, 인식·화면 표시 설정, 예외 호스트만. 원본 좌표는 종료 시 폐기. JSON 가져오기 데이터는 텍스트 파싱 후 스키마 검증을 통과한 값만 허용.

## 오류 처리

| 조건 | 표시 | 복구 |
| --- | --- | --- |
| 옵션에서 다른 동작에 이미 연결된 방향열을 등록 | 이미 다른 동작에 연결된 제스처입니다. | 기존 매핑을 유지하고 다른 제스처를 다시 그린다. |
| 옵션에서 같은 동작에 이미 등록된 방향열을 재입력 | 이미 이 동작에 등록된 제스처입니다. | 기존 매핑을 유지한다. |
| 잘못된 JSON 파일 또는 유효하지 않은 설정 가져오기 | 설정 파일 형식이 올바르지 않습니다. (세부 사유 병기) | 기존 저장 설정을 보존하고 재선택할 수 있게 한다. |
| 설정 쓰기 실패 | 설정을 저장하지 못했습니다. 다시 시도하세요. | 저장된 설정은 유지하고 편집 화면에 초안을 남긴다. |
| 명령 처리 전에 대상 탭이 사라짐 | 별도 안내 없이 종료 | 다른 탭에 다시 실행하지 않는다. |

## 마이그레이션

설정 버전 1 유지. 단일 문자열 매핑에서 배열 매핑(`string[]`)으로 확장될 때와 `display`/`recognition` 필드 누락 시 읽기 검증기에서 자동 정규화·기본값(`display: {showTrail: true, showHud: true, trailColor: '#1668dc', trailWidth: 3}`, `recognition: {thresholdPx: 24, cancelTimeoutMs: 0}`) 보완. 시작 시 유효 설정이 없으면 버전 1 기본 설정 적용.

## 호환성

Windows 안정판 Chrome을 초기 지원 검증 기준으로 사용. Chrome 내부 페이지와 웹 스토어, 기본 새 탭은 플랫폼 접근 제한 대상. iframe 내부에서 시작하는 제스처와 중첩 스크롤은 이번 구현 범위 밖. [Chrome 매치 패턴](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) · [Chromium 페이지 접근 제한](https://chromium.googlesource.com/chromium/src.git/%2B/2381389ea50c9569aa6aad3fbe0717f3ff61b8cc/extensions/common/manifest_constants.cc)

## 성능·확장성

입력 중 화면 갱신은 프레임 단위로 묶고 경로 레이어의 수명을 드래그 단위로 제한. 표시 설정이 꺼진 경우 캔버스 그리기를 생략. 대기 시 경로 그리기와 저장소 쓰기 없음. 매핑 조회는 짧은 방향열과 내부 허용 명령으로 범위 제한.

## 기술적 위험

- Chrome 이벤트 순서와 사이트 자체 메뉴가 서로 간섭할 수 있으므로 Windows 실기기의 일반 우클릭, 링크, 자체 메뉴 페이지에서 검증.
- 유효 드래그 동안 투명 막이 이벤트 대상이 되므로, 우클릭 드래그를 특정 요소에서 직접 처리하는 웹앱은 이동·해제 이벤트를 받지 못할 수 있음. 해당 사이트는 호스트 예외로 처리.
- 최상위 문서에 스크롤 영역이 없는 웹앱은 상하 제스처로 중첩 패널을 움직일 수 없음.
- 기본 새 탭을 연 다음에는 콘텐츠가 실제 지원 웹페이지로 이동한 뒤 제스처를 다시 사용할 수 있음.

## 주요 결정과 ADR

| ID | 결정 | 근거 |
| --- | --- | --- |
| ADR-001 | 빌드 없는 MV3 확장 및 `storage` 단일 권한 유지 | 빈 저장소의 개인용 확장 프로그램이며 추가 권한(`sessions` 등) 없이 13개 동작과 로컬 JSON 백업을 충족한다. |
| ADR-002 | 방향 인식 | 마지막 기준점에서 지배축 이동량이 설정된 임계값(`16~48px`, 기본 `24 CSS px`) 이상일 때 방향을 채택한다. 동률은 추가 이동을 기다린다. 직각 전환은 이동량이 임계값의 1.5배 이상이고 지배축이 보조축의 1.3배 이상일 때만 채택하며, 미달 시 기준점을 유지하고 추가 이동을 기다린다. 첫 변이 1.5배 미만이면 첫 방향을 새 방향으로 교체한다. 반대 방향 전환은 임계값을 그대로 쓴다. 채택 시 기준점을 갱신하고 같은 방향은 접는다. 다섯 번째 유효 방향 또는 정지 타임아웃 만료 시 입력을 취소한다. 8방향 대각선 대신 4방향을 유지해 오인식을 방지한다. |
| ADR-003 | 탭·스크롤 대상 | 탭 명령(11개)은 입력을 시작한 발신 탭과 그 창에 한정한다. 이전·다음 인덱스가 없으면 그대로 유지한다. 스크롤은 최상위 문서만 대상으로 한다. 동시에 열린 다른 창이나 중첩 패널로 동작이 번지는 문제를 방지한다. |
| ADR-004 | 설정 반영·1:N 매핑·JSON 백업 | 유효한 설정 전체(`bindings`, `display`, `recognition`, `excludedHosts`)를 단일 쓰기로 저장하고 성공 뒤 반영한다. 한 동작에 복수 제스처(1:N)를 허용하되 타 동작 간 충돌은 금지한다. 기본값 복원은 매핑만 교체하고 표시 설정·인식 설정·사이트 예외를 유지한다. 로컬 JSON 내보내기/가져오기로 재설치 시 수동 복구 부담을 제거한다. |

## 설계 품질 게이트

방향 등록과 실행의 판정 일치, 1:N 매핑 충돌 차단, 표시 ON/OFF 반영, 실제 우클릭 메뉴 보존, 사용자 설정의 단일 변경·JSON 검증, 발신자 검증, 외부 통신 여부를 [테스트 계획](TEST_PLAN.md)에 연결.
