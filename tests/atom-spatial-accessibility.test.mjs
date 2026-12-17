import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeSpeechBoxPlacement,
  computeTargetHintPosition,
  computeRectOverlapArea,
} from "../lib/atomSpatialEngine.ts";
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
import {
  ATOM_HOVER_INTENT_MS,
  ATOM_LEAVE_GRACE_MS,
  ATOM_FADE_IN_MS,
  ATOM_FADE_OUT_MS,
  shouldKeepContextualBubbleVisible,
  shouldCancelPendingHide,
} from "../lib/atomSpeechLifecycle.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

test("1. computeSpeechBoxPlacement anchors cleanly, avoids obstacles, and clamps within viewport", () => {
  const viewport = { width: 1280, height: 720 };
  const boxSize = { width: 320, height: 140 };

  const rightEdge = computeSpeechBoxPlacement({
    atomPos: { x: 1230, y: 360 },
    boxSize,
    viewport,
  });
  assert.ok(rightEdge.x >= 12);
  assert.ok(rightEdge.x + boxSize.width <= viewport.width - 12);
  assert.ok(rightEdge.y >= 12 && rightEdge.y + boxSize.height <= viewport.height - 12);
  assert.equal(rightEdge.placement, "left");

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

test("2. computeTargetHintPosition places hints consistently beside their target without oscillation", () => {
  const viewport = { width: 1280, height: 800 };
  const boxSize = { width: 310, height: 112 };

  // Null target centers calmly in upper viewport.
  const centered = computeTargetHintPosition({
    targetRect: null,
    boxSize,
    viewport,
  });
  assert.ok(centered.x >= 12 && centered.x + boxSize.width <= viewport.width - 12);
  assert.equal(centered.placement, "top");

  // Mid-screen target prefers top placement with zero overlap and identical repeated results.
  const target = { left: 440, top: 340, width: 400, height: 56 };
  const first = computeTargetHintPosition({ targetRect: target, boxSize, viewport });
  const second = computeTargetHintPosition({ targetRect: target, boxSize, viewport });
  assert.deepEqual(first, second, "hint position must be deterministic and never oscillate");
  assert.equal(first.placement, "top");
  assert.equal(
    computeRectOverlapArea({ left: first.x, top: first.y, width: boxSize.width, height: boxSize.height }, target),
    0,
  );
});

test("3. computeTargetHintPosition flips cleanly away from top/right/bottom viewport edges without clipping", () => {
  const viewport = { width: 390, height: 844 };
  const boxSize = { width: 310, height: 112 };

  // Target pinned at top edge cannot place above -> chooses bottom cleanly.
  const topEdgeTarget = { left: 40, top: 16, width: 300, height: 48 };
  const fromTop = computeTargetHintPosition({ targetRect: topEdgeTarget, boxSize, viewport });
  assert.equal(fromTop.placement, "bottom");
  assert.ok(fromTop.y >= topEdgeTarget.top + topEdgeTarget.height);
  assert.ok(fromTop.x >= 12 && fromTop.x + boxSize.width <= viewport.width - 12);

  // Target pinned near bottom edge -> chooses top without clipping below viewport.
  const bottomEdgeTarget = { left: 40, top: 760, width: 300, height: 52 };
  const fromBottom = computeTargetHintPosition({ targetRect: bottomEdgeTarget, boxSize, viewport });
  assert.equal(fromBottom.placement, "top");
  assert.ok(fromBottom.y >= 12 && fromBottom.y + boxSize.height <= viewport.height - 12);
  assert.equal(
    computeRectOverlapArea(
      { left: fromBottom.x, top: fromBottom.y, width: boxSize.width, height: boxSize.height },
      bottomEdgeTarget,
    ),
    0,
  );
});

test("4. resolveElementContext & formatElementExplanation suppress obvious controls and keep hints useful", () => {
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

  const busyButton = resolveElementContext({
    tagName: "BUTTON",
    ariaLabel: "Verify Sign-In",
    busy: true,
  });
  assert.ok(busyButton);
  assert.equal(busyButton.source, "semantic");
  assert.match(formatElementExplanation(busyButton, "focus"), /updating right now/);

  const explicitHintEl = resolveElementContext({
    tagName: "FORM",
    atomHint: "Type any @handle to enter or claim yours",
  });
  assert.ok(explicitHintEl);
  const formatted = formatElementExplanation(explicitHintEl, "hover");
  assert.equal(formatted, "Type any @handle to enter or claim yours");
  assert.doesNotMatch(formatted, /Interactive control|Activate control|Open destination|Text entry for/);

  // Obvious or unlabeled elements must say nothing (return null).
  assert.equal(resolveElementContext({ tagName: "BUTTON", textContent: "OK" }), null);
  assert.equal(resolveElementContext({ tagName: "BUTTON", ariaLabel: "Close" }), null);
  assert.equal(resolveElementContext({ tagName: "A", textContent: "Discord" }), null);
  assert.equal(resolveElementContext({ tagName: "INPUT", ariaLabel: "Email" }), null);
  assert.equal(resolveElementContext({ tagName: "DIV" }), null);
});

test("5. createAtomCommentaryController deduplicates, throttles passive chatter, and prioritizes errors", () => {
  const ctrl = createAtomCommentaryController({ minIntervalMs: 1800, sameElementCooldownMs: 9000 });

  assert.equal(
    ctrl.shouldSpeak({
      elementKey: "gateway-founding-link",
      kind: "hover",
      stateSignature: "gateway-founding-link|d:0|b:0|e:",
      frequency: "minimal",
      now: 1000,
    }).speak,
    false,
  );

  const firstFocus = {
    elementKey: "gateway-at-line",
    kind: "focus",
    stateSignature: "gateway-at-line|d:0|b:0|e:",
    frequency: "balanced",
    now: 2000,
  };
  assert.equal(ctrl.shouldSpeak(firstFocus).speak, true);
  ctrl.markSpoken(firstFocus);

  assert.equal(ctrl.shouldSpeak({ ...firstFocus, now: 2500 }).reason, "duplicate");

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

test("8. Regression guards: original ATOM visuals, independent floating, LIFO dialog stack, and landmarks", () => {
  const flowingSource = fs.readFileSync(
    path.join(rootDir, "components", "FlowingLight.tsx"),
    "utf8",
  );
  assert.match(flowingSource, /mixBlendMode:\s*'difference'/);
  assert.match(flowingSource, /visualOnly\s*=\s*false/);
  assert.match(flowingSource, /MessageSquareText/);
  assert.match(flowingSource, /min-w-\[32px\]/);
  assert.match(flowingSource, /computeTargetHintPosition/);
  assert.doesNotMatch(flowingSource, /ctx\.shadowBlur/);
  assert.doesNotMatch(flowingSource, /!el\.validity\.valid/);
  assert.doesNotMatch(flowingSource, /pointerDotRef/);
  assert.doesNotMatch(flowingSource, /computeFloatingGravityInfluence/);
  assert.doesNotMatch(flowingSource, /stepSpeechBoxPosition/);
  assert.doesNotMatch(flowingSource, /onPointerMove/);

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
});

test("9. Context-bound hint lifecycle fades out on leave, retains on focus/engagement, and wires FlowingLight", () => {
  assert.ok(ATOM_HOVER_INTENT_MS >= 180 && ATOM_HOVER_INTENT_MS <= 300);
  assert.ok(ATOM_LEAVE_GRACE_MS <= 250 && ATOM_FADE_IN_MS <= 250 && ATOM_FADE_OUT_MS <= 250);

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

  const flowingSource = fs.readFileSync(
    path.join(rootDir, "components", "FlowingLight.tsx"),
    "utf8",
  );
  assert.match(flowingSource, /computeTargetHintPosition/);
  assert.match(flowingSource, /shouldKeepContextualBubbleVisible/);
  assert.match(flowingSource, /data-phase=\{boxPhase\}/);
  assert.doesNotMatch(flowingSource, /ttlMs:\s*effectiveKind === 'error' \? 11000 : 8000/);

  const cssSource = fs.readFileSync(path.join(rootDir, "index.css"), "utf8");
  assert.match(cssSource, /\.atom-speech-box\[data-phase="exiting"\]/);
});
