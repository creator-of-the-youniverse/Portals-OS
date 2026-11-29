import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import passwordLoginHandler from "../lib/handlers/auth/password/login.ts";

test("public/sw.js bumps cache name to v3 and bypasses /assets/ and /youniverse-bridge.js", async () => {
  const sw = await fs.readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.ok(sw.includes("youniverse-sovereign-v3"));
  assert.equal(sw.includes("youniverse-sovereign-v2"), false);
  assert.ok(sw.includes("/assets/"));
  assert.ok(sw.includes("/youniverse-bridge.js"));
});

test("public/youniverse-bridge.js mounts Shadow DOM pill with Portals and Owner Sign-In links", async () => {
  const bridge = await fs.readFile(
    new URL("../public/youniverse-bridge.js", import.meta.url),
    "utf8"
  );
  assert.ok(bridge.includes("attachShadow"));
  assert.ok(bridge.includes("window.self !== window.top"));
  assert.ok(bridge.includes("https://itsyouonline.com"));
  assert.ok(bridge.includes("/?owner_login=1"));
  assert.equal(/clubyouniverse\.live/i.test(bridge), false);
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
  const fakeSql = async (strings) => {
    const query = strings.join(" ");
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
    verifyPassword: async () => true,
    lookupAuthSubject: async () => ({
      human: { humanId: "human-1", status: "active" },
      authSubject: { id: "subj-1", passwordHash: "hashed", status: "active" },
    }),
    createSession: async () => ({ rawToken: "session-raw-token" }),
  });

  assert.equal(statusCode, 200);
  assert.equal(body?.success, true);
  assert.equal(body?.homeverseHandle, "trader");
});
