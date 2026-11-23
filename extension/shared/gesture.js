(function (root) {
  'use strict';

  const DEFAULT_THRESHOLD_PX = 24;
  const MIN_THRESHOLD_PX = 16;
  const MAX_THRESHOLD_PX = 48;
  const MAX_DIRECTIONS = 4;
  const ARROW_MAP = Object.freeze({ U: '↑', D: '↓', L: '←', R: '→' });

  function resolveThresholdPx(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= MIN_THRESHOLD_PX && raw <= MAX_THRESHOLD_PX) {
      return raw;
    }
    return DEFAULT_THRESHOLD_PX;
  }

  function createGestureTracker(startX, startY, options) {
    const thresholdPx = resolveThresholdPx(options && options.thresholdPx);
    return {
      startX,
      startY,
      anchorX: startX,
      anchorY: startY,
      thresholdPx,
      points: [{ x: startX, y: startY }],
      turnNodes: [{ x: startX, y: startY }],
      directions: [],
      activated: false,
      cancelled: false,
      cancelReason: null
    };
  }

  function feedGesturePoint(tracker, x, y) {
    if (!tracker || tracker.cancelled) return tracker;
    tracker.points.push({ x, y });

    const dx = x - tracker.anchorX;
    const dy = y - tracker.anchorY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (Math.max(absX, absY) < tracker.thresholdPx) {
      return tracker;
    }
    // 지배축 동률은 추가 이동을 기다린다.
    if (absX === absY) {
      return tracker;
    }

    const dir = absX > absY ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U');
    tracker.anchorX = x;
    tracker.anchorY = y;
    tracker.activated = true;

    const lastDir = tracker.directions[tracker.directions.length - 1];
    if (lastDir !== dir) {
      if (tracker.directions.length >= MAX_DIRECTIONS) {
        tracker.cancelled = true;
        tracker.cancelReason = 'max_directions_exceeded';
      } else {
        tracker.directions.push(dir);
        tracker.turnNodes.push({ x, y, dir });
      }
    }
    return tracker;
  }

  function getDirectionSequence(tracker) {
    if (!tracker || !Array.isArray(tracker.directions)) return '';
    return tracker.directions.join('');
  }

  function formatArrows(sequence) {
    if (typeof sequence !== 'string' || !sequence) return '';
    return sequence.split('').map((ch) => ARROW_MAP[ch] || ch).join('');
  }

  const api = Object.freeze({
    DEFAULT_THRESHOLD_PX,
    MIN_THRESHOLD_PX,
    MAX_THRESHOLD_PX,
    MAX_DIRECTIONS,
    ARROW_MAP,
    createGestureTracker,
    feedGesturePoint,
    getDirectionSequence,
    formatArrows
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.PBMouseGesturesShared = root.PBMouseGesturesShared || {};
  root.PBMouseGesturesShared.gesture = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
