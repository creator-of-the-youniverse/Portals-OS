import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rootDir = process.cwd();
const gestureModule = await import(
  pathToFileURL(path.join(rootDir, "lib", "gatewaySignInGesture.ts")).href
);

const {
  createGatewayDesktopGestureTracker,
  createAtLineTripleTapTracker,
  createGatewayMobileGestureCoordinator,
  createMouseShakeDetector,
} = gestureModule;

test("1. Desktop: Left hold alone does NOT trigger Owner Sign In", () => {
  const tracker = createGatewayDesktopGestureTracker();
  const down = tracker.onMouseDown(0, 1000);
  assert.equal(down.trigger, false);
  assert.equal(down.suppressContextMenu, false);
  assert.equal(tracker.isLeftHeld(), true);

  tracker.onMouseUp(0);
  assert.equal(tracker.isLeftHeld(), false);
});

test("2. Desktop: Right-click alone retains normal browser context menu and does NOT trigger Sign In", () => {
  const tracker = createGatewayDesktopGestureTracker();
  const down = tracker.onMouseDown(2, 1000);
  assert.equal(down.trigger, false);
  assert.equal(down.suppressContextMenu, false);

  const ctx = tracker.onContextMenu(0, 1005);
  assert.equal(ctx.trigger, false);
  assert.equal(ctx.preventDefault, false);
});

test("3. Desktop: Right-click before left hold does NOT trigger Sign In", () => {
  const tracker = createGatewayDesktopGestureTracker();
  const rightDown = tracker.onMouseDown(2, 1000);
  assert.equal(rightDown.trigger, false);
  const ctx = tracker.onContextMenu(0, 1005);
  assert.equal(ctx.trigger, false);
  assert.equal(ctx.preventDefault, false);

  const leftDown = tracker.onMouseDown(0, 1100);
  assert.equal(leftDown.trigger, false);
  tracker.onMouseUp(0);
});

test("4. Desktop: Left hold followed by right-click while still held triggers Owner Sign In and suppresses only that contextmenu", () => {
  const tracker = createGatewayDesktopGestureTracker();
  const leftDown = tracker.onMouseDown(0, 1000);
  assert.equal(leftDown.trigger, false);
  assert.equal(tracker.isLeftHeld(), true);

  const rightDown = tracker.onMouseDown(2, 1250);
  assert.equal(rightDown.trigger, true);
  assert.equal(rightDown.suppressContextMenu, true);

  // Subsequent contextmenu from that combined gesture is suppressed without double-triggering
  const ctx = tracker.onContextMenu(1, 1260);
  assert.equal(ctx.trigger, false);
  assert.equal(ctx.preventDefault, true);

  // Next standalone right-click after releasing left behaves normally
  tracker.onMouseUp(0);
  const normalRight = tracker.onMouseDown(2, 2000);
  assert.equal(normalRight.trigger, false);
  const normalCtx = tracker.onContextMenu(0, 2005);
  assert.equal(normalCtx.preventDefault, false);
});

test("5. Desktop: Releasing left before right-click does NOT trigger Sign In", () => {
  const tracker = createGatewayDesktopGestureTracker();
  tracker.onMouseDown(0, 1000);
  tracker.onMouseUp(0);
  assert.equal(tracker.isLeftHeld(), false);

  const rightDown = tracker.onMouseDown(2, 1150);
  assert.equal(rightDown.trigger, false);
  assert.equal(rightDown.suppressContextMenu, false);

  const ctx = tracker.onContextMenu(0, 1155);
  assert.equal(ctx.trigger, false);
  assert.equal(ctx.preventDefault, false);
});

test("6. Mobile: Ordinary taps (single, double, slow taps, or drag) do NOT trigger Sign In", () => {
  const tracker = createAtLineTripleTapTracker();

  // Single tap
  assert.equal(tracker.recordTap(1000, 0), false);
  // Second tap
  assert.equal(tracker.recordTap(1200, 2), false);
  // Third tap too slow (> 700ms window / > 400ms step)
  assert.equal(tracker.recordTap(1750, 1), false);

  // Drag movement (> 24px) resets
  tracker.reset();
  assert.equal(tracker.recordTap(2000, 0), false);
  assert.equal(tracker.recordTap(2150, 0), false);
  assert.equal(tracker.recordTap(2300, 40), false);
});

test("7. Mobile: Triple-tap on @ Line within timing window triggers Owner Sign In", () => {
  const tracker = createAtLineTripleTapTracker();
  assert.equal(tracker.recordTap(1000, 2), false);
  assert.equal(tracker.recordTap(1180, 4), false);
  assert.equal(tracker.recordTap(1360, 3), true);

  // Fourth tap does not immediately re-trigger after reset
  assert.equal(tracker.recordTap(1500, 0), false);
});

test("8. Gateway source preserves no-pill design and starfield/constellation components", () => {
  const appSource = fs.readFileSync(path.join(rootDir, "App.tsx"), "utf8");
  const atLineSource = fs.readFileSync(
    path.join(rootDir, "components", "gateway", "AtLineGateway.tsx"),
    "utf8",
  );
  const desktopSource = fs.readFileSync(
    path.join(rootDir, "components", "Desktop.tsx"),
    "utf8",
  );

  assert.doesNotMatch(appSource, />\s*Owner Sign In\s*</);
  assert.doesNotMatch(appSource, /<OnboardingFlow\b/);
  assert.match(appSource, /<AtomOnboardingTour\b/);
  assert.match(appSource, /createGatewayDesktopGestureTracker/);
  assert.match(appSource, /createGatewayMobileGestureCoordinator/);
  assert.match(appSource, /data-testid="gateway-founding-memberships-link"/);
  assert.match(appSource, /data-testid="gateway-discord-link"/);
  assert.match(appSource, /https:\/\/discord\.gg\/9WyB8n6jM4/);
  assert.match(atLineSource, /data-testid="at-line-container"/);
  assert.match(desktopSource, /Render Favorite Stars as Constellations/);

  const starfieldSource = fs.readFileSync(
    path.join(rootDir, "components", "landing", "YouniverseStarfield.tsx"),
    "utf8",
  );
  assert.match(starfieldSource, /data-testid="younique-stat-card"/);

  const publicSource = fs.readFileSync(
    path.join(rootDir, "components", "PublicYouniverse.tsx"),
    "utf8",
  );
  assert.doesNotMatch(publicSource, /data-testid="atom-youniverse-tour-banner"/);
  assert.match(publicSource, /setInteractiveTourBubble\(/);
  assert.match(publicSource, /data-testid="atom-tour-return-gateway"|actionHref:\s*returnToGatewayUrl/);
});

test("9. Mobile coordinator: @ Line double-tap skips/focuses without triggering Owner Sign In, while screen triple-tap opens Owner Sign In", async () => {
  let doubleTapCount = 0;
  const coordinator = createGatewayMobileGestureCoordinator({
    doubleTapDisambiguationMs: 40,
    onAtLineDoubleTap: () => {
      doubleTapCount += 1;
    },
  });

  // Double-tap on @ Line with no 3rd tap -> fires onAtLineDoubleTap
  assert.equal(coordinator.recordTap({ targetIsAtLine: true, now: 1000 }), "none");
  assert.equal(
    coordinator.recordTap({ targetIsAtLine: true, now: 1120 }),
    "pending_at_line_double",
  );
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(doubleTapCount, 1);

  // Triple-tap on @ Line cancels pending double-tap and triggers Owner Sign In
  assert.equal(coordinator.recordTap({ targetIsAtLine: true, now: 2000 }), "none");
  assert.equal(
    coordinator.recordTap({ targetIsAtLine: true, now: 2100 }),
    "pending_at_line_double",
  );
  assert.equal(
    coordinator.recordTap({ targetIsAtLine: true, now: 2200 }),
    "triple_tap_signin",
  );
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(doubleTapCount, 1);

  // Triple-tap anywhere on screen outside @ Line triggers Owner Sign In
  assert.equal(coordinator.recordTap({ targetIsAtLine: false, now: 3000 }), "none");
  assert.equal(coordinator.recordTap({ targetIsAtLine: false, now: 3120 }), "none");
  assert.equal(
    coordinator.recordTap({ targetIsAtLine: false, now: 3240 }),
    "triple_tap_signin",
  );
});

test("10. Desktop mouse shake detector skips onboarding only on rapid back-and-forth shake", () => {
  const shake = createMouseShakeDetector();

  // Smooth single-direction movement does not trigger
  assert.equal(shake.onMove(100, 100, 1000), false);
  assert.equal(shake.onMove(180, 100, 1050), false);
  assert.equal(shake.onMove(260, 100, 1100), false);
  assert.equal(shake.onMove(340, 100, 1150), false);

  // Rapid direction reversals (>= 4 reversals, >= 180px) triggers shake
  shake.reset();
  assert.equal(shake.onMove(200, 200, 2000), false);
  assert.equal(shake.onMove(260, 200, 2040), false);
  assert.equal(shake.onMove(200, 200, 2080), false);
  assert.equal(shake.onMove(260, 200, 2120), false);
  assert.equal(shake.onMove(200, 200, 2160), false);
  assert.equal(shake.onMove(260, 200, 2200), true);
});
