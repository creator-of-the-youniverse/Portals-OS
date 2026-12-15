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
}

export interface SpeechBoxPlacementResult {
  x: number;
  y: number;
  placement: EdgeSide;
  pointerOffset: Point;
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
  } = input;

  const boxWidth = Math.min(boxSize.width, Math.max(180, viewport.width - viewportMargin * 2));
  const boxHeight = Math.min(boxSize.height, Math.max(80, viewport.height - viewportMargin * 2));

  const maxX = Math.max(viewportMargin, viewport.width - boxWidth - viewportMargin);
  const maxY = Math.max(viewportMargin, viewport.height - boxHeight - viewportMargin);

  const candidates: Array<{ side: EdgeSide; rawX: number; rawY: number }> = [
    {
      side: 'right',
      rawX: atomPos.x + gap,
      rawY: atomPos.y - boxHeight / 2,
    },
    {
      side: 'left',
      rawX: atomPos.x - boxWidth - gap,
      rawY: atomPos.y - boxHeight / 2,
    },
    {
      side: 'bottom',
      rawX: atomPos.x - boxWidth / 2,
      rawY: atomPos.y + gap,
    },
    {
      side: 'top',
      rawX: atomPos.x - boxWidth / 2,
      rawY: atomPos.y - boxHeight - gap,
    },
  ];

  // Auto-bias default horizontal order toward the side with more free viewport space.
  const defaultOrder: EdgeSide[] =
    atomPos.x > viewport.width * 0.56
      ? ['left', 'bottom', 'top', 'right']
      : ['right', 'bottom', 'top', 'left'];

  let bestResult: SpeechBoxPlacementResult | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const x = clampNumber(candidate.rawX, viewportMargin, maxX);
    const y = clampNumber(candidate.rawY, viewportMargin, maxY);

    const candidateRect: Rect = { left: x, top: y, width: boxWidth, height: boxHeight };

    // Penalize clipping displacement needed to fit in viewport.
    const clampDrift =
      Math.abs(x - candidate.rawX) + Math.abs(y - candidate.rawY);

    // Penalize overlapping ATOM's core orb (48x48 zone around atomPos).
    const atomCoreRect: Rect = {
      left: atomPos.x - 22,
      top: atomPos.y - 22,
      width: 44,
      height: 44,
    };
    const atomOverlap = computeRectOverlapArea(candidateRect, atomCoreRect);

    // Penalize overlapping active UI obstacles.
    let obstacleOverlap = 0;
    for (const obstacle of obstacleRects) {
      obstacleOverlap += computeRectOverlapArea(candidateRect, obstacle);
    }

    const orderIndex =
      candidate.side === preferredSide
        ? 0
        : defaultOrder.indexOf(candidate.side) + 1;

    const boxCenterX = x + boxWidth / 2;
    const boxCenterY = y + boxHeight / 2;
    const centerDistance = Math.hypot(boxCenterX - atomPos.x, boxCenterY - atomPos.y);

    const score =
      atomOverlap * 40 +
      obstacleOverlap * 18 +
      clampDrift * 6 +
      centerDistance * 0.35 +
      orderIndex * 24;

    if (score < bestScore) {
      bestScore = score;
      bestResult = {
        x,
        y,
        placement: candidate.side,
        pointerOffset: {
          x: clampNumber(atomPos.x - x, 16, boxWidth - 16),
          y: clampNumber(atomPos.y - y, 16, boxHeight - 16),
        },
      };
    }
  }

  if (bestResult) {
    return bestResult;
  }

  const fallbackX = clampNumber(atomPos.x + gap, viewportMargin, maxX);
  const fallbackY = clampNumber(atomPos.y - boxHeight / 2, viewportMargin, maxY);
  return {
    x: fallbackX,
    y: fallbackY,
    placement: 'right',
    pointerOffset: {
      x: clampNumber(atomPos.x - fallbackX, 16, boxWidth - 16),
      y: clampNumber(atomPos.y - fallbackY, 16, boxHeight - 16),
    },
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
