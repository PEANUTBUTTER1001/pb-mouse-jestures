(function (root) {
  'use strict';

  const gestureMod =
    typeof module !== 'undefined' && module.exports && typeof require === 'function'
      ? require('./shared/gesture.js')
      : root.PBMouseGesturesShared.gesture;

  const settingsMod =
    typeof module !== 'undefined' && module.exports && typeof require === 'function'
      ? require('./shared/settings.js')
      : root.PBMouseGesturesShared.settings;

  const CONTEXT_SUPPRESS_TTL_MS = 400;

  /**
   * 순수 상태 머신 컨트롤러 — 브라우저 DOM과 분리해 단위 테스트 가능.
   */
  function createGestureController(deps) {
    const setTimer = deps.setTimer || setTimeout;
    const clearTimer = deps.clearTimer || clearTimeout;
    const onRender = deps.onRender || (() => {});
    const onClearOverlay = deps.onClearOverlay || (() => {});
    const onPointerShield = deps.onPointerShield || (() => {});
    const onScrollDocument = deps.onScrollDocument || (() => {});
    const onSendTabAction = deps.onSendTabAction || (() => {});

    let settings = settingsMod.createDefaultSettings();
    let settingsLoaded = false;
    let currentHost = (deps.host || '').toLowerCase();
    let activeTracker = null;
    let idleTimeoutId = null;
    let suppressNextContextMenu = false;
    let suppressResetTimerId = null;
    let shieldActive = false;

    function setPointerShield(next) {
      if (shieldActive === next) return;
      shieldActive = next;
      onPointerShield(next);
    }

    // 해제 직후의 contextmenu까지 막이 받아야 하므로 메뉴 억제가 끝나는 시점에 걷는다.
    function releasePointerShield() {
      if (activeTracker && activeTracker.activated) return;
      setPointerShield(false);
    }

    function clearIdleTimer() {
      if (idleTimeoutId !== null) {
        clearTimer(idleTimeoutId);
        idleTimeoutId = null;
      }
    }

    function clearSuppressTimer() {
      if (suppressResetTimerId !== null) {
        clearTimer(suppressResetTimerId);
        suppressResetTimerId = null;
      }
    }

    function armContextMenuSuppression() {
      suppressNextContextMenu = true;
      clearSuppressTimer();
      suppressResetTimerId = setTimer(() => {
        suppressNextContextMenu = false;
        suppressResetTimerId = null;
        releasePointerShield();
      }, CONTEXT_SUPPRESS_TTL_MS);
    }

    function consumeContextMenuSuppression() {
      if (!suppressNextContextMenu) return false;
      suppressNextContextMenu = false;
      clearSuppressTimer();
      releasePointerShield();
      return true;
    }

    function resetIdleTimer() {
      clearIdleTimer();
      const timeoutMs = settings.recognition.cancelTimeoutMs;
      if (!activeTracker || !activeTracker.activated || activeTracker.cancelled || timeoutMs <= 0) {
        return;
      }
      idleTimeoutId = setTimer(() => {
        idleTimeoutId = null;
        if (activeTracker && !activeTracker.cancelled) {
          activeTracker.cancelled = true;
          activeTracker.cancelReason = 'idle_timeout';
          onClearOverlay();
        }
      }, timeoutMs);
    }

    function isActiveOnCurrentHost() {
      return settingsLoaded && !settingsMod.isHostExcluded(settings.excludedHosts, currentHost);
    }

    function cancelSession() {
      if (!activeTracker) return false;
      const wasActivated = activeTracker.activated;
      activeTracker = null;
      clearIdleTimer();
      onClearOverlay();
      if (wasActivated) {
        armContextMenuSuppression();
      }
      return wasActivated;
    }

    function cancelByEscape() {
      if (!activeTracker) return false;
      const wasActivated = activeTracker.activated;
      clearIdleTimer();
      onClearOverlay();
      if (!wasActivated) {
        activeTracker = null;
        return false;
      }
      activeTracker.cancelled = true;
      activeTracker.cancelReason = 'escape';
      return true;
    }

    function applySettings(rawSettings) {
      const validated = settingsMod.validateSettings(rawSettings);
      settings = validated.ok ? validated.settings : settingsMod.createDefaultSettings();
      settingsLoaded = true;
      if (settingsMod.isHostExcluded(settings.excludedHosts, currentHost)) {
        cancelSession();
      }
      return settings;
    }

    function handleMouseDown(button, x, y) {
      if (button !== 2 || !isActiveOnCurrentHost()) return false;
      clearIdleTimer();
      activeTracker = gestureMod.createGestureTracker(x, y, {
        thresholdPx: settings.recognition.thresholdPx
      });
      return true;
    }

    function handleMouseMove(x, y, buttons) {
      if (!activeTracker) return null;
      // 뷰포트 외부에서 mouseup이 누락된 고착 상태 감지(우클릭 비트마스크 2 미포함)
      if (typeof buttons === 'number' && (buttons & 2) === 0) {
        activeTracker = null;
        clearIdleTimer();
        onClearOverlay();
        releasePointerShield();
        return null;
      }
      const wasAlreadyCancelled = activeTracker.cancelled;
      gestureMod.feedGesturePoint(activeTracker, x, y);
      if (activeTracker.activated) {
        setPointerShield(true);
      }
      if (activeTracker.cancelled) {
        clearIdleTimer();
        if (
          !wasAlreadyCancelled &&
          activeTracker.cancelReason === 'max_directions_exceeded' &&
          (settings.display.showTrail || settings.display.showHud)
        ) {
          onRender(activeTracker, settings);
        }
        return activeTracker;
      }
      if (activeTracker.activated) {
        resetIdleTimer();
        if (settings.display.showTrail || settings.display.showHud) {
          onRender(activeTracker, settings);
        }
      }
      return activeTracker;
    }

    function handleMouseUp(button) {
      if (button !== 2 || !activeTracker) return { outcome: 'ignored' };
      const tracker = activeTracker;
      activeTracker = null;
      clearIdleTimer();
      onClearOverlay();

      // 임계값 미만 이동: 일반 우클릭 보존
      if (!tracker.activated) {
        return { outcome: 'native_context_menu' };
      }

      // 유효 드래그로 전환된 경우 직후 컨텍스트 메뉴 1회만 억제
      armContextMenuSuppression();

      if (tracker.cancelled) {
        return { outcome: 'cancelled', reason: tracker.cancelReason };
      }

      const seq = gestureMod.getDirectionSequence(tracker);
      const actionDef = settingsMod.findActionBySequence(settings.bindings, seq);
      if (!actionDef) {
        return { outcome: 'unmapped', sequence: seq };
      }

      if (actionDef.scope === 'content') {
        onScrollDocument(actionDef.id);
        return { outcome: 'executed', action: actionDef.id };
      }

      onSendTabAction(actionDef.id);
      return { outcome: 'executed', action: actionDef.id };
    }

    return Object.freeze({
      applySettings,
      setHost(host) {
        currentHost = (host || '').toLowerCase();
      },
      getSettings() {
        return settings;
      },
      isLoaded() {
        return settingsLoaded;
      },
      handleMouseDown,
      handleMouseMove,
      handleMouseUp,
      cancelSession,
      cancelByEscape,
      consumeContextMenuSuppression
    });
  }

  /**
   * Shadow DOM 격리 오버레이 렌더러 (드래그 수명 동안만 DOM에 존재)
   */
  function createOverlayRenderer(doc, win) {
    let hostEl = null;
    let canvasEl = null;
    let hudEl = null;
    let arrowsEl = null;
    let labelEl = null;
    let rafId = null;
    let pendingState = null;

    function ensureMounted() {
      if (hostEl) return;
      const mountTarget = doc.documentElement || doc.body;
      if (!mountTarget) return;

      hostEl = doc.createElement('div');
      hostEl.setAttribute('data-mg-overlay', 'true');
      hostEl.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647;margin:0;padding:0;border:0;';

      const shadow = hostEl.attachShadow({ mode: 'closed' });
      const style = doc.createElement('style');
      style.textContent = `
        :host { all: initial; }
        .mg-canvas {
          position: fixed;
          inset: 0;
          width: 100vw;
          height: 100vh;
          pointer-events: none;
        }
        .mg-hud {
          position: fixed;
          top: 22px;
          left: 50%;
          transform: translateX(-50%);
          display: none;
          align-items: center;
          gap: 12px;
          padding: 9px 18px;
          border-radius: 999px;
          background: rgba(17, 24, 39, 0.92);
          color: #f9fafb;
          font-family: "Segoe UI", "Malgun Gothic", -apple-system, sans-serif;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
          pointer-events: none;
          white-space: nowrap;
        }
        .mg-hud.visible { display: inline-flex; }
        .mg-hud.cancelled { background: rgba(180, 35, 24, 0.94); }
        .mg-arrows { font-size: 18px; font-weight: 700; letter-spacing: 2px; line-height: 1; }
        .mg-sep { width: 1px; height: 15px; background: rgba(255, 255, 255, 0.28); }
        .mg-label { font-size: 13.5px; font-weight: 600; line-height: 1.2; }
      `;

      canvasEl = doc.createElement('canvas');
      canvasEl.className = 'mg-canvas';

      hudEl = doc.createElement('div');
      hudEl.className = 'mg-hud';
      arrowsEl = doc.createElement('span');
      arrowsEl.className = 'mg-arrows';
      const sepEl = doc.createElement('span');
      sepEl.className = 'mg-sep';
      labelEl = doc.createElement('span');
      labelEl.className = 'mg-label';
      hudEl.append(arrowsEl, sepEl, labelEl);

      shadow.append(style, canvasEl, hudEl);
      mountTarget.appendChild(hostEl);
      syncCanvasSize();
    }

    function syncCanvasSize() {
      if (!canvasEl) return;
      const dpr = win.devicePixelRatio || 1;
      const w = win.innerWidth || 1;
      const h = win.innerHeight || 1;
      canvasEl.width = Math.max(1, Math.floor(w * dpr));
      canvasEl.height = Math.max(1, Math.floor(h * dpr));
      const ctx = canvasEl.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function paint(tracker, settings) {
      ensureMounted();
      if (!canvasEl || !hudEl) return;

      const ctx = canvasEl.getContext('2d');
      const w = win.innerWidth || 1;
      const h = win.innerHeight || 1;
      ctx.clearRect(0, 0, w, h);

      const display = settings.display;
      if (display.showTrail && tracker.points.length >= 2) {
        const strokeColor = tracker.cancelled ? '#d92d20' : display.trailColor;
        const lineWidth = display.trailWidth;

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(tracker.points[0].x, tracker.points[0].y);
        for (let i = 1; i < tracker.points.length; i += 1) {
          ctx.lineTo(tracker.points[i].x, tracker.points[i].y);
        }

        // 밝은/어두운 배경 모두에서 선명한 대비를 위한 외곽 글로우
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = lineWidth + 4;
        ctx.stroke();

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineWidth;
        ctx.stroke();

        // 시작점 및 방향 전환 노드
        const nodes = tracker.turnNodes || [tracker.points[0]];
        const nodeRadius = Math.max(3, Math.round(lineWidth * 0.95));
        for (let i = 0; i < nodes.length; i += 1) {
          ctx.beginPath();
          ctx.arc(nodes[i].x, nodes[i].y, i === 0 ? nodeRadius + 1 : nodeRadius, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = strokeColor;
          ctx.stroke();
        }

        const end = tracker.points[tracker.points.length - 1];
        ctx.beginPath();
        ctx.arc(end.x, end.y, nodeRadius + 1, 0, Math.PI * 2);
        ctx.fillStyle = strokeColor;
        ctx.fill();
      }

      if (display.showHud) {
        const seq = gestureMod.getDirectionSequence(tracker);
        if (tracker.cancelled) {
          arrowsEl.textContent = `${gestureMod.formatArrows(seq)} ×`;
          labelEl.textContent =
            tracker.cancelReason === 'max_directions_exceeded'
              ? '방향 개수 초과 · 취소됨'
              : tracker.cancelReason === 'idle_timeout'
                ? '정지 시간 초과 · 취소됨'
                : '제스처 취소됨';
          hudEl.classList.add('visible', 'cancelled');
        } else {
          const matched = settingsMod.findActionBySequence(settings.bindings, seq);
          arrowsEl.textContent = gestureMod.formatArrows(seq);
          labelEl.textContent = matched ? matched.label : '연결된 동작 없음';
          hudEl.classList.remove('cancelled');
          hudEl.classList.add('visible');
        }
      } else {
        hudEl.classList.remove('visible', 'cancelled');
      }
    }

    return Object.freeze({
      render(tracker, settings) {
        pendingState = { tracker, settings };
        if (rafId !== null) return;
        rafId = win.requestAnimationFrame(() => {
          rafId = null;
          if (pendingState) {
            paint(pendingState.tracker, pendingState.settings);
          }
        });
      },
      clear() {
        pendingState = null;
        if (rafId !== null) {
          win.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (hostEl && hostEl.parentNode) {
          hostEl.parentNode.removeChild(hostEl);
        }
        hostEl = null;
        canvasEl = null;
        hudEl = null;
        arrowsEl = null;
        labelEl = null;
      }
    });
  }

  /**
   * 유효 드래그 동안 iframe이 이동·해제 이벤트를 가져가지 않도록 문서 위를 덮는 투명 막
   * (표시 설정을 모두 꺼도 필요하고 Esc 취소 뒤 버튼 해제까지 유지되므로 오버레이와 수명 분리)
   */
  function createPointerShield(doc) {
    let shieldEl = null;
    return function setShield(active) {
      if (!active) {
        if (shieldEl) shieldEl.remove();
        shieldEl = null;
        return;
      }
      const mountTarget = doc.documentElement || doc.body;
      if (shieldEl || !mountTarget) return;
      shieldEl = doc.createElement('div');
      shieldEl.setAttribute('data-mg-shield', 'true');
      shieldEl.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;inset:0!important;pointer-events:auto!important;z-index:2147483646!important;';
      mountTarget.appendChild(shieldEl);
    };
  }

  function scrollTopLevelDocument(doc, win, actionId) {
    const scroller = doc.scrollingElement || doc.documentElement;
    if (!scroller) return;
    if (actionId === 'scrollTop') {
      win.scrollTo({ top: 0, behavior: 'auto' });
      scroller.scrollTop = 0;
    } else if (actionId === 'scrollBottom') {
      const targetTop = Math.max(0, scroller.scrollHeight - win.innerHeight);
      win.scrollTo({ top: targetTop, behavior: 'auto' });
      scroller.scrollTop = scroller.scrollHeight;
    }
  }

  // Browser Content Script Bootstrap (Top-level HTTP(S) documents only)
  if (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    window === window.top &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
    typeof chrome !== 'undefined' &&
    chrome.storage &&
    chrome.runtime
  ) {
    const overlay = createOverlayRenderer(document, window);
    const controller = createGestureController({
      host: window.location.hostname,
      onRender(tracker, settings) {
        overlay.render(tracker, settings);
      },
      onClearOverlay() {
        overlay.clear();
      },
      onPointerShield: createPointerShield(document),
      onScrollDocument(actionId) {
        scrollTopLevelDocument(document, window, actionId);
      },
      onSendTabAction(actionId) {
        chrome.runtime.sendMessage({ type: 'execute_tab_action', action: actionId }, () => {
          // 서비스 워커 응답 오류(예: 탭 종료 직전)를 웹페이지와 격리
          void chrome.runtime.lastError;
        });
      }
    });

    chrome.storage.local.get([settingsMod.STORAGE_KEY], (result) => {
      if (chrome.runtime.lastError) {
        controller.applySettings(settingsMod.createDefaultSettings());
        return;
      }
      controller.applySettings(result && result[settingsMod.STORAGE_KEY]);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[settingsMod.STORAGE_KEY]) return;
      controller.applySettings(changes[settingsMod.STORAGE_KEY].newValue);
    });

    window.addEventListener('mousedown', (e) => {
      if (e.button === 2) {
        controller.handleMouseDown(e.button, e.clientX, e.clientY);
      }
    }, true);

    window.addEventListener('mousemove', (e) => {
      controller.handleMouseMove(e.clientX, e.clientY, e.buttons);
    }, true);

    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) {
        controller.handleMouseUp(e.button);
      }
    }, true);

    window.addEventListener('contextmenu', (e) => {
      if (controller.consumeContextMenuSuppression()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        controller.cancelByEscape();
      }
    }, true);

    window.addEventListener('blur', () => {
      controller.cancelSession();
    }, true);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        controller.cancelSession();
      }
    }, true);
  }

  const exportsApi = Object.freeze({
    CONTEXT_SUPPRESS_TTL_MS,
    createGestureController
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
