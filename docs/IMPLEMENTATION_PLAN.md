# IMPLEMENTATION_PLAN.md

## 문서 정보

2026-11-23 · 개정 v1.2 구현 계획 · 요구사항 8개, 작업 5개(TASK-001~004 구현 완료, TASK-005 대기).

## 구현 목표

요구사항과 수용 기준을 충족하는 Windows Chrome 로컬 설치용 첫 버전(`PB Mouse Gestures` v1.0.0)의 실행 순서를 관리한다.

## 작업 목록

| ID | 작업 | 요구사항 | 선행 작업 | 현재 상태 |
| --- | --- | --- | --- | --- |
| TASK-001 | MV3 초기 구성과 작동 범위 | FR-007, SEC-001 | 없음 | DONE |
| TASK-002 | 우클릭 인식과 궤적, 문서 스크롤 | FR-001, FR-005 | TASK-001 | DONE |
| TASK-003 | 방문 기록과 탭 명령 처리 | FR-002, FR-003, FR-004, SEC-001 | TASK-001, TASK-002 | DONE |
| TASK-004 | 제스처 직접 등록과 사이트 예외 관리 | FR-006, FR-007, SEC-001 | TASK-001, TASK-002 | DONE |
| TASK-005 | Windows Chrome 통합 검증과 개인용 설치 준비 | FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, SEC-001 | TASK-003, TASK-004 | TODO |

## 우선순위

등록된 요구사항은 모두 P0. 환경·인식기·브라우저 동작을 먼저 확인하고 옵션과 통합 검증으로 연결.

## 선행 조건과 의존성

Windows 데스크톱 Chrome과 마우스, 개발자 모드 확장 로드 권한, 방향 자동 검증용 Node.js 준비. 브라우저 동작과 옵션에서는 앞서 작성한 콘텐츠 진입점·공용 인식기 재사용.

## 담당자·담당 Agent

프로젝트 소유자가 구현 범위와 최초 사용을 승인. 실행 단계의 담당자가 TASK, 실제 검증 기록, 미해결 항목을 갱신.

## 협업·변경 절차

작업 시작 시 관련 REQ·AC·TEST와 대상 파일 확인. 범위 변경 시 원본 요구사항을 먼저 정리하고 설계, 작업, 테스트, 릴리스 연결을 함께 갱신.

## 단계별 구현 계획

### TASK-001 MV3 초기 구성과 작동 범위

- Windows Chrome에서 로컬 로드가 가능하고 지원되는 최상위 HTTP(S) 문서에서만 콘텐츠 스크립트가 작동한다.
- 설치 권한 범위와 로컬 데이터 계약이 확인되고 지원 제외 조건에 동작이 없다.

### TASK-002 우클릭 인식과 궤적, 문서 스크롤

- 포인터 드래그만 명령으로 인정하고 일반 우클릭, 취소, 미등록 제스처를 검증한다.
- 설정(`display.showTrail`, `display.showHud`)에 따라 궤적 선과 방향·동작 안내를 표시하거나 숨긴다.
- 기본 상하 제스처가 최상위 문서만 스크롤하며 궤적이 종료 시 제거된다.

### TASK-003 방문 기록과 탭 명령 처리

- 9개 기본 동작과 무권한 확장 4개 동작(탭 복제·고정/해제·음소거/해제·캐시 무시 새로고침)이 시작 탭 기준으로 실행된다.
- 발신자 또는 명령이 부적합하거나 대상이 사라지면 다른 탭을 대상으로 실행하지 않는다.

### TASK-004 제스처 직접 등록과 사이트 예외 관리

- 한 동작에 여러 제스처를 추가·삭제(1:N)하며 유효성과 타 동작 중복 충돌을 표시하고 저장·취소·기본값 복원이 동작한다.
- 드래그 표시 ON/OFF, 사이트 예외, JSON 설정 내보내기/가져오기가 기존 문서에 즉시 반영되고 Chrome 재시작 뒤에도 유지된다.

### TASK-005 Windows Chrome 통합 검증과 개인용 설치 준비

- 필수 테스트별 실제 결과와 브라우저 버전을 기록한다.
- 로컬 설치와 문제 발생 시 비활성화·이전 폴더 복구 절차를 확인한다.

## 변경 파일

[ARCHITECTURE.md의 디렉터리 구조](ARCHITECTURE.md#디렉터리-구조)가 프로젝트 경로의 SSOT. 작업별 후보 범위는 다음과 같다.

- TASK-001 · `extension/manifest.json`, `extension/icons/`, `extension/shared/settings.js`, `extension/content.js`, `.gitignore`
- TASK-002 · `extension/shared/gesture.js`, `extension/content.js`, `tests/gesture.test.mjs`
- TASK-003 · `extension/service-worker.js`, `extension/content.js`
- TASK-004 · `extension/options/`, `extension/shared/settings.js`, `extension/shared/gesture.js`, `extension/content.js`
- TASK-005 · `docs/TEST_PLAN.md`, `docs/RELEASE_RUNBOOK.md`

## 검증 증거

- 2026-11-23 · `node --test tests/gesture.test.mjs` (Node.js v24.18.0) **18/18 PASS** (`TEST-001` 완료, 설정·IPv4/Punycode 호스트·컨트롤러·서비스 워커·옵션 순수 로직 단위 검증 포함).
- 2026-11-23 · 정적·교차 감사 통과 (`manifest.json` MV3·`storage` 단일 권한·`all_frames: false`·공식 PNG 아이콘 4종 해상도 검증, JS 5개 파일 `node --check` 정상, `AGENTS.md` audit `PASS (FAIL 0 · WARN 0)`, `.gitignore` `outputs/` 제외, 외부 통신 0건).
- 2026-12-15 · 간헐적 미인식 수정(직각 전환 보정, iframe 투명 막): `node --test tests/gesture.test.mjs` **23/23 PASS**, headless Chrome 159.0.8154.58 모의 마우스 입력으로 `TEST-017~018` PASS. 실제 마우스 검증은 미실행.
- Windows Chrome 실기기 수동 검증(`TEST-002~018`)은 미실행(`NOT RUN`). 실행 후 [TEST_PLAN](TEST_PLAN.md)에 결과와 Chrome 버전 기록.

## 차단 요소와 미해결 질문

브라우저 런타임 수동 검증(`TASK-005`) 진행 대기. 브라우저 최소 버전은 실제 검증 버전 확보 후 확정.

## 변경·영향 이력

- 2026-11-23 · 첫 작업 순서 및 추적 관계 등록.
- 2026-11-23 · v1.1 개정: TASK-002~004 범위에 1:N 복수 제스처, 드래그 표시 ON/OFF, 무권한 탭 액션 4종, JSON 백업/복원 반영.
- 2026-11-23 · v1.2 개정: 인식·표시 정밀 설정(`trailColor`, `trailWidth`, `thresholdPx`, `cancelTimeoutMs`) 및 실시간 미리보기 반영.
- 2026-11-23 · 릴리스 전 감사·안정화: 공식 아이콘(`extension/icons/`), `content.js` 취소·이탈 수명주기 보강, `settings.js` IPv4·Punycode 호스트 지원, `options.js` Undo·필터·포커스 수정 및 순수 로직 단위 테스트 확장(18/18 PASS), `.gitignore` 반영.

## 현재 상태

TASK-001~004 구현 및 자동 단위 검증(`TEST-001` PASS, Node.js v24.18.0) 완료. TASK-005(Windows Chrome 실기기 수동 검증 `TEST-002~018`)와 `REL-001`은 NOT RUN.

## 인수인계

TASK-001~004 구현 및 자동 단위 테스트 통과 완료. 다음 단계는 TASK-005(Windows Chrome 실기기 통합 검증 `TEST-002~018`) 수행 후 `TEST_PLAN.md`·`RELEASE_RUNBOOK.md`에 실제 Chrome 버전과 PASS 증거 기록.
