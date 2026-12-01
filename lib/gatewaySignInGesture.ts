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
