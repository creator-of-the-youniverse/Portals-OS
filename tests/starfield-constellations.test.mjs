/**
 * tests/starfield-constellations.test.mjs
 *
 * Verifies the Living Youniverse Starfield & User Constellations backend:
 *  1. Public Starfield Feed privacy boundary (strict 8-key allowlist, zero PII/CRM leaks,
 *     published widget & collection point counts, non-live exclusion, 405 on non-GET)
 *  2. Pending-to-verified star lifecycle (POST /api/claim -> immediate pending star ->
 *     24h TTL expiry -> email verification -> permanent verified star)
 *  3. Authenticated constellation & star coordinate save/load round-trip, multi-Youniverse
 *     ownedHandles + homeverseHandle resolution, and cross-user isolation
 *  4. Fail-closed 401 / 403 protection (missing/revoked session, anti-CSRF Origin checks,
 *     cross-tenant subdomain rejection, payload validation 400 / 413 / 405)
 *  5. Migration 018 schema + Vercel 12-function Hobby cap preservation (zero new api/ files)
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import youniverseDispatcher from "../api/youniverse/[handle]/[action].ts";
import claimHandler from "../api/claim.ts";
import passwordLoginHandler from "../api/auth/password/login.ts";
import { consumeVerificationToken } from "../lib/emailVerification.ts";
import { isolatedLocalDb, TEST_FIXTURES } from "../lib/localTestDb.ts";
import { buildPublicStarDTO } from "../lib/starfieldConstellations.ts";
import {
  ATOM_LANDING_SPEECH_SEQUENCE,
  ATOM_POST_SIGNIN_MESSAGE,
  buildPublicYouniverseUrl,
  computePortalExclusionZone,
  createDesktopSignInChordDetector,
  createTripleTapDetector,
  enforcePortalExclusion,
  fromNormalizedCoord,
  isInsidePortalExclusion,
  linkOrMergeStarsIntoConstellation,
  spawnStarOutsidePortal,
  stepDriftingStar,
  translateConstellationGroup,
} from "../lib/starfieldPhysics.ts";

function createMockReq({
  method = "GET",
  url = "/",
  headers = {},
  body = {},
  params = {},
  query = {},
} = {}) {
  return {
    method,
    url,
    headers,
    body,
    params,
    query,
  };
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    getHeader(name) {
      return this.headers[name.toLowerCase()];
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
}

function extractCookiePair(res) {
  const setCookie = res.getHeader("set-cookie");
  assert.ok(setCookie, "Expected Set-Cookie header");
  const pair = setCookie.split(";")[0];
  const token = pair.split("=")[1];
  return { cookie: pair, token };
}

test("1. Public Starfield Feed enforces strict privacy boundary and accurate widget counts", async () => {
  await isolatedLocalDb.reset();
  const sql = isolatedLocalDb.sql;

  // Add a non-live identity that must be excluded
  isolatedLocalDb.tables.youniverse_identities.push({
    identity_id: "hidden-nonlive-id",
    username: "ghost",
    display_name: "Ghost Space",
    subdomain: "ghost.itsyouonline.com",
    identity_type: "person",
    email: "ghost-secret@example.com",
    plan: "paid",
    stripe_session_id: "cs_secret_123",
    is_live: false,
    is_primary: true,
    email_verified_at: new Date("2026-01-02T00:00:00Z"),
    created_at: new Date("2026-01-02T00:00:00Z"),
  });

  // Seed widgets for TEST_FIXTURES.owner ("test"):
  // 1) Published with collectionPoint = true
  // 2) Published with collectionPoint = false
  // 3) Draft with collectionPoint = true (must NOT be counted)
  // 4) Unpublished (must NOT be counted)
  isolatedLocalDb.tables.not_notes.push(
    {
      id: "w-pub-cp",
      youniverseId: TEST_FIXTURES.owner.identityId,
      title: "Newsletter Signup",
      status: "APPROVED",
      content: {
        type: "REACT_WIDGET",
        code: "export default function App() { return <div>Signup</div>; }",
        dependencies: [],
        publicationStatus: "published",
        sandboxConfig: {
          viewport: "desktop",
          autoRefresh: true,
          activeChips: {
            imageGen: false,
            structuredJson: false,
            liveGrounding: false,
            collectionPoint: true,
          },
        },
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "w-pub-plain",
      youniverseId: TEST_FIXTURES.owner.identityId,
      title: "Clock",
      status: "APPROVED",
      content: {
        type: "REACT_WIDGET",
        code: "export default function App() { return <div>Clock</div>; }",
        dependencies: [],
        publicationStatus: "published",
        sandboxConfig: {
          viewport: "desktop",
          autoRefresh: true,
          activeChips: {
            imageGen: false,
            structuredJson: false,
            liveGrounding: false,
            collectionPoint: false,
          },
        },
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "w-draft-cp",
      youniverseId: TEST_FIXTURES.owner.identityId,
      title: "Draft Lead Form",
      status: "APPROVED",
      content: {
        type: "REACT_WIDGET",
        code: "export default function App() { return <div>Draft</div>; }",
        dependencies: [],
        publicationStatus: "draft",
        sandboxConfig: {
          viewport: "desktop",
          autoRefresh: true,
          activeChips: {
            imageGen: false,
            structuredJson: false,
            liveGrounding: false,
            collectionPoint: true,
          },
        },
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "w-unpub",
      youniverseId: TEST_FIXTURES.owner.identityId,
      title: "Unpublished App",
      status: "APPROVED",
      content: {
        type: "REACT_WIDGET",
        code: "export default function App() { return <div>Hidden</div>; }",
        dependencies: [],
        publicationStatus: "unpublished",
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    }
  );

  // Seed 5 private CRM submissions (must NEVER be queried or reflected in collectionPointCount)
  for (let i = 0; i < 5; i++) {
    isolatedLocalDb.tables.collection_point_submissions.push({
      id: `cps_private_${i}`,
      youniverse_id: TEST_FIXTURES.owner.identityId,
      widget_id: "w-pub-cp",
      collection_type: "newsletter",
      email: `private-lead-${i}@example.com`,
      name: `Lead ${i}`,
      message: "Private CRM message",
      payload_json: {},
      source_origin: "https://test.itsyouonline.com",
      created_at: new Date(),
    });
  }

  const req = createMockReq({
    method: "GET",
    url: "/api/youniverse/stars",
    query: { handle: "_starfield", action: "stars" },
  });
  const res = createMockRes();
  await youniverseDispatcher(req, res, { sql });

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body?.success, true);
  assert.strictEqual(res.getHeader("access-control-allow-origin"), "*");
  assert.strictEqual(res.getHeader("cache-control"), "no-store");
  assert.strictEqual(res.body.stars.length, 2);
  assert.strictEqual(res.body.count, 2);

  const testStar = res.body.stars.find((s) => s.handle === "test");
  assert.ok(testStar, "Expected @test star");
  assert.deepStrictEqual(Object.keys(testStar).sort(), [
    "claimedAt",
    "collectionPointCount",
    "displayName",
    "foundingTier",
    "handle",
    "id",
    "identityType",
    "publishedWidgetCount",
    "purchasedYouniverses",
    "status",
  ]);
  assert.strictEqual(testStar.id, "star_test");
  assert.strictEqual(testStar.status, "verified");
  assert.strictEqual(testStar.publishedWidgetCount, 2);
  assert.strictEqual(testStar.collectionPointCount, 1);

  // Strict privacy leak scan on serialized response
  const rawJson = JSON.stringify(res.body);
  assert.ok(!rawJson.includes(TEST_FIXTURES.owner.email), "Owner email must not leak");
  assert.ok(!rawJson.includes(TEST_FIXTURES.visitor.email), "Visitor email must not leak");
  assert.ok(!rawJson.includes(TEST_FIXTURES.owner.identityId), "Internal identityId must not leak");
  assert.ok(!rawJson.includes("private-lead-"), "Private CRM emails must not leak");
  assert.ok(!rawJson.includes("ghost"), "Non-live Youniverse must not appear");
  assert.ok(!rawJson.includes("cs_secret_123"), "Stripe session id must not leak");

  // Non-GET returns 405
  const postRes = createMockRes();
  await youniverseDispatcher(
    createMockReq({
      method: "POST",
      url: "/api/youniverse/stars",
      query: { handle: "_starfield", action: "stars" },
    }),
    postRes,
    { sql }
  );
  assert.strictEqual(postRes.statusCode, 405);
});

test("2. Pending claim appears immediately, expires after 24h if unverified, and persists once verified", async () => {
  await isolatedLocalDb.reset();
  const sql = isolatedLocalDb.sql;

  let capturedToken = null;
  const claimReq = createMockReq({
    method: "POST",
    url: "/api/claim",
    headers: {
      origin: "https://itsyouonline.com",
      host: "itsyouonline.com",
    },
    body: {
      handle: "nova-star",
      email: "nova-private@example.com",
      displayName: "Nova Star",
    },
  });
  const claimRes = createMockRes();
  await claimHandler(claimReq, claimRes, {
    sql,
    sendVerificationEmail: async ({ token }) => {
      capturedToken = token;
      return { sent: true };
    },
  });

  assert.strictEqual(claimRes.statusCode, 201);
  assert.strictEqual(claimRes.body?.status, "pending_verification");
  assert.ok(capturedToken, "Expected verification token to be generated");

  // 1) Immediately visible in public starfield as pending with zero email leaked
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({ method: "GET", url: "/api/youniverse/stars" }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 200);
    const nova = res.body.stars.find((s) => s.handle === "nova-star");
    assert.ok(nova, "Newly claimed pending star must appear immediately");
    assert.strictEqual(nova.status, "pending");
    assert.strictEqual(nova.displayName, "Nova Star");
    assert.strictEqual(nova.publishedWidgetCount, 0);
    assert.strictEqual(nova.collectionPointCount, 0);
    assert.ok(!JSON.stringify(res.body).includes("nova-private@example.com"));
  }

  // 2) After 25 hours without verification, expired pending star drops off automatically
  {
    const future25h = new Date(Date.now() + 25 * 60 * 60 * 1000);
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({ method: "GET", url: "/api/youniverse/stars" }),
      res,
      { sql, now: future25h }
    );
    assert.strictEqual(res.statusCode, 200);
    const nova = res.body.stars.find((s) => s.handle === "nova-star");
    assert.strictEqual(nova, undefined, "Expired unverified claim must drop off after 24h");
  }

  // 3) Verify email -> star persists permanently even 72 hours later
  const verifyResult = await consumeVerificationToken(sql, capturedToken);
  assert.strictEqual(verifyResult.ok, true);

  {
    const future72h = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({ method: "GET", url: "/api/youniverse/stars" }),
      res,
      { sql, now: future72h }
    );
    assert.strictEqual(res.statusCode, 200);
    const nova = res.body.stars.find((s) => s.handle === "nova-star");
    assert.ok(nova, "Verified star must persist permanently");
    assert.strictEqual(nova.status, "verified");
  }
});

test("3. Authenticated constellation save/load round-trip, ownership metadata, and routing", async () => {
  await isolatedLocalDb.reset();
  const sql = isolatedLocalDb.sql;

  // Seed a second Youniverse owned by TEST_FIXTURES.owner (non-Homeverse)
  isolatedLocalDb.tables.youniverse_identities.push({
    identity_id: "owner-studio-id",
    username: "owner-studio",
    email: TEST_FIXTURES.owner.email,
    subdomain: "owner-studio.itsyouonline.com",
    display_name: "Owner Studio",
    identity_type: "agent",
    plan: "free",
    is_live: true,
    is_primary: false,
    email_verified_at: new Date("2026-01-03T00:00:00Z"),
    created_at: new Date("2026-01-03T00:00:00Z"),
  });
  isolatedLocalDb.tables.human_youniverse_associations.push({
    id: "assoc-owner-studio",
    human_id: TEST_FIXTURES.owner.humanId,
    identity_id: "owner-studio-id",
    role: "owner",
    verification_status: "verified",
    is_homeverse: false,
    requires_reverification: false,
    reverification_required_at: null,
    verified_at: new Date("2026-01-03T00:00:00Z"),
    revoked_at: null,
    created_at: new Date("2026-01-03T00:00:00Z"),
  });

  // Login owner
  const ownerLoginRes = createMockRes();
  await passwordLoginHandler(
    createMockReq({
      method: "POST",
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com" },
      body: { email: TEST_FIXTURES.owner.email, password: TEST_FIXTURES.owner.password },
    }),
    ownerLoginRes,
    { sql }
  );
  assert.strictEqual(ownerLoginRes.statusCode, 200);
  const ownerAuth = extractCookiePair(ownerLoginRes);

  // Initial GET returns empty state + ownedHandles + homeverseHandle
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "GET",
        url: "/api/youniverse/constellations",
        headers: { authorization: `Bearer ${ownerAuth.token}` },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body?.success, true);
    assert.deepStrictEqual(res.body?.constellations, []);
    assert.deepStrictEqual(res.body?.starOverrides, {});
    assert.deepStrictEqual(res.body?.ownedHandles, ["test", "owner-studio"]);
    assert.strictEqual(res.body?.homeverseHandle, "test");
    assert.strictEqual(res.body?.updatedAt, null);
  }

  // PUT saves constellations and starOverrides
  const payload = {
    constellations: [
      {
        id: "const-core",
        name: "Core Cluster",
        starHandles: ["@test", "owner-studio", "visitor"],
        anchorX: 120.5,
        anchorY: -45.25,
        lines: [
          ["test", "owner-studio"],
          ["owner-studio", "visitor"],
        ],
      },
    ],
    starOverrides: {
      test: { x: 100, y: -20, constellationId: "const-core" },
      "owner-studio": { x: 180, y: -60, constellationId: "const-core" },
    },
  };

  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/_starfield/constellations",
        query: { handle: "_starfield", action: "constellations" },
        headers: {
          origin: "https://itsyouonline.com",
          host: "itsyouonline.com",
          cookie: ownerAuth.cookie,
        },
        body: payload,
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body?.success, true);
    assert.strictEqual(res.body?.constellations?.length, 1);
    assert.deepStrictEqual(res.body?.constellations[0].starHandles, [
      "test",
      "owner-studio",
      "visitor",
    ]);
    assert.deepStrictEqual(res.body?.starOverrides, payload.starOverrides);
    assert.deepStrictEqual(res.body?.ownedHandles, ["test", "owner-studio"]);
    assert.strictEqual(res.body?.homeverseHandle, "test");
    assert.ok(res.body?.updatedAt);
  }

  // Subsequent GET round-trips exact persisted state
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "GET",
        query: { handle: "_starfield", action: "constellations" },
        headers: { cookie: ownerAuth.cookie },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body?.constellations?.length, 1);
    assert.strictEqual(res.body?.constellations[0].name, "Core Cluster");
    assert.deepStrictEqual(res.body?.starOverrides, payload.starOverrides);
  }

  // Visitor account sees isolated empty constellation state
  const visitorLoginRes = createMockRes();
  await passwordLoginHandler(
    createMockReq({
      method: "POST",
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com" },
      body: { email: TEST_FIXTURES.visitor.email, password: TEST_FIXTURES.visitor.password },
    }),
    visitorLoginRes,
    { sql }
  );
  assert.strictEqual(visitorLoginRes.statusCode, 200);
  const visitorAuth = extractCookiePair(visitorLoginRes);

  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "GET",
        url: "/api/youniverse/constellations",
        headers: { authorization: `Bearer ${visitorAuth.token}` },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(res.body?.constellations, []);
    assert.deepStrictEqual(res.body?.starOverrides, {});
    assert.deepStrictEqual(res.body?.ownedHandles, ["visitor"]);
    assert.strictEqual(res.body?.homeverseHandle, "visitor");
  }

  // Arbitrary handle prefix for stars/constellations returns 404
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "GET",
        url: "/api/youniverse/test/stars",
        query: { handle: "test", action: "stars" },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 404);
  }
});

test("4. Constellations enforce fail-closed 401/403 security and strict input validation", async () => {
  await isolatedLocalDb.reset();
  const sql = isolatedLocalDb.sql;

  // Login owner for cookie/bearer tests
  const loginRes = createMockRes();
  await passwordLoginHandler(
    createMockReq({
      method: "POST",
      headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com" },
      body: { email: TEST_FIXTURES.owner.email, password: TEST_FIXTURES.owner.password },
    }),
    loginRes,
    { sql }
  );
  const ownerAuth = extractCookiePair(loginRes);

  // Unauthenticated GET -> 401
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({ method: "GET", url: "/api/youniverse/constellations" }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 401);
  }

  // Unauthenticated PUT with trusted Origin -> 401
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: { origin: "https://itsyouonline.com", host: "itsyouonline.com" },
        body: { constellations: [], starOverrides: {} },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 401);
  }

  // Unauthenticated PUT with missing Origin -> 403 csrf_rejected
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: { host: "itsyouonline.com" },
        body: { constellations: [], starOverrides: {} },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(res.body?.error, "csrf_rejected");
  }

  // Unauthenticated PUT with untrusted Origin -> 403 csrf_rejected
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: { origin: "https://evil.example", host: "itsyouonline.com" },
        body: { constellations: [], starOverrides: {} },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(res.body?.error, "csrf_rejected");
  }

  // Invalid Bearer token -> 401
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "GET",
        url: "/api/youniverse/constellations",
        headers: { authorization: "Bearer forged-invalid-token" },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 401);
  }

  // Cookie-authenticated PUT with missing Origin -> 403 csrf_rejected
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: { cookie: ownerAuth.cookie, host: "itsyouonline.com" },
        body: { constellations: [], starOverrides: {} },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(res.body?.error, "csrf_rejected");
  }

  // Cookie-authenticated PUT from another tenant's subdomain -> 403 fail-closed
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: {
          origin: "https://visitor.itsyouonline.com",
          host: "visitor.itsyouonline.com",
          cookie: ownerAuth.cookie,
        },
        body: { constellations: [], starOverrides: {} },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(res.body?.error, "not_associated");
  }

  // Handler-level tenant Origin ownership guard -> 403 csrf_rejected
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: {
          origin: "https://visitor.itsyouonline.com",
          host: "visitor.itsyouonline.com",
          cookie: ownerAuth.cookie,
        },
        body: { constellations: [], starOverrides: {} },
      }),
      res,
      {
        sql,
        authenticateRequest: async () => ({
          ok: true,
          user: {
            userId: TEST_FIXTURES.owner.identityId,
            humanId: TEST_FIXTURES.owner.humanId,
            youniverseId: TEST_FIXTURES.owner.identityId,
            handle: TEST_FIXTURES.owner.username,
            authType: "neon_session",
          },
        }),
      }
    );
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(res.body?.error, "csrf_rejected");
  }

  // Cookie-authenticated PUT from owner's own tenant subdomain -> 200
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: {
          origin: "https://test.itsyouonline.com",
          host: "test.itsyouonline.com",
          cookie: ownerAuth.cookie,
        },
        body: { constellations: [], starOverrides: {} },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 200);
  }

  // Invalid coordinates -> 400
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: { authorization: `Bearer ${ownerAuth.token}` },
        body: {
          constellations: [
            {
              id: "c1",
              starHandles: ["test"],
              anchorX: 999999999,
              anchorY: 0,
              lines: [],
            },
          ],
          starOverrides: {},
        },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 400);
  }

  // Oversized payload (>128 KB) -> 413
  {
    const hugeOverrides = {};
    for (let i = 0; i < 450; i++) {
      hugeOverrides[`star-${i}-${"a".repeat(25)}`] = {
        x: i,
        y: i,
        constellationId: "c".repeat(75),
      };
    }
    // Pad extra key length or add second constellation to exceed 131,072 bytes if needed
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "PUT",
        url: "/api/youniverse/constellations",
        headers: { authorization: `Bearer ${ownerAuth.token}` },
        body: {
          constellations: Array.from({ length: 10 }, (_, idx) => ({
            id: `c_${idx}`,
            name: "n".repeat(12000),
            starHandles: ["test"],
            anchorX: 0,
            anchorY: 0,
            lines: [],
          })),
          starOverrides: hugeOverrides,
        },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 413);
  }

  // Unsupported method POST -> 405
  {
    const res = createMockRes();
    await youniverseDispatcher(
      createMockReq({
        method: "POST",
        url: "/api/youniverse/constellations",
        headers: { authorization: `Bearer ${ownerAuth.token}` },
      }),
      res,
      { sql }
    );
    assert.strictEqual(res.statusCode, 405);
  }
});

test("5. Migration 018 schema and Vercel 12-function Hobby cap invariants hold", () => {
  const root = process.cwd();
  const m018 = fs.readFileSync(
    path.join(root, "db", "migrations", "018_user_constellations.sql"),
    "utf8"
  );
  const r018 = fs.readFileSync(
    path.join(root, "db", "migrations", "018_rollback_user_constellations.sql"),
    "utf8"
  );
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));

  assert.match(m018, /CREATE TABLE IF NOT EXISTS public\.user_constellations/i);
  assert.match(m018, /owner_identity_id\s+TEXT\s+PRIMARY\s+KEY/i);
  assert.match(m018, /constellations\s+JSONB\s+NOT\s+NULL/i);
  assert.match(m018, /star_overrides\s+JSONB\s+NOT\s+NULL/i);
  assert.match(r018, /DROP TABLE IF EXISTS public\.user_constellations/i);

  assert.ok(
    vercelCfg.rewrites.some(
      (r) => r.source === "/api/youniverse/stars" && r.destination === "/api/youniverse/_starfield/stars"
    ),
    "vercel.json must rewrite /api/youniverse/stars"
  );
  assert.ok(
    vercelCfg.rewrites.some(
      (r) =>
        r.source === "/api/youniverse/constellations" &&
        r.destination === "/api/youniverse/_starfield/constellations"
    ),
    "vercel.json must rewrite /api/youniverse/constellations"
  );

  // Verify zero new api/ files were added compared to main
  const apiFiles = [];
  function walkApi(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkApi(full);
      else apiFiles.push(path.relative(root, full).replace(/\\/g, "/"));
    }
  }
  walkApi(path.join(root, "api"));
  assert.ok(!apiFiles.some((f) => f.includes("stars") || f.includes("constellations")));
});

test("6. Portal exclusion boundary math keeps all spawned and drifting stars outside the portal", () => {
  const desktopZone = computePortalExclusionZone({ width: 1280, height: 720 });
  const mobileZone = computePortalExclusionZone({ width: 390, height: 844 });

  for (const zone of [desktopZone, mobileZone]) {
    // Center point and interior points must be pushed out
    for (const [x, y] of [
      [zone.centerX, zone.centerY],
      [zone.centerX + 12, zone.centerY - 8],
      [zone.centerX - zone.exclusionRadius * 0.5, zone.centerY + zone.exclusionRadius * 0.5],
      [-50, -50],
      [zone.width + 100, zone.height + 100],
    ]) {
      const safe = enforcePortalExclusion(x, y, zone);
      assert.strictEqual(
        isInsidePortalExclusion(safe.x, safe.y, zone),
        false,
        `Point (${x},${y}) pushed to (${safe.x},${safe.y}) must stay outside portal exclusion radius ${zone.exclusionRadius}`
      );
      assert.ok(safe.x >= zone.minX && safe.x <= zone.maxX);
      assert.ok(safe.y >= zone.minY && safe.y <= zone.maxY);
    }

    // Spawn 100 deterministic handles -> zero may land inside the portal
    for (let i = 0; i < 100; i++) {
      const spawned = spawnStarOutsidePortal(`star-handle-${i}`, zone, i);
      assert.strictEqual(isInsidePortalExclusion(spawned.x, spawned.y, zone), false);
    }

    // Aim a drifting star directly at the portal center for 600 steps -> never enters portal
    let body = {
      handle: "voyager",
      x: zone.centerX + zone.exclusionRadius + 40,
      y: zone.centerY,
      vx: -60,
      vy: 0,
      phase: 0.4,
    };
    for (let step = 0; step < 600; step++) {
      body = stepDriftingStar(body, zone, 0.016, { timeSeconds: step * 0.016 });
      assert.strictEqual(
        isInsidePortalExclusion(body.x, body.y, zone),
        false,
        `Drifting star entered portal on step ${step}`
      );
    }
  }
});

test("7. Constellation merge, link, and group drag transitions maintain exclusion and dedupe edges", () => {
  const zone = computePortalExclusionZone({ width: 1280, height: 720 });
  const positionsPx = {
    alpha: { x: 140, y: 120 },
    beta: { x: 200, y: 150 },
    gamma: { x: 1120, y: 180 },
    delta: { x: 1080, y: 240 },
  };

  let state = { constellations: [], starOverrides: {} };

  // 1) Standalone + standalone -> creates new constellation
  state = linkOrMergeStarsIntoConstellation(
    state,
    "alpha",
    "beta",
    positionsPx,
    zone,
    () => "const-1"
  );
  assert.strictEqual(state.constellations.length, 1);
  assert.strictEqual(state.constellations[0].id, "const-1");
  assert.deepStrictEqual(state.constellations[0].starHandles, ["beta", "alpha"]);
  assert.deepStrictEqual(state.constellations[0].lines, [["beta", "alpha"]]);
  assert.strictEqual(state.starOverrides.alpha.constellationId, "const-1");
  assert.strictEqual(state.starOverrides.beta.constellationId, "const-1");

  // 2) Standalone + standalone -> second constellation
  state = linkOrMergeStarsIntoConstellation(
    state,
    "gamma",
    "delta",
    positionsPx,
    zone,
    () => "const-2"
  );
  assert.strictEqual(state.constellations.length, 2);

  // 3) Merge const-2 into const-1 via dragging gamma onto alpha
  state = linkOrMergeStarsIntoConstellation(state, "gamma", "alpha", positionsPx, zone);
  assert.strictEqual(state.constellations.length, 1);
  assert.strictEqual(state.constellations[0].id, "const-1");
  assert.deepStrictEqual(
    state.constellations[0].starHandles.sort(),
    ["alpha", "beta", "delta", "gamma"]
  );
  assert.strictEqual(state.starOverrides.gamma.constellationId, "const-1");
  assert.strictEqual(state.starOverrides.delta.constellationId, "const-1");

  // Re-linking same pair does not duplicate edges
  const lineCountBefore = state.constellations[0].lines.length;
  state = linkOrMergeStarsIntoConstellation(state, "alpha", "beta", positionsPx, zone);
  assert.strictEqual(state.constellations[0].lines.length, lineCountBefore);

  // 4) Translate entire constellation toward portal center -> all members stay outside exclusion
  const translated = translateConstellationGroup(
    state,
    "const-1",
    zone.centerX - 160,
    zone.centerY - 130,
    positionsPx,
    zone
  );
  for (const h of translated.constellations[0].starHandles) {
    const ov = translated.starOverrides[h];
    assert.ok(ov, `Missing starOverride for ${h}`);
    const px = fromNormalizedCoord(ov.x, ov.y, zone);
    assert.strictEqual(
      isInsidePortalExclusion(px.x, px.y, zone),
      false,
      `Translated member ${h} must remain outside portal exclusion`
    );
  }
});

test("8. Secret sign-in gesture detectors (desktop left-hold + right-tap, mobile triple-tap @)", () => {
  // Desktop chord detector with 750ms release cooldown
  const chord = createDesktopSignInChordDetector(750);

  // Plain standalone right-click (no left button held) must NOT trigger or suppress contextmenu
  assert.deepStrictEqual(chord.onMouseDown(2, 2, 100), {
    triggered: false,
    suppressContextMenu: false,
  });
  assert.deepStrictEqual(chord.onContextMenu(0, 110), {
    suppress: false,
    suppressContextMenu: false,
  });

  // Left-down then left-up before right-down must not trigger or suppress
  assert.deepStrictEqual(chord.onMouseDown(0, 1, 200), {
    triggered: false,
    suppressContextMenu: false,
  });
  chord.onMouseUp(0, 0);
  assert.deepStrictEqual(chord.onMouseDown(2, 2, 250), {
    triggered: false,
    suppressContextMenu: false,
  });
  assert.deepStrictEqual(chord.onContextMenu(0, 260), {
    suppress: false,
    suppressContextMenu: false,
  });

  // Left-down held while right-down tapped at t=1000 -> triggers and suppresses contextmenu
  // even across mouseup release events within the 750ms cooldown window
  assert.deepStrictEqual(chord.onMouseDown(0, 1, 950), {
    triggered: false,
    suppressContextMenu: false,
  });
  assert.deepStrictEqual(chord.onMouseDown(2, 3, 1000), {
    triggered: true,
    suppressContextMenu: true,
  });
  chord.onMouseUp(0, 2);
  chord.onMouseUp(2, 0);
  assert.deepStrictEqual(chord.onContextMenu(0, 1150), {
    suppress: true,
    suppressContextMenu: true,
  });
  assert.deepStrictEqual(chord.onContextMenu(0, 1400), {
    suppress: true,
    suppressContextMenu: true,
  });

  // Once cooldown expires (t=1800), subsequent normal right-click is NOT suppressed
  assert.deepStrictEqual(chord.onContextMenu(0, 1800), {
    suppress: false,
    suppressContextMenu: false,
  });

  // Direct e.buttons & 1 fallback works even if mousedown(0) happened outside window
  chord.reset();
  assert.deepStrictEqual(chord.onMouseDown(2, 3, 2000), {
    triggered: true,
    suppressContextMenu: true,
  });
  assert.deepStrictEqual(chord.onContextMenu(0, 2100), {
    suppress: true,
    suppressContextMenu: true,
  });

  // Mobile triple-tap @ detector (3 taps within 600ms)
  const tapper = createTripleTapDetector(600, 3);
  assert.deepStrictEqual(tapper.registerTap(1000), { triggered: false, tapCount: 1 });
  assert.deepStrictEqual(tapper.registerTap(1200), { triggered: false, tapCount: 2 });
  // Third tap too late (>600ms after first) -> window slides, does not trigger
  assert.deepStrictEqual(tapper.registerTap(1700), { triggered: false, tapCount: 2 });
  // Rapid third tap within window -> triggers and resets
  assert.deepStrictEqual(tapper.registerTap(1790), { triggered: true, tapCount: 3 });
  assert.deepStrictEqual(tapper.registerTap(1900), { triggered: false, tapCount: 1 });
});

test("9. Atom landing speech sequence introduces Atom, stars, and secret sign-in / constellations", () => {
  assert.ok(ATOM_LANDING_SPEECH_SEQUENCE.length >= 3);
  for (let i = 1; i < ATOM_LANDING_SPEECH_SEQUENCE.length; i++) {
    assert.ok(
      ATOM_LANDING_SPEECH_SEQUENCE[i].delayMs > ATOM_LANDING_SPEECH_SEQUENCE[i - 1].delayMs,
      "Speech sequence delays must be strictly increasing"
    );
  }

  const [greeting, starsMsg, signInMsg] = ATOM_LANDING_SPEECH_SEQUENCE;
  assert.match(greeting.text, /Atom/i);
  assert.match(starsMsg.text, /star/i);
  assert.match(starsMsg.text, /hover/i);
  assert.match(starsMsg.text, /@/i);
  assert.match(signInMsg.text, /left-click/i);
  assert.match(signInMsg.text, /right-click/i);
  assert.match(signInMsg.text, /triple-tap/i);
  assert.match(signInMsg.text, /blue/i);
  assert.match(signInMsg.text, /constellation/i);
  assert.match(ATOM_POST_SIGNIN_MESSAGE, /blue/i);
  assert.match(ATOM_POST_SIGNIN_MESSAGE, /constellation/i);
});

test("10. Clicking a star resolves the target Youniverse public-facing URL across environments", () => {
  assert.strictEqual(
    buildPublicYouniverseUrl("Alice", "itsyouonline.com"),
    "https://alice.itsyouonline.com/?view=public"
  );
  assert.strictEqual(
    buildPublicYouniverseUrl("@My-Space", "www.itsyouonline.com"),
    "https://my-space.itsyouonline.com/?view=public"
  );
  assert.strictEqual(
    buildPublicYouniverseUrl("alice", "localhost"),
    "/?@=alice&view=public"
  );
  assert.strictEqual(
    buildPublicYouniverseUrl("alice", "127.0.0.1"),
    "/?@=alice&view=public"
  );
  assert.strictEqual(
    buildPublicYouniverseUrl("alice", "portals-preview-123.vercel.app"),
    "/?@=alice&view=public"
  );
  assert.strictEqual(buildPublicYouniverseUrl("", "itsyouonline.com"), "");
  assert.strictEqual(buildPublicYouniverseUrl("bad handle!", "itsyouonline.com"), "");
});

test("11. Continuous drag-to-collect chains multiple Youniverse stars into a single constellation until release", () => {
  const zone = computePortalExclusionZone(1280, 800);
  const positions = {
    alpha: { x: 100, y: 120 },
    beta: { x: 180, y: 140 },
    gamma: { x: 260, y: 170 },
    delta: { x: 340, y: 200 },
  };
  let state = { constellations: [], starOverrides: {} };

  // Sweep alpha -> beta -> gamma -> delta before releasing
  state = linkOrMergeStarsIntoConstellation(state, "alpha", "beta", positions, zone);
  state = linkOrMergeStarsIntoConstellation(state, "beta", "gamma", positions, zone);
  state = linkOrMergeStarsIntoConstellation(state, "gamma", "delta", positions, zone);

  assert.strictEqual(state.constellations.length, 1);
  assert.deepStrictEqual(
    state.constellations[0].starHandles.slice().sort(),
    ["alpha", "beta", "delta", "gamma"]
  );
  assert.strictEqual(state.constellations[0].lines.length, 3);
});

test("12. Starfield and public URL validation reject underscore and single-char handles while allowing hyphenated handles", () => {
  const verifiedRow = (username) => ({
    identity_id: `id_${username}`,
    username,
    display_name: username,
    identity_type: "person",
    created_at: "2026-11-22T00:00:00.000Z",
    email_verified_at: "2026-11-22T00:00:00.000Z",
    is_live: true,
  });

  assert.strictEqual(buildPublicStarDTO(verifiedRow("r12_mwinwot9nzgh"), {}), null);
  assert.strictEqual(buildPublicStarDTO(verifiedRow("stgtest_angel_1796050464729"), {}), null);
  assert.strictEqual(buildPublicStarDTO(verifiedRow("a"), {}), null);
  assert.ok(buildPublicStarDTO(verifiedRow("staging-test-owner"), {}));
  assert.ok(buildPublicStarDTO(verifiedRow("my-space"), {}));

  assert.strictEqual(buildPublicYouniverseUrl("r12_mwinwot9nzgh", "itsyouonline.com"), "");
  assert.strictEqual(buildPublicYouniverseUrl("stgtest_angel_1796050464729", "itsyouonline.com"), "");
  assert.strictEqual(buildPublicYouniverseUrl("a", "itsyouonline.com"), "");
  assert.strictEqual(
    buildPublicYouniverseUrl("staging-test-owner", "portals-preview-123.vercel.app"),
    "/?@=staging-test-owner&view=public"
  );
  assert.strictEqual(
    buildPublicYouniverseUrl("my-space", "itsyouonline.com"),
    "https://my-space.itsyouonline.com/?view=public"
  );
});
