(function (root) {
  'use strict';

  const DEFAULT_THRESHOLD_PX = 24;
  const MIN_THRESHOLD_PX = 16;
  const MAX_THRESHOLD_PX = 48;
  const MAX_DIRECTIONS = 4;
  // 직각 전환은 첫 방향보다 엄격하게 본다: 최소 길이 = 임계값 × 배율, 지배축 ≥ 보조축 × 비율
  const TURN_LENGTH_FACTOR = 1.5;
  const TURN_DOMINANCE_RATIO = 1.3;
  const ARROW_MAP = Object.freeze({ U: '↑', D: '↓', L: '←', R: '→' });

  function resolveThresholdPx(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= MIN_THRESHOLD_PX && raw <= MAX_THRESHOLD_PX) {
      return raw;
    }
    return DEFAULT_THRESHOLD_PX;
  }

  function isVertical(dir) {
    return dir === 'U' || dir === 'D';
  }

  function projectOnDirection(dir, dx, dy) {
    if (dir === 'R') return dx;
    if (dir === 'L') return -dx;
    return dir === 'D' ? dy : -dy;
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
      firstLegPx: 0,
      activated: false,
      cancelled: false,
      cancelReason: null
    };
  }

  function feedGesturePoint(tracker, x, y) {
    if (!tracker || tracker.cancelled) return tracker;
    tracker.points.push({ x, y });

    const lastDir = tracker.directions[tracker.directions.length - 1];
    if (tracker.directions.length === 1) {
      tracker.firstLegPx = Math.max(
        tracker.firstLegPx,
        projectOnDirection(lastDir, x - tracker.startX, y - tracker.startY)
      );
    }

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
    const isPerpendicularTurn = Boolean(lastDir) && isVertical(lastDir) !== isVertical(dir);
    const minTurnPx = tracker.thresholdPx * TURN_LENGTH_FACTOR;
    if (
      isPerpendicularTurn &&
      (Math.max(absX, absY) < minTurnPx ||
        Math.max(absX, absY) < Math.min(absX, absY) * TURN_DOMINANCE_RATIO)
    ) {
      // 짧은 꺾임·애매한 사선은 기준점을 유지한 채 추가 이동을 기다린다.
      return tracker;
    }

    tracker.anchorX = x;
    tracker.anchorY = y;
    tracker.activated = true;

    if (lastDir !== dir) {
      if (isPerpendicularTurn && tracker.directions.length === 1 && tracker.firstLegPx < minTurnPx) {
        // 시작 직후의 짧은 흔들림은 방향으로 남기지 않고 실제 방향으로 교체한다.
        tracker.directions[0] = dir;
        tracker.turnNodes[1] = { x, y, dir };
        tracker.firstLegPx = projectOnDirection(dir, x - tracker.startX, y - tracker.startY);
      } else if (tracker.directions.length >= MAX_DIRECTIONS) {
        tracker.cancelled = true;
        tracker.cancelReason = 'max_directions_exceeded';
      } else {
        if (tracker.directions.length === 0) {
          tracker.firstLegPx = projectOnDirection(dir, dx, dy);
        }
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
    TURN_LENGTH_FACTOR,
    TURN_DOMINANCE_RATIO,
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
