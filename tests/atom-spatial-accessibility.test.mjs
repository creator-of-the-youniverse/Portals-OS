import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeSpeechBoxPlacement,
  computeEdgeMagnetPosition,
  computeGuidedTargetEdgePosition,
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

  // Different element within cooldown is suppressed for hover/focus...
  assert.equal(
    ctrl.shouldSpeak({
      elementKey: "gateway-founding-link",
      kind: "focus",
      stateSignature: "gateway-founding-link|d:0|b:0|e:",
      frequency: "balanced",
      now: 2600,
    }).reason,
    "cooldown",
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
