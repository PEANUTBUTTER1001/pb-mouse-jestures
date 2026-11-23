(function (root) {
  'use strict';

  const gestureMod =
    typeof module !== 'undefined' && module.exports && typeof require === 'function'
      ? require('../shared/gesture.js')
      : root.PBMouseGesturesShared.gesture;

  const settingsMod =
    typeof module !== 'undefined' && module.exports && typeof require === 'function'
      ? require('../shared/settings.js')
      : root.PBMouseGesturesShared.settings;

  /* ==========================================================================
     Pure Option Logic Helpers (Shared by UI & Automated Unit Tests)
     ========================================================================== */
  function evaluateDraftForBindings(bindings, actionId, sequence, wasCancelled) {
    if (wasCancelled) {
      return { valid: false, kind: 'error', text: '최대 4개 방향까지 등록할 수 있습니다. 다시 그려 주세요.' };
    }
    if (!sequence || !settingsMod.isValidGestureSequence(sequence)) {
      return { valid: false, kind: 'error', text: '이동 거리가 너무 짧습니다. 설정된 임계값 이상 길게 그려 주세요.' };
    }
    const currentList = (bindings && bindings[actionId]) || [];
    if (currentList.includes(sequence)) {
      return { valid: false, kind: 'info', text: '이미 이 동작에 등록된 제스처입니다.' };
    }
    const conflict = settingsMod.findConflictAction(bindings, actionId, sequence);
    if (conflict) {
      return { valid: false, kind: 'error', text: `이미 다른 동작에 연결된 제스처입니다. (${conflict.label})` };
    }
    return { valid: true, kind: 'info', text: '새 제스처가 인식되었습니다. 제스처 추가를 누르면 기존 매핑과 함께 등록됩니다.' };
  }

  function evaluateUndoRestore(bindings, actionId, seq) {
    if (!settingsMod.isValidGestureSequence(seq)) {
      return { ok: false, kind: 'error', text: '유효하지 않은 제스처입니다.' };
    }
    const currentActionList = (bindings && bindings[actionId]) || [];
    if (currentActionList.includes(seq)) {
      return { ok: false, kind: 'info', text: '이미 이 동작에 등록된 제스처입니다.' };
    }
    const conflict = settingsMod.findConflictAction(bindings, actionId, seq);
    if (conflict) {
      return {
        ok: false,
        kind: 'error',
        text: `이미 다른 동작에 연결된 제스처입니다. (${conflict.label})`
      };
    }
    return {
      ok: true,
      nextActionList: [...currentActionList, seq]
    };
  }

  function parseImportedSettingsText(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        text: '설정 파일 형식이 올바르지 않습니다. 유효한 JSON 파일을 선택하세요.'
      };
    }

    const validated = settingsMod.validateSettings(parsed);
    if (!validated.ok) {
      return {
        ok: false,
        text: `설정 파일을 불러오지 못했습니다. (${validated.error})`
      };
    }

    return {
      ok: true,
      settings: validated.settings
    };
  }

  const pureApi = Object.freeze({
    evaluateDraftForBindings,
    evaluateUndoRestore,
    parseImportedSettingsText
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = pureApi;
  }

  // Node.js 단위 테스트 로드 시 브라우저 DOM 부트스트랩 건너뜀
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  const THEME_STORAGE_KEY = 'pb_mouse_gestures_options_theme';
  const CATEGORIES = ['페이지 탐색', '문서 스크롤', '탭 관리', '확장 제어'];
  const TIMEOUT_LABELS = {
    0: '꺼짐',
    1000: '1초',
    1500: '1.5초',
    2000: '2초',
    3000: '3초'
  };

  const state = {
    settings: settingsMod.createDefaultSettings(),
    selectedActionId: 'back',
    categoryFilter: 'all',
    phase: 'loading', // loading | idle | drawing | confirming | saving | error
    draftSequence: null,
    lastDrawnTrace: null,
    drawingTracker: null,
    draftFeedback: null,
    displayFeedback: null,
    backupFeedback: null,
    hostFeedback: null,
    hostInvalid: false,
    lastSavedAt: ''
  };

  let activeDrawCleanup = null;
  let toastTimer = null;
  let pendingUndoFn = null;
  let modalReturnFocusEl = null;

  // DOM References
  const loadingSkeleton = document.getElementById('loadingSkeleton');
  const optionsMain = document.getElementById('optionsMain');
  const globalSyncBadge = document.getElementById('globalSyncBadge');
  const globalSyncText = document.getElementById('globalSyncText');
  const themeLightBtn = document.getElementById('themeLightBtn');
  const themeDarkBtn = document.getElementById('themeDarkBtn');

  const restoreBindingsBtn = document.getElementById('restoreBindingsBtn');
  const categoryFilterGroup = document.getElementById('categoryFilterGroup');
  const actionListEl = document.getElementById('actionList');
  const recorderTargetTitle = document.getElementById('recorderTargetTitle');
  const recorderCountMeta = document.getElementById('recorderCountMeta');
  const assignedGesturesBar = document.getElementById('assignedGesturesBar');
  const drawPad = document.getElementById('drawPad');
  const drawPadCanvas = document.getElementById('drawPadCanvas');
  const drawPadGuide = document.getElementById('drawPadGuide');
  const previewArrows = document.getElementById('previewArrows');
  const draftFeedbackBox = document.getElementById('draftFeedbackBox');
  const cancelDraftBtn = document.getElementById('cancelDraftBtn');
  const saveDraftBtn = document.getElementById('saveDraftBtn');

  const resetDisplayRecBtn = document.getElementById('resetDisplayRecBtn');
  const livePreviewCanvas = document.getElementById('livePreviewCanvas');
  const livePreviewHud = document.getElementById('livePreviewHud');
  const livePreviewCaption = document.getElementById('livePreviewCaption');
  const trailColorRow = document.getElementById('trailColorRow');
  const colorSwatchGroup = document.getElementById('colorSwatchGroup');
  const trailWidthRow = document.getElementById('trailWidthRow');
  const trailWidthRange = document.getElementById('trailWidthRange');
  const trailWidthValue = document.getElementById('trailWidthValue');
  const thresholdRange = document.getElementById('thresholdRange');
  const thresholdValue = document.getElementById('thresholdValue');
  const timeoutSegmentGroup = document.getElementById('timeoutSegmentGroup');
  const displayFeedbackBox = document.getElementById('displayFeedbackBox');

  const exportJsonBtn = document.getElementById('exportJsonBtn');
  const importJsonBtn = document.getElementById('importJsonBtn');
  const jsonFileInput = document.getElementById('jsonFileInput');
  const backupFeedbackBox = document.getElementById('backupFeedbackBox');

  const hostCountMeta = document.getElementById('hostCountMeta');
  const hostForm = document.getElementById('hostForm');
  const hostInput = document.getElementById('hostInput');
  const addHostBtn = document.getElementById('addHostBtn');
  const hostFeedbackBox = document.getElementById('hostFeedbackBox');
  const hostListContainer = document.getElementById('hostListContainer');

  const toastBar = document.getElementById('toastBar');
  const toastText = document.getElementById('toastText');
  const toastUndoBtn = document.getElementById('toastUndoBtn');
  const restoreModal = document.getElementById('restoreModal');
  const restoreCancelBtn = document.getElementById('restoreCancelBtn');
  const restoreConfirmBtn = document.getElementById('restoreConfirmBtn');

  /* ==========================================================================
     Chrome Storage Wrapper (Single-Write Contract)
     ========================================================================== */
  function readStoredSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get([settingsMod.STORAGE_KEY], (result) => {
        if (chrome.runtime.lastError) {
          resolve(settingsMod.createDefaultSettings());
          return;
        }
        const validated = settingsMod.validateSettings(result && result[settingsMod.STORAGE_KEY]);
        resolve(validated.ok ? validated.settings : settingsMod.createDefaultSettings());
      });
    });
  }

  function writeStoredSettings(nextSettings) {
    const validated = settingsMod.validateSettings(nextSettings);
    if (!validated.ok) {
      return Promise.reject(new Error(validated.error));
    }
    return new Promise((resolve, reject) => {
      chrome.storage.local.set({ [settingsMod.STORAGE_KEY]: validated.settings }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error('설정을 저장하지 못했습니다. 다시 시도하세요.'));
          return;
        }
        resolve(validated.settings);
      });
    });
  }

  /* ==========================================================================
     Theme & Status Helpers
     ========================================================================== */
  function applyTheme(theme) {
    const normalized = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', normalized);
    themeLightBtn.classList.toggle('active', normalized === 'light');
    themeLightBtn.setAttribute('aria-pressed', String(normalized === 'light'));
    themeDarkBtn.classList.toggle('active', normalized === 'dark');
    themeDarkBtn.setAttribute('aria-pressed', String(normalized === 'dark'));
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch {
      // 옵션 표시 테마 저장 실패 시 무시
    }
    renderLivePreview();
    renderDrawPadTrace(state.lastDrawnTrace);
  }

  function formatTimeNow() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  }

  function setGlobalSync(kind, text) {
    globalSyncBadge.className = `sync-badge ${kind || ''}`.trim();
    globalSyncText.textContent = text;
  }

  function showToast(text, undoFn) {
    toastText.textContent = text;
    pendingUndoFn = typeof undoFn === 'function' ? undoFn : null;
    toastUndoBtn.hidden = !pendingUndoFn;
    toastBar.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBar.classList.remove('visible');
      pendingUndoFn = null;
    }, undoFn ? 4800 : 2400);
  }

  function renderNotice(container, feedback, onRetry) {
    container.textContent = '';
    if (!feedback) return;

    const box = document.createElement('div');
    box.className = `inline-notice ${feedback.kind}`;

    const body = document.createElement('div');
    body.className = 'inline-notice-body';

    const prefix = document.createElement('strong');
    prefix.textContent = feedback.kind === 'error' ? '오류 · ' : feedback.kind === 'success' ? '완료 · ' : '안내 · ';
    const msg = document.createElement('span');
    msg.textContent = feedback.text;

    body.append(prefix, msg);
    box.append(body);

    if (feedback.canRetry && typeof onRetry === 'function') {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn';
      retryBtn.textContent = '다시 시도';
      retryBtn.addEventListener('click', onRetry);
      box.append(retryBtn);
    }

    container.append(box);
  }

  /* ==========================================================================
     Canvas Drawing (Live Preview + Gesture Recorder Pad)
     ========================================================================== */
  function resizeCanvasToParent(canvas) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width: rect.width, height: rect.height };
  }

  function renderLivePreview(overrides) {
    if (optionsMain.hidden) return;
    const { ctx, width, height } = resizeCanvasToParent(livePreviewCanvas);
    ctx.clearRect(0, 0, width, height);

    const display = {
      ...state.settings.display,
      ...(overrides && overrides.display)
    };
    const recognition = {
      ...state.settings.recognition,
      ...(overrides && overrides.recognition)
    };
    const { showTrail, showHud, trailColor, trailWidth } = display;
    const { thresholdPx, cancelTimeoutMs } = recognition;

    const startX = Math.max(58, width * 0.22);
    const startY = Math.max(40, height * 0.28);
    const cornerX = startX;
    const cornerY = Math.min(height - 34, startY + 58);
    const endX = Math.min(width - 48, startX + 112);
    const endY = cornerY;

    // 1) 인식 임계값 반경 점선 원 시각화
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.arc(startX, startY, thresholdPx, 0, Math.PI * 2);
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--border-strong').trim() || '#94a3b8';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // 2) 궤적 선 미리보기
    if (showTrail) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(cornerX, cornerY);
      ctx.lineTo(endX, endY);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = trailWidth + 4;
      ctx.stroke();

      ctx.strokeStyle = trailColor;
      ctx.lineWidth = trailWidth;
      ctx.stroke();

      const nodeR = Math.max(3, Math.round(trailWidth * 0.95));
      for (const [nx, ny] of [[startX, startY], [cornerX, cornerY]]) {
        ctx.beginPath();
        ctx.arc(nx, ny, nodeR, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = trailColor;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(endX, endY, nodeR + 1, 0, Math.PI * 2);
      ctx.fillStyle = trailColor;
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(startX, startY, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-tertiary').trim() || '#6b7280';
      ctx.fill();
      ctx.restore();
    }

    livePreviewHud.hidden = !showHud;
    const timeoutText = cancelTimeoutMs > 0 ? ` · 자동 취소 ${TIMEOUT_LABELS[cancelTimeoutMs]}` : '';
    const trailText = showTrail ? `선 ${trailWidth}px` : '궤적 숨김';
    livePreviewCaption.textContent = `임계값 ${thresholdPx}px · ${trailText}${timeoutText}`;
  }

  function renderDrawPadTrace(trace) {
    if (optionsMain.hidden) return;
    const { ctx, width, height } = resizeCanvasToParent(drawPadCanvas);
    ctx.clearRect(0, 0, width, height);
    if (!trace || !trace.points || trace.points.length < 2) return;

    const strokeColor = trace.cancelled ? '#d92d20' : state.settings.display.trailColor;
    const lineWidth = state.settings.display.trailWidth;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(trace.points[0].x, trace.points[0].y);
    for (let i = 1; i < trace.points.length; i += 1) {
      ctx.lineTo(trace.points[i].x, trace.points[i].y);
    }
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();

    const nodes = trace.turnNodes || [trace.points[0]];
    const r = Math.max(3, Math.round(lineWidth * 0.95));
    for (let i = 0; i < nodes.length; i += 1) {
      ctx.beginPath();
      ctx.arc(nodes[i].x, nodes[i].y, i === 0 ? r + 1 : r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();
    }
    const end = trace.points[trace.points.length - 1];
    ctx.beginPath();
    ctx.arc(end.x, end.y, r + 1, 0, Math.PI * 2);
    ctx.fillStyle = strokeColor;
    ctx.fill();
  }

  /* ==========================================================================
     Draft Validation & Settings Mutations
     ========================================================================== */
  function evaluateDraft(sequence, wasCancelled) {
    return evaluateDraftForBindings(state.settings.bindings, state.selectedActionId, sequence, wasCancelled);
  }

  function captureFocusToken() {
    const active = document.activeElement;
    if (!active || active === document.body) return null;
    if (active.dataset && active.dataset.focusKey) {
      return { type: 'key', value: active.dataset.focusKey };
    }
    if (active.id) {
      return { type: 'id', value: active.id };
    }
    return null;
  }

  function restoreFocusToken(token) {
    if (!token) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    let target = null;
    if (token.type === 'key') {
      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(token.value)
        : token.value.replace(/["\\]/g, '\\$&');
      target = document.querySelector(`[data-focus-key="${escaped}"]`);
      if (!target && token.value.startsWith('chip:')) {
        target = assignedGesturesBar.querySelector('.chip-remove-btn') || actionListEl.querySelector('.action-row.selected');
      } else if (!target && token.value.startsWith('host-del:')) {
        target = hostListContainer.querySelector('[data-focus-key^="host-del:"]') || hostInput;
      }
    } else if (token.type === 'id') {
      target = document.getElementById(token.value);
    }
    if (target && !target.disabled && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    }
  }

  async function commitSettings(nextSettings, onSuccess, onError) {
    const focusToken = captureFocusToken();
    state.phase = 'saving';
    setGlobalSync('syncing', '저장 중…');
    renderAll();

    try {
      const saved = await writeStoredSettings(nextSettings);
      state.settings = saved;
      state.lastSavedAt = formatTimeNow();
      state.phase = 'idle';
      setGlobalSync('saved', `저장됨 · ${state.lastSavedAt}`);
      if (onSuccess) onSuccess(saved);
      renderAll();
      restoreFocusToken(focusToken);
    } catch (err) {
      state.phase = 'error';
      const fallbackMsg = state.lastSavedAt ? `저장 실패 · 마지막 정상 저장 ${state.lastSavedAt}` : '저장 실패';
      setGlobalSync('error', fallbackMsg);
      if (onError) onError(err);
      renderAll();
      restoreFocusToken(focusToken);
    }
  }

  function handleSaveDraftGesture() {
    const check = evaluateDraft(state.draftSequence, false);
    if (!check.valid) {
      state.draftFeedback = { kind: check.kind, text: check.text };
      renderRecorderPane();
      return;
    }

    const targetId = state.selectedActionId;
    const addedSeq = state.draftSequence;
    const nextSettings = {
      ...state.settings,
      bindings: {
        ...state.settings.bindings,
        [targetId]: [...(state.settings.bindings[targetId] || []), addedSeq]
      }
    };

    commitSettings(
      nextSettings,
      () => {
        state.draftSequence = null;
        state.lastDrawnTrace = null;
        state.draftFeedback = {
          kind: 'success',
          text: `'${settingsMod.ACTION_BY_ID[targetId].label}'에 ${gestureMod.formatArrows(addedSeq)} 제스처가 추가되었습니다.`
        };
      },
      (err) => {
        state.draftFeedback = {
          kind: 'error',
          text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.',
          canRetry: true
        };
      }
    );
  }

  function handleRemoveGesture(actionId, seq) {
    const prevList = state.settings.bindings[actionId] || [];
    if (!prevList.includes(seq)) return;

    const nextSettings = {
      ...state.settings,
      bindings: {
        ...state.settings.bindings,
        [actionId]: prevList.filter((item) => item !== seq)
      }
    };

    commitSettings(
      nextSettings,
      () => {
        state.draftFeedback = {
          kind: 'success',
          text: `'${settingsMod.ACTION_BY_ID[actionId].label}'에서 ${gestureMod.formatArrows(seq)} 제스처를 삭제했습니다.`
        };
        showToast(`${gestureMod.formatArrows(seq)} 제스처를 삭제했습니다.`, () => {
          if (state.phase === 'saving') return;
          const undoCheck = evaluateUndoRestore(state.settings.bindings, actionId, seq);
          if (!undoCheck.ok) {
            state.draftFeedback = { kind: undoCheck.kind, text: undoCheck.text };
            renderRecorderPane();
            return;
          }
          const restored = {
            ...state.settings,
            bindings: {
              ...state.settings.bindings,
              [actionId]: undoCheck.nextActionList
            }
          };
          commitSettings(
            restored,
            () => {
              state.draftFeedback = {
                kind: 'success',
                text: `'${settingsMod.ACTION_BY_ID[actionId].label}'에 ${gestureMod.formatArrows(seq)} 제스처를 복원했습니다.`
              };
            },
            (err) => {
              state.draftFeedback = {
                kind: 'error',
                text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.'
              };
            }
          );
        });
      },
      (err) => {
        state.draftFeedback = {
          kind: 'error',
          text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.'
        };
      }
    );
  }

  function handlePatchDisplayOrRecognition(patchFn, successText) {
    const nextSettings = patchFn({
      ...state.settings,
      display: { ...state.settings.display },
      recognition: { ...state.settings.recognition }
    });
    state.displayFeedback = null;

    commitSettings(
      nextSettings,
      () => {
        state.displayFeedback = { kind: 'success', text: successText };
      },
      (err) => {
        state.displayFeedback = {
          kind: 'error',
          text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.',
          canRetry: true,
          retryFn: () => handlePatchDisplayOrRecognition(patchFn, successText)
        };
      }
    );
  }

  function handleRestoreBindings() {
    closeRestoreModal();
    const nextSettings = {
      ...state.settings,
      bindings: settingsMod.createDefaultBindings()
    };

    commitSettings(
      nextSettings,
      () => {
        state.draftSequence = null;
        state.lastDrawnTrace = null;
        state.draftFeedback = {
          kind: 'success',
          text: '제스처 매핑을 기본값으로 복원했습니다. 인식·표시 설정과 사이트 예외는 유지됩니다.'
        };
      },
      (err) => {
        state.draftFeedback = {
          kind: 'error',
          text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.'
        };
      }
    );
  }

  function handleAddHost(raw) {
    const parsed = settingsMod.parseExactHost(raw);
    if (!parsed.ok) {
      state.hostInvalid = true;
      state.hostFeedback = { kind: 'error', text: parsed.error };
      renderHostSection();
      hostInput.focus();
      return;
    }
    if (state.settings.excludedHosts.includes(parsed.host)) {
      state.hostInvalid = true;
      state.hostFeedback = { kind: 'error', text: '이미 예외 목록에 등록된 호스트입니다.' };
      renderHostSection();
      hostInput.focus();
      return;
    }

    state.hostInvalid = false;
    const nextSettings = {
      ...state.settings,
      excludedHosts: [...state.settings.excludedHosts, parsed.host]
    };

    commitSettings(
      nextSettings,
      () => {
        hostInput.value = '';
        state.hostFeedback = {
          kind: 'success',
          text: `'${parsed.host}' 예외가 추가되어 열린 페이지에 즉시 반영됩니다.`
        };
      },
      (err) => {
        state.hostFeedback = {
          kind: 'error',
          text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.',
          canRetry: true,
          retryFn: () => handleAddHost(hostInput.value)
        };
      }
    );
  }

  function handleRemoveHost(host) {
    const nextSettings = {
      ...state.settings,
      excludedHosts: state.settings.excludedHosts.filter((h) => h !== host)
    };

    commitSettings(
      nextSettings,
      () => {
        state.hostFeedback = {
          kind: 'success',
          text: `'${host}' 예외를 삭제했습니다. 해당 사이트에서 제스처가 다시 작동합니다.`
        };
        showToast(`'${host}' 예외를 삭제했습니다.`, () => handleAddHost(host));
      },
      (err) => {
        state.hostFeedback = {
          kind: 'error',
          text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.'
        };
      }
    );
  }

  function handleExportJson() {
    try {
      const payload = JSON.stringify(state.settings, null, 2);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pb-mouse-gestures-settings.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      state.backupFeedback = {
        kind: 'success',
        text: '현재 설정 전체를 JSON 파일로 내보냈습니다.'
      };
    } catch {
      state.backupFeedback = {
        kind: 'error',
        text: '설정 파일을 생성하지 못했습니다. 다시 시도하세요.'
      };
    }
    renderBackupSection();
  }

  function handleImportJsonText(rawText) {
    const imported = parseImportedSettingsText(rawText);
    if (!imported.ok) {
      state.backupFeedback = { kind: 'error', text: imported.text };
      renderBackupSection();
      return;
    }

    commitSettings(
      imported.settings,
      () => {
        state.draftSequence = null;
        state.lastDrawnTrace = null;
        state.backupFeedback = {
          kind: 'success',
          text: 'JSON 파일의 설정을 불러와 열려 있는 모든 탭에 반영했습니다.'
        };
      },
      (err) => {
        state.backupFeedback = {
          kind: 'error',
          text: err.message || '설정을 저장하지 못했습니다. 다시 시도하세요.'
        };
      }
    );
  }

  /* ==========================================================================
     Renderers
     ========================================================================== */
  function renderCategoryFilters() {
    categoryFilterGroup.textContent = '';
    for (const cat of ['all', ...CATEGORIES]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `segment-btn ${state.categoryFilter === cat ? 'active' : ''}`;
      btn.dataset.focusKey = `cat:${cat}`;
      btn.textContent = cat === 'all' ? '전체' : cat;
      btn.setAttribute('aria-pressed', String(state.categoryFilter === cat));
      btn.addEventListener('click', () => {
        state.categoryFilter = cat;
        const visible = cat === 'all'
          ? settingsMod.ACTION_DEFINITIONS
          : settingsMod.ACTION_DEFINITIONS.filter((d) => d.category === cat);
        if (!visible.some((d) => d.id === state.selectedActionId) && visible[0]) {
          state.selectedActionId = visible[0].id;
          state.draftSequence = null;
          state.lastDrawnTrace = null;
          state.draftFeedback = null;
        }
        renderCategoryFilters();
        renderActionList();
        renderRecorderPane();
        restoreFocusToken({ type: 'key', value: `cat:${cat}` });
      });
      categoryFilterGroup.append(btn);
    }
  }

  function renderActionList() {
    actionListEl.textContent = '';
    const visibleCategories = state.categoryFilter === 'all' ? CATEGORIES : [state.categoryFilter];

    for (const cat of visibleCategories) {
      const head = document.createElement('div');
      head.className = 'action-group-head';
      head.textContent = cat;
      actionListEl.append(head);

      const defs = settingsMod.ACTION_DEFINITIONS.filter((d) => d.category === cat);
      for (const def of defs) {
        const isSel = def.id === state.selectedActionId;
        const seqList = state.settings.bindings[def.id] || [];

        const row = document.createElement('button');
        row.type = 'button';
        row.className = `action-row ${isSel ? 'selected' : ''}`;
        row.dataset.focusKey = `action:${def.id}`;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(isSel));

        const copy = document.createElement('div');
        copy.style.minWidth = '0';
        const title = document.createElement('div');
        title.className = 'action-row-title';
        title.textContent = def.label;
        const sub = document.createElement('div');
        sub.className = 'action-row-sub';
        sub.textContent = def.desc;
        copy.append(title, sub);

        const tokensWrap = document.createElement('div');
        tokensWrap.className = 'gesture-tokens-wrap';
        tokensWrap.setAttribute('aria-label', `등록된 제스처 ${settingsMod.formatBindingList(seqList)}`);

        if (seqList.length === 0) {
          const empty = document.createElement('span');
          empty.className = 'gesture-token-empty';
          empty.textContent = '미지정';
          tokensWrap.append(empty);
        } else {
          for (const seq of seqList) {
            const tok = document.createElement('span');
            tok.className = 'gesture-token';
            tok.textContent = gestureMod.formatArrows(seq);
            tokensWrap.append(tok);
          }
        }

        row.append(copy, tokensWrap);
        row.addEventListener('click', () => {
          if (state.selectedActionId === def.id) return;
          state.selectedActionId = def.id;
          state.draftSequence = null;
          state.lastDrawnTrace = null;
          state.draftFeedback = null;
          state.phase = 'idle';
          renderActionList();
          renderRecorderPane();
        });
        actionListEl.append(row);
      }
    }
  }

  function renderRecorderPane() {
    const def = settingsMod.ACTION_BY_ID[state.selectedActionId];
    const currentList = state.settings.bindings[def.id] || [];
    const isSaving = state.phase === 'saving';

    recorderTargetTitle.textContent = def.label;
    recorderCountMeta.textContent = `등록된 제스처 ${currentList.length}개`;
    restoreBindingsBtn.disabled = isSaving;

    assignedGesturesBar.textContent = '';
    if (currentList.length === 0) {
      const muted = document.createElement('span');
      muted.className = 'step-slot-muted';
      muted.textContent = '연결된 제스처가 없습니다. 아래 영역에 그려서 추가하세요.';
      assignedGesturesBar.append(muted);
    } else {
      for (const seq of currentList) {
        const chip = document.createElement('span');
        chip.className = 'assigned-chip';

        const arrowText = document.createElement('span');
        arrowText.textContent = gestureMod.formatArrows(seq);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'chip-remove-btn';
        delBtn.dataset.focusKey = `chip:${def.id}:${seq}`;
        delBtn.disabled = isSaving;
        delBtn.setAttribute('aria-label', `${def.label}에서 ${gestureMod.formatArrows(seq)} 제스처 삭제`);
        delBtn.textContent = '×';
        delBtn.addEventListener('click', () => handleRemoveGesture(def.id, seq));

        chip.append(arrowText, delBtn);
        assignedGesturesBar.append(chip);
      }
    }

    drawPad.classList.toggle('invalid', Boolean(state.draftFeedback && state.draftFeedback.kind === 'error'));
    drawPadGuide.style.opacity = state.lastDrawnTrace ? '0.14' : '1';
    renderDrawPadTrace(state.lastDrawnTrace);

    previewArrows.textContent = '';
    if (state.draftSequence) {
      for (const ch of state.draftSequence) {
        const step = document.createElement('span');
        step.className = 'step-glyph';
        step.textContent = gestureMod.ARROW_MAP[ch] || ch;
        previewArrows.append(step);
      }
    } else {
      const empty = document.createElement('span');
      empty.className = 'step-slot-muted';
      empty.textContent = '선을 그리면 인식 방향이 표시됩니다';
      previewArrows.append(empty);
    }

    renderNotice(draftFeedbackBox, state.draftFeedback, handleSaveDraftGesture);

    const draftCheck = state.draftSequence ? evaluateDraft(state.draftSequence, false) : null;
    saveDraftBtn.disabled = !(state.draftSequence && draftCheck && draftCheck.valid && !isSaving);
    saveDraftBtn.textContent = isSaving ? '저장 중…' : '제스처 추가';
    cancelDraftBtn.disabled = !((state.draftSequence || state.draftFeedback || state.lastDrawnTrace) && !isSaving);
  }

  function renderDisplayAndRecognitionSection() {
    const { showTrail, showHud, trailColor, trailWidth } = state.settings.display;
    const { thresholdPx, cancelTimeoutMs } = state.settings.recognition;
    const isSaving = state.phase === 'saving';

    resetDisplayRecBtn.disabled = isSaving;

    document.querySelectorAll('[data-display-bool]').forEach((btn) => {
      const key = btn.dataset.displayBool;
      const val = btn.dataset.val === 'true';
      const active = state.settings.display[key] === val;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = isSaving;
    });

    // 궤적 색상 스와치 + 커스텀 피커
    trailColorRow.classList.toggle('is-disabled', !showTrail);
    colorSwatchGroup.textContent = '';
    for (const preset of settingsMod.TRAIL_COLOR_PRESETS) {
      const isSelected = trailColor.toLowerCase() === preset.hex.toLowerCase();
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = `color-swatch ${isSelected ? 'selected' : ''}`;
      swatch.dataset.focusKey = `swatch:${preset.hex.toLowerCase()}`;
      swatch.style.backgroundColor = preset.hex;
      swatch.disabled = !showTrail || isSaving;
      swatch.setAttribute('aria-label', `${preset.name} (${preset.hex})`);
      swatch.setAttribute('aria-pressed', String(isSelected));
      if (isSelected) {
        swatch.textContent = '✓';
      }
      swatch.addEventListener('click', () => {
        if (trailColor.toLowerCase() === preset.hex.toLowerCase()) return;
        handlePatchDisplayOrRecognition(
          (next) => {
            next.display.trailColor = preset.hex;
            return next;
          },
          `궤적 색상을 '${preset.name}'으로 변경했습니다.`
        );
      });
      colorSwatchGroup.append(swatch);
    }

    const pickerWrap = document.createElement('label');
    pickerWrap.className = 'color-picker-wrap';
    pickerWrap.title = '사용자 지정 색상 선택';
    const pickerInput = document.createElement('input');
    pickerInput.type = 'color';
    pickerInput.className = 'color-picker-input';
    pickerInput.dataset.focusKey = 'swatch:custom';
    pickerInput.value = trailColor;
    pickerInput.disabled = !showTrail || isSaving;
    pickerInput.setAttribute('aria-label', '사용자 지정 궤적 색상');
    pickerInput.addEventListener('change', () => {
      const hex = pickerInput.value.toLowerCase();
      if (!settingsMod.isValidHexColor(hex)) return;
      handlePatchDisplayOrRecognition(
        (next) => {
          next.display.trailColor = hex;
          return next;
        },
        `궤적 색상을 ${hex}로 변경했습니다.`
      );
    });
    const hexLabel = document.createElement('span');
    hexLabel.textContent = trailColor;
    pickerWrap.append(pickerInput, hexLabel);
    colorSwatchGroup.append(pickerWrap);

    // 궤적 두께 슬라이더
    trailWidthRow.classList.toggle('is-disabled', !showTrail);
    trailWidthRange.value = String(trailWidth);
    trailWidthRange.disabled = !showTrail || isSaving;
    trailWidthRange.setAttribute('aria-valuetext', `${trailWidth}픽셀`);
    trailWidthValue.textContent = `${trailWidth}px`;

    // 인식 임계값 슬라이더
    thresholdRange.value = String(thresholdPx);
    thresholdRange.disabled = isSaving;
    thresholdRange.setAttribute('aria-valuetext', `${thresholdPx}픽셀`);
    thresholdValue.textContent = `${thresholdPx}px`;

    // 정지 타임아웃 자동 취소 세그먼트
    timeoutSegmentGroup.textContent = '';
    for (const ms of settingsMod.ALLOWED_TIMEOUT_MS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `segment-btn ${cancelTimeoutMs === ms ? 'active' : ''}`;
      btn.dataset.focusKey = `timeout:${ms}`;
      btn.textContent = TIMEOUT_LABELS[ms];
      btn.disabled = isSaving;
      btn.setAttribute('aria-pressed', String(cancelTimeoutMs === ms));
      btn.addEventListener('click', () => {
        if (cancelTimeoutMs === ms) return;
        handlePatchDisplayOrRecognition(
          (next) => {
            next.recognition.cancelTimeoutMs = ms;
            return next;
          },
          ms === 0 ? '정지 자동 취소를 껐습니다.' : `드래그 중 ${TIMEOUT_LABELS[ms]} 정지 시 자동 취소되도록 설정했습니다.`
        );
      });
      timeoutSegmentGroup.append(btn);
    }

    renderNotice(displayFeedbackBox, state.displayFeedback, state.displayFeedback && state.displayFeedback.retryFn);
    renderLivePreview();
  }

  function renderBackupSection() {
    const isSaving = state.phase === 'saving';
    exportJsonBtn.disabled = isSaving;
    importJsonBtn.disabled = isSaving;
    renderNotice(backupFeedbackBox, state.backupFeedback);
  }

  function renderHostSection() {
    const hosts = state.settings.excludedHosts;
    const isSaving = state.phase === 'saving';

    hostCountMeta.textContent = `${hosts.length}개 등록`;
    addHostBtn.disabled = isSaving;
    hostInput.setAttribute('aria-invalid', String(state.hostInvalid));
    renderNotice(hostFeedbackBox, state.hostFeedback, state.hostFeedback && state.hostFeedback.retryFn);

    hostListContainer.textContent = '';
    if (hosts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-block';
      empty.textContent = '등록된 예외 사이트가 없습니다. 지원되는 모든 일반 웹사이트에서 제스처가 작동합니다.';
      hostListContainer.append(empty);
      return;
    }

    const rows = document.createElement('div');
    rows.className = 'host-rows';
    rows.setAttribute('aria-label', '제외된 호스트 목록');

    for (const host of hosts) {
      const row = document.createElement('div');
      row.className = 'host-row';

      const name = document.createElement('span');
      name.className = 'host-row-name';
      name.textContent = host;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger-text';
      delBtn.dataset.focusKey = `host-del:${host}`;
      delBtn.disabled = isSaving;
      delBtn.textContent = '삭제';
      delBtn.setAttribute('aria-label', `${host} 예외 삭제`);
      delBtn.addEventListener('click', () => handleRemoveHost(host));

      row.append(name, delBtn);
      rows.append(row);
    }
    hostListContainer.append(rows);
  }

  function renderAll() {
    if (state.phase === 'loading') return;
    const focusToken = state.phase === 'saving' ? null : captureFocusToken();
    renderCategoryFilters();
    renderActionList();
    renderRecorderPane();
    renderDisplayAndRecognitionSection();
    renderBackupSection();
    renderHostSection();
    if (focusToken) {
      restoreFocusToken(focusToken);
    }
  }

  /* ==========================================================================
     Draw Pad Pointer Lifecycle (Uses Shared Gesture Recognizer + User Threshold)
     ========================================================================== */
  function detachDrawListeners() {
    if (activeDrawCleanup) {
      activeDrawCleanup();
      activeDrawCleanup = null;
    }
  }

  function cancelPadDrawing() {
    detachDrawListeners();
    state.drawingTracker = null;
    drawPad.classList.remove('drawing');
    state.phase = state.draftSequence ? 'confirming' : 'idle';
    renderDrawPadTrace(state.lastDrawnTrace);
  }

  drawPad.addEventListener('contextmenu', (e) => e.preventDefault());
  drawPad.addEventListener('mousedown', (e) => {
    if (e.button !== 2 && e.button !== 0) return;
    if (state.phase === 'saving' || state.phase === 'loading') return;
    e.preventDefault();
    detachDrawListeners();

    const startButton = e.button;
    const rect = drawPad.getBoundingClientRect();
    state.phase = 'drawing';
    state.drawingTracker = gestureMod.createGestureTracker(
      e.clientX - rect.left,
      e.clientY - rect.top,
      { thresholdPx: state.settings.recognition.thresholdPx }
    );
    drawPad.classList.add('drawing');
    drawPad.classList.remove('invalid');
    drawPadGuide.style.opacity = '0.14';

    const onMove = (me) => {
      if (!state.drawingTracker) return;
      const r = drawPad.getBoundingClientRect();
      gestureMod.feedGesturePoint(state.drawingTracker, me.clientX - r.left, me.clientY - r.top);
      renderDrawPadTrace(state.drawingTracker);

      const seq = gestureMod.getDirectionSequence(state.drawingTracker);
      previewArrows.textContent = '';
      if (seq) {
        for (const ch of seq) {
          const step = document.createElement('span');
          step.className = 'step-glyph';
          step.textContent = gestureMod.ARROW_MAP[ch] || ch;
          previewArrows.append(step);
        }
      } else {
        const hint = document.createElement('span');
        hint.className = 'step-slot-muted';
        hint.textContent = '선을 계속 그려 주세요…';
        previewArrows.append(hint);
      }
    };

    const onUp = (ue) => {
      if (ue.button !== startButton) return;
      detachDrawListeners();
      if (!state.drawingTracker) return;
      const tracker = state.drawingTracker;
      state.drawingTracker = null;
      drawPad.classList.remove('drawing');

      const seq = gestureMod.getDirectionSequence(tracker);
      const result = evaluateDraft(seq, tracker.cancelled);
      state.lastDrawnTrace = tracker.points.length >= 2
        ? { points: tracker.points.slice(), turnNodes: tracker.turnNodes.slice(), cancelled: tracker.cancelled }
        : null;
      state.draftSequence = !tracker.cancelled && seq ? seq : null;
      state.draftFeedback = { kind: result.kind, text: result.text };
      state.phase = result.valid ? 'confirming' : 'idle';
      renderRecorderPane();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    activeDrawCleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  });

  /* ==========================================================================
     Static Event Bindings
     ========================================================================== */
  themeLightBtn.addEventListener('click', () => applyTheme('light'));
  themeDarkBtn.addEventListener('click', () => applyTheme('dark'));

  saveDraftBtn.addEventListener('click', handleSaveDraftGesture);
  cancelDraftBtn.addEventListener('click', () => {
    state.draftSequence = null;
    state.lastDrawnTrace = null;
    state.draftFeedback = null;
    state.phase = 'idle';
    renderRecorderPane();
  });

  document.querySelectorAll('[data-display-bool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.displayBool;
      const val = btn.dataset.val === 'true';
      if (state.settings.display[key] === val) return;
      const label = key === 'showTrail' ? '마우스 궤적 선' : '방향·동작 이름 안내';
      handlePatchDisplayOrRecognition(
        (next) => {
          next.display[key] = val;
          return next;
        },
        `${label} 표시를 '${val ? '보이기' : '숨기기'}'로 변경했습니다.`
      );
    });
  });

  // 슬라이더 드래그 중에는 저장본을 변경하지 않고 미리보기만 갱신, change 시 단일 쓰기 저장
  trailWidthRange.addEventListener('input', () => {
    const val = Number(trailWidthRange.value);
    trailWidthValue.textContent = `${val}px`;
    renderLivePreview({ display: { trailWidth: val } });
  });
  trailWidthRange.addEventListener('change', () => {
    const val = Number(trailWidthRange.value);
    handlePatchDisplayOrRecognition(
      (next) => {
        next.display.trailWidth = val;
        return next;
      },
      `궤적 두께를 ${val}px로 저장했습니다.`
    );
  });

  thresholdRange.addEventListener('input', () => {
    const val = Number(thresholdRange.value);
    thresholdValue.textContent = `${val}px`;
    renderLivePreview({ recognition: { thresholdPx: val } });
  });
  thresholdRange.addEventListener('change', () => {
    const val = Number(thresholdRange.value);
    handlePatchDisplayOrRecognition(
      (next) => {
        next.recognition.thresholdPx = val;
        return next;
      },
      `인식 임계값을 ${val}px로 저장했습니다.`
    );
  });

  resetDisplayRecBtn.addEventListener('click', () => {
    handlePatchDisplayOrRecognition(
      (next) => {
        next.display = settingsMod.createDefaultDisplay();
        next.recognition = settingsMod.createDefaultRecognition();
        return next;
      },
      '인식 및 화면 표시 설정을 기본값으로 되돌렸습니다.'
    );
  });

  exportJsonBtn.addEventListener('click', handleExportJson);
  importJsonBtn.addEventListener('click', () => jsonFileInput.click());
  jsonFileInput.addEventListener('change', () => {
    const file = jsonFileInput.files && jsonFileInput.files[0];
    jsonFileInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => handleImportJsonText(String(reader.result || ''));
    reader.onerror = () => {
      state.backupFeedback = { kind: 'error', text: '선택한 파일을 읽지 못했습니다.' };
      renderBackupSection();
    };
    reader.readAsText(file, 'utf-8');
  });

  hostInput.addEventListener('input', () => {
    if (state.hostInvalid) {
      state.hostInvalid = false;
      hostInput.setAttribute('aria-invalid', 'false');
    }
  });
  hostForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleAddHost(hostInput.value);
  });

  toastUndoBtn.addEventListener('click', () => {
    if (!pendingUndoFn) return;
    const fn = pendingUndoFn;
    pendingUndoFn = null;
    toastBar.classList.remove('visible');
    fn();
  });

  function openRestoreModal(trigger) {
    modalReturnFocusEl = trigger || document.activeElement;
    restoreModal.classList.add('visible');
    restoreCancelBtn.focus();
  }

  function closeRestoreModal() {
    restoreModal.classList.remove('visible');
    if (modalReturnFocusEl && typeof modalReturnFocusEl.focus === 'function') {
      modalReturnFocusEl.focus();
    }
    modalReturnFocusEl = null;
  }

  restoreBindingsBtn.addEventListener('click', () => openRestoreModal(restoreBindingsBtn));
  restoreCancelBtn.addEventListener('click', closeRestoreModal);
  restoreConfirmBtn.addEventListener('click', handleRestoreBindings);
  restoreModal.addEventListener('click', (e) => {
    if (e.target === restoreModal) closeRestoreModal();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.drawingTracker) cancelPadDrawing();
      if (restoreModal.classList.contains('visible')) closeRestoreModal();
    }
  });

  window.addEventListener('blur', () => {
    if (state.drawingTracker) cancelPadDrawing();
  });

  window.addEventListener('resize', () => {
    renderLivePreview();
    renderDrawPadTrace(state.lastDrawnTrace);
  });

  // External change sync
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[settingsMod.STORAGE_KEY]) return;
      const validated = settingsMod.validateSettings(changes[settingsMod.STORAGE_KEY].newValue);
      if (!validated.ok) return;
      if (JSON.stringify(validated.settings) === JSON.stringify(state.settings)) return;
      state.settings = validated.settings;
      if (state.phase !== 'saving' && state.phase !== 'drawing') {
        renderAll();
      }
    });
  }

  /* ==========================================================================
     Boot
     ========================================================================== */
  async function init() {
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === 'dark' || savedTheme === 'light') {
        applyTheme(savedTheme);
      }
    } catch {
      // ignore
    }

    state.settings = await readStoredSettings();
    state.phase = 'idle';
    loadingSkeleton.hidden = true;
    optionsMain.hidden = false;
    setGlobalSync('saved', '프로필에 저장됨');
    renderAll();
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : self);
