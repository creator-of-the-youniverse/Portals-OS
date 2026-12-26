/**
 * tests/founding-angels-purchase-experience.test.mjs
 *
 * Customer journey tests for the three paid Founding tiers:
 *   - Founding Angel ($100)
 *   - Founding Archangel ($250)
 *   - Founding Cherubim ($500)
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import stripeHandler, { resolveTrustedOrigin } from "../api/stripe/[action].ts";
import {
  createFoundingAngelCheckoutSession,
  getFoundingAngelStatus,
  FoundingMemberAlreadyExistsError,
} from "../lib/foundingAngelsService.ts";

function createMockReqRes({
  method = "GET",
  url = "/",
  query = {},
  headers = {},
  body = null,
}) {
  const req = {
    method,
    url,
    query: { ...query },
    headers: { ...headers },
    body,
    on(event, cb) {
      if (event === "data" && body) {
        cb(Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)));
      }
      if (event === "end") {
        cb();
      }
      return this;
    },
  };

  const res = {
    statusCode: 200,
    headers: {},
    bodyData: null,
    redirectUrl: null,
    ended: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.bodyData = data;
      this.ended = true;
      return this;
    },
    redirect(url) {
      this.redirectUrl = url;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };

  return { req, res };
}

function createMockDb() {
  const orders = new Map();
  const memberships = new Map();

  const mockPool = {
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, " ").trim();

      if (q === "BEGIN" || q === "COMMIT" || q === "ROLLBACK") {
        return { rows: [] };
      }

      if (q.startsWith("SELECT pg_advisory_xact_lock")) {
        return { rows: [{ pg_advisory_xact_lock: null }] };
      }

      if (q.includes("FROM public.founding_angels_platform_setup")) {
        return { rows: [{ is_completed: true, completed_at: new Date().toISOString() }] };
      }

      if (q.includes("FROM public.founding_tier_inventory_status")) {
        const now = Date.now();
        const caps = [
          ["founding_angel", 700],
          ["founding_archangel", 200],
          ["founding_cherubim", 100],
        ];
        return {
          rows: caps.map(([tier_key, seat_cap]) => ({
            tier_key,
            seat_cap,
            seats_taken: Array.from(memberships.values()).filter(
              (m) =>
                (m.founding_tier || "founding_angel") === tier_key &&
                (m.status === "active" || m.status === "suspended")
            ).length,
            seats_held: Array.from(orders.values()).filter(
              (o) =>
                (o.founding_tier || "founding_angel") === tier_key &&
                (o.status === "creating_session" || o.status === "open") &&
                (!o.checkout_expires_at || new Date(o.checkout_expires_at).getTime() > now)
            ).length,
          })),
        };
      }

      if (q.includes("FROM public.founding_angel_memberships") && q.includes("status IN ('active', 'suspended')")) {
        const idId = params[0];
        const humanId = params[1];
        const match = Array.from(memberships.values()).find(
          (m) =>
            (m.identity_id === idId || (humanId && m.human_id === humanId)) &&
            (m.status === "active" || m.status === "suspended")
        );
        return { rows: match ? [match] : [] };
      }

      if (q.includes("FROM public.founding_angel_orders") && q.includes("WHERE identity_id = $1") && q.includes("status IN ('creating_session', 'open')")) {
        const idId = params[0];
        const active = Array.from(orders.values()).filter(
          (o) => o.identity_id === idId && (o.status === "creating_session" || o.status === "open")
        );
        return { rows: active };
      }

      if (q.startsWith("INSERT INTO public.founding_angel_orders")) {
        const id = `order_${orders.size + 1}`;
        const newOrder = {
          id,
          identity_id: params[0],
          amount_cents: params[1],
          currency: "usd",
          livemode: params[2],
          stripe_idempotency_key: params[3],
          founding_tier: params[4] || "founding_angel",
          human_id: params[5] ?? null,
          stripe_product_id: params[6] ?? null,
          stripe_price_id: params[7] ?? null,
          status: "creating_session",
          checkout_expires_at: new Date(Date.now() + 1800000),
          stripe_checkout_session_id: null,
          created_at: new Date(),
          refunded_amount_cents: 0,
          chargeback_amount_cents: 0,
        };
        orders.set(id, newOrder);
        return { rows: [{ id, stripe_idempotency_key: params[3] }] };
      }

      if (q.startsWith("UPDATE public.founding_angel_orders") && q.includes("SET status = 'open'")) {
        const ord = orders.get(params[0]);
        if (ord) {
          ord.status = "open";
          ord.stripe_checkout_session_id = params[1];
          ord.stripe_checkout_url = params[2];
        }
        return { rows: [ord] };
      }

      if (q.includes("FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE")) {
        const ord = orders.get(params[0]);
        return { rows: ord ? [ord] : [] };
      }

      if (q.includes("FROM public.founding_angel_orders") && q.includes("WHERE identity_id = $1")) {
        const idId = params[0];
        const sidOrId = params[1];
        const match = Array.from(orders.values()).find(
          (o) => o.identity_id === idId && (o.stripe_checkout_session_id === sidOrId || o.id === sidOrId)
        );
        return { rows: match ? [match] : [] };
      }

      if (q.includes("FROM public.founding_angel_memberships") && q.includes("WHERE order_id = $1")) {
        const orderId = params[0];
        const mem = Array.from(memberships.values()).find((m) => m.order_id === orderId);
        return { rows: mem ? [mem] : [] };
      }

      throw new Error(`Unhandled mock query: ${q}`);
    },
    async connect() {
      return {
        query: async (sql, params) => mockPool.query(sql, params),
        release: () => {},
      };
    },
  };

  return { orders, memberships, mockPool };
}

function makeMockStripeForPrice(priceId, productId, unitAmount) {
  return {
    prices: {
      async retrieve(requestedId) {
        assert.strictEqual(requestedId, priceId);
        return {
          id: priceId,
          active: true,
          type: "one_time",
          recurring: null,
          currency: "usd",
          unit_amount: unitAmount,
          livemode: false,
          product: productId,
          metadata: { kind: "full" },
        };
      },
    },
    checkout: {
      sessions: {
        async create(params) {
          assert.strictEqual(params.mode, "payment", "Must be one-time payment");
          assert.strictEqual(params.line_items[0].price, priceId);
          assert.strictEqual(params.line_items[0].quantity, 1);
          assert.strictEqual(params.metadata.type, "founding_angel");
          assert.strictEqual(
            params.success_url,
            "https://itsyouonline.com/founding-angels/success?session_id={CHECKOUT_SESSION_ID}"
          );
          assert.strictEqual(
            params.cancel_url,
            "https://itsyouonline.com/founding-angels?canceled=true"
          );

          return {
            id: "cs_test_success_123",
            url: "https://checkout.stripe.com/pay/cs_test_success_123",
          };
        },
      },
    },
  };
}

test("1. Public offer page renders three tiers ($100, $250, $500) without legacy $200 or 500-cap copy", () => {
  const offerContent = fs.readFileSync("components/founding-angels/FoundingAngelsOffer.tsx", "utf8");
  const catalogContent = fs.readFileSync("lib/foundingTiersCatalog.ts", "utf8");

  assert.match(catalogContent, /Founding Angel/);
  assert.match(catalogContent, /Founding Archangel/);
  assert.match(catalogContent, /Founding Cherubim/);
  assert.match(catalogContent, /\$100/);
  assert.match(catalogContent, /\$250/);
  assert.match(catalogContent, /\$500/);

  assert.doesNotMatch(offerContent, /\$200/, "Legacy $200 price must be removed");
  assert.doesNotMatch(offerContent, /500\s*Members|Editions\s*001|Strict\s*500\s*Cap/i, "Legacy 500-cap copy must be removed");
  assert.doesNotMatch(offerContent, /price_1UgF|prod_Vhe/, "Browser code must never embed Stripe IDs");
  assert.doesNotMatch(catalogContent, /price_1UgF|prod_Vhe/, "Browser catalog must never embed Stripe IDs");

  assert.match(offerContent, /Not An Investment/i);
  assert.doesNotMatch(offerContent, /Unrevocable/i);
  assert.match(offerContent, /dispute and refund terms/i);
  assert.match(offerContent, /\/api\/stripe\/founding-angels-checkout/);
  assert.match(offerContent, /OwnerLoginModal/);
});

test("2. Unauthenticated purchase attempt fails closed", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "test", "key"].join("_");

  const { req, res } = createMockReqRes({
    method: "POST",
    url: "/api/stripe/founding-angels-checkout",
    query: { action: "founding-angels-checkout" },
    headers: {},
    body: { tier: "founding_angel" },
  });

  await stripeHandler(req, res, { salesEnabled: true });
  assert.strictEqual(res.statusCode, 401);
  assert.strictEqual(res.bodyData?.status, "unauthorized");
});

test("3. Authenticated purchase resolves trusted Stripe Price ID and returns Stripe URL", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "test", "key"].join("_");
  const { mockPool } = createMockDb();
  const mockStripe = makeMockStripeForPrice(
    "price_1UgFX36Q96imWgeoziMdQxi3",
    "prod_Vheq71qMXCYMbl",
    25000
  );

  const result = await createFoundingAngelCheckoutSession(
    "usr_test_verified_1",
    "https://itsyouonline.com/founding-angels",
    {
      pool: mockPool,
      stripe: mockStripe,
      salesEnabled: true,
      tier: "founding_archangel",
    }
  );

  assert.ok(result.orderId);
  assert.strictEqual(result.tier, "founding_archangel");
  assert.strictEqual(result.amountCents, 25000);
  assert.strictEqual(result.sessionId, "cs_test_success_123");
  assert.strictEqual(result.url, "https://checkout.stripe.com/pay/cs_test_success_123");
});

test("4. Duplicate checkout submission is prevented when active order exists", async () => {
  const { mockPool, orders } = createMockDb();

  orders.set("order_existing", {
    id: "order_existing",
    identity_id: "usr_test_verified_1",
    status: "open",
    checkout_expires_at: new Date(Date.now() + 1800000),
  });

  const mockStripe = makeMockStripeForPrice(
    "price_1UgFWb6Q96imWgeoPInV6gL1",
    "prod_VheqtyGR0nqCs5",
    10000
  );

  await assert.rejects(
    async () => {
      await createFoundingAngelCheckoutSession(
        "usr_test_verified_1",
        "https://itsyouonline.com/founding-angels",
        { pool: mockPool, stripe: mockStripe, salesEnabled: true, tier: "founding_angel" }
      );
    },
    /An active Founding checkout session already exists/
  );
});

test("5. Existing Founding member cannot purchase again or downgrade (returns 409 ALREADY_MEMBER)", async () => {
  const { mockPool, memberships } = createMockDb();
  memberships.set(1, {
    member_number: 1,
    identity_id: "usr_test_verified_1",
    founding_tier: "founding_cherubim",
    status: "active",
  });

  const mockStripe = makeMockStripeForPrice(
    "price_1UgFWb6Q96imWgeoPInV6gL1",
    "prod_VheqtyGR0nqCs5",
    10000
  );

  await assert.rejects(
    async () => {
      await createFoundingAngelCheckoutSession(
        "usr_test_verified_1",
        "https://itsyouonline.com/founding-angels",
        { pool: mockPool, stripe: mockStripe, salesEnabled: true, tier: "founding_angel" }
      );
    },
    (err) => {
      assert.ok(err instanceof FoundingMemberAlreadyExistsError);
      assert.strictEqual(err.code, "ALREADY_MEMBER");
      assert.strictEqual(err.currentTier, "founding_cherubim");
      return true;
    }
  );
});

test("6. Checkout cancellation return page explains return without asserting unverified payment state", () => {
  const cancelContent = fs.readFileSync("components/founding-angels/FoundingAngelsCancel.tsx", "utf8");

  assert.match(cancelContent, /Order Canceled/i);
  assert.match(cancelContent, /returned from the checkout session/i);
  assert.doesNotMatch(cancelContent, /No charges were made/i);
  assert.match(cancelContent, /\/founding-angels/);
});

test("7. Success page bounds polling and does not falsely claim fulfillment on redirect alone", () => {
  const successContent = fs.readFileSync("components/founding-angels/FoundingAngelsSuccess.tsx", "utf8");

  assert.match(successContent, /\/api\/stripe\/founding-angels-status/);
  assert.match(successContent, /status === "fulfilled"/);
  assert.match(successContent, /status === "pending"/);
  assert.match(successContent, /pollCountRef/);
  assert.match(successContent, /startTimeRef/);
  assert.match(successContent, /30000/);
  assert.match(successContent, /isRequestInFlightRef/);
});

test("8. Pending fulfillment query returns status 'pending' without a member number", async () => {
  const { mockPool, orders } = createMockDb();

  orders.set("order_open_1", {
    id: "order_open_1",
    identity_id: "usr_test_verified_1",
    founding_tier: "founding_archangel",
    amount_cents: 25000,
    status: "open",
    stripe_checkout_session_id: "cs_pending_123",
    created_at: new Date(),
  });

  const res = await getFoundingAngelStatus("usr_test_verified_1", "cs_pending_123", { pool: mockPool });

  assert.strictEqual(res.found, true);
  assert.strictEqual(res.status, "pending");
  assert.strictEqual(res.tier, "founding_archangel");
  assert.strictEqual(res.memberNumber, undefined);
});

test("9. Confirmed fulfillment displays authoritative tier and permanent member number", async () => {
  const { mockPool, orders, memberships } = createMockDb();

  orders.set("order_paid_1", {
    id: "order_paid_1",
    identity_id: "usr_test_verified_1",
    founding_tier: "founding_cherubim",
    amount_cents: 50000,
    status: "paid",
    stripe_checkout_session_id: "cs_confirmed_123",
    created_at: new Date(),
  });

  memberships.set(42, {
    member_number: 42,
    order_id: "order_paid_1",
    identity_id: "usr_test_verified_1",
    founding_tier: "founding_cherubim",
    status: "active",
    granted_at: "2026-11-09T12:00:00Z",
  });

  const res = await getFoundingAngelStatus("usr_test_verified_1", "cs_confirmed_123", { pool: mockPool });

  assert.strictEqual(res.found, true);
  assert.strictEqual(res.status, "fulfilled");
  assert.strictEqual(res.tier, "founding_cherubim");
  assert.strictEqual(res.tierLabel, "Founding Cherubim");
  assert.strictEqual(res.memberNumber, 42);
  assert.strictEqual(res.membershipStatus, "active");
});

test("10. Missing identity or unknown session ID fails closed safely", async () => {
  const { mockPool } = createMockDb();

  const res1 = await getFoundingAngelStatus("", "cs_unknown", { pool: mockPool });
  assert.strictEqual(res1.found, false);
  assert.strictEqual(res1.status, "not_found");

  const res2 = await getFoundingAngelStatus("usr_test_verified_1", "cs_nonexistent", { pool: mockPool });
  assert.strictEqual(res2.found, false);
  assert.strictEqual(res2.status, "not_found");
});

test("11. Cross-tenant isolation protects order status queries across identities", async () => {
  const { mockPool, orders, memberships } = createMockDb();

  orders.set("order_user_1", {
    id: "order_user_1",
    identity_id: "usr_test_verified_1",
    founding_tier: "founding_angel",
    status: "paid",
    stripe_checkout_session_id: "cs_secret_1",
    created_at: new Date(),
  });

  memberships.set(7, {
    member_number: 7,
    order_id: "order_user_1",
    identity_id: "usr_test_verified_1",
    founding_tier: "founding_angel",
    status: "active",
    granted_at: new Date().toISOString(),
  });

  const crossTenantResult = await getFoundingAngelStatus("usr_test_verified_2", "cs_secret_1", { pool: mockPool });

  assert.strictEqual(crossTenantResult.found, false);
  assert.strictEqual(crossTenantResult.status, "not_found");
});

test("12. Client router in App.tsx maps all three Founding Angels routes", () => {
  const appContent = fs.readFileSync("App.tsx", "utf8");

  assert.match(appContent, /isFoundingAngelsSuccess/);
  assert.match(appContent, /isFoundingAngelsCancel/);
  assert.match(appContent, /isFoundingAngelsOffer/);
  assert.match(appContent, /<FoundingAngelsOffer/);
  assert.match(appContent, /<FoundingAngelsSuccess/);
  assert.match(appContent, /<FoundingAngelsCancel/);
});

test("13. DEF-01: Canonical Return Origin & Hostile Origin Rejection", () => {
  const prodEnv = { NODE_ENV: "production", APP_URL: "https://itsyouonline.com" };
  assert.strictEqual(resolveTrustedOrigin({ headers: { host: "evil.com" } }, prodEnv), "https://itsyouonline.com");

  const devEnv = { NODE_ENV: "development" };
  assert.strictEqual(
    resolveTrustedOrigin({ headers: { origin: "http://localhost:5173" } }, devEnv),
    "http://localhost:5173"
  );

  assert.throws(
    () => resolveTrustedOrigin({ headers: { host: "evil.com" } }, devEnv),
    /Untrusted host or origin/
  );
});

test("14. Existing Founding member in dispatcher maps to HTTP 409 already-member", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "test", "key"].join("_");
  const { mockPool, memberships } = createMockDb();

  memberships.set(1, {
    member_number: 1,
    identity_id: "usr_test_verified_1",
    founding_tier: "founding_archangel",
    status: "active",
  });

  const { req, res } = createMockReqRes({
    method: "POST",
    url: "/api/stripe/founding-angels-checkout",
    query: { action: "founding-angels-checkout" },
    headers: {
      authorization: "Bearer valid_token_1",
      host: "localhost:5173",
    },
    body: { tier: "founding_cherubim" },
  });

  const mockAuth = async () => ({
    ok: true,
    user: {
      userId: "usr_test_verified_1",
      youniverseId: "usr_test_verified_1",
      handle: "patron1",
      authType: "neon_session",
    },
  });

  const mockStripe = makeMockStripeForPrice(
    "price_1UgFXV6Q96imWgeoU0pG95bi",
    "prod_VherUKJrLMeat3",
    50000
  );

  await stripeHandler(req, res, {
    authenticateRequest: mockAuth,
    pool: mockPool,
    stripe: mockStripe,
    salesEnabled: true,
  });

  assert.strictEqual(res.statusCode, 409);
  assert.strictEqual(res.bodyData?.status, "already-member");
  assert.strictEqual(res.bodyData?.currentTier, "founding_archangel");
  assert.strictEqual(res.bodyData?.upgradesAvailable, false);
});

test("15. Unrelated DB errors return HTTP 500", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "test", "key"].join("_");

  const failingReqRes = createMockReqRes({
    method: "POST",
    url: "/api/stripe/founding-angels-checkout",
    query: { action: "founding-angels-checkout" },
    headers: {
      authorization: "Bearer valid_token_1",
      host: "localhost:5173",
    },
    body: { tier: "founding_angel" },
  });

  const mockAuth = async () => ({
    ok: true,
    user: {
      userId: "usr_test_verified_1",
      youniverseId: "usr_test_verified_1",
      handle: "patron1",
      authType: "neon_session",
    },
  });

  const mockStripe = makeMockStripeForPrice(
    "price_1UgFWb6Q96imWgeoPInV6gL1",
    "prod_VheqtyGR0nqCs5",
    10000
  );

  const failingPool = {
    async connect() {
      throw new Error("Neon connection failed unexpectedly");
    },
    async query() {
      throw new Error("Neon connection failed unexpectedly");
    },
  };

  await stripeHandler(failingReqRes.req, failingReqRes.res, {
    authenticateRequest: mockAuth,
    pool: failingPool,
    stripe: mockStripe,
    salesEnabled: true,
  });

  assert.strictEqual(failingReqRes.res.statusCode, 500);
  assert.strictEqual(failingReqRes.res.bodyData?.status, "error");
});

test("16. DEF-04: Polling timeout states in FoundingAngelsSuccess.tsx provide retry path", () => {
  const successContent = fs.readFileSync("components/founding-angels/FoundingAngelsSuccess.tsx", "utf8");

  assert.match(successContent, /Fulfillment In Progress/i);
  assert.match(successContent, /Check Again/i);
  assert.match(successContent, /clearTimer\(\)/);
});

test("17. R4 HttpOnly cookie compatibility in FoundingAngelsOffer and FoundingAngelsSuccess", () => {
  const offerContent = fs.readFileSync("components/founding-angels/FoundingAngelsOffer.tsx", "utf8");
  const successContent = fs.readFileSync("components/founding-angels/FoundingAngelsSuccess.tsx", "utf8");

  assert.match(offerContent, /fetch\("\/api\/stripe\/founding-angels-checkout",[\s\S]*credentials:\s*"include"/);
  assert.match(offerContent, /setIsAuthenticated\(true\)/);
  assert.doesNotMatch(offerContent, /if\s*\(!sessionToken\)\s*\{\s*setIsLoginModalOpen\(true\)/);

  assert.match(successContent, /fetch\([\s\S]*\/api\/stripe\/founding-angels-status[\s\S]*credentials:\s*"include"/);
  assert.match(successContent, /if\s*\(sessionId\)\s*\{\s*checkStatus\(\)/);
  assert.doesNotMatch(successContent, /if\s*\(!token\)\s*\{\s*setStatus\("unauthenticated"\)/);
});
