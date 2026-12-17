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

export interface TargetHintPlacementInput {
  targetRect: Rect | null;
  boxSize: Size;
  viewport: Size;
  gap?: number;
  viewportMargin?: number;
}

export interface TargetHintPlacementResult {
  x: number;
  y: number;
  placement: EdgeSide;
}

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

/**
 * Deterministic, oscillation-free placement for an interface hint beside its
 * intended target element. Independent of ATOM's floating canvas coordinates.
 */
export function computeTargetHintPosition(
  input: TargetHintPlacementInput,
): TargetHintPlacementResult {
  const {
    targetRect,
    boxSize,
    viewport,
    gap = 16,
    viewportMargin = 12,
  } = input;

  const boxWidth = Math.min(boxSize.width, Math.max(180, viewport.width - viewportMargin * 2));
  const boxHeight = Math.min(boxSize.height, Math.max(80, viewport.height - viewportMargin * 2));
  const maxX = Math.max(viewportMargin, viewport.width - boxWidth - viewportMargin);
  const maxY = Math.max(viewportMargin, viewport.height - boxHeight - viewportMargin);

  if (!targetRect) {
    return {
      x: clampNumber(viewport.width / 2 - boxWidth / 2, viewportMargin, maxX),
      y: clampNumber(viewport.height * 0.24, viewportMargin, maxY),
      placement: 'top',
    };
  }

  const centerX = targetRect.left + targetRect.width / 2;
  const centerY = targetRect.top + targetRect.height / 2;

  const candidates: Array<{ side: EdgeSide; rawX: number; rawY: number }> = [
    {
      side: 'top',
      rawX: centerX - boxWidth / 2,
      rawY: targetRect.top - boxHeight - gap,
    },
    {
      side: 'bottom',
      rawX: centerX - boxWidth / 2,
      rawY: rectBottom(targetRect) + gap,
    },
    {
      side: 'right',
      rawX: rectRight(targetRect) + gap,
      rawY: centerY - boxHeight / 2,
    },
    {
      side: 'left',
      rawX: targetRect.left - boxWidth - gap,
      rawY: centerY - boxHeight / 2,
    },
  ];

  let best: TargetHintPlacementResult = {
    x: clampNumber(candidates[0].rawX, viewportMargin, maxX),
    y: clampNumber(candidates[0].rawY, viewportMargin, maxY),
    placement: 'top',
  };
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const x = clampNumber(c.rawX, viewportMargin, maxX);
    const y = clampNumber(c.rawY, viewportMargin, maxY);
    const rect: Rect = { left: x, top: y, width: boxWidth, height: boxHeight };
    const overlap = computeRectOverlapArea(rect, targetRect);
    const clampDrift = Math.abs(x - c.rawX) + Math.abs(y - c.rawY);

    if (overlap === 0 && clampDrift === 0) {
      return { x, y, placement: c.side };
    }

    const penalty = overlap * 40 + clampDrift * 4 + i * 10;
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      best = { x, y, placement: c.side };
    }
  }

  return best;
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
    { side: 'right', rawX: atomPos.x + gap, rawY: atomPos.y - boxHeight / 2 },
    { side: 'left', rawX: atomPos.x - boxWidth - gap, rawY: atomPos.y - boxHeight / 2 },
    { side: 'bottom', rawX: atomPos.x - boxWidth / 2, rawY: atomPos.y + gap },
    { side: 'top', rawX: atomPos.x - boxWidth / 2, rawY: atomPos.y - boxHeight - gap },
  ];

  const defaultOrder: EdgeSide[] =
    atomPos.x > viewport.width * 0.56
      ? ['left', 'bottom', 'top', 'right']
      : ['right', 'bottom', 'top', 'left'];

  let best: SpeechBoxPlacementResult | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const x = clampNumber(candidate.rawX, viewportMargin, maxX);
    const y = clampNumber(candidate.rawY, viewportMargin, maxY);
    const candidateRect: Rect = { left: x, top: y, width: boxWidth, height: boxHeight };
    const clampDrift = Math.abs(x - candidate.rawX) + Math.abs(y - candidate.rawY);

    let obstacleOverlap = 0;
    for (const obstacle of obstacleRects) {
      obstacleOverlap += computeRectOverlapArea(candidateRect, obstacle);
    }

    const orderIndex =
      candidate.side === preferredSide ? 0 : defaultOrder.indexOf(candidate.side) + 1;
    const score = obstacleOverlap * 20 + clampDrift * 6 + orderIndex * 28;

    if (score < bestScore) {
      bestScore = score;
      best = {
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

  return (
    best ?? {
      x: clampNumber(atomPos.x + gap, viewportMargin, maxX),
      y: clampNumber(atomPos.y - boxHeight / 2, viewportMargin, maxY),
      placement: 'right',
      pointerOffset: {
        x: clampNumber(atomPos.x - viewportMargin, 16, boxWidth - 16),
        y: clampNumber(atomPos.y - viewportMargin, 16, boxHeight - 16),
      },
    }
  );
}
