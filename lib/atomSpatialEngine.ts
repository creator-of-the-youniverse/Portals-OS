export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export type EdgeSide = 'top' | 'right' | 'bottom' | 'left';

export interface SpeechBoxPlacementInput {
  atomPos: Point;
  boxSize: Size;
  viewport: Size;
  obstacleRects?: Rect[];
  preferredSide?: EdgeSide;
  gap?: number;
  viewportMargin?: number;
  hysteresisMargin?: number;
  fitTolerancePx?: number;
}

export interface SpeechBoxPlacementResult {
  x: number;
  y: number;
  placement: EdgeSide;
  pointerOffset: Point;
  currentSideValid: boolean;
  previousSideForcedOut: boolean;
}

export interface SpeechBoxMotionState {
  x: number;
  y: number;
  placement: EdgeSide;
  lastSideSwitchAt: number;
  initialized: boolean;
}

export interface SpeechBoxStepInput {
  state: SpeechBoxMotionState;
  atomPos: Point;
  boxSize: Size;
  viewport: Size;
  obstacleRects?: Rect[];
  gap?: number;
  viewportMargin?: number;
  now: number;
  reducedMotion?: boolean;
  sideSwitchCooldownMs?: number;
  positionDeadbandPx?: number;
  followLerp?: number;
  sideFlipLerp?: number;
}

export interface SpeechBoxStepResult {
  state: SpeechBoxMotionState;
  changed: boolean;
}

export interface EdgeMagnetInput {
  containerRect: Rect;
  cursorPos: Point;
  viewport: Size;
  margin?: number;
  viewportMargin?: number;
}

export interface GuidedTargetEdgeInput {
  targetRect: Rect;
  viewport: Size;
  margin?: number;
  viewportMargin?: number;
  preferredSide?: EdgeSide;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function rectRight(rect: Rect): number {
  return rect.left + rect.width;
}

export function rectBottom(rect: Rect): number {
  return rect.top + rect.height;
}

export function computeRectOverlapArea(a: Rect, b: Rect): number {
  const overlapX = Math.max(0, Math.min(rectRight(a), rectRight(b)) - Math.max(a.left, b.left));
  const overlapY = Math.max(0, Math.min(rectBottom(a), rectBottom(b)) - Math.max(a.top, b.top));
  return overlapX * overlapY;
}

export function isPointInsideRect(point: Point, rect: Rect, padding = 0): boolean {
  return (
    point.x >= rect.left - padding &&
    point.x <= rectRight(rect) + padding &&
    point.y >= rect.top - padding &&
    point.y <= rectBottom(rect) + padding
  );
}

interface EvaluatedSpeechCandidate {
  side: EdgeSide;
  x: number;
  y: number;
  clampDrift: number;
  atomOverlap: number;
  obstacleOverlap: number;
  rawScore: number;
  pointerOffset: Point;
}

function evaluateSpeechCandidates(input: {
  atomPos: Point;
  boxSize: Size;
  viewport: Size;
  obstacleRects: Rect[];
  gap: number;
  viewportMargin: number;
}): EvaluatedSpeechCandidate[] {
  const { atomPos, boxSize, viewport, obstacleRects, gap, viewportMargin } = input;
  const boxWidth = Math.min(boxSize.width, Math.max(180, viewport.width - viewportMargin * 2));
  const boxHeight = Math.min(boxSize.height, Math.max(80, viewport.height - viewportMargin * 2));
  const maxX = Math.max(viewportMargin, viewport.width - boxWidth - viewportMargin);
  const maxY = Math.max(viewportMargin, viewport.height - boxHeight - viewportMargin);

  const rawSides: Array<{ side: EdgeSide; rawX: number; rawY: number }> = [
    { side: 'right', rawX: atomPos.x + gap, rawY: atomPos.y - boxHeight / 2 },
    { side: 'left', rawX: atomPos.x - boxWidth - gap, rawY: atomPos.y - boxHeight / 2 },
    { side: 'bottom', rawX: atomPos.x - boxWidth / 2, rawY: atomPos.y + gap },
    { side: 'top', rawX: atomPos.x - boxWidth / 2, rawY: atomPos.y - boxHeight - gap },
  ];

  const defaultOrder: EdgeSide[] =
    atomPos.x > viewport.width * 0.56
      ? ['left', 'bottom', 'top', 'right']
      : ['right', 'bottom', 'top', 'left'];

  const atomCoreRect: Rect = {
    left: atomPos.x - 22,
    top: atomPos.y - 22,
    width: 44,
    height: 44,
  };

  return rawSides.map((candidate) => {
    const x = clampNumber(candidate.rawX, viewportMargin, maxX);
    const y = clampNumber(candidate.rawY, viewportMargin, maxY);
    const candidateRect: Rect = { left: x, top: y, width: boxWidth, height: boxHeight };
    const clampDrift = Math.abs(x - candidate.rawX) + Math.abs(y - candidate.rawY);
    const atomOverlap = computeRectOverlapArea(candidateRect, atomCoreRect);

    let obstacleOverlap = 0;
    for (const obstacle of obstacleRects) {
      obstacleOverlap += computeRectOverlapArea(candidateRect, obstacle);
    }

    const centerDistance = Math.hypot(
      x + boxWidth / 2 - atomPos.x,
      y + boxHeight / 2 - atomPos.y,
    );
    const orderIndex = defaultOrder.indexOf(candidate.side);
    const rawScore =
      atomOverlap * 45 +
      obstacleOverlap * 20 +
      clampDrift * 6 +
      centerDistance * 0.35 +
      orderIndex * 28;

    return {
      side: candidate.side,
      x,
      y,
      clampDrift,
      atomOverlap,
      obstacleOverlap,
      rawScore,
      pointerOffset: {
        x: clampNumber(atomPos.x - x, 16, boxWidth - 16),
        y: clampNumber(atomPos.y - y, 16, boxHeight - 16),
      },
    };
  });
}

export function computeSpeechBoxPlacement(
  input: SpeechBoxPlacementInput,
): SpeechBoxPlacementResult {
  const {
    atomPos,
    boxSize,
    viewport,
    obstacleRects = [],
    preferredSide,
    gap = 26,
    viewportMargin = 12,
    hysteresisMargin = 160,
    fitTolerancePx = 18,
  } = input;

  const candidates = evaluateSpeechCandidates({
    atomPos,
    boxSize,
    viewport,
    obstacleRects,
    gap,
    viewportMargin,
  });

  let bestCandidate = candidates[0];
  for (const c of candidates) {
    if (c.rawScore < bestCandidate.rawScore) {
      bestCandidate = c;
    }
  }

  const preferredCandidate = preferredSide
    ? candidates.find((c) => c.side === preferredSide)
    : undefined;

  const isSideValid = (c: EvaluatedSpeechCandidate) =>
    c.atomOverlap === 0 && c.obstacleOverlap === 0 && c.clampDrift <= fitTolerancePx;

  let chosen = bestCandidate;
  let previousSideForcedOut = false;

  if (preferredCandidate) {
    const preferredValid = isSideValid(preferredCandidate);
    previousSideForcedOut =
      preferredCandidate.atomOverlap > 0 ||
      preferredCandidate.obstacleOverlap > 0 ||
      preferredCandidate.clampDrift > fitTolerancePx + 14;

    if (preferredValid) {
      chosen = preferredCandidate;
      previousSideForcedOut = false;
    } else if (
      !previousSideForcedOut &&
      bestCandidate.rawScore + hysteresisMargin >= preferredCandidate.rawScore
    ) {
      chosen = preferredCandidate;
    }
  }

  return {
    x: chosen.x,
    y: chosen.y,
    placement: chosen.side,
    pointerOffset: chosen.pointerOffset,
    currentSideValid: isSideValid(chosen),
    previousSideForcedOut,
  };
}

export function createInitialSpeechBoxMotionState(
  initialSide: EdgeSide = 'right',
): SpeechBoxMotionState {
  return {
    x: 0,
    y: 0,
    placement: initialSide,
    lastSideSwitchAt: 0,
    initialized: false,
  };
}

export function stepSpeechBoxPosition(input: SpeechBoxStepInput): SpeechBoxStepResult {
  const {
    state,
    atomPos,
    boxSize,
    viewport,
    obstacleRects = [],
    gap = 28,
    viewportMargin = 12,
    now,
    reducedMotion = false,
    sideSwitchCooldownMs = 450,
    positionDeadbandPx = 3,
    followLerp = 0.16,
    sideFlipLerp = 0.14,
  } = input;

  if (!state.initialized) {
    const initial = computeSpeechBoxPlacement({
      atomPos,
      boxSize,
      viewport,
      obstacleRects,
      preferredSide: state.placement,
      gap,
      viewportMargin,
    });
    return {
      state: {
        x: initial.x,
        y: initial.y,
        placement: initial.placement,
        lastSideSwitchAt: now,
        initialized: true,
      },
      changed: true,
    };
  }

  const placed = computeSpeechBoxPlacement({
    atomPos,
    boxSize,
    viewport,
    obstacleRects,
    preferredSide: state.placement,
    gap,
    viewportMargin,
  });

  let nextPlacement = placed.placement;
  let targetX = placed.x;
  let targetY = placed.y;
  let nextLastSwitchAt = state.lastSideSwitchAt;

  if (nextPlacement !== state.placement) {
    const inCooldown = now - state.lastSideSwitchAt < sideSwitchCooldownMs;
    if (!placed.previousSideForcedOut && inCooldown) {
      nextPlacement = state.placement;
      const held = evaluateSpeechCandidates({
        atomPos,
        boxSize,
        viewport,
        obstacleRects,
        gap,
        viewportMargin,
      }).find((c) => c.side === state.placement);
      if (held) {
        targetX = held.x;
        targetY = held.y;
      }
    } else {
      nextLastSwitchAt = now;
    }
  }

  const switchedSide = nextPlacement !== state.placement;
  const dist = Math.hypot(targetX - state.x, targetY - state.y);

  if (!switchedSide && dist < positionDeadbandPx) {
    return { state, changed: false };
  }

  let nextX: number;
  let nextY: number;

  if (reducedMotion || dist <= 0.5) {
    nextX = targetX;
    nextY = targetY;
  } else {
    const lerp = switchedSide ? sideFlipLerp : followLerp;
    nextX = state.x + (targetX - state.x) * lerp;
    nextY = state.y + (targetY - state.y) * lerp;
  }

  const visualChanged =
    switchedSide ||
    Math.round(nextX) !== Math.round(state.x) ||
    Math.round(nextY) !== Math.round(state.y);

  return {
    state: {
      x: nextX,
      y: nextY,
      placement: nextPlacement,
      lastSideSwitchAt: nextLastSwitchAt,
      initialized: true,
    },
    changed: visualChanged,
  };
}

export function computeEdgeMagnetPosition(input: EdgeMagnetInput): Point & { side: EdgeSide } {
  const {
    containerRect,
    cursorPos,
    viewport,
    margin = 22,
    viewportMargin = 24,
  } = input;

  const clampedCursorY = clampNumber(
    cursorPos.y,
    containerRect.top + 8,
    Math.max(containerRect.top + 8, rectBottom(containerRect) - 8),
  );
  const clampedCursorX = clampNumber(
    cursorPos.x,
    containerRect.left + 8,
    Math.max(containerRect.left + 8, rectRight(containerRect) - 8),
  );

  const candidates: Array<{ side: EdgeSide; x: number; y: number; room: number }> = [
    {
      side: 'right',
      x: rectRight(containerRect) + margin,
      y: clampedCursorY,
      room: viewport.width - (rectRight(containerRect) + margin),
    },
    {
      side: 'left',
      x: containerRect.left - margin,
      y: clampedCursorY,
      room: containerRect.left - margin,
    },
    {
      side: 'top',
      x: clampedCursorX,
      y: containerRect.top - margin,
      room: containerRect.top - margin,
    },
    {
      side: 'bottom',
      x: clampedCursorX,
      y: rectBottom(containerRect) + margin,
      room: viewport.height - (rectBottom(containerRect) + margin),
    },
  ];

  let best = candidates[0];
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of candidates) {
    const x = clampNumber(candidate.x, viewportMargin, viewport.width - viewportMargin);
    const y = clampNumber(candidate.y, viewportMargin, viewport.height - viewportMargin);

    const insideContainer = isPointInsideRect({ x, y }, containerRect, 8);
    const distFromCursor = Math.hypot(x - cursorPos.x, y - cursorPos.y);
    const roomPenalty = candidate.room < viewportMargin ? -500 : 0;
    const insidePenalty = insideContainer ? -800 : 0;
    // Prefer visible outside edge with comfortable clearance from the cursor.
    const idealDistScore = -Math.abs(distFromCursor - 95);
    const score = roomPenalty + insidePenalty + idealDistScore + Math.min(candidate.room, 180) * 0.25;

    if (score > bestScore) {
      bestScore = score;
      best = { ...candidate, x, y };
    }
  }

  return {
    x: best.x,
    y: best.y,
    side: best.side,
  };
}

export function computeGuidedTargetEdgePosition(
  input: GuidedTargetEdgeInput,
): Point & { side: EdgeSide } {
  const {
    targetRect,
    viewport,
    margin = 24,
    viewportMargin = 28,
    preferredSide,
  } = input;

  const centerX = targetRect.left + targetRect.width / 2;
  const centerY = targetRect.top + targetRect.height / 2;

  const candidates: Array<{ side: EdgeSide; rawX: number; rawY: number; clearance: number }> = [
    {
      side: 'right',
      rawX: rectRight(targetRect) + margin,
      rawY: centerY,
      clearance: viewport.width - (rectRight(targetRect) + margin),
    },
    {
      side: 'left',
      rawX: targetRect.left - margin,
      rawY: centerY,
      clearance: targetRect.left - margin,
    },
    {
      side: 'top',
      rawX: centerX,
      rawY: targetRect.top - margin,
      clearance: targetRect.top - margin,
    },
    {
      side: 'bottom',
      rawX: centerX,
      rawY: rectBottom(targetRect) + margin,
      clearance: viewport.height - (rectBottom(targetRect) + margin),
    },
  ];

  let best: Point & { side: EdgeSide } = {
    x: clampNumber(centerX, viewportMargin, viewport.width - viewportMargin),
    y: clampNumber(targetRect.top - margin, viewportMargin, viewport.height - viewportMargin),
    side: 'top',
  };
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of candidates) {
    const x = clampNumber(candidate.rawX, viewportMargin, viewport.width - viewportMargin);
    const y = clampNumber(candidate.rawY, viewportMargin, viewport.height - viewportMargin);
    const insideTarget = isPointInsideRect({ x, y }, targetRect, 6);
    const drift = Math.abs(x - candidate.rawX) + Math.abs(y - candidate.rawY);
    const preferredBonus = candidate.side === preferredSide ? 80 : 0;

    const score =
      preferredBonus +
      Math.min(candidate.clearance, 160) * 0.5 -
      drift * 2 -
      (insideTarget ? 600 : 0);

    if (score > bestScore) {
      bestScore = score;
      best = { x, y, side: candidate.side };
    }
  }

  return best;
}

export interface FloatingGravityInput {
  baseFloatPos: Point;
  hoveredRect: Rect | null;
  cursorPos: Point;
  viewport: Size;
  gravityStrength?: number;
  edgeClearance?: number;
  viewportMargin?: number;
}

export interface FloatingGravityResult {
  x: number;
  y: number;
  influenced: boolean;
  side: EdgeSide | null;
}

/**
 * Applies a subtle contextual outer-edge gravitational pull while preserving
 * organic floating coordinates and avoiding hard-pinning ATOM inside cards.
 */
export function computeFloatingGravityInfluence(
  input: FloatingGravityInput,
): FloatingGravityResult {
  const {
    baseFloatPos,
    hoveredRect,
    cursorPos,
    viewport,
    gravityStrength = 0.42,
    edgeClearance = 22,
    viewportMargin = 24,
  } = input;

  const maxX = Math.max(viewportMargin, viewport.width - viewportMargin);
  const maxY = Math.max(viewportMargin, viewport.height - viewportMargin);
  const clampedStrength = clampNumber(gravityStrength, 0, 0.85);

  if (!hoveredRect || clampedStrength <= 0.01) {
    return {
      x: clampNumber(baseFloatPos.x, viewportMargin, maxX),
      y: clampNumber(baseFloatPos.y, viewportMargin, maxY),
      influenced: false,
      side: null,
    };
  }

  const edgePoint = computeEdgeMagnetPosition({
    containerRect: hoveredRect,
    cursorPos,
    viewport,
    margin: edgeClearance,
    viewportMargin,
  });

  let x = baseFloatPos.x + (edgePoint.x - baseFloatPos.x) * clampedStrength;
  let y = baseFloatPos.y + (edgePoint.y - baseFloatPos.y) * clampedStrength;

  if (isPointInsideRect({ x, y }, hoveredRect, 6)) {
    if (edgePoint.side === 'left' || edgePoint.side === 'right') {
      x = edgePoint.x;
    } else {
      y = edgePoint.y;
    }
  }

  return {
    x: clampNumber(x, viewportMargin, maxX),
    y: clampNumber(y, viewportMargin, maxY),
    influenced: true,
    side: edgePoint.side,
  };
}
