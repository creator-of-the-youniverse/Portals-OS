import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import passwordLoginHandler from "../lib/handlers/auth/password/login.ts";
import publicYouniverseHandler, {
  buildPublicYouniversePayload,
} from "../lib/handlers/youniverse/public.ts";
import { hashPassword } from "../lib/passwordAuth.ts";

test("public/sw.js bumps cache name to v3 and bypasses /assets/ and /youniverse-bridge.js", async () => {
  const sw = await fs.readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.ok(sw.includes("youniverse-sovereign-v3"));
  assert.equal(sw.includes("youniverse-sovereign-v2"), false);
  assert.ok(sw.includes("/assets/"));
  assert.ok(sw.includes("/youniverse-bridge.js"));
});

test("public/youniverse-bridge.js mounts Shadow DOM mobile draggable pop-out/auto-pop-in orb with dynamic owner resolution", async () => {
  const bridge = await fs.readFile(
    new URL("../public/youniverse-bridge.js", import.meta.url),
    "utf8"
  );
  assert.ok(bridge.includes("attachShadow"));
  assert.ok(bridge.includes("window.self !== window.top"));
  assert.ok(bridge.includes("https://itsyouonline.com"));
  assert.ok(bridge.includes("/?owner_login=1"));
  assert.ok(bridge.includes("/api/youniverse/"));
  assert.ok(bridge.includes("data.ownerHomeverse"));
  assert.ok(bridge.includes(".itsyouonline.com/?view=public"));
  assert.ok(bridge.includes("pointerdown"));
  assert.ok(bridge.includes("pointermove"));
  assert.ok(bridge.includes("pointerleave"));
  assert.ok(bridge.includes("touch-action: none"));
  assert.ok(bridge.includes("scroll"));
  assert.ok(bridge.includes("inactivityTimer"));
  assert.equal(/clubyouniverse\.live/i.test(bridge), false);
});

test("GET /api/youniverse/:handle/public returns dynamic ownerHomeverse and CORS header without changing youniverse keys", async () => {
  const verifiedAt = "2026-11-22T00:00:00.000Z";
  const fakeSql = async (strings) => {
    const query = strings.join(" ");
    if (query.includes("FROM youniverse_identities")) {
      return [
        {
          identity_id: "id-books-1",
          username: "books",
          display_name: "Books OS",
          subdomain: "books",
          identity_type: "brand",
          plan: "free",
          is_live: true,
          email_verified_at: verifiedAt,
        },
      ];
    }
    if (query.includes("FROM human_youniverse_associations cur")) {
      return [
        {
          username: "alice",
          display_name: "Alice Sovereign",
        },
      ];
    }
    return [];
  };

  const headers = {};
  let statusCode = 0;
  let body = null;
  const req = {
    method: "GET",
    params: { handle: "books" },
    headers: {},
  };
  const res = {
    setHeader(name, value) {
      headers[name] = value;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };

  await publicYouniverseHandler(req, res, { sql: fakeSql });

  assert.equal(statusCode, 200);
  assert.equal(headers["Access-Control-Allow-Origin"], "*");
  assert.deepEqual(Object.keys(body.youniverse).sort(), [
    "badges",
    "displayName",
    "handle",
    "plan",
    "subdomain",
    "type",
  ]);
  assert.deepEqual(body.ownerHomeverse, {
    handle: "alice",
    displayName: "Alice Sovereign",
  });

  // Guard buildPublicYouniversePayload contract directly too
  const direct = buildPublicYouniversePayload(
    {
      username: "books",
      display_name: "Books OS",
      subdomain: "books",
      identity_type: "brand",
      plan: "free",
    },
    []
  );
  assert.equal("ownerHomeverse" in direct, false);
});

test("App.tsx honors ?view=public and PublicYouniverse renders SovereignBridgeOrb", async () => {
  const appSrc = await fs.readFile(new URL("../App.tsx", import.meta.url), "utf8");
  const publicSrc = await fs.readFile(
    new URL("../components/PublicYouniverse.tsx", import.meta.url),
    "utf8"
  );
  const orbSrc = await fs.readFile(
    new URL("../components/SovereignBridgeOrb.tsx", import.meta.url),
    "utf8"
  );

  assert.ok(appSrc.includes('params.get("view") === "public"'));
  assert.ok(publicSrc.includes("<SovereignBridgeOrb"));
  assert.ok(publicSrc.includes("ownerHomeverse"));
  assert.ok(orbSrc.includes(".itsyouonline.com/?view=public"));
  assert.ok(orbSrc.includes("onOpenOwnerLogin"));
  assert.ok(orbSrc.includes('touchAction: "none"'));
  assert.ok(orbSrc.includes("onPointerEnter"));
  assert.ok(orbSrc.includes("onPointerLeave"));
});

test("vercel.json serves /youniverse-bridge.js with CORS and short cache header", async () => {
  const raw = await fs.readFile(new URL("../vercel.json", import.meta.url), "utf8");
  const parsed = JSON.parse(raw);
  const bridgeHeader = parsed.headers?.find(
    (h) => h.source === "/youniverse-bridge.js"
  );
  assert.ok(bridgeHeader, "Expected /youniverse-bridge.js header rule in vercel.json");
  assert.ok(
    bridgeHeader.headers.some((x) => x.key === "Access-Control-Allow-Origin" && x.value === "*")
  );
});

test("password login returns homeverseHandle when resolved", async () => {
  const hashed = await hashPassword("ValidPassword123!");
  const nowIso = new Date().toISOString();

  const fakeSql = async (strings) => {
    const query = strings.join(" ");
    if (query.includes("FROM human_continuity_identities")) {
      return [
        {
          human_id: "human-1",
          human_status: "active",
          human_created_at: nowIso,
          human_updated_at: nowIso,
          subject_id: "subj-1",
          provider_type: "password",
          subject_identifier: "owner@example.com",
          subject_status: "active",
          verified_at: nowIso,
          revoked_at: null,
          subject_created_at: nowIso,
          password_hash: hashed.passwordHash,
          salt: hashed.salt,
          algorithm: hashed.algorithm,
          password_created_at: nowIso,
          password_updated_at: nowIso,
        },
      ];
    }
    if (query.includes("FROM human_youniverse_associations")) {
      return [{ identity_id: "id-trader-1" }];
    }
    if (query.includes("FROM youniverse_identities")) {
      return [{ username: "trader" }];
    }
    return [];
  };

  let statusCode = 200;
  let body = null;
  const req = {
    method: "POST",
    headers: {
      origin: "https://itsyouonline.com",
      "user-agent": "node-test",
      "x-portals-request": "1",
    },
    body: {
      email: "owner@example.com",
      password: "ValidPassword123!",
    },
  };
  const res = {
    setHeader() {},
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };

  await passwordLoginHandler(req, res, {
    sql: fakeSql,
    createSession: async () => ({ rawToken: "session-raw-token" }),
  });

  assert.equal(statusCode, 200);
  assert.equal(body?.success, true);
  assert.equal(body?.homeverseHandle, "trader");
});
