(function (root) {
  'use strict';

  const gestureMod =
    (typeof module !== 'undefined' && module.exports && typeof require === 'function'
      ? require('./gesture.js')
      : root.PBMouseGesturesShared && root.PBMouseGesturesShared.gesture);

  const SETTINGS_VERSION = 1;
  const STORAGE_KEY = 'settings';

  const MIN_TRAIL_WIDTH = 2;
  const MAX_TRAIL_WIDTH = 8;
  const DEFAULT_TRAIL_WIDTH = 3;
  const DEFAULT_TRAIL_COLOR = '#1668dc';
  const TRAIL_COLOR_PRESETS = Object.freeze([
    { name: '코발트 블루', hex: '#1668dc' },
    { name: '에메랄드', hex: '#0d9488' },
    { name: '바이올렛', hex: '#7c3aed' },
    { name: '앰버', hex: '#d97706' },
    { name: '로즈', hex: '#e11d48' },
    { name: '슬레이트', hex: '#334155' }
  ]);

  const ALLOWED_TIMEOUT_MS = Object.freeze([0, 1000, 1500, 2000, 3000]);
  const DEFAULT_CANCEL_TIMEOUT_MS = 0;

  const ACTION_DEFINITIONS = Object.freeze([
    { id: 'back', label: '방문 기록 뒤로', desc: '현재 탭의 이전 페이지로 이동', category: '페이지 탐색', defaultGestures: ['L'], scope: 'tab' },
    { id: 'forward', label: '방문 기록 앞으로', desc: '현재 탭의 다음 페이지로 이동', category: '페이지 탐색', defaultGestures: ['R'], scope: 'tab' },
    { id: 'scrollTop', label: '문서 맨 위로', desc: '최상위 웹 문서 맨 위로 스크롤', category: '문서 스크롤', defaultGestures: ['U'], scope: 'content' },
    { id: 'scrollBottom', label: '문서 맨 아래로', desc: '최상위 웹 문서 맨 아래로 스크롤', category: '문서 스크롤', defaultGestures: ['D'], scope: 'content' },
    { id: 'previousTab', label: '이전 탭으로 전환', desc: '같은 창의 왼쪽 탭 활성화', category: '탭 관리', defaultGestures: ['UL'], scope: 'tab' },
    { id: 'nextTab', label: '다음 탭으로 전환', desc: '같은 창의 오른쪽 탭 활성화', category: '탭 관리', defaultGestures: ['UR'], scope: 'tab' },
    { id: 'newTab', label: '새 탭 열기', desc: '같은 창에 새 탭 추가', category: '탭 관리', defaultGestures: ['DL'], scope: 'tab' },
    { id: 'closeTab', label: '현재 탭 닫기', desc: '제스처를 시작한 탭만 닫기', category: '탭 관리', defaultGestures: ['DR'], scope: 'tab' },
    { id: 'reload', label: '현재 탭 새로고침', desc: '시작 탭을 일반 새로고침', category: '탭 관리', defaultGestures: ['DU'], scope: 'tab' },
    { id: 'duplicateTab', label: '현재 탭 복제', desc: '현재 탭을 같은 창 바로 옆에 복제', category: '확장 제어', defaultGestures: [], scope: 'tab' },
    { id: 'togglePinTab', label: '현재 탭 고정/해제', desc: '탭 스트립 왼쪽에 고정하거나 해제', category: '확장 제어', defaultGestures: [], scope: 'tab' },
    { id: 'toggleMuteTab', label: '현재 탭 음소거/해제', desc: '현재 탭 소리 음소거 전환', category: '확장 제어', defaultGestures: [], scope: 'tab' },
    { id: 'hardReload', label: '캐시 무시 새로고침', desc: '캐시를 건너뛰고 현재 탭 다시 불러오기', category: '확장 제어', defaultGestures: [], scope: 'tab' }
  ]);

  const ACTION_BY_ID = Object.freeze(
    Object.fromEntries(ACTION_DEFINITIONS.map((def) => [def.id, def]))
  );

  const ALLOWED_TAB_ACTIONS = new Set(
    ACTION_DEFINITIONS.filter((def) => def.scope === 'tab').map((def) => def.id)
  );

  function createDefaultBindings() {
    const bindings = {};
    for (const def of ACTION_DEFINITIONS) {
      bindings[def.id] = [...def.defaultGestures];
    }
    return bindings;
  }

  function createDefaultDisplay() {
    return {
      showTrail: true,
      showHud: true,
      trailColor: DEFAULT_TRAIL_COLOR,
      trailWidth: DEFAULT_TRAIL_WIDTH
    };
  }

  function createDefaultRecognition() {
    return {
      thresholdPx: gestureMod.DEFAULT_THRESHOLD_PX,
      cancelTimeoutMs: DEFAULT_CANCEL_TIMEOUT_MS
    };
  }

  function createDefaultSettings() {
    return {
      version: SETTINGS_VERSION,
      bindings: createDefaultBindings(),
      display: createDefaultDisplay(),
      recognition: createDefaultRecognition(),
      excludedHosts: []
    };
  }

  function isValidGestureSequence(seq) {
    if (typeof seq !== 'string') return false;
    if (seq.length < 1 || seq.length > gestureMod.MAX_DIRECTIONS) return false;
    if (!/^[UDLR]+$/.test(seq)) return false;
    for (let i = 1; i < seq.length; i += 1) {
      if (seq[i] === seq[i - 1]) return false;
    }
    return true;
  }

  function isValidHexColor(color) {
    return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
  }

  function isValidIpv4(host) {
    const parts = host.split('.');
    if (parts.length !== 4) return false;
    return parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
  }

  function parseExactHost(raw) {
    if (typeof raw !== 'string') {
      return { ok: false, error: '호스트명을 입력하세요.' };
    }
    const normalized = raw.trim().toLowerCase();
    if (!normalized) {
      return { ok: false, error: '호스트명을 입력하세요.' };
    }
    if (/[\/:?#@*\s]/.test(normalized)) {
      return { ok: false, error: '프로토콜·경로·포트·와일드카드 없이 호스트명만 입력하세요. (예: news.example.com)' };
    }
    const hostRegex = /^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?))$/;
    if (!isValidIpv4(normalized) && !hostRegex.test(normalized)) {
      return { ok: false, error: '올바른 호스트명 형식이 아닙니다. (예: news.example.com)' };
    }
    return { ok: true, host: normalized };
  }

  function normalizeActionSequences(rawValue, fallbackList) {
    if (rawValue === undefined) return [...fallbackList];
    if (typeof rawValue === 'string') return [rawValue];
    if (Array.isArray(rawValue)) return rawValue;
    return null;
  }

  function validateDisplay(rawDisplay) {
    const defaults = createDefaultDisplay();
    if (rawDisplay === undefined) {
      return { ok: true, display: defaults };
    }
    if (!rawDisplay || typeof rawDisplay !== 'object' || Array.isArray(rawDisplay)) {
      return { ok: false, error: '화면 표시 설정 형식이 올바르지 않습니다.' };
    }

    const showTrail = rawDisplay.showTrail === undefined ? defaults.showTrail : rawDisplay.showTrail;
    const showHud = rawDisplay.showHud === undefined ? defaults.showHud : rawDisplay.showHud;
    const trailColor = rawDisplay.trailColor === undefined ? defaults.trailColor : rawDisplay.trailColor;
    const trailWidth = rawDisplay.trailWidth === undefined ? defaults.trailWidth : rawDisplay.trailWidth;

    if (typeof showTrail !== 'boolean' || typeof showHud !== 'boolean') {
      return { ok: false, error: '화면 표시 켜기/끄기 값이 올바르지 않습니다.' };
    }
    if (!isValidHexColor(trailColor)) {
      return { ok: false, error: '궤적 색상은 #RRGGBB 형식이어야 합니다.' };
    }
    if (!Number.isInteger(trailWidth) || trailWidth < MIN_TRAIL_WIDTH || trailWidth > MAX_TRAIL_WIDTH) {
      return { ok: false, error: `궤적 두께는 ${MIN_TRAIL_WIDTH}~${MAX_TRAIL_WIDTH}px 정수여야 합니다.` };
    }

    return {
      ok: true,
      display: {
        showTrail,
        showHud,
        trailColor: trailColor.toLowerCase(),
        trailWidth
      }
    };
  }

  function validateRecognition(rawRecognition) {
    const defaults = createDefaultRecognition();
    if (rawRecognition === undefined) {
      return { ok: true, recognition: defaults };
    }
    if (!rawRecognition || typeof rawRecognition !== 'object' || Array.isArray(rawRecognition)) {
      return { ok: false, error: '인식 설정 형식이 올바르지 않습니다.' };
    }

    const thresholdPx = rawRecognition.thresholdPx === undefined ? defaults.thresholdPx : rawRecognition.thresholdPx;
    const cancelTimeoutMs = rawRecognition.cancelTimeoutMs === undefined ? defaults.cancelTimeoutMs : rawRecognition.cancelTimeoutMs;

    if (
      !Number.isInteger(thresholdPx) ||
      thresholdPx < gestureMod.MIN_THRESHOLD_PX ||
      thresholdPx > gestureMod.MAX_THRESHOLD_PX ||
      thresholdPx % 2 !== 0
    ) {
      return {
        ok: false,
        error: `인식 임계값은 ${gestureMod.MIN_THRESHOLD_PX}~${gestureMod.MAX_THRESHOLD_PX}px 사이의 짝수여야 합니다.`
      };
    }
    if (!ALLOWED_TIMEOUT_MS.includes(cancelTimeoutMs)) {
      return { ok: false, error: '정지 자동 취소 시간 값이 허용 범위가 아닙니다.' };
    }

    return {
      ok: true,
      recognition: {
        thresholdPx,
        cancelTimeoutMs
      }
    };
  }

  function validateSettings(candidate) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || !candidate.bindings || typeof candidate.bindings !== 'object' || Array.isArray(candidate.bindings)) {
      return { ok: false, error: '설정 파일 형식이 올바르지 않습니다.' };
    }
    if (candidate.version !== undefined && candidate.version !== SETTINGS_VERSION) {
      return { ok: false, error: '지원하지 않는 설정 버전입니다.' };
    }

    const seenGlobal = new Set();
    const bindings = {};
    for (const def of ACTION_DEFINITIONS) {
      const list = normalizeActionSequences(candidate.bindings[def.id], def.defaultGestures);
      if (!list) {
        return { ok: false, error: `'${def.label}' 매핑 형식이 올바르지 않습니다.` };
      }
      const cleanList = [];
      for (const seq of list) {
        if (!isValidGestureSequence(seq)) {
          return { ok: false, error: '유효하지 않은 제스처 방향이 포함되어 있습니다.' };
        }
        if (seenGlobal.has(seq)) {
          return { ok: false, error: `중복된 제스처(${gestureMod.formatArrows(seq)})가 포함되어 있습니다.` };
        }
        seenGlobal.add(seq);
        cleanList.push(seq);
      }
      bindings[def.id] = cleanList;
    }

    const displayResult = validateDisplay(candidate.display);
    if (!displayResult.ok) return displayResult;

    const recognitionResult = validateRecognition(candidate.recognition);
    if (!recognitionResult.ok) return recognitionResult;

    const rawHosts = candidate.excludedHosts === undefined ? [] : candidate.excludedHosts;
    if (!Array.isArray(rawHosts)) {
      return { ok: false, error: '예외 사이트 목록 형식이 올바르지 않습니다.' };
    }
    const hostSet = new Set();
    for (const h of rawHosts) {
      const parsed = parseExactHost(h);
      if (!parsed.ok) {
        return { ok: false, error: `예외 호스트 오류: ${parsed.error}` };
      }
      hostSet.add(parsed.host);
    }

    return {
      ok: true,
      settings: {
        version: SETTINGS_VERSION,
        bindings,
        display: displayResult.display,
        recognition: recognitionResult.recognition,
        excludedHosts: Array.from(hostSet)
      }
    };
  }

  function findActionBySequence(bindings, sequence) {
    if (!bindings || !sequence) return null;
    return ACTION_DEFINITIONS.find((def) => Array.isArray(bindings[def.id]) && bindings[def.id].includes(sequence)) || null;
  }

  function findConflictAction(bindings, targetActionId, sequence) {
    if (!bindings || !sequence) return null;
    return ACTION_DEFINITIONS.find(
      (def) => def.id !== targetActionId && Array.isArray(bindings[def.id]) && bindings[def.id].includes(sequence)
    ) || null;
  }

  function formatBindingList(list) {
    if (!Array.isArray(list) || list.length === 0) return '미지정';
    return list.map(gestureMod.formatArrows).join(' · ');
  }

  function isHostExcluded(excludedHosts, host) {
    if (!Array.isArray(excludedHosts) || typeof host !== 'string') return false;
    return excludedHosts.includes(host.toLowerCase());
  }

  const api = Object.freeze({
    SETTINGS_VERSION,
    STORAGE_KEY,
    MIN_TRAIL_WIDTH,
    MAX_TRAIL_WIDTH,
    DEFAULT_TRAIL_WIDTH,
    DEFAULT_TRAIL_COLOR,
    TRAIL_COLOR_PRESETS,
    ALLOWED_TIMEOUT_MS,
    DEFAULT_CANCEL_TIMEOUT_MS,
    ACTION_DEFINITIONS,
    ACTION_BY_ID,
    ALLOWED_TAB_ACTIONS,
    createDefaultBindings,
    createDefaultDisplay,
    createDefaultRecognition,
    createDefaultSettings,
    isValidGestureSequence,
    isValidHexColor,
    parseExactHost,
    validateSettings,
    findActionBySequence,
    findConflictAction,
    formatBindingList,
    isHostExcluded
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.PBMouseGesturesShared = root.PBMouseGesturesShared || {};
  root.PBMouseGesturesShared.settings = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
