# PB Mouse Gestures — 에이전트 작업 규칙
Windows 데스크톱 Chrome에서 우클릭 드래그로 페이지 탐색·스크롤·탭을 제어하는 개인용 MV3 확장 프로그램(`pb-mouse-gestures`) · 설계 이유와 결정 기록: `docs/ARCHITECTURE.md`
Source of Truth: `extension/manifest.json`, `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md` · 이 문서는 사용자 승인을 받아서만 개정한다.

## 1. 명령
- 설치: 없음 (Chrome chrome://extensions 개발자 모드에서 `extension/` 로드)
- 실행: Chrome 확장 프로그램 로드 (`extension/`)
- 테스트: `node --test tests/gesture.test.mjs`
- 정적 검사: `node --check extension/shared/gesture.js` · `node --check extension/shared/settings.js` · `node --check extension/content.js` · `node --check extension/service-worker.js` · `node --check extension/options/options.js`

## 2. 구조 지도
역할 이름으로 판단한다. 폴더 이름으로 역할을 추측하지 않는다.

| 역할 | 경로 | 들어가는 것 |
|---|---|---|
| 진입 | `extension/content.js`, `extension/service-worker.js` | 웹페이지 DOM 이벤트·Shadow DOM 오버레이, 런타임 메시지 수신 및 내부 컨트롤러·핸들러 조율 |
| 유스케이스 | 없음 (진입 파일 내부 팩토리로 통합) | `createGestureController`·`createTabActionHandler`로 드래그 수명주기와 11개 탭 명령 조율 |
| 도메인 | `extension/shared/gesture.js`, `extension/shared/settings.js` | 4방향 판정, 13개 동작 정의, 1:N 매핑·표시·인식·호스트·JSON 검증. I/O 없음 |
| 포트 | 없음 (DI 함수 인자 계약) | `tabsApi`, 타이머, 오버레이 콜백 등 테스트 대역 주입 경계 |
| 인프라 | `extension/options/` | 옵션 화면 UI·실시간 미리보기, `chrome.storage.local`·로컬 테마 저장·JSON 파일 입출력 |
| 조립 | `extension/manifest.json`, `extension/icons/` | MV3 권한(`storage`), 콘텐츠 주입 순서, 서비스 워커·옵션 진입 선언 및 공식 PNG/SVG 아이콘 에셋 |
| 테스트 | `tests/gesture.test.mjs` | 도메인 경계값 및 컨트롤러·서비스 워커·옵션 순수 로직 자동 단위 테스트 |

## 3. 의존 규칙
규칙은 §2의 역할 이름으로 적는다. 경로는 §2에만 둔다.
- [목표] (R1) 의존은 진입 → 유스케이스 → 도메인 방향으로만 흐른다. 도메인은 브라우저 API·DOM·진입·인프라·조립을 import하거나 참조하지 않는다.
- [목표] (R2) 파일·스토리지·탭 API·DOM·타이머 접근은 인프라와 진입 부트스트랩에서만 하고, 핵심 흐름 조율 함수는 협력자를 DI로 받는다.
- [목표] (R3) Chrome API 바인딩과 구현체 연결은 조립 및 진입 하단 부트스트랩에서만 한다. 그 밖의 코드는 협력자를 인자로 받는다.
- [목표] (R4) 진입 이벤트 리스너는 입력 확인 → 유스케이스 호출 → 출력·억제 반영만 한다. 방향 판정·설정 검증 규칙을 중복 작성하지 않는다.
- [강제] (R6) 새 제스처 동작과 설정 필드는 `extension/shared/settings.js`의 단일 정의(`ACTION_DEFINITIONS`, `validateSettings`)에만 등록한다.

## 4. 무엇을 어디에
| 넣을 것 | 위치 |
|---|---|
| 4방향 판정·임계값(16~48px)·방향열 포맷 | `extension/shared/gesture.js` |
| 13개 동작 정의·1:N 매핑·표시/인식/호스트/JSON 검증 | `extension/shared/settings.js` |
| 우클릭 수명주기·정지 타임아웃·Shadow DOM 궤적/HUD·최상위 스크롤 | `extension/content.js` |
| 발신자 검증·허용 11개 탭 명령·툴바 아이콘 옵션 열기 | `extension/service-worker.js` |
| 옵션 UI·실시간 미리보기·JSON 백업/복원·호스트 예외 편집 | `extension/options/` |
| 공식 확장·툴바·옵션 아이콘 에셋 (`icon16~128.png`, `icon.svg`) | `extension/icons/` |
| 방향·설정·컨트롤러·서비스 워커·옵션 순수 로직 자동 단위 테스트 | `tests/gesture.test.mjs` |

## 5. 새 기능 레시피
- [목표] (R8) 작업 전에 관련 코드의 책임·의존성·기존 관례를 확인하고 아래 순서를 따른다. 일반적인 모범 사례를 이유로 현재 구조를 일괄 교체하지 않는다.
1. 도메인 모델과 검증 규칙 추가 (`extension/shared/gesture.js`, `extension/shared/settings.js`)
2. 진입 내 컨트롤러·핸들러 로직 반영 (`extension/service-worker.js`, `extension/content.js`)
3. 옵션 UI·미리보기·저장 연동 (`extension/options/`)
4. I/O 없는 도메인 테스트 및 DI 대역 단위 테스트 추가 (`tests/gesture.test.mjs`)
5. 요구사항·아키텍처·테스트 계획 문서 동기화 (`docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`, `docs/TEST_PLAN.md`)

## 6. 알려진 예외
- [목표] (R9) 아래 예외는 늘리지 않는다. 수정하는 파일에 예외가 있어도 요청 범위 밖이면 고치지 않고 별도 작업으로 제안한다. 예외 추가는 §9에 따라 승인받는다.

현재 없음.

## 7. 하지 말 것
- [목표] (R7) 인터페이스·유스케이스·모듈·공통 컴포넌트는 구현이 2개 이상이거나 테스트 대역이 실제로 필요할 때만 만들고, 추가할 때는 해결할 문제(현재의 결합, 중복, 테스트 어려움, 변경 영향)를 밝힌다.
- [목표] (R11) 요청된 구현에 필요한 변경만 한다. 더 큰 리팩터링이 유익해 보여도 요청 범위 밖이면 같은 변경에 섞지 않고 먼저 제안으로 분리한다.
- 유스케이스 위에 서비스 계층을 한 겹 더 두지 않는다.
- "나중을 위한" 인터페이스·기반 클래스·범용 헬퍼·번들러·외부 npm 의존성을 도입하지 않는다.
- MV3 보안 금지: `extension/manifest.json`에 `storage` 외 권한·`web_accessible_resources` 추가 금지, 외부 네트워크 호출·원격 코드·HTML 인라인 이벤트 핸들러 금지.
- 확정 제외 기능 구현 금지: 슈퍼 드래그, 원형 메뉴, 8방향 대각선 인식, 커스텀 JS 스크립트, 옵션 내 방향 구성 현황판.
- 프로젝트 고유 함정: Chrome 로컬 로드 시 루트가 아닌 `extension/` 지정 필수 · 옵션 슬라이더 `input` 중 저장본(`state.settings`) 직접 변이 금지 · 유효 드래그 직후 `contextmenu` 1회 억제에 400ms 안전 해제 타이머 유지 · 공용 모듈은 `globalThis.PBMouseGesturesShared`와 `module.exports` 겸용 유지.

## 8. 완료 조건
- §1의 테스트와 정적 검사 명령이 모두 통과한다.
- 새 도메인 규칙과 오류 복구 분기에는 I/O 없는 단위 테스트가 있다.
- §2·§4에 없는 위치에 파일을 만들지 않았다.
- 모듈·의존성·명령·경로를 바꿨다면 `AGENTS.md`를 직접 고치지 않고 `/agents-md`로 개정을 요청한다.

## 9. 멈추고 물어볼 때
- [목표] (R10) §2에 없는 역할·위치나 새 계층·모듈이 필요하면 구현 전에 멈추고 보고한다.
- [목표] (R12) 설계나 리팩터링을 제안할 때는 어떤 책임·의존성이 어떻게 달라지는지와 어떤 테스트로 동작 보존을 확인할지를 함께 제시한다.
- 보류 결정 항목(닫은 탭 복구 `sessions` 권한, 휠·로커 제스처, `chrome.storage.sync`)을 도입하려 할 때
- `Settings` 스키마·`execute_tab_action` 계약·`extension/manifest.json` 권한을 바꿀 때
- §6 예외를 추가하거나 기존 사용자 설정·데이터를 삭제할 때
