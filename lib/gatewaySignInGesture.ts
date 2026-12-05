/**
 * Pure gesture state machines for Gateway Owner Sign-In.
 *
 * Desktop contract:
 *   Owner Sign-In activates ONLY when the user holds the left mouse button
 *   (button 0) AND performs a right-click (button 2) while the left button
 *   remains held. Left hold alone, right-click alone, right-click before left
 *   hold, or releasing left before right-click must NOT trigger sign-in, and
 *   normal browser contextmenu behavior must remain intact for right-click alone.
 *
 * Mobile contract:
 *   Owner Sign-In activates on a deliberate triple-tap on the @ Line within
 *   a tight timing window. Ordinary taps and typing must not trigger sign-in.
 */

export interface DesktopGestureMouseDownResult {
  trigger: boolean;
  suppressContextMenu: boolean;
}

export interface DesktopGestureContextMenuResult {
  trigger: boolean;
  preventDefault: boolean;
}

export interface GatewayDesktopGestureTracker {
  onMouseDown: (button: number, now?: number) => DesktopGestureMouseDownResult;
  onMouseUp: (button: number) => void;
  onContextMenu: (buttons?: number, now?: number) => DesktopGestureContextMenuResult;
  reset: () => void;
  isLeftHeld: () => boolean;
}

export function createGatewayDesktopGestureTracker(options?: {
  maxHoldWindowMs?: number;
  contextMenuSuppressionWindowMs?: number;
}): GatewayDesktopGestureTracker {
  const maxHoldWindowMs = options?.maxHoldWindowMs ?? 15_000;
  const contextMenuSuppressionWindowMs = options?.contextMenuSuppressionWindowMs ?? 1_000;

  let leftHeld = false;
  let leftDownAt = 0;
  let triggeredForCurrentHold = false;
  let suppressNextContextMenu = false;
  let lastRightTriggerAt = 0;

  const reset = () => {
    leftHeld = false;
    leftDownAt = 0;
    triggeredForCurrentHold = false;
    suppressNextContextMenu = false;
    lastRightTriggerAt = 0;
  };

  const onMouseDown = (button: number, now: number = Date.now()): DesktopGestureMouseDownResult => {
    if (button === 0) {
      leftHeld = true;
      leftDownAt = now;
      triggeredForCurrentHold = false;
      return { trigger: false, suppressContextMenu: false };
    }

    if (button === 2) {
      const holdIsActive =
        leftHeld &&
        !triggeredForCurrentHold &&
        now - leftDownAt >= 0 &&
        now - leftDownAt <= maxHoldWindowMs;

      if (holdIsActive) {
        triggeredForCurrentHold = true;
        suppressNextContextMenu = true;
        lastRightTriggerAt = now;
        return { trigger: true, suppressContextMenu: true };
      }

      suppressNextContextMenu = false;
      return { trigger: false, suppressContextMenu: false };
    }

    return { trigger: false, suppressContextMenu: false };
  };

  const onMouseUp = (button: number) => {
    if (button === 0) {
      leftHeld = false;
      leftDownAt = 0;
      triggeredForCurrentHold = false;
    }
  };

  const onContextMenu = (
    buttons: number = 0,
    now: number = Date.now(),
  ): DesktopGestureContextMenuResult => {
    if (
      suppressNextContextMenu &&
      now - lastRightTriggerAt >= 0 &&
      now - lastRightTriggerAt <= contextMenuSuppressionWindowMs
    ) {
      suppressNextContextMenu = false;
      return { trigger: false, preventDefault: true };
    }

    // Fallback if a browser/environment fires contextmenu with left button held
    // without a preceding mousedown(2) handled by us.
    const leftStillHeld = leftHeld && (buttons & 1) === 1 && !triggeredForCurrentHold;
    if (leftStillHeld && now - leftDownAt <= maxHoldWindowMs) {
      triggeredForCurrentHold = true;
      return { trigger: true, preventDefault: true };
    }

    suppressNextContextMenu = false;
    return { trigger: false, preventDefault: false };
  };

  return {
    onMouseDown,
    onMouseUp,
    onContextMenu,
    reset,
    isLeftHeld: () => leftHeld,
  };
}

export interface AtLineTripleTapTracker {
  recordTap: (now?: number, movementPx?: number) => boolean;
  reset: () => void;
}

export function createAtLineTripleTapTracker(options?: {
  windowMs?: number;
  maxStepMs?: number;
  maxMovementPx?: number;
}): AtLineTripleTapTracker {
  const windowMs = options?.windowMs ?? 700;
  const maxStepMs = options?.maxStepMs ?? 400;
  const maxMovementPx = options?.maxMovementPx ?? 24;

  let tapTimestamps: number[] = [];

  const reset = () => {
    tapTimestamps = [];
  };

  const recordTap = (now: number = Date.now(), movementPx: number = 0): boolean => {
    if (movementPx > maxMovementPx) {
      reset();
      return false;
    }

    if (tapTimestamps.length > 0) {
      const last = tapTimestamps[tapTimestamps.length - 1];
      if (now - last > maxStepMs || now < last) {
        tapTimestamps = [];
      }
    }

    tapTimestamps.push(now);
    tapTimestamps = tapTimestamps.filter((ts) => now - ts <= windowMs);

    if (tapTimestamps.length >= 3) {
      reset();
      return true;
    }

    return false;
  };

  return {
    recordTap,
    reset,
  };
}

/**
 * Coordinates mobile Gateway gestures without colliding on tap #2:
 *   - 3 taps anywhere on the Gateway screen within the triple-tap window -> Owner Sign-In
 *   - 2 taps on the @ Line (when no 3rd tap arrives within ~260ms) -> focus @ Line & skip onboarding
 */
export interface GatewayMobileGestureCoordinator {
  recordTap: (opts: {
    targetIsAtLine: boolean;
    now?: number;
    movementPx?: number;
  }) => "none" | "triple_tap_signin" | "pending_at_line_double";
  cancelPendingDoubleTap: () => void;
  reset: () => void;
}

export function createGatewayMobileGestureCoordinator(options?: {
  tripleWindowMs?: number;
  maxStepMs?: number;
  maxMovementPx?: number;
  doubleTapDisambiguationMs?: number;
  onAtLineDoubleTap?: () => void;
}): GatewayMobileGestureCoordinator {
  const tripleWindowMs = options?.tripleWindowMs ?? 700;
  const maxStepMs = options?.maxStepMs ?? 400;
  const maxMovementPx = options?.maxMovementPx ?? 24;
  const doubleTapDisambiguationMs = options?.doubleTapDisambiguationMs ?? 260;

  let tapTimestamps: number[] = [];
  let atLineConsecutive = 0;
  let pendingDoubleTimer: ReturnType<typeof setTimeout> | null = null;

  const cancelPendingDoubleTap = () => {
    if (pendingDoubleTimer !== null) {
      clearTimeout(pendingDoubleTimer);
      pendingDoubleTimer = null;
    }
  };

  const reset = () => {
    cancelPendingDoubleTap();
    tapTimestamps = [];
    atLineConsecutive = 0;
  };

  const recordTap = (opts: {
    targetIsAtLine: boolean;
    now?: number;
    movementPx?: number;
  }): "none" | "triple_tap_signin" | "pending_at_line_double" => {
    const now = opts.now ?? Date.now();
    const movementPx = opts.movementPx ?? 0;

    if (movementPx > maxMovementPx) {
      reset();
      return "none";
    }

    if (tapTimestamps.length > 0) {
      const last = tapTimestamps[tapTimestamps.length - 1];
      if (now - last > maxStepMs || now < last) {
        cancelPendingDoubleTap();
        tapTimestamps = [];
        atLineConsecutive = 0;
      }
    }

    tapTimestamps.push(now);
    tapTimestamps = tapTimestamps.filter((ts) => now - ts <= tripleWindowMs);
    atLineConsecutive = opts.targetIsAtLine ? atLineConsecutive + 1 : 0;

    if (tapTimestamps.length >= 3) {
      reset();
      return "triple_tap_signin";
    }

    if (tapTimestamps.length === 2 && atLineConsecutive >= 2) {
      cancelPendingDoubleTap();
      if (options?.onAtLineDoubleTap) {
        const cb = options.onAtLineDoubleTap;
        pendingDoubleTimer = setTimeout(() => {
          pendingDoubleTimer = null;
          tapTimestamps = [];
          atLineConsecutive = 0;
          cb();
        }, doubleTapDisambiguationMs);
      }
      return "pending_at_line_double";
    }

    return "none";
  };

  return {
    recordTap,
    cancelPendingDoubleTap,
    reset,
  };
}

/**
 * Detects a deliberate desktop mouse shake (rapid direction reversals)
 * used to skip Atom's onboarding tour.
 */
export interface MouseShakeDetector {
  onMove: (x: number, y: number, now?: number) => boolean;
  reset: () => void;
}

export function createMouseShakeDetector(options?: {
  windowMs?: number;
  minReversals?: number;
  minTotalTravelPx?: number;
  minStepDeltaPx?: number;
}): MouseShakeDetector {
  const windowMs = options?.windowMs ?? 600;
  const minReversals = options?.minReversals ?? 4;
  const minTotalTravelPx = options?.minTotalTravelPx ?? 180;
  const minStepDeltaPx = options?.minStepDeltaPx ?? 10;

  let lastX: number | null = null;
  let lastY: number | null = null;
  let lastDirX = 0;
  let events: Array<{ ts: number; dist: number; reversal: boolean }> = [];

  const reset = () => {
    lastX = null;
    lastY = null;
    lastDirX = 0;
    events = [];
  };

  const onMove = (x: number, y: number, now: number = Date.now()): boolean => {
    if (lastX === null || lastY === null) {
      lastX = x;
      lastY = y;
      return false;
    }

    const dx = x - lastX;
    const dy = y - lastY;
    lastX = x;
    lastY = y;

    const dist = Math.hypot(dx, dy);
    if (dist < minStepDeltaPx) {
      return false;
    }

    const dirX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : Math.sign(dy);
    const reversal = lastDirX !== 0 && dirX !== 0 && dirX !== lastDirX;
    if (dirX !== 0) {
      lastDirX = dirX;
    }

    events.push({ ts: now, dist, reversal });
    events = events.filter((ev) => now - ev.ts <= windowMs);

    const reversals = events.reduce((acc, ev) => acc + (ev.reversal ? 1 : 0), 0);
    const totalTravel = events.reduce((acc, ev) => acc + ev.dist, 0);

    if (reversals >= minReversals && totalTravel >= minTotalTravelPx) {
      reset();
      return true;
    }

    return false;
  };

  return {
    onMove,
    reset,
  };
}
