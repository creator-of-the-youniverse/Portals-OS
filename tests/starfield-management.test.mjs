/**
 * tests/starfield-management.test.mjs
 *
 * Verifies Starfield & Constellation management, Collections hierarchy,
 * shared Desktop/Mobile action rules, mobile long-press state machine,
 * Portal artwork geometry alignment, and persistence round-trip via
 * GET / PUT /api/youniverse/constellations.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import youniverseDispatcher from "../api/youniverse/[handle]/[action].ts";
import passwordLoginHandler from "../api/auth/password/login.ts";
import { isolatedLocalDb, TEST_FIXTURES } from "../lib/localTestDb.ts";
import {
  applyConstellationLayout,
  assignConstellationToCollection,
  assignStarToConstellation,
  computePortalExclusionZone,
  createCollection,
  createConstellation,
  createStarLongPressController,
  deleteConstellation,
  deleteEmptyCollection,
  isInsidePortalExclusion,
  releaseStarFromConstellation,
  reorderConstellationStars,
  updateCollection,
  updateConstellationMetadata,
  updateStarDetailsOverride,
} from "../lib/starfieldPhysics.ts";
import {
  buildEmptySkyContextActions,
  buildStarContextActions,
  MULTIVERSE_OBSERVATORY_ACTION_LABEL,
  MULTIVERSE_OBSERVATORY_URL,
} from "../lib/starfieldActions.ts";
import {
  computePortalLayout,
  PORTAL_CENTER_X_RATIO,
  PORTAL_CENTER_Y_RATIO,
} from "../lib/portalGeometry.ts";

const rootDir = process.cwd();

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
      return this;
    },
    getHeader(k) {
      return this.headers[k.toLowerCase()];
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

async function loginOwner() {
  await isolatedLocalDb.reset();
  const sql = isolatedLocalDb.sql;
  const req = {
    method: "POST",
    headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com", "content-type": "application/json" },
    body: {
      email: TEST_FIXTURES.owner.email,
      password: TEST_FIXTURES.owner.password,
    },
  };
  const res = createMockRes();
  await passwordLoginHandler(req, res, { sql });
  assert.strictEqual(res.statusCode, 200);
  const setCookie = res.getHeader("set-cookie");
  assert.ok(setCookie, "Expected Set-Cookie header");
  const cookie = setCookie.split(";")[0];
  const token = cookie.split("=")[1];
  return { sql, cookie, token };
}

test("1. Star release removes membership while preserving star identity, metadata, position, and refresh persistence", async () => {
  const { sql, cookie } = await loginOwner();

  const zone = computePortalExclusionZone({ width: 1280, height: 800 });
  const positions = {
    alpha: { x: 110, y: 120 },
    beta: { x: 180, y: 140 },
    gamma: { x: 250, y: 170 },
  };

  let state = { constellations: [], starOverrides: {}, collections: [] };
  const created = createConstellation(
    state,
    { name: "My Ideas", starHandles: ["alpha", "beta", "gamma"], color: "#38bdf8", icon: "✦" },
    positions,
    zone,
    () => "const-ideas"
  );
  state = created.state;
  state = updateStarDetailsOverride(
    state,
    "beta",
    { label: "Core Muse", note: "Keep in general sky if released", accentColor: "#a855f7" },
    positions,
    zone
  );

  // Release beta
  state = releaseStarFromConstellation(state, "beta", positions, zone);
  assert.strictEqual(state.constellations.length, 1);
  assert.deepStrictEqual(state.constellations[0].starHandles, ["alpha", "gamma"]);
  assert.ok(state.starOverrides.beta, "Released star override position remains");
  assert.strictEqual(state.starOverrides.beta.constellationId, undefined);
  assert.strictEqual(state.starOverrides.beta.label, "Core Muse");
  assert.strictEqual(state.starOverrides.beta.note, "Keep in general sky if released");
  assert.strictEqual(state.starOverrides.beta.accentColor, "#a855f7");

  // Persist via PUT and verify across fresh GET
  const putRes = createMockRes();
  await youniverseDispatcher(
    {
      method: "PUT",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com", cookie },
      body: state,
    },
    putRes,
    { sql }
  );
  assert.strictEqual(putRes.statusCode, 200);
  assert.strictEqual(putRes.body.success, true);

  const getRes = createMockRes();
  await youniverseDispatcher(
    {
      method: "GET",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: { host: "itsyouonline.com", cookie },
    },
    getRes,
    { sql }
  );
  assert.strictEqual(getRes.statusCode, 200);
  assert.deepStrictEqual(getRes.body.constellations[0].starHandles, ["alpha", "gamma"]);
  assert.strictEqual(getRes.body.starOverrides.beta.constellationId, undefined);
  assert.strictEqual(getRes.body.starOverrides.beta.label, "Core Muse");
});

test("2. Star reassignment, reordering, and circular/spiral/grid/freeform layouts preserve membership and portal exclusion", () => {
  const zone = computePortalExclusionZone({ width: 1280, height: 800 });
  const positions = {
    alpha: { x: 140, y: 160 },
    beta: { x: 200, y: 180 },
    gamma: { x: 260, y: 210 },
    delta: { x: 320, y: 240 },
  };

  let state = { constellations: [], starOverrides: {}, collections: [] };
  const c1 = createConstellation(
    state,
    { name: "Dreams", starHandles: ["alpha", "beta", "gamma"] },
    positions,
    zone,
    () => "c-dreams"
  );
  state = c1.state;
  const c2 = createConstellation(
    state,
    { name: "Projects", starHandles: ["delta"] },
    positions,
    zone,
    () => "c-projects"
  );
  state = c2.state;

  // Move gamma -> Projects
  state = assignStarToConstellation(state, "gamma", "c-projects", positions, zone);
  assert.deepStrictEqual(
    state.constellations.find((c) => c.id === "c-dreams").starHandles,
    ["alpha", "beta"]
  );
  assert.deepStrictEqual(
    state.constellations.find((c) => c.id === "c-projects").starHandles,
    ["delta", "gamma"]
  );

  // Reorder Projects -> [gamma, delta]
  state = reorderConstellationStars(state, "c-projects", ["gamma", "delta"]);
  assert.deepStrictEqual(
    state.constellations.find((c) => c.id === "c-projects").starHandles,
    ["gamma", "delta"]
  );

  // Circular, Spiral, Grid, Freeform on a 4-star constellation
  const c3 = createConstellation(
    state,
    { name: "Family", starHandles: ["s1", "s2", "s3", "s4"] },
    {
      s1: { x: 150, y: 150 },
      s2: { x: 210, y: 150 },
      s3: { x: 210, y: 210 },
      s4: { x: 150, y: 210 },
    },
    zone,
    () => "c-family"
  );
  state = c3.state;

  for (const mode of ["circular", "spiral", "grid", "freeform"]) {
    state = applyConstellationLayout(state, "c-family", mode, positions, zone);
    const updated = state.constellations.find((c) => c.id === "c-family");
    assert.strictEqual(updated.layout, mode);
    assert.strictEqual(updated.starHandles.length, 4);
    for (const h of updated.starHandles) {
      const ov = state.starOverrides[h];
      assert.ok(ov && Number.isFinite(ov.x) && Number.isFinite(ov.y));
      assert.strictEqual(ov.constellationId, "c-family");
      // Check mapped coords stay outside portal exclusion
      const px = zone.centerX + (ov.x / 1000) * (zone.width / 2);
      const py = zone.centerY + (ov.y / 1000) * (zone.height / 2);
      assert.strictEqual(isInsidePortalExclusion(px, py, zone), false);
    }
  }
});

test("3. Constellation customization, Collections hierarchy, fail-closed visibility, and persistence round-trip", async () => {
  const { sql, cookie } = await loginOwner();

  const zone = computePortalExclusionZone({ width: 1280, height: 800 });
  let state = { constellations: [], starOverrides: {}, collections: [] };

  // Existing unorganized constellation
  const unorg = createConstellation(
    state,
    { name: "Business", starHandles: ["alpha"] },
    { alpha: { x: 120, y: 120 } },
    zone,
    () => "c-business"
  );
  state = unorg.state;

  // Organized constellation + customization
  const org = createConstellation(
    state,
    { name: "Dreams", starHandles: ["beta"] },
    { beta: { x: 180, y: 140 } },
    zone,
    () => "c-dreams"
  );
  state = org.state;
  state = updateConstellationMetadata(state, "c-dreams", {
    name: "Lucid Dreams",
    description: "Late night visions",
    color: "#a855f7",
    icon: "★",
    visibility: "private",
  });

  // Create collections, rename, move constellation in, guard non-empty delete, remove & delete empty
  const colRes = createCollection(state, { name: "Personal", description: "Inner circle", color: "#38bdf8" }, () => "col-personal");
  state = colRes.state;
  state = updateCollection(state, "col-personal", { name: "Inner Orbit", description: "Updated desc" });
  state = assignConstellationToCollection(state, "c-dreams", "col-personal");

  const blockedDelete = deleteEmptyCollection(state, "col-personal");
  assert.strictEqual(blockedDelete.ok, false);
  assert.strictEqual(blockedDelete.error, "collection_not_empty");

  // Unorganized constellation stays unorganized
  assert.strictEqual(state.constellations.find((c) => c.id === "c-business").collectionId, undefined);

  // Persist to backend & verify GET returns collections + customized constellation + unorganized constellation
  const putRes = createMockRes();
  await youniverseDispatcher(
    {
      method: "PUT",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com", cookie },
      body: state,
    },
    putRes,
    { sql }
  );
  assert.strictEqual(putRes.statusCode, 200);
  assert.strictEqual(putRes.body.collections.length, 1);
  assert.strictEqual(putRes.body.collections[0].name, "Inner Orbit");

  const getRes = createMockRes();
  await youniverseDispatcher(
    {
      method: "GET",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: { host: "itsyouonline.com", cookie },
    },
    getRes,
    { sql }
  );
  assert.strictEqual(getRes.statusCode, 200);
  assert.strictEqual(getRes.body.collections[0].name, "Inner Orbit");
  assert.strictEqual(getRes.body.constellations.find((c) => c.id === "c-dreams").color, "#a855f7");
  assert.strictEqual(getRes.body.constellations.find((c) => c.id === "c-business").collectionId, undefined);

  // Fail-closed: reject non-private visibility
  const badPutRes = createMockRes();
  await youniverseDispatcher(
    {
      method: "PUT",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com", cookie },
      body: {
        constellations: [
          { ...state.constellations[0], visibility: "public" },
        ],
        starOverrides: state.starOverrides,
      },
    },
    badPutRes,
    { sql }
  );
  assert.strictEqual(badPutRes.statusCode, 400);
  assert.strictEqual(badPutRes.body.error, "invalid_visibility");

  // Remove constellation from collection without deleting constellation, then delete empty collection
  state = assignConstellationToCollection(state, "c-dreams", null);
  assert.strictEqual(state.constellations.find((c) => c.id === "c-dreams").collectionId, undefined);
  const okDelete = deleteEmptyCollection(state, "col-personal");
  assert.strictEqual(okDelete.ok, true);
  assert.strictEqual(okDelete.state.collections.length, 0);
  assert.strictEqual(okDelete.state.constellations.length, 2);

  // Delete constellation preserves stars in general Starfield
  state = deleteConstellation(okDelete.state, "c-dreams", {}, zone);
  assert.strictEqual(state.constellations.length, 1);
  assert.ok(state.starOverrides.beta);
  assert.strictEqual(state.starOverrides.beta.constellationId, undefined);
});

test("4. Shared desktop/mobile context menu actions adapt to star state and authorization boundaries", () => {
  const star = {
    id: "star_alice",
    handle: "alice",
    displayName: "Alice",
    identityType: "person",
    claimedAt: "2026-11-22T00:00:00.000Z",
    status: "verified",
    publishedWidgetCount: 1,
    collectionPointCount: 0,
  };
  const c1 = { id: "c1", name: "Ideas", starHandles: ["alice"], anchorX: 100, anchorY: 100, lines: [] };
  const c2 = { id: "c2", name: "Projects", starHandles: ["bob"], anchorX: 200, anchorY: 200, lines: [] };

  // Signed-out star menu: read-only + Observatory + Sign In
  const guestStarActions = buildStarContextActions({
    star,
    isSignedIn: false,
    currentConstellation: null,
    allConstellations: [],
  }).map((a) => a.id);
  assert.ok(guestStarActions.includes("view_info"));
  assert.ok(guestStarActions.includes("open_observatory"));
  assert.ok(guestStarActions.includes("sign_in"));
  assert.ok(!guestStarActions.includes("add_to_constellation"));
  assert.ok(!guestStarActions.includes("remove_from_constellation"));

  // Signed-in unassigned star: offers Add to constellation (NOT Remove/Move)
  const unassignedActions = buildStarContextActions({
    star,
    isSignedIn: true,
    currentConstellation: null,
    allConstellations: [c1, c2],
  });
  const unassignedIds = unassignedActions.map((a) => a.id);
  assert.ok(unassignedIds.includes("add_to_constellation"));
  assert.ok(!unassignedIds.includes("remove_from_constellation"));
  assert.ok(!unassignedIds.includes("move_to_constellation"));

  // Signed-in assigned star: offers Remove + Move (NOT Add), and Move excludes current constellation
  const assignedActions = buildStarContextActions({
    star,
    isSignedIn: true,
    currentConstellation: c1,
    allConstellations: [c1, c2],
  });
  const assignedIds = assignedActions.map((a) => a.id);
  assert.ok(!assignedIds.includes("add_to_constellation"));
  assert.ok(assignedIds.includes("remove_from_constellation"));
  assert.ok(assignedIds.includes("move_to_constellation"));
  const moveAction = assignedActions.find((a) => a.id === "move_to_constellation");
  assert.deepStrictEqual(moveAction.targets.map((t) => t.id), ["c2"]);

  // Empty sky menu includes Observatory action with exact required title & URL
  const emptyActions = buildEmptySkyContextActions({
    isSignedIn: true,
    constellationCount: 2,
    collectionCount: 1,
  });
  const obsAction = emptyActions.find((a) => a.id === "open_observatory");
  assert.strictEqual(obsAction.label, MULTIVERSE_OBSERVATORY_ACTION_LABEL);
  assert.strictEqual(MULTIVERSE_OBSERVATORY_URL, "https://creatoroftheyouniverse.itsyouonline.com");
  assert.ok(emptyActions.some((a) => a.id === "create_constellation"));
  assert.ok(emptyActions.some((a) => a.id === "manage_collections"));
});

test("5. Mobile long-press gesture controller distinguishes single tap, 500ms hold, scroll/drag cancel, and multi-touch", async () => {
  const selects = [];
  const longPresses = [];
  const ctrl = createStarLongPressController({
    holdMs: 60,
    moveThresholdPx: 10,
    onSelect: (h) => selects.push(h),
    onLongPress: (h) => longPresses.push(h),
  });

  // Single tap -> select only
  ctrl.onPointerDown({ pointerId: 1, x: 100, y: 100, pointerType: "touch", handle: "alice" });
  ctrl.onPointerUp({ pointerId: 1 });
  assert.deepStrictEqual(selects, ["alice"]);
  assert.deepStrictEqual(longPresses, []);

  // Drag (>10px) -> cancels long press and does NOT select on release
  ctrl.onPointerDown({ pointerId: 2, x: 100, y: 100, pointerType: "touch", handle: "alice" });
  ctrl.onPointerMove({ pointerId: 2, x: 118, y: 105 });
  await new Promise((r) => setTimeout(r, 85));
  ctrl.onPointerUp({ pointerId: 2 });
  assert.deepStrictEqual(selects, ["alice"]);
  assert.deepStrictEqual(longPresses, []);

  // 500ms+ hold -> fires onLongPress ONCE; pointerUp does NOT fire onSelect
  ctrl.onPointerDown({ pointerId: 3, x: 100, y: 100, pointerType: "touch", handle: "bob" });
  await new Promise((r) => setTimeout(r, 90));
  assert.deepStrictEqual(longPresses, ["bob"]);
  const upAfterHold = ctrl.onPointerUp({ pointerId: 3 });
  assert.strictEqual(upAfterHold.action, "none");
  assert.deepStrictEqual(selects, ["alice"]);

  // Multi-touch / non-primary cancels pending hold
  ctrl.onPointerDown({ pointerId: 4, x: 100, y: 100, pointerType: "touch", handle: "carol" });
  ctrl.onPointerDown({ pointerId: 5, x: 140, y: 140, pointerType: "touch", isPrimary: false, handle: "carol" });
  await new Promise((r) => setTimeout(r, 85));
  assert.deepStrictEqual(longPresses, ["bob"]);
});

test("6. Portal geometry keeps @ center locked to actual portal ring center across desktop and mobile viewports", () => {
  const cases = [
    { viewportWidth: 1280, viewportHeight: 800, isMobile: false, expanded: false },
    { viewportWidth: 1440, viewportHeight: 900, isMobile: false, expanded: false },
    { viewportWidth: 375, viewportHeight: 667, isMobile: true, expanded: false },
    { viewportWidth: 375, viewportHeight: 667, isMobile: true, expanded: true },
    { viewportWidth: 390, viewportHeight: 844, isMobile: true, expanded: false },
    { viewportWidth: 390, viewportHeight: 844, isMobile: true, expanded: true },
    { viewportWidth: 430, viewportHeight: 932, isMobile: true, expanded: false },
  ];

  for (const input of cases) {
    const layout = computePortalLayout(input);
    const expectedCenterX = layout.imgLeft + layout.imgWidth * PORTAL_CENTER_X_RATIO;
    const expectedCenterY = layout.imgTop + layout.imgHeight * PORTAL_CENTER_Y_RATIO;
    assert.ok(Math.abs(layout.portalCenterX - expectedCenterX) < 1e-6);
    assert.ok(Math.abs(layout.portalCenterY - expectedCenterY) < 1e-6);
    assert.ok(layout.atLineWidth < layout.portalInnerDiameter);
  }

  const compact = computePortalLayout({ viewportWidth: 390, viewportHeight: 844, isMobile: true, expanded: false });
  const expanded = computePortalLayout({ viewportWidth: 390, viewportHeight: 844, isMobile: true, expanded: true });
  assert.ok(compact.portalRingRadius < expanded.portalRingRadius, "Compact mobile portal must be smaller than expanded");
});

test("7. UI wiring invariants: Observatory iframe, Mobile long-press, Stat card three-dot menu, and Starfield preservation", () => {
  const starfieldSrc = fs.readFileSync(
    path.join(rootDir, "components", "landing", "YouniverseStarfield.tsx"),
    "utf8"
  );
  const obsSrc = fs.readFileSync(
    path.join(rootDir, "components", "landing", "MultiverseObservatoryWindow.tsx"),
    "utf8"
  );
  assert.match(starfieldSrc, /createStarLongPressController/);
  assert.doesNotMatch(starfieldSrc, /lastTouchTapRef/);
  assert.match(starfieldSrc, /data-testid="stat-card-actions-btn"/);
  assert.match(starfieldSrc, /onContextMenu=\{handleCanvasContextMenu\}/);
  assert.match(starfieldSrc, /<MultiverseObservatoryWindow/);
  assert.match(obsSrc, /https:\/\/creatoroftheyouniverse\.itsyouonline\.com|MULTIVERSE_OBSERVATORY_URL/);
  assert.match(obsSrc, /data-testid="observatory-minimize-btn"/);
  assert.match(obsSrc, /data-testid="observatory-maximize-btn"/);
  assert.match(obsSrc, /data-testid="observatory-resize-handle"/);
  assert.match(starfieldSrc, /data-starfield-gesture="true"/);
});

test("8. Partial PUT omitting collections preserves existing collections, and Bearer+Cookie without Origin requires anti-CSRF", async () => {
  const { sql, cookie } = await loginOwner();
  const zone = computePortalExclusionZone({ width: 1280, height: 800 });
  const initial = createCollection(
    { constellations: [], starOverrides: {}, collections: [] },
    { name: "Keep Me" },
    () => "col-keep"
  ).state;

  const put1 = createMockRes();
  await youniverseDispatcher(
    {
      method: "PUT",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com", cookie },
      body: initial,
    },
    put1,
    { sql }
  );
  assert.strictEqual(put1.statusCode, 200);
  assert.strictEqual(put1.body.collections.length, 1);

  // Partial PUT without collections preserves col-keep
  const createdConst = createConstellation(
    initial,
    { name: "New Group", starHandles: ["alpha"] },
    { alpha: { x: 120, y: 120 } },
    zone,
    () => "const-new"
  ).state;
  const put2 = createMockRes();
  await youniverseDispatcher(
    {
      method: "PUT",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com", cookie },
      body: {
        constellations: createdConst.constellations,
        starOverrides: createdConst.starOverrides,
      },
    },
    put2,
    { sql }
  );
  assert.strictEqual(put2.statusCode, 200);
  assert.strictEqual(put2.body.collections.length, 1);
  assert.strictEqual(put2.body.collections[0].id, "col-keep");

  // Fake Bearer + valid cookie WITHOUT Origin must be blocked by anti-CSRF
  const csrfBlockedRes = createMockRes();
  await youniverseDispatcher(
    {
      method: "PUT",
      url: "/api/youniverse/constellations",
      query: { handle: "_starfield", action: "constellations" },
      headers: {
        host: "itsyouonline.com",
        authorization: "Bearer invalid-token",
        cookie,
      },
      body: { constellations: [], starOverrides: {} },
    },
    csrfBlockedRes,
    { sql }
  );
  assert.strictEqual(csrfBlockedRes.statusCode, 403);
  assert.strictEqual(csrfBlockedRes.body.error, "csrf_rejected");
});
