## 변경 의도 (Why)

- 요약: <사용자·동작 관점의 변경 이유 1~2줄>
- 완결성 판단: <하나의 단위로 묶은 이유 및 독립 검증·롤백 가능 여부>
- 의존 관계: <선행 PR·기준 브랜치·권장 병합 순서 (없으면 없음)>

---

## AI 개입 및 예외·실패 경로 검증

- AI 개입 수준: `None` | `Assisted` | `Agent-authored`
- 예외·실패 경로 검증: <취소·이탈·경계값·미지원 페이지 등 확인 내용>

---

## 고위험 구역

- [ ] 우클릭 입력·기본 메뉴 억제 (`extension/content.js`)
- [ ] 방향 판정 (`extension/shared/gesture.js`)
- [ ] `Settings` 스키마·기존 설정 호환 (`extension/shared/settings.js`)
- [ ] 발신자 검증·탭 명령 계약 (`extension/service-worker.js`)
- [ ] 권한·주입 범위 (`extension/manifest.json`)
- [ ] 해당 없음
- 롤백·유의 사항: <Squash 1커밋 `git revert` 가능 여부 또는 주의점>

---

## 검증 증적

실제 실행한 결과만 기재: 통과 / 실패 / 실행하지 않음 / 환경 차단

- `node --test tests/gesture.test.mjs` - <결과>
- `node --check` (확장 JS 5개 파일) - <결과>
- Windows Chrome 실제 마우스 확인 (`docs/TEST_PLAN.md` TEST ID) - <결과>

---

## 문서 동기화

- [ ] `docs/REQUIREMENTS.md`·`docs/ARCHITECTURE.md`·`docs/TEST_PLAN.md` 반영 또는 해당 없음

---

## 관련 이슈

<이슈 번호 또는 없음>
