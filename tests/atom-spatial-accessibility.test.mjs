import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeSpeechBoxPlacement,
  createInitialSpeechBoxMotionState,
  stepSpeechBoxPosition,
  computeEdgeMagnetPosition,
  computeGuidedTargetEdgePosition,
  computeFloatingGravityInfluence,
  computeRectOverlapArea,
  isPointInsideRect,
} from "../lib/atomSpatialEngine.ts";
import {
  ATOM_HOVER_INTENT_MS,
  ATOM_LEAVE_GRACE_MS,
  ATOM_FADE_IN_MS,
  ATOM_FADE_OUT_MS,
  shouldKeepContextualBubbleVisible,
  shouldCancelPendingHide,
} from "../lib/atomSpeechLifecycle.ts";
import {
  resolveElementContext,
  formatElementExplanation,
} from "../lib/atomMetadata.ts";
import { createAtomCommentaryController } from "../lib/atomInteractionState.ts";
import {
  DEFAULT_ATOM_PREFERENCES,
  loadAtomPreferences,
  saveAtomPreferences,
} from "../lib/atomPreferences.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

test("1. computeSpeechBoxPlacement anchors near ATOM, avoids obstacles, and clamps within viewport", () => {
  const viewport = { width: 1280, height: 720 };
  const boxSize = { width: 320, height: 140 };

  // Right-edge ATOM flips speech box to the left side and keeps it fully visible inside viewport.
  const rightEdge = computeSpeechBoxPlacement({
    atomPos: { x: 1230, y: 360 },
    boxSize,
    viewport,
  });
  assert.ok(rightEdge.x >= 12);
  assert.ok(rightEdge.x + boxSize.width <= viewport.width - 12);
  assert.ok(rightEdge.y >= 12 && rightEdge.y + boxSize.height <= viewport.height - 12);
  assert.equal(rightEdge.placement, "left");

  // Obstacle directly to the right causes placement away from the obstacle.
  const obstacle = { left: 420, top: 280, width: 340, height: 180 };
  const withObstacle = computeSpeechBoxPlacement({
    atomPos: { x: 390, y: 360 },
    boxSize,
    viewport,
    obstacleRects: [obstacle],
  });
  const overlap = computeRectOverlapArea(
    { left: withObstacle.x, top: withObstacle.y, width: boxSize.width, height: boxSize.height },
    obstacle,
  );
  assert.equal(overlap, 0, "speech box must not overlap active obstacle");
});

test("2. computeEdgeMagnetPosition places ATOM outside container perimeter and away from cursor", () => {
  const viewport = { width: 1280, height: 720 };
  const containerRect = { left: 400, top: 220, width: 360, height: 220 };
  const cursorPos = { x: 520, y: 320 };

  const magnet = computeEdgeMagnetPosition({
    containerRect,
    cursorPos,
    viewport,
  });

  const insideContainer =
    magnet.x >= containerRect.left &&
    magnet.x <= containerRect.left + containerRect.width &&
    magnet.y >= containerRect.top &&
    magnet.y <= containerRect.top + containerRect.height;

  assert.equal(insideContainer, false, "ATOM must gravitate outside interactive container bounds");
  assert.ok(magnet.x >= 24 && magnet.x <= viewport.width - 24);
  assert.ok(magnet.y >= 24 && magnet.y <= viewport.height - 24);
  assert.ok(Math.hypot(magnet.x - cursorPos.x, magnet.y - cursorPos.y) >= 40);
});

test("3. computeGuidedTargetEdgePosition chooses a non-overlapping perimeter edge for tour beats", () => {
  const viewport = { width: 390, height: 844 };
  const targetRect = { left: 45, top: 380, width: 300, height: 52 };

  const guided = computeGuidedTargetEdgePosition({
    targetRect,
    viewport,
  });

  const insideTarget =
    guided.x >= targetRect.left &&
    guided.x <= targetRect.left + targetRect.width &&
    guided.y >= targetRect.top &&
    guided.y <= targetRect.top + targetRect.height;

  assert.equal(insideTarget, false, "guided position must rest beside, not over, target element");
  assert.ok(guided.x >= 28 && guided.x <= viewport.width - 28);
  assert.ok(guided.y >= 28 && guided.y <= viewport.height - 28);
});

test("4. resolveElementContext & formatElementExplanation expose structured state and never invent missing metadata", () => {
  const atLine = resolveElementContext({
    atomId: "gateway-at-line",
    tagName: "INPUT",
    invalid: true,
    errorMessage: "Handle must be at least 3 characters.",
  });
  assert.ok(atLine);
  assert.equal(atLine.source, "registry");
  assert.equal(atLine.errorState, "Handle must be at least 3 characters.");
  assert.match(formatElementExplanation(atLine, "error"), /Handle must be at least 3 characters\./);

  const semanticOnly = resolveElementContext({
    tagName: "BUTTON",
    ariaLabel: "Open Starfield Explorer",
    busy: true,
  });
  assert.ok(semanticOnly);
  assert.equal(semanticOnly.source, "semantic");
  assert.match(formatElementExplanation(semanticOnly, "focus"), /updating right now/);

  // Empty/unlabeled generic node must NOT cause invented explanations.
  const mystery = resolveElementContext({ tagName: "DIV" });
  assert.equal(mystery, null);
});

test("5. createAtomCommentaryController deduplicates, throttles passive chatter, and prioritizes errors", () => {
  const ctrl = createAtomCommentaryController({ minIntervalMs: 1800, sameElementCooldownMs: 9000 });

  // Minimal frequency suppresses passive hover/proximity
  assert.equal(
    ctrl.shouldSpeak({
      elementKey: "gateway-discord-link",
      kind: "hover",
      stateSignature: "gateway-discord-link|d:0|b:0|e:",
      frequency: "minimal",
      now: 1000,
    }).speak,
    false,
  );

  // Balanced allows focus and records it
  const firstFocus = {
    elementKey: "gateway-at-line",
    kind: "focus",
    stateSignature: "gateway-at-line|d:0|b:0|e:",
    frequency: "balanced",
    now: 2000,
  };
  assert.equal(ctrl.shouldSpeak(firstFocus).speak, true);
  ctrl.markSpoken(firstFocus);

  // Identical repeat is suppressed as duplicate
  assert.equal(
    ctrl.shouldSpeak({ ...firstFocus, now: 2500 }).reason,
    "duplicate",
  );

  // Hover on a different element within 1800ms cooldown is suppressed
  assert.equal(
    ctrl.shouldSpeak({
      elementKey: "gateway-founding-link",
      kind: "hover",
      stateSignature: "gateway-founding-link|d:0|b:0|e:",
      frequency: "balanced",
      now: 2600,
    }).reason,
    "cooldown",
  );

  // Keyboard focus on a different element within 150ms debounce is throttled, but >150ms is allowed
  assert.equal(
    ctrl.shouldSpeak({
      elementKey: "gateway-founding-link",
      kind: "focus",
      stateSignature: "gateway-founding-link|d:0|b:0|e:",
      frequency: "balanced",
      now: 2080,
    }).reason,
    "cooldown",
  );
  assert.equal(
    ctrl.shouldSpeak({
      elementKey: "gateway-founding-link",
      kind: "focus",
      stateSignature: "gateway-founding-link|d:0|b:0|e:",
      frequency: "balanced",
      now: 2250,
    }).reason,
    "allowed",
  );

  // ...while validation errors are prioritized immediately
  assert.equal(
    ctrl.shouldSpeak({
      elementKey: "gateway-at-line",
      kind: "error",
      stateSignature: "gateway-at-line|d:0|b:0|e:Invalid",
      frequency: "balanced",
      now: 2650,
    }).speak,
    true,
  );
});

test("6. loadAtomPreferences & saveAtomPreferences persist preferences safely with muted voice default", () => {
  const map = new Map();
  const mockStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };

  assert.equal(DEFAULT_ATOM_PREFERENCES.voiceMuted, true);

  // Corrupted storage falls back cleanly
  mockStorage.setItem("portals_atom_accessibility_prefs_v1", "{bad-json");
  const fallback = loadAtomPreferences(mockStorage);
  assert.equal(fallback.enabled, true);
  assert.equal(fallback.voiceMuted, true);

  saveAtomPreferences(
    {
      ...DEFAULT_ATOM_PREFERENCES,
      movementPaused: true,
      frequency: "detailed",
    },
    mockStorage,
  );
  const reloaded = loadAtomPreferences(mockStorage);
  assert.equal(reloaded.movementPaused, true);
  assert.equal(reloaded.frequency, "detailed");
});

test("7. Static accessibility & single-speech-box source invariants hold across components", () => {
  const flowingSource = fs.readFileSync(
    path.join(rootDir, "components", "FlowingLight.tsx"),
    "utf8",
  );
  assert.match(flowingSource, /data-testid="atom-speech-box"/);
  assert.match(flowingSource, /aria-live="polite"/);
  assert.doesNotMatch(flowingSource, /handleMobileTapCapture/);
  assert.doesNotMatch(flowingSource, /generateOneAiHint/);
  assert.doesNotMatch(flowingSource, /chatMessages\.map/);

  const publicSource = fs.readFileSync(
    path.join(rootDir, "components", "PublicYouniverse.tsx"),
    "utf8",
  );
  assert.doesNotMatch(publicSource, /data-testid="atom-youniverse-tour-banner"/);

  const cssSource = fs.readFileSync(path.join(rootDir, "index.css"), "utf8");
  assert.match(cssSource, /:focus-visible/);
  assert.match(cssSource, /\.skip-to-main/);
  assert.match(cssSource, /\.atom-speech-surface/);
  assert.match(cssSource, /prefers-reduced-motion:\s*reduce/);

  const appSource = fs.readFileSync(path.join(rootDir, "App.tsx"), "utf8");
  assert.match(appSource, /<AtomAccessibilityControls/);
  assert.match(appSource, /className="skip-to-main"/);
  assert.match(appSource, /<main id="main-content"/);
});

test("8. Regression guards: restored ATOM identity, dialog LIFO stack, landmark separation, and focus exemptions", () => {
  const flowingSource = fs.readFileSync(
    path.join(rootDir, "components", "FlowingLight.tsx"),
    "utf8",
  );
  assert.match(flowingSource, /mixBlendMode:\s*'difference'/);
  assert.match(flowingSource, /visualOnly\s*=\s*false/);
  assert.match(flowingSource, /MessageSquareText/);
  assert.match(flowingSource, /min-w-\[32px\]/);
  assert.doesNotMatch(flowingSource, /ctx\.shadowBlur/);
  assert.doesNotMatch(flowingSource, /!el\.validity\.valid/);
  assert.doesNotMatch(flowingSource, /pointerDotRef/);
  assert.doesNotMatch(flowingSource, /if\s*\(effectiveReducedInitial\)/);
  assert.match(flowingSource, /computeFloatingGravityInfluence/);

  const dialogHookSource = fs.readFileSync(
    path.join(rootDir, "hooks", "useAccessibleDialog.ts"),
    "utf8",
  );
  assert.match(dialogHookSource, /activeDialogStack/);
  assert.match(dialogHookSource, /stopImmediatePropagation/);

  const menuSource = fs.readFileSync(
    path.join(rootDir, "components", "landing", "StarfieldContextMenu.tsx"),
    "utf8",
  );
  assert.match(menuSource, /useAccessibleDialog/);

  const tourSource = fs.readFileSync(
    path.join(rootDir, "components", "gateway", "AtomOnboardingTour.tsx"),
    "utf8",
  );
  assert.match(tourSource, /wasTourActiveRef/);
  assert.doesNotMatch(tourSource, /double-tap confirms/);

  const publicSource = fs.readFileSync(
    path.join(rootDir, "components", "PublicYouniverse.tsx"),
    "utf8",
  );
  assert.match(publicSource, /overflow-y-auto/);
  assert.doesNotMatch(publicSource, /<div data-atom-id="public-youniverse-bridge">/);

  const bridgeSource = fs.readFileSync(
    path.join(rootDir, "components", "SovereignBridgeOrb.tsx"),
    "utf8",
  );
  assert.match(bridgeSource, /data-atom-id="public-youniverse-bridge"/);

  const loginModalSource = fs.readFileSync(
    path.join(rootDir, "components", "gateway", "OwnerLoginModal.tsx"),
    "utf8",
  );
  assert.match(loginModalSource, /bg-emerald-700/);
  assert.match(loginModalSource, /bg-cyan-700/);
  assert.match(loginModalSource, /aria-errormessage/);

  const ctrl = createAtomCommentaryController({ minIntervalMs: 1800, sameElementCooldownMs: 9000 });
  const a = {
    elementKey: "gateway-at-line",
    kind: "focus",
    stateSignature: "gateway-at-line|d:0|b:0|e:",
    frequency: "balanced",
    now: 1000,
  };
  assert.equal(ctrl.shouldSpeak(a).speak, true);
  ctrl.markSpoken(a);
  // Distinct element focused 300ms later is NOT blocked by 1800ms hover cooldown.
  const b = {
    elementKey: "starfield-explorer-btn",
    kind: "focus",
    stateSignature: "starfield-explorer-btn|d:0|b:0|e:",
    frequency: "balanced",
    now: 1300,
  };
  assert.equal(ctrl.shouldSpeak(b).speak, true);
});

test("9. computeFloatingGravityInfluence applies subtle outer-edge pull without pinning or trapping", () => {
  const viewport = { width: 1280, height: 720 };
  const hoveredCard = { left: 420, top: 220, width: 320, height: 220 };
  const baseFloatPos = { x: 180, y: 160 };
  const cursorPos = { x: 460, y: 310 };

  // Unhovered: unrestricted free-floating
  const unhovered = computeFloatingGravityInfluence({
    baseFloatPos,
    hoveredRect: null,
    cursorPos,
    viewport,
  });
  assert.equal(unhovered.influenced, false);
  assert.equal(unhovered.side, null);
  assert.equal(unhovered.x, baseFloatPos.x);
  assert.equal(unhovered.y, baseFloatPos.y);

  // Hovered: pulls modestly toward nearest outer edge, never pins to 100%, never inside card
  const edgeTarget = computeEdgeMagnetPosition({
    containerRect: hoveredCard,
    cursorPos,
    viewport,
    margin: 24,
    viewportMargin: 24,
  });
  const hovered = computeFloatingGravityInfluence({
    baseFloatPos,
    hoveredRect: hoveredCard,
    cursorPos,
    viewport,
    gravityStrength: 0.42,
    edgeClearance: 24,
    viewportMargin: 24,
  });
  assert.equal(hovered.influenced, true);
  assert.ok(hovered.x > baseFloatPos.x && hovered.x < edgeTarget.x, "should pull partway toward outer edge without pinning");
  assert.equal(isPointInsideRect({ x: hovered.x, y: hovered.y }, hoveredCard, 6), false);

  // Leaving element restores unrestricted float immediately when strength returns to 0
  const released = computeFloatingGravityInfluence({
    baseFloatPos,
    hoveredRect: hoveredCard,
    cursorPos,
    viewport,
    gravityStrength: 0,
  });
  assert.equal(released.influenced, false);
  assert.equal(released.x, baseFloatPos.x);
  assert.equal(released.y, baseFloatPos.y);
});

test("10. Speech card placement hysteresis & motion stabilizer prevent left-right oscillation", () => {
  const viewport = { width: 1280, height: 720 };
  const boxSize = { width: 310, height: 120 };
  const obstacle = { left: 420, top: 220, width: 320, height: 220 };

  // Simulate ATOM oscillating gently along the right edge of a hovered card over 60 frames.
  let state = createInitialSpeechBoxMotionState("right");
  const placements = new Set();
  for (let i = 0; i < 60; i++) {
    const atomPos = {
      x: 766 + Math.cos(i * 0.25) * 14,
      y: 320 + Math.sin(i * 0.2) * 16,
    };
    const step = stepSpeechBoxPosition({
      state,
      atomPos,
      boxSize,
      viewport,
      obstacleRects: [obstacle],
      now: 1000 + i * 16,
    });
    state = step.state;
    placements.add(state.placement);
  }
  assert.equal(placements.size, 1, "gentle ATOM floating must not trigger left-right side switches");

  // Sub-deadband micro-movement (<3px) returns changed=false without touching transforms.
  const settled = stepSpeechBoxPosition({
    state,
    atomPos: { x: state.x - 28 + 1.2, y: state.y + boxSize.height / 2 + 1.0 },
    boxSize,
    viewport,
    obstacleRects: [],
    now: 5000,
    reducedMotion: true,
  });
  const microMove = stepSpeechBoxPosition({
    state: settled.state,
    atomPos: { x: settled.state.x - 28 + 0.8, y: settled.state.y + boxSize.height / 2 + 0.8 },
    boxSize,
    viewport,
    obstacleRects: [],
    now: 5016,
  });
  assert.equal(microMove.changed, false);

  // Moving near the right viewport edge forces one clean non-clipping flip to 'left'.
  const edgeFlip = computeSpeechBoxPlacement({
    atomPos: { x: 1220, y: 340 },
    boxSize,
    viewport,
    preferredSide: "right",
    gap: 28,
    viewportMargin: 12,
  });
  assert.equal(edgeFlip.placement, "left");
  assert.equal(edgeFlip.previousSideForcedOut, true);
  assert.ok(edgeFlip.x + boxSize.width <= viewport.width - 12);

  // reducedMotion snaps immediately instead of lerping.
  const snapped = stepSpeechBoxPosition({
    state: settled.state,
    atomPos: { x: 220, y: 200 },
    boxSize,
    viewport,
    obstacleRects: [],
    now: 6000,
    reducedMotion: true,
  });
  const directTarget = computeSpeechBoxPlacement({
    atomPos: { x: 220, y: 200 },
    boxSize,
    viewport,
    preferredSide: settled.state.placement,
    gap: 28,
    viewportMargin: 12,
  });
  assert.equal(snapped.state.x, directTarget.x);
  assert.equal(snapped.state.y, directTarget.y);
});

test("11. Context-bound speech lifecycle fades out on leave, retains on focus/card engagement, and wires FlowingLight", () => {
  assert.ok(ATOM_HOVER_INTENT_MS >= 180 && ATOM_HOVER_INTENT_MS <= 300);
  assert.ok(ATOM_LEAVE_GRACE_MS <= 250 && ATOM_FADE_IN_MS <= 250 && ATOM_FADE_OUT_MS <= 250);

  // Hover stays alive while hovered, fades out once pointer leaves and element isn't focused.
  assert.equal(
    shouldKeepContextualBubbleVisible({
      bindingMode: "hover",
      sourceConnected: true,
      isHoveringSource: true,
      isFocusingSource: false,
      isInteractingWithSpeechCard: false,
    }),
    true,
  );
  assert.equal(
    shouldKeepContextualBubbleVisible({
      bindingMode: "hover",
      sourceConnected: true,
      isHoveringSource: false,
      isFocusingSource: false,
      isInteractingWithSpeechCard: false,
    }),
    false,
  );

  // Keyboard focus keeps commentary visible even when pointer is elsewhere.
  assert.equal(
    shouldKeepContextualBubbleVisible({
      bindingMode: "focus",
      sourceConnected: true,
      isHoveringSource: false,
      isFocusingSource: true,
      isInteractingWithSpeechCard: false,
    }),
    true,
  );

  // Interacting directly with the speech card pauses hide timers.
  assert.equal(
    shouldKeepContextualBubbleVisible({
      bindingMode: "hover",
      sourceConnected: true,
      isHoveringSource: false,
      isFocusingSource: false,
      isInteractingWithSpeechCard: true,
    }),
    true,
  );
  assert.equal(shouldCancelPendingHide("card-1", "card-1", false), true);
  assert.equal(shouldCancelPendingHide("card-1", "card-2", false), false);
  assert.equal(shouldCancelPendingHide("card-1", "card-2", true), true);

  // Verify FlowingLight uses stepSpeechBoxPosition, data-phase, and lifecycle helpers instead of 8s hover linger.
  const flowingSource = fs.readFileSync(
    path.join(rootDir, "components", "FlowingLight.tsx"),
    "utf8",
  );
  assert.match(flowingSource, /stepSpeechBoxPosition/);
  assert.match(flowingSource, /shouldKeepContextualBubbleVisible/);
  assert.match(flowingSource, /data-phase=\{boxPhase\}/);
  assert.doesNotMatch(flowingSource, /ttlMs:\s*effectiveKind === 'error' \? 11000 : 8000/);

  const cssSource = fs.readFileSync(path.join(rootDir, "index.css"), "utf8");
  assert.match(cssSource, /\.atom-speech-box\[data-phase="exiting"\]/);
});
