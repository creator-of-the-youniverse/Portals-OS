/**
 * tests/founding-tiers-three-tier.test.mjs
 *
 * Comprehensive verification suite for the three paid Founding tiers:
 *   - founding_angel      ($100 one-time) -> prod_VheqtyGR0nqCs5 / price_1UgFWb6Q96imWgeoPInV6gL1
 *   - founding_archangel  ($250 one-time) -> prod_Vheq71qMXCYMbl / price_1UgFX36Q96imWgeoziMdQxi3
 *   - founding_cherubim   ($500 one-time) -> prod_VherUKJrLMeat3 / price_1UgFXV6Q96imWgeoU0pG95bi
 */

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import stripeHandler from "../api/stripe/[action].ts";
import {
  createFoundingAngelCheckoutSession,
  handleCheckoutSessionCompleted,
  handleCheckoutSessionExpired,
  getCurrentFoundingMembership,
  getFoundingAngelStatus,
  recordRefundIntent,
  FoundingTierValidationError,
  FoundingPriceValidationError,
  FoundingMemberAlreadyExistsError,
} from "../lib/foundingAngelsService.ts";
import {
  getTrustedFoundingTierConfig,
  resolveAndVerifyStripePriceForTier,
} from "../lib/foundingTiersServer.ts";
import { resolveIdentityEntitlements } from "../lib/entitlements.ts";
import { FOUNDING_TIERS_DISPLAY } from "../lib/foundingTiersCatalog.ts";

const CANONICAL_PRICES = {
  price_1UgFWb6Q96imWgeoPInV6gL1: {
    id: "price_1UgFWb6Q96imWgeoPInV6gL1",
    active: true,
    type: "one_time",
    recurring: null,
    currency: "usd",
    unit_amount: 10000,
    livemode: false,
    product: "prod_VheqtyGR0nqCs5",
    metadata: { kind: "full", rank_key: "founding_angel" },
  },
  price_1UgFX36Q96imWgeoziMdQxi3: {
    id: "price_1UgFX36Q96imWgeoziMdQxi3",
    active: true,
    type: "one_time",
    recurring: null,
    currency: "usd",
    unit_amount: 25000,
    livemode: false,
    product: "prod_Vheq71qMXCYMbl",
    metadata: { kind: "full", rank_key: "founding_archangel" },
  },
  price_1UgFXV6Q96imWgeoU0pG95bi: {
    id: "price_1UgFXV6Q96imWgeoU0pG95bi",
    active: true,
    type: "one_time",
    recurring: null,
    currency: "usd",
    unit_amount: 50000,
    livemode: false,
    product: "prod_VherUKJrLMeat3",
    metadata: { kind: "full", rank_key: "founding_cherubim" },
  },
};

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
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.bodyData = data;
      return this;
    },
    redirect(target) {
      this.redirectUrl = target;
      return this;
    },
    end() {
      return this;
    },
  };

  return { req, res };
}

function createStatefulMockDb() {
  const orders = new Map();
  const memberships = new Map();
  const genesisAwards = new Map();
  let nextMemberNumber = 1;

  const pool = {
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

      // Genesis queries
      if (q.includes("FROM public.identity_entitlements")) {
        return { rows: [] };
      }
      if (q.includes("FROM public.genesis_awards")) {
        const award = genesisAwards.get(params[0]);
        return { rows: award ? [award] : [] };
      }

      // Existing membership checks (service guard, current membership, entitlements)
      if (q.includes("FROM public.founding_angel_memberships")) {
        if (q.includes("WHERE order_id = $1 AND identity_id = $2")) {
          const match = Array.from(memberships.values()).find(
            (m) => m.order_id === params[0] && m.identity_id === params[1]
          );
          return { rows: match ? [match] : [] };
        }
        if (q.includes("WHERE order_id = $1")) {
          const match = Array.from(memberships.values()).find((m) => m.order_id === params[0]);
          return { rows: match ? [match] : [] };
        }
        if (q.includes("status IN ('active', 'suspended')")) {
          const match = Array.from(memberships.values()).find(
            (m) =>
              (m.identity_id === params[0] || (params[1] && m.human_id === params[1])) &&
              (m.status === "active" || m.status === "suspended")
          );
          return { rows: match ? [match] : [] };
        }
        if (q.includes("LEFT JOIN public.founding_angel_orders")) {
          const match = Array.from(memberships.values()).find(
            (m) => m.identity_id === params[0] || (params[1] && m.human_id === params[1])
          );
          if (!match) return { rows: [] };
          const ord = orders.get(match.order_id);
          return {
            rows: [
              {
                ...match,
                payment_status: ord?.status ?? null,
                stripe_customer_id: match.stripe_customer_id ?? ord?.stripe_customer_id ?? null,
                stripe_checkout_session_id:
                  match.stripe_checkout_session_id ?? ord?.stripe_checkout_session_id ?? null,
                stripe_payment_intent_id:
                  match.stripe_payment_intent_id ?? ord?.stripe_payment_intent_id ?? null,
              },
            ],
          };
        }
        const match = Array.from(memberships.values()).find(
          (m) => m.identity_id === params[0] || (params[1] && m.human_id === params[1])
        );
        return { rows: match ? [match] : [] };
      }

      // Active checkout check
      if (q.includes("FROM public.founding_angel_orders") && q.includes("status IN ('creating_session', 'open')")) {
        const active = Array.from(orders.values()).filter(
          (o) => o.identity_id === params[0] && (o.status === "creating_session" || o.status === "open")
        );
        return { rows: active };
      }

      // Insert order
      if (q.startsWith("INSERT INTO public.founding_angel_orders")) {
        const id = `ord_${orders.size + 1}`;
        const ord = {
          id,
          identity_id: params[0],
          amount_cents: params[1],
          currency: "usd",
          livemode: params[2],
          stripe_idempotency_key: params[3],
          founding_tier: params[4],
          human_id: params[5],
          stripe_product_id: params[6],
          stripe_price_id: params[7],
          status: "creating_session",
          fulfillment_disposition: null,
          refunded_amount_cents: 0,
          pending_refund_amount_cents: 0,
          chargeback_amount_cents: 0,
          refund_obligation_cents: 0,
          processed_event_ids: [],
          checkout_expires_at: new Date(Date.now() + 1800000),
          stripe_checkout_session_id: null,
          stripe_checkout_url: null,
          stripe_customer_id: null,
          stripe_payment_intent_id: null,
          stripe_charge_id: null,
          created_at: new Date(),
        };
        orders.set(id, ord);
        return { rows: [{ id, stripe_idempotency_key: params[3] }] };
      }

      // Order lookups
      if (q.includes("FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE")) {
        const ord = orders.get(params[0]);
        return { rows: ord ? [ord] : [] };
      }
      if (q.includes("FROM public.founding_angel_orders WHERE stripe_checkout_session_id = $1 FOR UPDATE")) {
        const ord = Array.from(orders.values()).find((o) => o.stripe_checkout_session_id === params[0]);
        return { rows: ord ? [ord] : [] };
      }
      if (q.includes("FROM public.founding_angel_orders") && q.includes("WHERE identity_id = $1")) {
        const ord = Array.from(orders.values()).find(
          (o) => o.identity_id === params[0] && (o.stripe_checkout_session_id === params[1] || o.id === params[1])
        );
        return { rows: ord ? [ord] : [] };
      }

      // Order updates
      if (q.startsWith("UPDATE public.founding_angel_orders")) {
        const ord = orders.get(params[0]);
        if (!ord) return { rows: [] };

        if (q.includes("SET refund_execution_status = 'refund_intent_recorded'")) {
          ord.refund_execution_status = "refund_intent_recorded";
          ord.active_refund_attempt_no = params[1];
          ord.active_refund_idempotency_key = params[2];
          ord.active_refund_amount_cents = params[3];
        } else if (q.includes("SET status = 'open'")) {
          ord.status = "open";
          ord.stripe_checkout_session_id = params[1];
          ord.stripe_checkout_url = params[2];
        } else if (q.includes("SET status = 'expired'")) {
          ord.status = "expired";
          ord.expired_at = new Date();
          if (params[1]) {
            ord.expired_event_id = ord.expired_event_id || params[1];
            ord.processed_event_ids = [...(ord.processed_event_ids || []), params[1]];
          }
        } else if (q.includes("fulfillment_disposition = 'refund_required_overflow'")) {
          ord.status = "paid";
          ord.fulfillment_disposition = "refund_required_overflow";
          ord.refund_obligation_cents = params[6];
          ord.refund_execution_status = "refund_required";
          ord.flagged_for_review = true;
          ord.review_reason = "TIER_CAPACITY_OVERFLOW";
          ord.stripe_payment_intent_id = params[1];
          ord.stripe_charge_id = params[2];
          ord.stripe_customer_id = params[3];
          ord.fulfilled_event_id = params[4];
          ord.stripe_checkout_session_id = ord.stripe_checkout_session_id || params[5];
          ord.processed_event_ids = [...(ord.processed_event_ids || []), params[4]];
          ord.paid_at = new Date();
        } else if (q.includes("fulfillment_disposition = 'refund_required_duplicate'")) {
          ord.status = "paid";
          ord.fulfillment_disposition = "refund_required_duplicate";
          ord.refund_obligation_cents = params[6];
          ord.refund_execution_status = "refund_required";
          ord.flagged_for_review = true;
          ord.review_reason = "DUPLICATE_MEMBERSHIP_RACE";
          ord.stripe_payment_intent_id = params[1];
          ord.stripe_charge_id = params[2];
          ord.stripe_customer_id = params[3];
          ord.fulfilled_event_id = params[4];
          ord.stripe_checkout_session_id = ord.stripe_checkout_session_id || params[5];
          ord.processed_event_ids = [...(ord.processed_event_ids || []), params[4]];
          ord.paid_at = new Date();
        } else if (q.includes("fulfillment_disposition = 'membership_granted'")) {
          ord.status = "paid";
          ord.fulfillment_disposition = "membership_granted";
          ord.stripe_payment_intent_id = params[1];
          ord.stripe_charge_id = params[2];
          ord.stripe_customer_id = params[3];
          ord.fulfilled_event_id = params[4];
          ord.stripe_checkout_session_id = ord.stripe_checkout_session_id || params[5];
          ord.processed_event_ids = [...(ord.processed_event_ids || []), params[4]];
          ord.paid_at = new Date();
        }
        return { rows: [ord] };
      }

      // Insert membership
      if (q.startsWith("INSERT INTO public.founding_angel_memberships")) {
        const memberNumber = nextMemberNumber++;
        const mem = {
          member_number: memberNumber,
          identity_id: params[0],
          order_id: params[1],
          status: "active",
          founding_tier: params[2],
          human_id: params[3],
          stripe_customer_id: params[4],
          stripe_checkout_session_id: params[5],
          stripe_payment_intent_id: params[6],
          granted_at: new Date().toISOString(),
        };
        memberships.set(memberNumber, mem);
        return { rows: [{ member_number: memberNumber, founding_tier: mem.founding_tier }] };
      }

      throw new Error(`Unhandled SQL in stateful mock DB: ${q}`);
    },
    async connect() {
      return {
        query: (sql, params) => pool.query(sql, params),
        release: () => {},
      };
    },
  };

  return { pool, orders, memberships, genesisAwards };
}

function makeStripeMock({ prices = CANONICAL_PRICES, onSessionCreate } = {}) {
  return {
    prices: {
      async retrieve(priceId) {
        if (!prices[priceId]) {
          throw new Error(`No such price: ${priceId}`);
        }
        return prices[priceId];
      },
    },
    checkout: {
      sessions: {
        async create(params, opts) {
          if (onSessionCreate) onSessionCreate(params, opts);
          const idx = Math.random().toString(36).slice(2, 8);
          return {
            id: `cs_test_${idx}`,
            url: `https://checkout.stripe.com/c/pay/cs_test_${idx}`,
          };
        },
      },
    },
    paymentIntents: {
      async retrieve(piId) {
        return { id: piId, latest_charge: `ch_${piId}` };
      },
    },
    webhooks: {
      constructEvent(rawBody, sig, secret) {
        if (sig !== `valid_${secret}`) {
          throw new Error("No signatures found matching the expected signature for payload");
        }
        return JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody));
      },
    },
  };
}

// ============================================================================
// 1. STRIPE PRICE RESOLUTION & VALIDATION
// ============================================================================

test("1. Trusted Stripe Price resolution maps all three Founding tiers accurately", async () => {
  const stripe = makeStripeMock();

  const angel = await resolveAndVerifyStripePriceForTier("founding_angel", stripe);
  assert.strictEqual(angel.productId, "prod_VheqtyGR0nqCs5");
  assert.strictEqual(angel.priceId, "price_1UgFWb6Q96imWgeoPInV6gL1");
  assert.strictEqual(angel.amountCents, 10000);
  assert.strictEqual(angel.currency, "usd");

  const archangel = await resolveAndVerifyStripePriceForTier("founding_archangel", stripe);
  assert.strictEqual(archangel.productId, "prod_Vheq71qMXCYMbl");
  assert.strictEqual(archangel.priceId, "price_1UgFX36Q96imWgeoziMdQxi3");
  assert.strictEqual(archangel.amountCents, 25000);
  assert.strictEqual(archangel.currency, "usd");

  const cherubim = await resolveAndVerifyStripePriceForTier("founding_cherubim", stripe);
  assert.strictEqual(cherubim.productId, "prod_VherUKJrLMeat3");
  assert.strictEqual(cherubim.priceId, "price_1UgFXV6Q96imWgeoU0pG95bi");
  assert.strictEqual(cherubim.amountCents, 50000);
  assert.strictEqual(cherubim.currency, "usd");
});

test("2. Trusted Stripe Price resolution supports test-mode env overrides without exposing them to client", async () => {
  const testEnv = {
    STRIPE_PRODUCT_FOUNDING_ANGEL: "prod_test_angel",
    STRIPE_PRICE_FOUNDING_ANGEL: "price_test_angel",
  };
  const cfg = getTrustedFoundingTierConfig("founding_angel", testEnv);
  assert.strictEqual(cfg.productId, "prod_test_angel");
  assert.strictEqual(cfg.priceId, "price_test_angel");
  assert.strictEqual(cfg.expectedAmountCents, 10000);
});

test("3. Rejects unknown tiers, inactive prices, recurring prices, upgrade prices, and amount/product mismatches", async () => {
  const stripe = makeStripeMock();

  await assert.rejects(
    () => resolveAndVerifyStripePriceForTier("creator_circle", stripe),
    FoundingTierValidationError
  );
  await assert.rejects(
    () => resolveAndVerifyStripePriceForTier(undefined, stripe),
    FoundingTierValidationError
  );

  // Inactive price
  await assert.rejects(
    () =>
      resolveAndVerifyStripePriceForTier(
        "founding_angel",
        makeStripeMock({
          prices: {
            price_1UgFWb6Q96imWgeoPInV6gL1: {
              ...CANONICAL_PRICES.price_1UgFWb6Q96imWgeoPInV6gL1,
              active: false,
            },
          },
        })
      ),
    (err) => err instanceof FoundingPriceValidationError && /inactive/i.test(err.message)
  );

  // Recurring subscription price
  await assert.rejects(
    () =>
      resolveAndVerifyStripePriceForTier(
        "founding_archangel",
        makeStripeMock({
          prices: {
            price_1UgFX36Q96imWgeoziMdQxi3: {
              ...CANONICAL_PRICES.price_1UgFX36Q96imWgeoziMdQxi3,
              type: "recurring",
              recurring: { interval: "month", interval_count: 1 },
            },
          },
        })
      ),
    (err) => err instanceof FoundingPriceValidationError && /one-time/i.test(err.message)
  );

  // Upgrade price metadata accidentally mapped
  await assert.rejects(
    () =>
      resolveAndVerifyStripePriceForTier(
        "founding_archangel",
        makeStripeMock({
          prices: {
            price_1UgFX36Q96imWgeoziMdQxi3: {
              ...CANONICAL_PRICES.price_1UgFX36Q96imWgeoziMdQxi3,
              metadata: { kind: "upgrade" },
            },
          },
        })
      ),
    (err) => err instanceof FoundingPriceValidationError && /upgrade/i.test(err.message)
  );

  // Amount mismatch (e.g., $200 legacy or manipulated price)
  await assert.rejects(
    () =>
      resolveAndVerifyStripePriceForTier(
        "founding_angel",
        makeStripeMock({
          prices: {
            price_1UgFWb6Q96imWgeoPInV6gL1: {
              ...CANONICAL_PRICES.price_1UgFWb6Q96imWgeoPInV6gL1,
              unit_amount: 20000,
            },
          },
        })
      ),
    (err) => err instanceof FoundingPriceValidationError && /amount mismatch/i.test(err.message)
  );

  // Product mismatch
  await assert.rejects(
    () =>
      resolveAndVerifyStripePriceForTier(
        "founding_cherubim",
        makeStripeMock({
          prices: {
            price_1UgFXV6Q96imWgeoU0pG95bi: {
              ...CANONICAL_PRICES.price_1UgFXV6Q96imWgeoU0pG95bi,
              product: "prod_wrong_product",
            },
          },
        })
      ),
    (err) => err instanceof FoundingPriceValidationError && /product mismatch/i.test(err.message)
  );
});

// ============================================================================
// 2. AUTHENTICATION, ANTI-MANIPULATION & CHECKOUT CREATION
// ============================================================================

test("4. Client-supplied price/amount manipulation is ignored; server resolves trusted Price ID", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "stripe", "key"].join("_");
  const db = createStatefulMockDb();
  let capturedParams = null;
  const stripe = makeStripeMock({
    onSessionCreate(params) {
      capturedParams = params;
    },
  });

  const { req, res } = createMockReqRes({
    method: "POST",
    url: "/api/stripe/founding-angels-checkout",
    query: { action: "founding-angels-checkout" },
    headers: { host: "itsyouonline.com", origin: "https://itsyouonline.com" },
    body: {
      tier: "founding_cherubim",
      // Forged client fields — must be ignored!
      priceId: "price_1UgFWb6Q96imWgeoPInV6gL1",
      amount: 100,
      amountCents: 100,
      unit_amount: 1,
      currency: "eur",
    },
  });

  const mockAuth = async () => ({
    ok: true,
    user: {
      userId: "id_cherub",
      humanId: "hum_cherub",
      youniverseId: "id_cherub",
      handle: "cherub",
      authType: "neon_session",
    },
  });

  await stripeHandler(req, res, {
    authenticateRequest: mockAuth,
    pool: db.pool,
    stripe,
    salesEnabled: true,
  });

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.bodyData?.tier, "founding_cherubim");
  assert.strictEqual(capturedParams.mode, "payment");
  assert.strictEqual(capturedParams.customer_creation, "always");
  assert.strictEqual(capturedParams.line_items[0].price, "price_1UgFXV6Q96imWgeoU0pG95bi");
  assert.strictEqual(capturedParams.line_items[0].price_data, undefined);
  assert.strictEqual(capturedParams.metadata.tier, "founding_cherubim");
  assert.strictEqual(capturedParams.metadata.humanId, "hum_cherub");

  const storedOrder = Array.from(db.orders.values())[0];
  assert.strictEqual(storedOrder.founding_tier, "founding_cherubim");
  assert.strictEqual(storedOrder.amount_cents, 50000);
  assert.strictEqual(storedOrder.stripe_price_id, "price_1UgFXV6Q96imWgeoU0pG95bi");
  assert.strictEqual(storedOrder.stripe_product_id, "prod_VherUKJrLMeat3");
});

test("5. Invalid tier returns HTTP 400 and unauthenticated / cross-tenant requests fail closed", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "stripe", "key"].join("_");
  const mockAuth = async () => ({
    ok: true,
    user: { userId: "id_1", youniverseId: "id_1", handle: "alice", authType: "neon_session" },
  });

  // Invalid tier
  {
    const { req, res } = createMockReqRes({
      method: "POST",
      url: "/api/stripe/founding-angels-checkout",
      query: { action: "founding-angels-checkout" },
      headers: { host: "itsyouonline.com", origin: "https://itsyouonline.com" },
      body: { tier: "founding_seraphim_invalid" },
    });
    await stripeHandler(req, res, { authenticateRequest: mockAuth, salesEnabled: true });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.bodyData?.status, "invalid-tier");
  }

  // Cross-tenant origin handle mismatch
  {
    const { req, res } = createMockReqRes({
      method: "POST",
      url: "/api/stripe/founding-angels-checkout",
      query: { action: "founding-angels-checkout" },
      headers: { host: "itsyouonline.com", origin: "https://bob.itsyouonline.com" },
      body: { tier: "founding_angel" },
    });
    await stripeHandler(req, res, { authenticateRequest: mockAuth, salesEnabled: true });
    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(res.bodyData?.status, "csrf_rejected");
  }

  // Unauthenticated status query fails closed
  {
    const { req, res } = createMockReqRes({
      method: "GET",
      url: "/api/stripe/founding-angels-status",
      query: { action: "founding-angels-status" },
    });
    await stripeHandler(req, res, { salesEnabled: true });
    assert.strictEqual(res.statusCode, 401);
  }
});

// ============================================================================
// 3. WEBHOOK VERIFICATION, IDEMPOTENCY, EXPIRATION & ENTITLEMENTS
// ============================================================================

test("6. Webhook signature verification rejects bad signature and processes valid checkout.session.completed idempotently", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "stripe", "key"].join("_");
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret";
  process.env.DATABASE_URL = "postgres://mock:mock@localhost:5432/mock";

  const db = createStatefulMockDb();
  const stripe = makeStripeMock();

  const checkout = await createFoundingAngelCheckoutSession(
    "id_arch_1",
    "https://itsyouonline.com/founding-angels",
    {
      pool: db.pool,
      stripe,
      salesEnabled: true,
      tier: "founding_archangel",
      humanId: "hum_arch_1",
    }
  );

  // Browser redirect before webhook MUST NOT grant membership
  const pendingStatus = await getFoundingAngelStatus("id_arch_1", checkout.sessionId, { pool: db.pool });
  assert.strictEqual(pendingStatus.status, "pending");
  assert.strictEqual(db.memberships.size, 0);

  const webhookEvent = {
    id: "evt_arch_complete_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: checkout.sessionId,
        payment_status: "paid",
        payment_intent: "pi_arch_1",
        customer: "cus_arch_1",
        amount_total: 25000,
        metadata: {
          type: "founding_angel",
          program: "founding",
          tier: "founding_archangel",
          orderId: checkout.orderId,
          identityId: "id_arch_1",
          humanId: "hum_arch_1",
        },
      },
    },
  };

  // Bad signature rejected
  {
    const { req, res } = createMockReqRes({
      method: "POST",
      url: "/api/stripe/webhook",
      query: { action: "webhook" },
      headers: { "stripe-signature": "bad_sig" },
      body: Buffer.from(JSON.stringify(webhookEvent)),
    });
    await stripeHandler(req, res, { pool: db.pool, stripe });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.bodyData?.status, "signature-invalid");
    assert.strictEqual(db.memberships.size, 0);
  }

  // First valid webhook grants Founding Archangel membership
  {
    const { req, res } = createMockReqRes({
      method: "POST",
      url: "/api/stripe/webhook",
      query: { action: "webhook" },
      headers: { "stripe-signature": "valid_whsec_test_secret" },
      body: Buffer.from(JSON.stringify(webhookEvent)),
    });
    await stripeHandler(req, res, { pool: db.pool, stripe });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.bodyData?.foundingAngel?.alreadyFulfilled, false);
    assert.strictEqual(res.bodyData?.foundingAngel?.tier, "founding_archangel");
    assert.strictEqual(res.bodyData?.foundingAngel?.memberNumber, 1);
    assert.strictEqual(db.memberships.size, 1);
  }

  // Duplicate webhook delivery is strictly idempotent
  {
    const { req, res } = createMockReqRes({
      method: "POST",
      url: "/api/stripe/webhook",
      query: { action: "webhook" },
      headers: { "stripe-signature": "valid_whsec_test_secret" },
      body: Buffer.from(JSON.stringify({ ...webhookEvent, id: "evt_arch_complete_retry" })),
    });
    await stripeHandler(req, res, { pool: db.pool, stripe });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.bodyData?.foundingAngel?.alreadyFulfilled, true);
    assert.strictEqual(res.bodyData?.foundingAngel?.memberNumber, 1);
    assert.strictEqual(db.memberships.size, 1);
  }

  // Verify durable membership & entitlement resolution
  const summary = await getCurrentFoundingMembership("id_arch_1", "hum_arch_1", { pool: db.pool });
  assert.strictEqual(summary?.isMember, true);
  assert.strictEqual(summary?.tier, "founding_archangel");
  assert.strictEqual(summary?.tierLabel, "Founding Archangel");
  assert.strictEqual(summary?.stripeCustomerId, "cus_arch_1");
  assert.strictEqual(summary?.stripeCheckoutSessionId, checkout.sessionId);
  assert.strictEqual(summary?.stripePaymentIntentId, "pi_arch_1");
  assert.strictEqual(summary?.upgradesAvailable, false);
});

test("7. Unpaid checkout.session.completed does not grant membership and checkout.session.expired unlocks retry", async () => {
  const db = createStatefulMockDb();
  const stripe = makeStripeMock();

  const checkout = await createFoundingAngelCheckoutSession(
    "id_unpaid_1",
    "https://itsyouonline.com/founding-angels",
    { pool: db.pool, stripe, salesEnabled: true, tier: "founding_angel" }
  );

  // Unpaid session does not fulfill
  const unpaidRes = await handleCheckoutSessionCompleted(
    {
      id: checkout.sessionId,
      payment_status: "unpaid",
      metadata: { type: "founding_angel", tier: "founding_angel", orderId: checkout.orderId, identityId: "id_unpaid_1" },
    },
    { pool: db.pool, stripe }
  );
  assert.strictEqual(unpaidRes.pendingPayment, true);
  assert.strictEqual(db.memberships.size, 0);

  // Expired session releases open order lock
  const expRes = await handleCheckoutSessionExpired(
    {
      id: checkout.sessionId,
      metadata: { type: "founding_angel", orderId: checkout.orderId },
    },
    { pool: db.pool, eventId: "evt_expired_1" }
  );
  assert.strictEqual(expRes.status, "expired");

  // User can start a fresh checkout after cancellation/expiration
  const retryCheckout = await createFoundingAngelCheckoutSession(
    "id_unpaid_1",
    "https://itsyouonline.com/founding-angels",
    { pool: db.pool, stripe, salesEnabled: true, tier: "founding_cherubim" }
  );
  assert.strictEqual(retryCheckout.tier, "founding_cherubim");
  assert.strictEqual(retryCheckout.amountCents, 50000);
});

// ============================================================================
// 4. ENTITLEMENTS, EXISTING MEMBER BLOCKING & GENESIS 001 INDEPENDENCE
// ============================================================================

test("8. Entitlements cleanly distinguish Free Homeverse, Angel, Archangel, Cherubim, and keep Genesis 001 independent", async () => {
  const db = createStatefulMockDb();

  // Free Homeverse user
  const freeEnt = await resolveIdentityEntitlements(db.pool, "id_free_1", "free", "hum_free_1");
  assert.strictEqual(freeEnt.membershipClass, "free_homeverse");
  assert.strictEqual(freeEnt.foundingAngel.isMember, false);
  assert.strictEqual(freeEnt.foundingAngel.tier, null);
  assert.strictEqual(freeEnt.hasLifetimeGenesisAccess, false);

  // Grant Genesis 001 to a Free user — must remain separate from paid Founding tiers
  db.genesisAwards.set("id_genesis_only", {
    award_slot: "genesis_001",
    identity_id: "id_genesis_only",
    awarded_username: "firstperson",
    official_title: "FIRST PERSON IN THE YOUNIVERSE",
    award_label: "GENESIS 001",
    awarded_at: new Date().toISOString(),
    ceremony_seen_at: null,
  });
  const genesisOnlyEnt = await resolveIdentityEntitlements(db.pool, "id_genesis_only", "free", null);
  assert.strictEqual(genesisOnlyEnt.hasLifetimeGenesisAccess, true);
  assert.strictEqual(genesisOnlyEnt.genesis.isWinner, true);
  assert.strictEqual(genesisOnlyEnt.membershipClass, "free_homeverse");
  assert.strictEqual(genesisOnlyEnt.foundingAngel.isMember, false);

  // Paid Founding Cherubim user without Genesis 001 — does NOT gain Genesis 001
  db.memberships.set(1, {
    member_number: 1,
    identity_id: "id_cherub_only",
    human_id: "hum_cherub_only",
    order_id: "ord_x",
    founding_tier: "founding_cherubim",
    status: "active",
    granted_at: "2026-11-30T00:00:00Z",
  });
  const cherubEnt = await resolveIdentityEntitlements(db.pool, "id_cherub_only", "free", "hum_cherub_only");
  assert.strictEqual(cherubEnt.membershipClass, "founding_cherubim");
  assert.strictEqual(cherubEnt.foundingAngel.isMember, true);
  assert.strictEqual(cherubEnt.foundingAngel.tier, "founding_cherubim");
  assert.strictEqual(cherubEnt.foundingAngel.tierLabel, "Founding Cherubim");
  assert.strictEqual(cherubEnt.foundingAngel.rankLevel, 3);
  assert.strictEqual(cherubEnt.hasLifetimeGenesisAccess, false);
  assert.strictEqual(cherubEnt.genesis.isWinner, false);
});

test("9. Existing Founding member is blocked across all 3 tiers (including across human_id) and webhook race blocks duplicate", async () => {
  const db = createStatefulMockDb();
  const stripe = makeStripeMock();

  // Existing Angel on identity A / human H1
  db.memberships.set(1, {
    member_number: 1,
    identity_id: "id_angel_a",
    human_id: "hum_shared_1",
    order_id: "ord_orig",
    founding_tier: "founding_angel",
    status: "active",
    granted_at: "2026-11-30T00:00:00Z",
  });

  // Same human on sibling handle B tries to buy Archangel -> blocked!
  await assert.rejects(
    () =>
      createFoundingAngelCheckoutSession("id_sibling_b", "https://itsyouonline.com", {
        pool: db.pool,
        stripe,
        salesEnabled: true,
        tier: "founding_archangel",
        humanId: "hum_shared_1",
      }),
    (err) => {
      assert.ok(err instanceof FoundingMemberAlreadyExistsError);
      assert.strictEqual(err.currentTier, "founding_angel");
      return true;
    }
  );

  // Webhook race condition: two orders existed before membership was granted
  db.orders.set("ord_race_2", {
    id: "ord_race_2",
    identity_id: "id_angel_a",
    human_id: "hum_shared_1",
    founding_tier: "founding_cherubim",
    amount_cents: 50000,
    status: "open",
    processed_event_ids: [],
  });
  const raceResult = await handleCheckoutSessionCompleted(
    {
      id: "cs_race_2",
      payment_status: "paid",
      payment_intent: "pi_race_2",
      customer: "cus_race_2",
      amount_total: 50000,
      metadata: {
        type: "founding_angel",
        tier: "founding_cherubim",
        orderId: "ord_race_2",
        identityId: "id_angel_a",
        humanId: "hum_shared_1",
      },
    },
    { pool: db.pool, stripe, eventId: "evt_race_2" }
  );
  assert.strictEqual(raceResult.duplicateBlocked, true);
  assert.strictEqual(db.memberships.size, 1);
  assert.strictEqual(db.memberships.get(1).founding_tier, "founding_angel");
  assert.strictEqual(db.orders.get("ord_race_2").fulfillment_disposition, "refund_required_duplicate");
});

// ============================================================================
// 5. LEGACY $200 & 500-CAP ELIMINATION + MIGRATION 019 CONTRACTS
// ============================================================================

test("10. No legacy $200 or 500-cap copy remains in customer-facing code", () => {
  const serviceCode = fs.readFileSync("lib/foundingAngelsService.ts", "utf8");
  const actionCode = fs.readFileSync("api/stripe/[action].ts", "utf8");
  const offerCode = fs.readFileSync("components/founding-angels/FoundingAngelsOffer.tsx", "utf8");
  const successCode = fs.readFileSync("components/founding-angels/FoundingAngelsSuccess.tsx", "utf8");
  const cancelCode = fs.readFileSync("components/founding-angels/FoundingAngelsCancel.tsx", "utf8");
  const catalogCode = fs.readFileSync("lib/foundingTiersCatalog.ts", "utf8");

  assert.doesNotMatch(serviceCode, /unit_amount:\s*20000/);
  assert.doesNotMatch(serviceCode, /membershipCount\s*\+\s*activeOpenCount\s*>=\s*500/);
  assert.doesNotMatch(actionCode, /All 500 Founding Angel memberships have been claimed/);
  assert.doesNotMatch(offerCode, /\$200|Strict 500 Cap|Editions 001|500-member|price_1Ug[FH]|prod_Vh/i);
  assert.doesNotMatch(successCode, /Welcome, Founding Angel\b|\$200|price_1Ug[FH]|prod_Vh/i);
  assert.doesNotMatch(cancelCode, /\$200|price_1Ug[FH]|prod_Vh/i);
  assert.doesNotMatch(catalogCode, /\$200|500-member|price_1Ug[FH]|prod_Vh/i);
  assert.strictEqual(FOUNDING_TIERS_DISPLAY.length, 3);
});

test("11. Migration 007 remains untouched and Migration 019 defines additive multi-tier schema", () => {
  const mig007 = fs.readFileSync("db/migrations/007_founding_angels_mvp.sql", "utf8");
  const mig019 = fs.readFileSync("db/migrations/019_founding_tiers.sql", "utf8");
  const rollback019 = fs.readFileSync("db/migrations/019_rollback_founding_tiers.sql", "utf8");

  assert.match(mig007, /CHECK \(amount_cents = 20000\)/);
  assert.match(mig019, /founding_tier IN \('founding_angel', 'founding_archangel', 'founding_cherubim'\)/);
  assert.match(mig019, /amount_cents IN \(10000, 20000, 25000, 50000\)/);
  assert.match(mig019, /CHECK \(\s*member_number >= 1\s*\)/);
  assert.match(mig019, /founding_angel_memberships_human_id_uq/);
  assert.match(mig019, /stripe_product_id/);
  assert.match(mig019, /stripe_price_id/);
  assert.match(rollback019, /Rollback aborted/);

  // Ensure no live secret or server-only price import leaks into client directories
  const clientFiles = [
    path.resolve("components/founding-angels/FoundingAngelsOffer.tsx"),
    path.resolve("components/founding-angels/FoundingAngelsSuccess.tsx"),
    path.resolve("components/founding-angels/FoundingAngelsCancel.tsx"),
    path.resolve("lib/foundingTiersCatalog.ts"),
  ];
  for (const file of clientFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(content, /foundingTiersServer/);
    assert.doesNotMatch(content, /STRIPE_SECRET_KEY/);
    assert.doesNotMatch(content, /price_1Ug[FH]/);
  }
});

test("12. Historical $200 orders and memberships remain intact and queryable without modification", async () => {
  const db = createStatefulMockDb();
  const legacyOrderId = "ord_legacy_200";
  db.orders.set(legacyOrderId, {
    id: legacyOrderId,
    identity_id: "id_legacy_200",
    founding_tier: "founding_angel",
    amount_cents: 20000,
    currency: "usd",
    status: "paid",
    refunded_amount_cents: 0,
    pending_refund_amount_cents: 0,
    chargeback_amount_cents: 0,
    stripe_checkout_session_id: "cs_legacy_200",
    stripe_customer_id: "cus_legacy_200",
    stripe_payment_intent_id: "pi_legacy_200",
    stripe_charge_id: "ch_legacy_200",
    refund_execution_status: "not_applicable",
    active_refund_attempt_no: 0,
  });
  db.memberships.set(1, {
    member_number: 1,
    identity_id: "id_legacy_200",
    order_id: legacyOrderId,
    founding_tier: "founding_angel",
    status: "active",
    granted_at: "2026-11-10T00:00:00.000Z",
    stripe_customer_id: "cus_legacy_200",
    stripe_checkout_session_id: "cs_legacy_200",
    stripe_payment_intent_id: "pi_legacy_200",
  });

  const statusRes = await getFoundingAngelStatus("id_legacy_200", "cs_legacy_200", { pool: db.pool });
  assert.strictEqual(statusRes.found, true);
  assert.strictEqual(statusRes.status, "fulfilled");
  assert.strictEqual(statusRes.amountCents, 20000);
  assert.strictEqual(statusRes.tier, "founding_angel");
  assert.strictEqual(statusRes.memberNumber, 1);

  const currentMem = await getCurrentFoundingMembership("id_legacy_200", null, { pool: db.pool });
  assert.strictEqual(currentMem?.isMember, true);
  assert.strictEqual(currentMem?.tier, "founding_angel");

  const ent = await resolveIdentityEntitlements(db.pool, "id_legacy_200", "free", null);
  assert.strictEqual(ent.membershipClass, "founding_angel");
  assert.strictEqual(ent.foundingAngel.isMember, true);

  // Historical $200 refund intent remains valid against 20000 cents
  const refundIntent = await recordRefundIntent(legacyOrderId, 20000, "ops_test", { pool: db.pool });
  assert.strictEqual(refundIntent.attemptNo, 1);
  assert.strictEqual(db.orders.get(legacyOrderId).active_refund_amount_cents, 20000);
});

test("13. sk_test_ secret key resolves verified Test Mode catalog and rejects mode mismatch or upgrade price", async () => {
  const testEnv = { STRIPE_SECRET_KEY: ["sk", "test", "mockkey"].join("_") };
  const angelCfg = getTrustedFoundingTierConfig("founding_angel", testEnv);
  const archCfg = getTrustedFoundingTierConfig("founding_archangel", testEnv);
  const cherubCfg = getTrustedFoundingTierConfig("founding_cherubim", testEnv);

  assert.strictEqual(angelCfg.productId, "prod_VhgWYN1WhOd2dg");
  assert.strictEqual(angelCfg.priceId, "price_1UgH9s6Q96imWgeoMj9QOpol");
  assert.strictEqual(archCfg.productId, "prod_VhgXL75B5iSNrj");
  assert.strictEqual(archCfg.priceId, "price_1UgHA96Q96imWgeok3pJ2kFZ");
  assert.strictEqual(cherubCfg.productId, "prod_VhgXElu7YL8OQq");
  assert.strictEqual(cherubCfg.priceId, "price_1UgHAP6Q96imWgeo7a8LkgM3");

  // Reject live price when sk_test_ is active
  await assert.rejects(
    () =>
      resolveAndVerifyStripePriceForTier(
        "founding_angel",
        {
          prices: {
            retrieve: async () => ({
              id: "price_1UgH9s6Q96imWgeoMj9QOpol",
              active: true,
              type: "one_time",
              recurring: null,
              currency: "usd",
              unit_amount: 10000,
              livemode: true,
              product: "prod_VhgWYN1WhOd2dg",
              metadata: { kind: "full" },
            }),
          },
        },
        testEnv
      ),
    (err) => err instanceof FoundingPriceValidationError && /live-mode price/i.test(err.message)
  );

  // Reject test-mode upgrade price override
  await assert.rejects(
    () =>
      resolveAndVerifyStripePriceForTier(
        "founding_archangel",
        {
          prices: {
            retrieve: async () => ({
              id: "price_1UgHAe6Q96imWgeoZ752u6Bf",
              active: true,
              type: "one_time",
              recurring: null,
              currency: "usd",
              unit_amount: 25000,
              livemode: false,
              product: "prod_VhgXL75B5iSNrj",
              metadata: { kind: "upgrade", upgrade_from: "founding_angel" },
            }),
          },
        },
        { ...testEnv, STRIPE_PRICE_FOUNDING_ARCHANGEL: "price_1UgHAe6Q96imWgeoZ752u6Bf" }
      ),
    (err) => err instanceof FoundingPriceValidationError && /upgrade/i.test(err.message)
  );

  assert.ok(crypto.randomUUID());
});
