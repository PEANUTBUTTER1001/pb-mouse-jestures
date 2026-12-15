import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const gesture = require('../extension/shared/gesture.js');
const settings = require('../extension/shared/settings.js');
const content = require('../extension/content.js');
const sw = require('../extension/service-worker.js');
const optionsLogic = require('../extension/options/options.js');

/* ============================================================================
   [1] shared/gesture.js — TEST-001 방향 판정 및 경계값
   ============================================================================ */
test('기본 24 CSS px 경계: 23px 미충족, 24px 방향 채택', () => {
  const tracker = gesture.createGestureTracker(100, 100);
  gesture.feedGesturePoint(tracker, 123, 100);
  assert.equal(tracker.activated, false);
  assert.equal(gesture.getDirectionSequence(tracker), '');

  gesture.feedGesturePoint(tracker, 124, 100);
  assert.equal(tracker.activated, true);
  assert.equal(gesture.getDirectionSequence(tracker), 'R');
});

test('커스텀 임계값 경계(16px / 48px) 및 범위 밖 fallback(24px)', () => {
  const t16 = gesture.createGestureTracker(0, 0, { thresholdPx: 16 });
  gesture.feedGesturePoint(t16, 0, -15);
  assert.equal(t16.activated, false);
  gesture.feedGesturePoint(t16, 0, -16);
  assert.equal(gesture.getDirectionSequence(t16), 'U');

  const t48 = gesture.createGestureTracker(0, 0, { thresholdPx: 48 });
  gesture.feedGesturePoint(t48, 0, 47);
  assert.equal(t48.activated, false);
  gesture.feedGesturePoint(t48, 0, 48);
  assert.equal(gesture.getDirectionSequence(t48), 'D');

  // 범위 밖 값은 기본 24px로 안전 복구
  const tFallback = gesture.createGestureTracker(0, 0, { thresholdPx: 4 });
  gesture.feedGesturePoint(tFallback, -23, 0);
  assert.equal(tFallback.activated, false);
  gesture.feedGesturePoint(tFallback, -24, 0);
  assert.equal(gesture.getDirectionSequence(tFallback), 'L');
});

test('지배축 동률(|dx| === |dy|)은 대기 후 우세축 발생 시 채택', () => {
  const tracker = gesture.createGestureTracker(50, 50);
  gesture.feedGesturePoint(tracker, 80, 80); // dx=30, dy=30 동률
  assert.equal(tracker.activated, false);
  assert.equal(gesture.getDirectionSequence(tracker), '');

  gesture.feedGesturePoint(tracker, 81, 80); // dx=31 > dy=30 -> R
  assert.equal(tracker.activated, true);
  assert.equal(gesture.getDirectionSequence(tracker), 'R');
});

test('같은 방향 반복은 접고, 5번째 유효 방향 입력 시 취소', () => {
  const tracker = gesture.createGestureTracker(0, 0);
  gesture.feedGesturePoint(tracker, 40, 0);  // R
  gesture.feedGesturePoint(tracker, 80, 0);  // R folded
  gesture.feedGesturePoint(tracker, 80, 40); // D
  gesture.feedGesturePoint(tracker, 40, 40); // L
  gesture.feedGesturePoint(tracker, 40, 0);  // U (4번째)
  assert.equal(tracker.cancelled, false);
  assert.equal(gesture.getDirectionSequence(tracker), 'RDLU');
  assert.equal(gesture.formatArrows('RDLU'), '→↓←↑');

  gesture.feedGesturePoint(tracker, 80, 0);  // 5번째 -> 취소
  assert.equal(tracker.cancelled, true);
  assert.equal(tracker.cancelReason, 'max_directions_exceeded');
});

function recognize(points, options) {
  const tracker = gesture.createGestureTracker(points[0][0], points[0][1], options);
  for (const [x, y] of points.slice(1)) gesture.feedGesturePoint(tracker, x, y);
  return gesture.getDirectionSequence(tracker);
}

test('직각 전환은 임계값 1.5배(기본 36px)부터 채택하고 짧은 끝 꺾임은 무시', () => {
  assert.equal(recognize([[200, 100], [100, 100], [100, 135]]), 'L');
  assert.equal(recognize([[200, 100], [100, 100], [100, 136]]), 'LD');
  // 커스텀 임계값에도 같은 배율 적용(16px -> 24px)
  assert.equal(recognize([[200, 100], [100, 100], [100, 123]], { thresholdPx: 16 }), 'L');
  assert.equal(recognize([[200, 100], [100, 100], [100, 124]], { thresholdPx: 16 }), 'LD');
});

test('직각 전환은 지배축이 보조축의 1.3배 이상일 때만 채택', () => {
  assert.equal(recognize([[200, 100], [100, 100], [60, 151]]), 'L');  // 51 < 40 * 1.3
  assert.equal(recognize([[200, 100], [100, 100], [60, 152]]), 'LD'); // 52 = 40 * 1.3
});

test('시작 직후 짧은 흔들림은 실제 방향으로 교체하고 꺾임 노드도 함께 교체', () => {
  const tracker = gesture.createGestureTracker(200, 100);
  gesture.feedGesturePoint(tracker, 200, 128); // D 28px < 36px
  assert.equal(gesture.getDirectionSequence(tracker), 'D');
  gesture.feedGesturePoint(tracker, 160, 128); // L
  assert.equal(gesture.getDirectionSequence(tracker), 'L');
  assert.deepEqual(tracker.turnNodes, [{ x: 200, y: 100 }, { x: 160, y: 128, dir: 'L' }]);

  // 첫 변이 36px 이상이면 기준점 갱신 위치와 무관하게 2방향 유지
  assert.equal(recognize([[200, 100], [200, 125], [200, 136], [150, 136]]), 'DL');
});

test('반대 방향 전환(↓↑)은 기존 임계값 유지', () => {
  assert.equal(recognize([[100, 100], [100, 124], [100, 101]]), 'D');
  assert.equal(recognize([[100, 100], [100, 124], [100, 100]]), 'DU');
});

/* ============================================================================
   [2] shared/settings.js — 13개 동작, 1:N, 표시·인식 검증, 호스트, JSON 호환
   ============================================================================ */
test('기본 설정은 13개 동작(기본 9 + 확장 4 미지정), 기본 display/recognition, 빈 예외 목록', () => {
  const def = settings.createDefaultSettings();
  assert.equal(def.version, 1);
  assert.equal(settings.ACTION_DEFINITIONS.length, 13);
  assert.equal(settings.ALLOWED_TAB_ACTIONS.size, 11);
  assert.deepEqual(def.bindings.back, ['L']);
  assert.deepEqual(def.bindings.duplicateTab, []);
  assert.deepEqual(def.bindings.togglePinTab, []);
  assert.deepEqual(def.bindings.toggleMuteTab, []);
  assert.deepEqual(def.bindings.hardReload, []);
  assert.deepEqual(def.display, { showTrail: true, showHud: true, trailColor: '#1668dc', trailWidth: 3 });
  assert.deepEqual(def.recognition, { thresholdPx: 24, cancelTimeoutMs: 0 });
  assert.deepEqual(def.excludedHosts, []);
});

test('1:N 복수 제스처 허용 및 타 동작 간 중복 충돌 거부', () => {
  const s = settings.createDefaultSettings();
  s.bindings.back.push('LDL');
  s.bindings.duplicateTab.push('RDL', 'URL');
  const res = settings.validateSettings(s);
  assert.equal(res.ok, true);
  assert.equal(settings.findActionBySequence(res.settings.bindings, 'L')?.id, 'back');
  assert.equal(settings.findActionBySequence(res.settings.bindings, 'LDL')?.id, 'back');
  assert.equal(settings.findActionBySequence(res.settings.bindings, 'RDL')?.id, 'duplicateTab');
  assert.equal(settings.findConflictAction(res.settings.bindings, 'forward', 'LDL')?.id, 'back');

  // 타 동작 중복 시 거부
  const bad = settings.createDefaultSettings();
  bad.bindings.toggleMuteTab.push('L');
  assert.equal(settings.validateSettings(bad).ok, false);
});

test('구 단일 문자열 bindings 및 누락된 display/recognition 자동 정규화', () => {
  const legacy = {
    version: 1,
    bindings: {
      back: 'L',
      forward: 'R',
      scrollTop: 'U',
      scrollBottom: 'D',
      previousTab: 'UL',
      nextTab: 'UR',
      newTab: 'DL',
      closeTab: 'DR',
      reload: 'DU'
    },
    excludedHosts: ['News.Example.Com']
  };
  const res = settings.validateSettings(legacy);
  assert.equal(res.ok, true);
  assert.deepEqual(res.settings.bindings.back, ['L']);
  assert.deepEqual(res.settings.bindings.hardReload, []);
  assert.deepEqual(res.settings.display, settings.createDefaultDisplay());
  assert.deepEqual(res.settings.recognition, settings.createDefaultRecognition());
  assert.deepEqual(res.settings.excludedHosts, ['news.example.com']);
});

test('인식·화면 표시 설정(HEX 색상, 두께 2~8, 임계값 16~48 짝수, 타임아웃) 경계 검증', () => {
  const valid = settings.createDefaultSettings();
  valid.display = { showTrail: false, showHud: true, trailColor: '#0D9488', trailWidth: 8 };
  valid.recognition = { thresholdPx: 48, cancelTimeoutMs: 1500 };
  const ok = settings.validateSettings(valid);
  assert.equal(ok.ok, true);
  assert.equal(ok.settings.display.trailColor, '#0d9488');

  const badHex = settings.createDefaultSettings();
  badHex.display.trailColor = 'blue';
  assert.equal(settings.validateSettings(badHex).ok, false);

  const badWidthLow = settings.createDefaultSettings();
  badWidthLow.display.trailWidth = 1;
  assert.equal(settings.validateSettings(badWidthLow).ok, false);

  const badWidthHigh = settings.createDefaultSettings();
  badWidthHigh.display.trailWidth = 9;
  assert.equal(settings.validateSettings(badWidthHigh).ok, false);

  const badThresholdOdd = settings.createDefaultSettings();
  badThresholdOdd.recognition.thresholdPx = 25;
  assert.equal(settings.validateSettings(badThresholdOdd).ok, false);

  const badThresholdLow = settings.createDefaultSettings();
  badThresholdLow.recognition.thresholdPx = 14;
  assert.equal(settings.validateSettings(badThresholdLow).ok, false);

  const badTimeout = settings.createDefaultSettings();
  badTimeout.recognition.cancelTimeoutMs = 500;
  assert.equal(settings.validateSettings(badTimeout).ok, false);
});

test('정확한 호스트명 검증(IPv4·Punycode 포함) 및 하위 도메인 별도 판별', () => {
  assert.deepEqual(settings.parseExactHost('  News.Example.Com '), { ok: true, host: 'news.example.com' });
  assert.deepEqual(settings.parseExactHost('localhost'), { ok: true, host: 'localhost' });
  assert.deepEqual(settings.parseExactHost('127.0.0.1'), { ok: true, host: '127.0.0.1' });
  assert.deepEqual(settings.parseExactHost('192.168.0.1'), { ok: true, host: '192.168.0.1' });
  assert.deepEqual(settings.parseExactHost('0.0.0.0'), { ok: true, host: '0.0.0.0' });
  assert.deepEqual(settings.parseExactHost('255.255.255.255'), { ok: true, host: '255.255.255.255' });
  assert.deepEqual(settings.parseExactHost('XN--3E0B707E.XN--3E0B707E'), { ok: true, host: 'xn--3e0b707e.xn--3e0b707e' });

  assert.equal(settings.parseExactHost('').ok, false);
  assert.equal(settings.parseExactHost('https://news.example.com').ok, false);
  assert.equal(settings.parseExactHost('news.example.com/today').ok, false);
  assert.equal(settings.parseExactHost('news.example.com:8080').ok, false);
  assert.equal(settings.parseExactHost('*.example.com').ok, false);
  assert.equal(settings.parseExactHost('256.0.0.1').ok, false);
  assert.equal(settings.parseExactHost('01.2.3.4').ok, false);
  assert.equal(settings.parseExactHost('127.0.1').ok, false);
  assert.equal(settings.parseExactHost('127.0.0.1:3000').ok, false);
  assert.equal(settings.parseExactHost('example.xn--a-').ok, false);

  assert.equal(settings.isHostExcluded(['news.example.com'], 'news.example.com'), true);
  assert.equal(settings.isHostExcluded(['news.example.com'], 'sports.news.example.com'), false);
});

/* ============================================================================
   [3] content.js — 상태 수명주기, 표시 OFF, 정지 타임아웃, 컨텍스트 억제 TTL
   ============================================================================ */
function createFakeTimers() {
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimer(fn, ms) {
      const id = nextId++;
      tasks.set(id, { fn, ms });
      return id;
    },
    clearTimer(id) {
      tasks.delete(id);
    },
    flushAll() {
      const list = Array.from(tasks.entries());
      tasks.clear();
      for (const [, task] of list) task.fn();
    },
    pendingCount() {
      return tasks.size;
    }
  };
}

test('콘텐츠 컨트롤러: 로드 전 무시, 24px 미만 일반 우클릭 보존, 유효 드래그 1회 실행 및 억제 400ms 만료', () => {
  const timers = createFakeTimers();
  const sentActions = [];
  const scrolledActions = [];
  let renderCount = 0;

  const ctrl = content.createGestureController({
    host: 'example.com',
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onRender: () => { renderCount += 1; },
    onScrollDocument: (a) => scrolledActions.push(a),
    onSendTabAction: (a) => sentActions.push(a)
  });

  // 초기 설정 로드 전 입력 비활성
  assert.equal(ctrl.handleMouseDown(2, 10, 10), false);

  ctrl.applySettings(settings.createDefaultSettings());

  // 23px 이동 -> 일반 우클릭 메뉴 유지, 억제 안 함
  assert.equal(ctrl.handleMouseDown(2, 100, 100), true);
  ctrl.handleMouseMove(123, 100);
  const shortRes = ctrl.handleMouseUp(2);
  assert.equal(shortRes.outcome, 'native_context_menu');
  assert.equal(ctrl.consumeContextMenuSuppression(), false);
  assert.equal(sentActions.length, 0);

  // 유효 드래그 ← -> back 1회 실행 + contextmenu 1회 억제 후 해제
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(70, 100);
  const backRes = ctrl.handleMouseUp(2);
  assert.equal(backRes.outcome, 'executed');
  assert.equal(backRes.action, 'back');
  assert.deepEqual(sentActions, ['back']);
  assert.ok(renderCount > 0);
  assert.equal(ctrl.consumeContextMenuSuppression(), true);
  assert.equal(ctrl.consumeContextMenuSuppression(), false);

  // 스크롤 ↑ 실행 후 contextmenu가 발생하지 않아도 400ms 타이머 만료로 억제 플래그 안전 해제
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(100, 60);
  const scrollRes = ctrl.handleMouseUp(2);
  assert.equal(scrollRes.outcome, 'executed');
  assert.deepEqual(scrolledActions, ['scrollTop']);
  timers.flushAll();
  assert.equal(ctrl.consumeContextMenuSuppression(), false);
});

test('콘텐츠 컨트롤러: 표시 모두 숨김(showTrail=false, showHud=false) 시 렌더 0회·명령 정상 실행', () => {
  const timers = createFakeTimers();
  const sent = [];
  let renderCount = 0;

  const ctrl = content.createGestureController({
    host: 'example.com',
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onRender: () => { renderCount += 1; },
    onSendTabAction: (a) => sent.push(a)
  });

  const cfg = settings.createDefaultSettings();
  cfg.display.showTrail = false;
  cfg.display.showHud = false;
  ctrl.applySettings(cfg);

  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(140, 100); // R -> forward
  const res = ctrl.handleMouseUp(2);
  assert.equal(res.outcome, 'executed');
  assert.deepEqual(sent, ['forward']);
  assert.equal(renderCount, 0);
});

test('콘텐츠 컨트롤러: 정지 타임아웃 만료 시 자동 취소(명령 0회) 및 제외 호스트 실시간 중단', () => {
  const timers = createFakeTimers();
  const sent = [];
  let clearCount = 0;

  const ctrl = content.createGestureController({
    host: 'news.example.com',
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onClearOverlay: () => { clearCount += 1; },
    onSendTabAction: (a) => sent.push(a)
  });

  const cfg = settings.createDefaultSettings();
  cfg.recognition.cancelTimeoutMs = 1000;
  ctrl.applySettings(cfg);

  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100); // L 활성 + 타이머 가동
  assert.equal(timers.pendingCount(), 1);

  // 정지 타임아웃 만료 유도 후 추가 mousemove 시 재렌더 0회
  timers.flushAll();
  const rendersAfterTimeout = [];
  const ctrlTimeoutMove = content.createGestureController({
    host: 'news.example.com',
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onRender: (t) => rendersAfterTimeout.push(t.cancelReason),
    onClearOverlay: () => { clearCount += 1; },
    onSendTabAction: (a) => sent.push(a)
  });
  ctrlTimeoutMove.applySettings(cfg);
  ctrlTimeoutMove.handleMouseDown(2, 100, 100);
  ctrlTimeoutMove.handleMouseMove(60, 100, 2); // L 활성 + 렌더 1회
  const beforeTimeoutRenders = rendersAfterTimeout.length;
  timers.flushAll(); // idle_timeout 만료 + 오버레이 제거
  ctrlTimeoutMove.handleMouseMove(55, 100, 2); // 만료 후 미세 이동 -> 재렌더 금지
  assert.equal(rendersAfterTimeout.length, beforeTimeoutRenders);
  const timeoutMoveRes = ctrlTimeoutMove.handleMouseUp(2);
  assert.equal(timeoutMoveRes.outcome, 'cancelled');
  assert.equal(timeoutMoveRes.reason, 'idle_timeout');
  assert.equal(ctrlTimeoutMove.consumeContextMenuSuppression(), true);

  const res = ctrl.handleMouseUp(2);
  assert.equal(res.outcome, 'cancelled');
  assert.equal(res.reason, 'idle_timeout');
  assert.equal(sent.length, 0);
  assert.ok(clearCount >= 1);

  // 진행 중 호스트 예외 추가 시 즉시 취소 및 이후 입력 차단
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100);
  cfg.excludedHosts = ['news.example.com'];
  ctrl.applySettings(cfg);
  assert.equal(ctrl.handleMouseUp(2).outcome, 'ignored');
  assert.equal(ctrl.handleMouseDown(2, 100, 100), false);
});

test('콘텐츠 컨트롤러: Esc 400ms 초과 해제 억제, buttons=0 고착 해제, 5방향 초과 1회 렌더', () => {
  const timers = createFakeTimers();
  const sent = [];
  let renderCount = 0;
  let clearCount = 0;

  const ctrl = content.createGestureController({
    host: 'example.com',
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onRender: () => { renderCount += 1; },
    onClearOverlay: () => { clearCount += 1; },
    onSendTabAction: (a) => sent.push(a)
  });
  ctrl.applySettings(settings.createDefaultSettings());

  // 1) 임계값 미만에서 Esc -> 일반 우클릭 메뉴 보존(억제 없음)
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(110, 100, 2);
  assert.equal(ctrl.cancelByEscape(), false);
  assert.equal(ctrl.handleMouseUp(2).outcome, 'ignored');
  assert.equal(ctrl.consumeContextMenuSuppression(), false);

  // 2) 활성 드래그 중 Esc -> 오버레이 즉시 제거, 이후 이동 렌더 0회, 400ms 초과 해제 시에도 1회 억제
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100, 2); // L 활성
  const rendersBeforeEsc = renderCount;
  assert.equal(ctrl.cancelByEscape(), true);
  assert.ok(clearCount >= 1);
  ctrl.handleMouseMove(50, 100, 2); // 취소 후 이동 -> 재렌더 금지
  assert.equal(renderCount, rendersBeforeEsc);
  timers.flushAll(); // 400ms 이상 대기 시뮬레이션
  const escUp = ctrl.handleMouseUp(2);
  assert.equal(escUp.outcome, 'cancelled');
  assert.equal(escUp.reason, 'escape');
  assert.equal(sent.length, 0);
  assert.equal(ctrl.consumeContextMenuSuppression(), true);

  // 3) 뷰포트 외부 mouseup 누락(buttons=0) 감지 시 고착 세션 즉시 해제(억제 미발동)
  const clearsBeforeLost = clearCount;
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100, 2);
  assert.equal(ctrl.handleMouseMove(65, 100, 0), null);
  assert.equal(clearCount, clearsBeforeLost + 1);
  assert.equal(ctrl.consumeContextMenuSuppression(), false);
  assert.equal(ctrl.handleMouseUp(2).outcome, 'ignored');

  // 4) 5번째 방향 초과 시 취소 렌더 1회만 호출 후 추가 이동은 중복 렌더 금지
  ctrl.handleMouseDown(2, 0, 0);
  ctrl.handleMouseMove(40, 0, 2);  // R
  ctrl.handleMouseMove(40, 40, 2); // D
  ctrl.handleMouseMove(0, 40, 2);  // L
  ctrl.handleMouseMove(0, 0, 2);   // U
  const rendersBefore5th = renderCount;
  ctrl.handleMouseMove(40, 0, 2);  // 5번째 -> 취소 HUD 1회 렌더
  assert.equal(renderCount, rendersBefore5th + 1);
  ctrl.handleMouseMove(55, 0, 2);  // 이미 취소됨 -> 추가 렌더 0회
  assert.equal(renderCount, rendersBefore5th + 1);
  const fifthUp = ctrl.handleMouseUp(2);
  assert.equal(fifthUp.outcome, 'cancelled');
  assert.equal(fifthUp.reason, 'max_directions_exceeded');
});

test('콘텐츠 컨트롤러: 투명 막은 유효 드래그에서만 켜고 메뉴 억제 종료·고착 해제 시 제거', () => {
  const timers = createFakeTimers();
  const shield = [];
  const ctrl = content.createGestureController({
    host: 'example.com',
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onPointerShield: (active) => shield.push(active)
  });
  const cfg = settings.createDefaultSettings();
  cfg.display.showTrail = false;
  cfg.display.showHud = false;
  ctrl.applySettings(cfg);

  // 임계값 미만: 막 없음
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(110, 100, 2);
  ctrl.handleMouseUp(2);
  assert.deepEqual(shield, []);

  // 표시가 꺼져도 유효 드래그면 1회 켜고, mouseup이 아닌 contextmenu 억제 뒤 제거
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100, 2);
  ctrl.handleMouseMove(30, 100, 2);
  ctrl.handleMouseUp(2);
  assert.deepEqual(shield, [true]);
  assert.equal(ctrl.consumeContextMenuSuppression(), true);
  assert.deepEqual(shield, [true, false]);

  // Esc 취소 뒤에도 버튼 해제까지 유지, contextmenu가 없으면 타이머로 제거
  shield.length = 0;
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100, 2);
  ctrl.cancelByEscape();
  assert.deepEqual(shield, [true]);
  ctrl.handleMouseUp(2);
  timers.flushAll();
  assert.deepEqual(shield, [true, false]);

  // 이전 억제 타이머가 새 유효 드래그의 막을 걷지 않음
  shield.length = 0;
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100, 2);
  ctrl.handleMouseUp(2);
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100, 2);
  timers.flushAll();
  assert.deepEqual(shield, [true]);

  // 뷰포트 밖 해제(buttons=0) 감지 시 즉시 제거
  ctrl.handleMouseMove(65, 100, 0);
  assert.deepEqual(shield, [true, false]);

  // 포커스 상실 취소는 억제 종료와 함께 제거
  shield.length = 0;
  ctrl.handleMouseDown(2, 100, 100);
  ctrl.handleMouseMove(60, 100, 2);
  ctrl.cancelSession();
  timers.flushAll();
  assert.deepEqual(shield, [true, false]);
});

/* ============================================================================
   [4] service-worker.js — 발신자 검증, 허용 11개 명령, 경계 no-op, 탭 소멸 격리
   ============================================================================ */
function createMockTabsApi(initialTabs) {
  const tabs = initialTabs.map((t) => ({ ...t }));
  const calls = [];
  let nextTabId = 100;

  return {
    calls,
    tabs,
    api: {
      async goBack(tabId) {
        calls.push(['goBack', tabId]);
        const tab = tabs.find((t) => t.id === tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}`);
        if (!tab.canGoBack) throw new Error('Cannot find a previous page in history');
      },
      async goForward(tabId) {
        calls.push(['goForward', tabId]);
        const tab = tabs.find((t) => t.id === tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}`);
        if (!tab.canGoForward) throw new Error('Cannot find a next page in history');
      },
      async create(props) {
        calls.push(['create', props]);
        const created = { id: nextTabId++, windowId: props.windowId, index: tabs.length, active: true };
        tabs.push(created);
        return created;
      },
      async remove(tabId) {
        calls.push(['remove', tabId]);
        const idx = tabs.findIndex((t) => t.id === tabId);
        if (idx === -1) throw new Error(`No tab with id: ${tabId}`);
        tabs.splice(idx, 1);
      },
      async query({ windowId }) {
        return tabs.filter((t) => t.windowId === windowId);
      },
      async update(tabId, props) {
        calls.push(['update', tabId, props]);
        const tab = tabs.find((t) => t.id === tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}`);
        if (typeof props.pinned === 'boolean') tab.pinned = props.pinned;
        if (typeof props.muted === 'boolean') tab.mutedInfo = { muted: props.muted };
        if (typeof props.active === 'boolean') tab.active = props.active;
        return tab;
      },
      async reload(tabId, props) {
        calls.push(['reload', tabId, props]);
        if (!tabs.some((t) => t.id === tabId)) throw new Error(`No tab with id: ${tabId}`);
      },
      async duplicate(tabId) {
        calls.push(['duplicate', tabId]);
        const tab = tabs.find((t) => t.id === tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}`);
        return { ...tab, id: nextTabId++ };
      },
      async get(tabId) {
        const tab = tabs.find((t) => t.id === tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}`);
        return tab;
      }
    }
  };
}

test('서비스 워커: 비최상위 프레임·타 확장·보호 URL·미허용 명령 거부 및 임의 tabId 무시', async () => {
  const mock = createMockTabsApi([
    { id: 10, windowId: 1, index: 0, pinned: false, mutedInfo: { muted: false }, canGoBack: true, canGoForward: false }
  ]);
  const handler = sw.createTabActionHandler({ tabsApi: mock.api, extensionId: 'ext-self' });
  const validSender = { id: 'ext-self', frameId: 0, url: 'https://example.com/', tab: { id: 10, windowId: 1, url: 'https://example.com/' } };

  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'unknown' }, validSender), { status: 'rejected' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'reload' }, { ...validSender, id: 'ext-other' }), { status: 'rejected' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'reload' }, { ...validSender, frameId: 2 }), { status: 'rejected' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'reload' }, { ...validSender, url: 'chrome://extensions' }), { status: 'rejected' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'reload' }, { ...validSender, url: 'https://chromewebstore.google.com/detail/x' }), { status: 'rejected' });

  // 메시지에 임의 tabId: 999가 들어와도 sender.tab.id(10)만 사용
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'reload', tabId: 999 }, validSender), { status: 'ok' });
  assert.deepEqual(mock.calls.at(-1), ['reload', 10, { bypassCache: false }]);
  assert.equal('RESTRICTED_HOSTS' in sw, false);
});

test('서비스 워커: 11개 허용 명령, 경계 no-op(방문 기록/탭 양끝), 대상 탭 소멸 격리', async () => {
  const mock = createMockTabsApi([
    { id: 10, windowId: 1, index: 0, pinned: false, mutedInfo: { muted: false }, canGoBack: false, canGoForward: true },
    { id: 20, windowId: 1, index: 1, pinned: false, mutedInfo: { muted: false }, canGoBack: true, canGoForward: false }
  ]);
  const handler = sw.createTabActionHandler({ tabsApi: mock.api, extensionId: 'ext-self' });
  const sender10 = { id: 'ext-self', frameId: 0, url: 'https://example.com/', tab: { id: 10, windowId: 1 } };
  const sender20 = { id: 'ext-self', frameId: 0, url: 'https://example.com/', tab: { id: 20, windowId: 1 } };

  // 방문 기록 끝 no-op / 정상 forward
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'back' }, sender10), { status: 'noop' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'forward' }, sender10), { status: 'ok' });

  // 탭 양끝 no-op / 정상 전환
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'previousTab' }, sender10), { status: 'noop' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'nextTab' }, sender10), { status: 'ok' });
  assert.deepEqual(mock.calls.at(-1), ['update', 20, { active: true }]);
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'nextTab' }, sender20), { status: 'noop' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'previousTab' }, sender20), { status: 'ok' });

  // 무권한 확장 4종 (duplicateTab, togglePinTab, toggleMuteTab, hardReload)
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'duplicateTab' }, sender10), { status: 'ok' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'togglePinTab' }, sender10), { status: 'ok' });
  assert.equal(mock.tabs[0].pinned, true);
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'toggleMuteTab' }, sender10), { status: 'ok' });
  assert.equal(mock.tabs[0].mutedInfo.muted, true);
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'hardReload' }, sender10), { status: 'ok' });
  assert.deepEqual(mock.calls.at(-1), ['reload', 10, { bypassCache: true }]);

  // 새 탭 및 닫기
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'newTab' }, sender10), { status: 'ok' });
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'closeTab' }, sender20), { status: 'ok' });

  // 이미 닫힌 탭(20)에 재실행 시 다른 탭에 실행하지 않고 failed 격리
  const callsBefore = mock.calls.length;
  assert.deepEqual(await handler({ type: 'execute_tab_action', action: 'reload' }, sender20), { status: 'failed' });
  assert.equal(mock.calls.length, callsBefore + 1);
});

/* ============================================================================
   [5] options/options.js — 초안 검증, Undo 충돌 판정, JSON 가져오기 파싱·검증
   ============================================================================ */
test('옵션 순수 로직: 초안 평가(정상·취소·짧은 입력·동일 동작 중복·타 동작 충돌)', () => {
  const bindings = settings.createDefaultBindings();

  const ok = optionsLogic.evaluateDraftForBindings(bindings, 'back', 'LDL', false);
  assert.equal(ok.valid, true);
  assert.equal(ok.kind, 'info');

  const cancelled = optionsLogic.evaluateDraftForBindings(bindings, 'back', 'RDLU', true);
  assert.equal(cancelled.valid, false);
  assert.equal(cancelled.kind, 'error');

  const tooShort = optionsLogic.evaluateDraftForBindings(bindings, 'back', '', false);
  assert.equal(tooShort.valid, false);
  assert.equal(tooShort.kind, 'error');

  const sameDup = optionsLogic.evaluateDraftForBindings(bindings, 'back', 'L', false);
  assert.equal(sameDup.valid, false);
  assert.equal(sameDup.kind, 'info');

  const crossConflict = optionsLogic.evaluateDraftForBindings(bindings, 'back', 'R', false);
  assert.equal(crossConflict.valid, false);
  assert.equal(crossConflict.kind, 'error');
  assert.match(crossConflict.text, /방문 기록 앞으로/);
});

test('옵션 순수 로직: 제스처 삭제 실행 취소(Undo) 복원·중복·충돌·무효 시퀀스 판정', () => {
  const bindings = settings.createDefaultBindings();
  bindings.back = [];

  const restored = optionsLogic.evaluateUndoRestore(bindings, 'back', 'L');
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.nextActionList, ['L']);

  // 삭제 후 같은 동작에 이미 복원된 상태
  bindings.back = ['L'];
  const alreadyPresent = optionsLogic.evaluateUndoRestore(bindings, 'back', 'L');
  assert.equal(alreadyPresent.ok, false);
  assert.equal(alreadyPresent.kind, 'info');

  // 삭제 후 다른 동작에 해당 제스처가 재할당된 상태
  bindings.back = [];
  bindings.duplicateTab = ['L'];
  const conflicted = optionsLogic.evaluateUndoRestore(bindings, 'back', 'L');
  assert.equal(conflicted.ok, false);
  assert.equal(conflicted.kind, 'error');
  assert.match(conflicted.text, /현재 탭 복제/);

  // 유효하지 않은 시퀀스 차단
  const invalidSeq = optionsLogic.evaluateUndoRestore(bindings, 'back', 'LL');
  assert.equal(invalidSeq.ok, false);
  assert.equal(invalidSeq.kind, 'error');
});

test('옵션 순수 로직: JSON 가져오기 텍스트 파싱(정상·구문 오류·스키마/충돌 오류)', () => {
  const validPayload = settings.createDefaultSettings();
  validPayload.bindings.duplicateTab = ['RDL'];
  validPayload.excludedHosts = ['127.0.0.1'];

  const ok = optionsLogic.parseImportedSettingsText(JSON.stringify(validPayload));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.settings.bindings.duplicateTab, ['RDL']);
  assert.deepEqual(ok.settings.excludedHosts, ['127.0.0.1']);

  const badSyntax = optionsLogic.parseImportedSettingsText('{invalid json');
  assert.equal(badSyntax.ok, false);
  assert.match(badSyntax.text, /유효한 JSON/);

  const badSchema = settings.createDefaultSettings();
  badSchema.bindings.toggleMuteTab = ['L']; // back과 충돌
  const rejected = optionsLogic.parseImportedSettingsText(JSON.stringify(badSchema));
  assert.equal(rejected.ok, false);
  assert.match(rejected.text, /중복된 제스처/);
});
