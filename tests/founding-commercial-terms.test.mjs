/**
 * tests/founding-commercial-terms.test.mjs
 *
 * Verification suite for the final Founding Generation commercial terms:
 *   - Angel      $99 once · 1 year · 700 places · +0 bonus claims (1 total)
 *   - Archangel  $249 once · 1 year · 200 places · +2 bonus claims (3 total)
 *   - Cherubim   $999 once · lifetime · 100 places · +9 bonus claims (10 total)
 *   - Total inventory: 1,000 · No renewals · Non-transferable · Homeverse free
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  FOUNDING_PROGRAM,
  FOUNDING_TIER_BONUS_CLAIMS,
  FOUNDING_TIER_SEAT_CAPS,
  FOUNDING_TIERS_DISPLAY,
  STANDARD_FREE_CLAIMS,
  getFoundingTierDisplay,
  resolveYouniverseClaimAllowance,
} from "../lib/foundingTiersCatalog.ts";
import {
  handleCheckoutSessionCompleted,
} from "../lib/foundingAngelsService.ts";
import { resolveIdentityEntitlements } from "../lib/entitlements.ts";
import stripeHandler from "../api/stripe/[action].ts";
import claimHandler from "../api/claim.ts";

const CANONICAL_PRICES = {
  price_1Uqs2X6Q96imWgeoSBGtoxhQ: {
    id: "price_1Uqs2X6Q96imWgeoSBGtoxhQ",
    active: true,
    type: "one_time",
    recurring: null,
    currency: "usd",
    unit_amount: 9900,
    livemode: false,
    product: "prod_VheqtyGR0nqCs5",
    metadata: { kind: "full", rank_key: "founding_angel" },
  },
  price_1Uqs2Y6Q96imWgeoJGkVdZ7i: {
    id: "price_1Uqs2Y6Q96imWgeoJGkVdZ7i",
    active: true,
    type: "one_time",
    recurring: null,
    currency: "usd",
    unit_amount: 24900,
    livemode: false,
    product: "prod_Vheq71qMXCYMbl",
    metadata: { kind: "full", rank_key: "founding_archangel" },
  },
  price_1Uqs2Z6Q96imWgeoai4GKtFv: {
    id: "price_1Uqs2Z6Q96imWgeoai4GKtFv",
    active: true,
    type: "one_time",
    recurring: null,
    currency: "usd",
    unit_amount: 99900,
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
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.bodyData = data;
      return this;
    },
    end() {
      return this;
    },
  };

  return { req, res };
}

function makeStripeMock() {
  return {
    prices: {
      async retrieve(priceId) {
        if (!CANONICAL_PRICES[priceId]) throw new Error(`No such price: ${priceId}`);
        return CANONICAL_PRICES[priceId];
      },
    },
    checkout: {
      sessions: {
        async create(params) {
          return {
            id: `cs_test_${params.metadata.tier}_${Date.now()}`,
            url: `https://checkout.stripe.com/pay/cs_test_${params.metadata.tier}`,
          };
        },
      },
    },
    paymentIntents: {
      async retrieve() {
        return { latest_charge: "ch_test_1" };
      },
    },
  };
}

function createInventoryMockDb({
  inventoryRows = null,
  inventoryError = null,
} = {}) {
  const orders = new Map();
  const memberships = new Map();
  let nextMemberNumber = 1;

  const getRows = () => {
    if (inventoryError) throw inventoryError;
    if (inventoryRows) return inventoryRows;
    return [
      { tier_key: "founding_angel", seat_cap: 700, seats_taken: 0, seats_held: 0 },
      { tier_key: "founding_archangel", seat_cap: 200, seats_taken: 0, seats_held: 0 },
      { tier_key: "founding_cherubim", seat_cap: 100, seats_taken: 0, seats_held: 0 },
    ];
  };

  const pool = {
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, " ").trim();
      if (q === "BEGIN" || q === "COMMIT" || q === "ROLLBACK") return { rows: [] };
      if (q.startsWith("SELECT pg_advisory_xact_lock")) return { rows: [] };
      if (q.includes("FROM public.founding_angels_platform_setup")) {
        return { rows: [{ is_completed: true, completed_at: new Date().toISOString() }] };
      }
      if (q.includes("FROM public.founding_tier_inventory_status")) {
        return { rows: getRows() };
      }
      if (q.includes("FROM public.founding_angel_memberships") && q.includes("status IN ('active', 'suspended')")) {
        const match = Array.from(memberships.values()).find(
          (m) =>
            (m.identity_id === params[0] || (params[1] && m.human_id === params[1])) &&
            (m.status === "active" || m.status === "suspended")
        );
        return { rows: match ? [match] : [] };
      }
      if (q.includes("FROM public.founding_angel_orders") && q.includes("status IN ('creating_session', 'open')")) {
        const active = Array.from(orders.values()).filter(
          (o) => o.identity_id === params[0] && (o.status === "creating_session" || o.status === "open")
        );
        return { rows: active };
      }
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
        };
        orders.set(id, ord);
        return { rows: [{ id, stripe_idempotency_key: params[3] }] };
      }
      if (q.includes("FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE")) {
        const ord = orders.get(params[0]);
        return { rows: ord ? [ord] : [] };
      }
      if (q.startsWith("UPDATE public.founding_angel_orders")) {
        const ord = orders.get(params[0]);
        if (!ord) return { rows: [] };
        if (q.includes("SET status = 'open'")) {
          ord.status = "open";
          ord.stripe_checkout_session_id = params[1];
          ord.stripe_checkout_url = params[2];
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
      if (q.startsWith("INSERT INTO public.founding_angel_memberships")) {
        const memberNumber = nextMemberNumber++;
        const mem = {
          member_number: memberNumber,
          identity_id: params[0],
          order_id: params[1],
          status: "active",
          founding_tier: params[2],
          granted_at: new Date().toISOString(),
        };
        memberships.set(memberNumber, mem);
        return { rows: [{ member_number: memberNumber, founding_tier: mem.founding_tier }] };
      }
      throw new Error(`Unhandled SQL in commercial terms mock DB: ${q}`);
    },
    async connect() {
      return {
        query: (sql, params) => pool.query(sql, params),
        release: () => {},
      };
    },
  };

  return { pool, orders, memberships };
}

function createClaimMockDb() {
  const identities = [];
  const memberships = [];

  const mockSql = async function (strings, ...values) {
    const q = strings.join("?").replace(/\s+/g, " ").trim();

    if (q.includes("FROM public.owner_accounts")) {
      return [];
    }
    if (q.includes("FROM public.founding_angel_memberships")) {
      const email = String(values[0]).toLowerCase().trim();
      return memberships
        .filter((m) => {
          const ident = identities.find((i) => i.identity_id === m.identity_id);
          return ident && ident.email === email && m.status === "active";
        })
        .map((m) => ({ founding_tier: m.founding_tier }));
    }
    if (q.includes("COUNT(*)::int AS claim_count") && q.includes("FROM youniverse_identities")) {
      const email = values[0];
      const excludeHandle = values.length > 1 ? values[1] : null;
      const count = identities.filter(
        (i) => i.email === email && i.plan === "free" && (excludeHandle ? i.username !== excludeHandle : true)
      ).length;
      return [{ claim_count: count }];
    }
    if (q.includes("FROM youniverse_identities") && q.includes("WHERE username =")) {
      const match = identities.find((i) => i.username === values[0]);
      return match ? [match] : [];
    }
    if (q.includes("FROM youniverse_identities") && q.includes("WHERE email =")) {
      const email = values[0];
      const excludeHandle = values.length > 1 ? values[1] : null;
      const match = identities.find(
        (i) => i.email === email && i.plan === "free" && (excludeHandle ? i.username !== excludeHandle : true)
      );
      return match ? [match] : [];
    }
    if (q.includes("UPDATE email_verification_tokens")) {
      return [];
    }
    if (q.includes("INSERT INTO youniverse_identities")) {
      const rec = {
        identity_id: values[0],
        username: values[1],
        display_name: values[2],
        subdomain: values[3],
        identity_type: values[4],
        email: values[5],
        plan: values[6],
        email_verified_at: values[7],
        created_at: values[8],
      };
      identities.push(rec);
      return [rec];
    }
    return [];
  };

  return { mockSql, identities, memberships };
}

// ============================================================================
// 1. CATALOG & COMMERCIAL SPECIFICATION
// ============================================================================

test("1. Catalog encodes final commercial terms and leaks no Stripe IDs or server modules", () => {
  assert.strictEqual(FOUNDING_TIERS_DISPLAY.length, 3);
  assert.strictEqual(STANDARD_FREE_CLAIMS, 1);

  assert.strictEqual(FOUNDING_PROGRAM.totalSeats, 1000);
  assert.strictEqual(FOUNDING_PROGRAM.renewals, false);
  assert.strictEqual(FOUNDING_PROGRAM.transferable, false);
  assert.strictEqual(FOUNDING_PROGRAM.homeverseFreeForEveryone, true);
  assert.strictEqual(FOUNDING_PROGRAM.historicalRecognitionPermanent, true);

  assert.deepStrictEqual(FOUNDING_TIER_SEAT_CAPS, {
    founding_angel: 700,
    founding_archangel: 200,
    founding_cherubim: 100,
  });
  assert.strictEqual(
    FOUNDING_TIER_SEAT_CAPS.founding_angel +
      FOUNDING_TIER_SEAT_CAPS.founding_archangel +
      FOUNDING_TIER_SEAT_CAPS.founding_cherubim,
    1000
  );

  assert.deepStrictEqual(FOUNDING_TIER_BONUS_CLAIMS, {
    founding_angel: 0,
    founding_archangel: 2,
    founding_cherubim: 9,
  });

  const angel = getFoundingTierDisplay("founding_angel");
  const archangel = getFoundingTierDisplay("founding_archangel");
  const cherubim = getFoundingTierDisplay("founding_cherubim");

  assert.strictEqual(angel.priceDollars, 99);
  assert.strictEqual(angel.priceCents, 9900);
  assert.strictEqual(angel.seatCap, 700);
  assert.strictEqual(angel.bonusClaims, 0);
  assert.strictEqual(angel.totalClaims, 1);

  assert.strictEqual(archangel.priceDollars, 249);
  assert.strictEqual(archangel.priceCents, 24900);
  assert.strictEqual(archangel.seatCap, 200);
  assert.strictEqual(archangel.bonusClaims, 2);
  assert.strictEqual(archangel.totalClaims, 3);

  assert.strictEqual(cherubim.priceDollars, 999);
  assert.strictEqual(cherubim.priceCents, 99900);
  assert.strictEqual(cherubim.seatCap, 100);
  assert.strictEqual(cherubim.bonusClaims, 9);
  assert.strictEqual(cherubim.totalClaims, 10);

  assert.strictEqual(resolveYouniverseClaimAllowance(null), 1);
  assert.strictEqual(resolveYouniverseClaimAllowance("founding_angel"), 1);
  assert.strictEqual(resolveYouniverseClaimAllowance("founding_archangel"), 3);
  assert.strictEqual(resolveYouniverseClaimAllowance("founding_cherubim"), 10);

  const clientFiles = [
    path.resolve("lib/foundingTiersCatalog.ts"),
    path.resolve("components/founding-angels/FoundingAngelsOffer.tsx"),
    path.resolve("components/founding-angels/FoundingAngelsSuccess.tsx"),
    path.resolve("components/founding-angels/FoundingAngelsCancel.tsx"),
  ];
  for (const file of clientFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(content, /foundingTiersServer|foundingInventory|STRIPE_SECRET_KEY|price_1Ug[FH]|prod_Vh/);
  }
});

// ============================================================================
// 2. MIGRATION 020 & ROLLBACK STATIC INVARIANTS
// ============================================================================

test("2. Migration 020 enforces immutable 700/200/100 inventory ledger and clean rollback", () => {
  const mig020 = fs.readFileSync("db/migrations/020_founding_generation_inventory.sql", "utf8");
  const rollback020 = fs.readFileSync("db/migrations/020_rollback_founding_generation_inventory.sql", "utf8");

  assert.match(mig020, /tier_key = 'founding_angel'\s+AND seat_cap = 700 AND price_cents = 10000 AND bonus_claims = 0/);
  assert.match(mig020, /tier_key = 'founding_archangel'\s+AND seat_cap = 200 AND price_cents = 25000 AND bonus_claims = 3/);
  assert.match(mig020, /tier_key = 'founding_cherubim'\s+AND seat_cap = 100 AND price_cents = 50000 AND bonus_claims = 10/);
  assert.match(mig020, /CREATE TRIGGER trg_enforce_founding_tier_inventory_immutability/);
  assert.match(mig020, /CREATE OR REPLACE VIEW public\.founding_tier_inventory_status/);
  assert.match(mig020, /CREATE TRIGGER trg_zz_enforce_founding_tier_seat_cap\s+BEFORE INSERT ON public\.founding_angel_memberships/);
  assert.match(mig020, /Migration 020 aborted:/);

  assert.match(rollback020, /DROP TRIGGER IF EXISTS trg_zz_enforce_founding_tier_seat_cap/);
  assert.match(rollback020, /DROP FUNCTION IF EXISTS public\.enforce_founding_tier_seat_cap/);
  assert.match(rollback020, /DROP VIEW IF EXISTS public\.founding_tier_inventory_status/);
  assert.match(rollback020, /DROP TRIGGER IF EXISTS trg_enforce_founding_tier_inventory_immutability/);
  assert.match(rollback020, /DROP TABLE IF EXISTS public\.founding_tier_inventory/);
});

// ============================================================================
// 3. INVENTORY ENFORCEMENT AT CHECKOUT
// ============================================================================

test("3. Checkout rejects sold-out (409 sold-out), all-held (409 all-held), and missing/tampered inventory (503)", async () => {
  process.env.STRIPE_SECRET_KEY = ["mock", "stripe", "key"].join("_");
  const stripe = makeStripeMock();
  const auth = async () => ({ ok: true, user: { youniverseId: "usr_buyer_1", handle: "buyer1" } });

  // 3a. Cherubim sold out (100/100), Archangel still open (0/200)
  {
    const db = createInventoryMockDb({
      inventoryRows: [
        { tier_key: "founding_angel", seat_cap: 700, seats_taken: 0, seats_held: 0 },
        { tier_key: "founding_archangel", seat_cap: 200, seats_taken: 0, seats_held: 0 },
        { tier_key: "founding_cherubim", seat_cap: 100, seats_taken: 100, seats_held: 0 },
      ],
    });

    const soldOutCall = createMockReqRes({
      method: "POST",
      url: "/api/stripe/founding-angels-checkout",
      query: { action: "founding-angels-checkout" },
      headers: { host: "itsyouonline.com", origin: "https://itsyouonline.com" },
      body: { tier: "founding_cherubim" },
    });
    await stripeHandler(soldOutCall.req, soldOutCall.res, {
      authenticateRequest: auth,
      salesEnabled: true,
      stripe,
      pool: db.pool,
      env: { VERCEL_ENV: "production", NODE_ENV: "production" },
    });
    assert.strictEqual(soldOutCall.res.statusCode, 409);
    assert.strictEqual(soldOutCall.res.bodyData?.status, "sold-out");
    assert.strictEqual(soldOutCall.res.bodyData?.error, "CAPACITY_FULL");

    const openCall = createMockReqRes({
      method: "POST",
      url: "/api/stripe/founding-angels-checkout",
      query: { action: "founding-angels-checkout" },
      headers: { host: "itsyouonline.com", origin: "https://itsyouonline.com" },
      body: { tier: "founding_archangel" },
    });
    await stripeHandler(openCall.req, openCall.res, {
      authenticateRequest: auth,
      salesEnabled: true,
      stripe,
      pool: db.pool,
      env: { VERCEL_ENV: "production", NODE_ENV: "production" },
    });
    assert.strictEqual(openCall.res.statusCode, 200);
    assert.strictEqual(openCall.res.bodyData?.tier, "founding_archangel");
  }

  // 3b. Archangel all-held (199 taken + 1 held)
  {
    const db = createInventoryMockDb({
      inventoryRows: [
        { tier_key: "founding_angel", seat_cap: 700, seats_taken: 0, seats_held: 0 },
        { tier_key: "founding_archangel", seat_cap: 200, seats_taken: 199, seats_held: 1 },
        { tier_key: "founding_cherubim", seat_cap: 100, seats_taken: 0, seats_held: 0 },
      ],
    });
    const heldCall = createMockReqRes({
      method: "POST",
      url: "/api/stripe/founding-angels-checkout",
      query: { action: "founding-angels-checkout" },
      headers: { host: "itsyouonline.com", origin: "https://itsyouonline.com" },
      body: { tier: "founding_archangel" },
    });
    await stripeHandler(heldCall.req, heldCall.res, {
      authenticateRequest: auth,
      salesEnabled: true,
      stripe,
      pool: db.pool,
      env: { VERCEL_ENV: "production", NODE_ENV: "production" },
    });
    assert.strictEqual(heldCall.res.statusCode, 409);
    assert.strictEqual(heldCall.res.bodyData?.status, "all-held");
    assert.strictEqual(heldCall.res.bodyData?.error, "CAPACITY_FULL");
  }

  // 3c. Missing inventory view -> 503 fail closed
  {
    const db = createInventoryMockDb({
      inventoryError: Object.assign(new Error('relation "public.founding_tier_inventory_status" does not exist'), {
        code: "42P01",
      }),
    });
    const missingCall = createMockReqRes({
      method: "POST",
      url: "/api/stripe/founding-angels-checkout",
      query: { action: "founding-angels-checkout" },
      headers: { host: "itsyouonline.com", origin: "https://itsyouonline.com" },
      body: { tier: "founding_angel" },
    });
    await stripeHandler(missingCall.req, missingCall.res, {
      authenticateRequest: auth,
      salesEnabled: true,
      stripe,
      pool: db.pool,
      env: { VERCEL_ENV: "production", NODE_ENV: "production" },
    });
    assert.strictEqual(missingCall.res.statusCode, 503);
    assert.strictEqual(missingCall.res.bodyData?.error, "SALES_PAUSED");
  }

  // 3d. Tampered cap (701 instead of 700) -> 503 fail closed
  {
    const db = createInventoryMockDb({
      inventoryRows: [
        { tier_key: "founding_angel", seat_cap: 701, seats_taken: 0, seats_held: 0 },
        { tier_key: "founding_archangel", seat_cap: 200, seats_taken: 0, seats_held: 0 },
        { tier_key: "founding_cherubim", seat_cap: 100, seats_taken: 0, seats_held: 0 },
      ],
    });
    const tamperedCall = createMockReqRes({
      method: "POST",
      url: "/api/stripe/founding-angels-checkout",
      query: { action: "founding-angels-checkout" },
      headers: { host: "itsyouonline.com", origin: "https://itsyouonline.com" },
      body: { tier: "founding_angel" },
    });
    await stripeHandler(tamperedCall.req, tamperedCall.res, {
      authenticateRequest: auth,
      salesEnabled: true,
      stripe,
      pool: db.pool,
      env: { VERCEL_ENV: "production", NODE_ENV: "production" },
    });
    assert.strictEqual(tamperedCall.res.statusCode, 503);
    assert.strictEqual(tamperedCall.res.bodyData?.error, "SALES_PAUSED");
  }
});

// ============================================================================
// 4. INVENTORY OVERFLOW AT WEBHOOK FULFILLMENT
// ============================================================================

test("4. Fulfillment overflow routes over-cap payment to refund_required_overflow without granting membership", async () => {
  const db = createInventoryMockDb({
    inventoryRows: [
      { tier_key: "founding_angel", seat_cap: 700, seats_taken: 0, seats_held: 0 },
      { tier_key: "founding_archangel", seat_cap: 200, seats_taken: 0, seats_held: 0 },
      { tier_key: "founding_cherubim", seat_cap: 100, seats_taken: 100, seats_held: 0 },
    ],
  });

  db.orders.set("ord_overflow_1", {
    id: "ord_overflow_1",
    identity_id: "usr_late_cherubim",
    founding_tier: "founding_cherubim",
    amount_cents: 99900,
    currency: "usd",
    status: "open",
    processed_event_ids: [],
    stripe_checkout_session_id: "cs_overflow_1",
  });

  const result = await handleCheckoutSessionCompleted(
    {
      id: "cs_overflow_1",
      payment_status: "paid",
      amount_total: 99900,
      payment_intent: "pi_overflow_1",
      customer: "cus_overflow_1",
      metadata: {
        type: "founding_angel",
        tier: "founding_cherubim",
        orderId: "ord_overflow_1",
        identityId: "usr_late_cherubim",
      },
    },
    { pool: db.pool, stripe: makeStripeMock(), eventId: "evt_overflow_1" }
  );

  assert.strictEqual(result.capacityOverflow, true);
  assert.strictEqual(result.alreadyFulfilled, false);
  assert.strictEqual(db.memberships.size, 0, "No membership row may be created on overflow");

  const ord = db.orders.get("ord_overflow_1");
  assert.strictEqual(ord.status, "paid");
  assert.strictEqual(ord.fulfillment_disposition, "refund_required_overflow");
  assert.strictEqual(ord.refund_obligation_cents, 99900);
  assert.strictEqual(ord.refund_execution_status, "refund_required");
  assert.strictEqual(ord.flagged_for_review, true);
  assert.strictEqual(ord.review_reason, "TIER_CAPACITY_OVERFLOW");
});

// ============================================================================
// 5. PUBLIC GET /api/stripe/founding-inventory
// ============================================================================

test("5. GET /api/stripe/founding-inventory is public, aggregate-only, rejects POST, and fails closed", async () => {
  const db = createInventoryMockDb({
    inventoryRows: [
      { tier_key: "founding_angel", seat_cap: 700, seats_taken: 120, seats_held: 5 },
      { tier_key: "founding_archangel", seat_cap: 200, seats_taken: 40, seats_held: 2 },
      { tier_key: "founding_cherubim", seat_cap: 100, seats_taken: 100, seats_held: 0 },
    ],
  });

  // Unauthenticated GET succeeds
  const getCall = createMockReqRes({
    method: "GET",
    url: "/api/stripe/founding-inventory",
    query: { action: "founding-inventory" },
  });
  await stripeHandler(getCall.req, getCall.res, { pool: db.pool, salesEnabled: true });
  assert.strictEqual(getCall.res.statusCode, 200);
  assert.strictEqual(getCall.res.bodyData?.status, "ok");
  assert.strictEqual(getCall.res.bodyData?.totalSeats, 1000);
  assert.strictEqual(getCall.res.bodyData?.totalTaken, 260);
  assert.strictEqual(getCall.res.bodyData?.totalRemaining, 740);
  assert.deepStrictEqual(getCall.res.bodyData?.tiers?.founding_angel, {
    seatCap: 700,
    seatsTaken: 120,
    seatsRemaining: 580,
    seatsAvailableNow: 575,
    soldOut: false,
  });
  assert.deepStrictEqual(getCall.res.bodyData?.tiers?.founding_cherubim, {
    seatCap: 100,
    seatsTaken: 100,
    seatsRemaining: 0,
    seatsAvailableNow: 0,
    soldOut: true,
  });
  assert.doesNotMatch(JSON.stringify(getCall.res.bodyData), /identity_id|email|human_id|stripe_/);

  // POST rejected with 405
  const postCall = createMockReqRes({
    method: "POST",
    url: "/api/stripe/founding-inventory",
    query: { action: "founding-inventory" },
  });
  await stripeHandler(postCall.req, postCall.res, { pool: db.pool });
  assert.strictEqual(postCall.res.statusCode, 405);

  // Broken ledger -> 503 fail closed
  const brokenDb = createInventoryMockDb({ inventoryError: new Error("DB down") });
  const failCall = createMockReqRes({
    method: "GET",
    url: "/api/stripe/founding-inventory",
    query: { action: "founding-inventory" },
  });
  await stripeHandler(failCall.req, failCall.res, { pool: brokenDb.pool, salesEnabled: true });
  assert.strictEqual(failCall.res.statusCode, 503);
  assert.strictEqual(failCall.res.bodyData?.status, "inventory-unavailable");
  assert.strictEqual(failCall.res.bodyData?.salesEnabled, false);
});

// ============================================================================
// 6. BONUS YOUNIVERSE CLAIMS & ENTITLEMENTS
// ============================================================================

test("6. /api/claim enforces 1 / 1 / 3 / 10 Youniverse claims and denies bonus when suspended/revoked", async () => {
  const claimDeps = (sql) => ({
    sql,
    createVerificationToken: async () => ({ rawToken: "tok_test" }),
    sendVerificationEmail: async () => ({ sent: true }),
    isProduction: () => false,
  });

  const runClaims = async (email, count, membershipSetup) => {
    const db = createClaimMockDb();
    const statuses = [];
    for (let i = 1; i <= count; i++) {
      const { req, res } = createMockReqRes({
        method: "POST",
        url: "/api/claim",
        body: { handle: `u${i}world`, email },
      });
      await claimHandler(req, res, claimDeps(db.mockSql));
      statuses.push(res.statusCode);
      if (i === 1 && res.statusCode === 201 && membershipSetup) {
        db.memberships.push({
          identity_id: db.identities[0].identity_id,
          ...membershipSetup,
        });
      }
    }
    return statuses;
  };

  // Free user: 1 allowed, 2nd -> 402
  assert.deepStrictEqual(await runClaims("free@example.com", 2, null), [201, 402]);

  // Active Founding Angel: 1 allowed, 2nd -> 402
  assert.deepStrictEqual(
    await runClaims("angel@example.com", 2, { founding_tier: "founding_angel", status: "active" }),
    [201, 402]
  );

  // Active Founding Archangel: 3 allowed (1 + 2 bonus), 4th -> 402
  assert.deepStrictEqual(
    await runClaims("arch@example.com", 4, { founding_tier: "founding_archangel", status: "active" }),
    [201, 201, 201, 402]
  );

  // Active Founding Cherubim: 10 allowed (1 + 9 bonus), 11th -> 402
  assert.deepStrictEqual(
    await runClaims("cherub@example.com", 11, { founding_tier: "founding_cherubim", status: "active" }),
    [201, 201, 201, 201, 201, 201, 201, 201, 201, 201, 402]
  );

  // Suspended Archangel: bonus denied, capped at 1
  assert.deepStrictEqual(
    await runClaims("susp@example.com", 2, { founding_tier: "founding_archangel", status: "suspended" }),
    [201, 402]
  );

  // Revoked Cherubim: bonus denied, capped at 1
  assert.deepStrictEqual(
    await runClaims("rev@example.com", 2, { founding_tier: "founding_cherubim", status: "revoked" }),
    [201, 402]
  );
});

test("7. resolveIdentityEntitlements returns accurate youniverseClaimAllowance", async () => {
  const makeEntitlementDb = (membershipRow) => ({
    async query(sql) {
      const q = sql.replace(/\s+/g, " ").trim();
      if (q.includes("FROM public.identity_entitlements")) return { rows: [] };
      if (q.includes("FROM public.genesis_awards")) return { rows: [] };
      if (q.includes("FROM public.founding_angel_memberships")) {
        return { rows: membershipRow ? [membershipRow] : [] };
      }
      return { rows: [] };
    },
  });

  const cases = [
    { row: null, expected: 1 },
    { row: { member_number: 1, status: "active", founding_tier: "founding_angel", granted_at: "2026-01-01" }, expected: 1 },
    { row: { member_number: 2, status: "active", founding_tier: "founding_archangel", granted_at: "2026-01-01" }, expected: 3 },
    { row: { member_number: 3, status: "active", founding_tier: "founding_cherubim", granted_at: "2026-01-01" }, expected: 10 },
    { row: { member_number: 5, status: "active", founding_tier: "founding_archangel", paid_amount_cents: 25000 }, expected: 4 },
    { row: { member_number: 6, status: "active", founding_tier: "founding_cherubim", paid_amount_cents: 50000 }, expected: 11 },
    { row: { member_number: 4, status: "suspended", founding_tier: "founding_cherubim", granted_at: "2026-01-01" }, expected: 1 },
  ];

  for (const c of cases) {
    const ent = await resolveIdentityEntitlements(makeEntitlementDb(c.row), "id_test", "free");
    assert.strictEqual(ent.youniverseClaimAllowance, c.expected);
  }
});

test("8. Migration 021 adds the new prices and keeps earlier amounts valid", () => {
  const sql = fs.readFileSync("db/migrations/021_founding_offer_v2.sql", "utf8");
  assert.match(sql, /amount_cents IN \(10000, 20000, 25000, 50000, 9900, 24900, 99900\)/);
  assert.match(sql, /price_cents = 9900\s+AND bonus_claims = 0/);
  assert.match(sql, /price_cents = 24900 AND bonus_claims = 2/);
  assert.match(sql, /price_cents = 99900 AND bonus_claims = 9/);
  assert.doesNotMatch(sql, /DELETE FROM|DROP TABLE/);
});
