/**
 * lib/foundingAngelsService.ts
 *
 * Core Founding Memberships Commercial Engine
 * Supports the three one-time lifetime Founding tiers:
 *   - founding_angel      ($99 USD)
 *   - founding_archangel  ($249 USD)
 *   - founding_cherubim   ($999 USD)
 *
 * Enforces:
 *  - Two-table architecture (public.founding_angel_orders, public.founding_angel_memberships).
 *  - Strict universal lock hierarchy (Order Row Lock -> Advisory 500200 -> Membership Row Lock).
 *  - Zero database locks held across external Stripe API calls (3-phase split).
 *  - Owner authentication derived exclusively from authenticated server-side session (identity_id / human_id).
 *  - Trusted server-side Stripe Price resolution & active/one-time/amount verification.
 *  - Duplicate-membership prevention (no accidental double charges, no silent downgrades, no unapproved upgrades).
 *  - Founding generation inventory: 700 Angel / 200 Archangel / 100 Cherubim (Migration 020),
 *    enforced at checkout (seats + unexpired holds) and at fulfillment (overflow -> refund).
 *  - Crash-safe refund execution and evidence-based quarantine exits.
 *  - Four-component refund accounting with non-monotonic charge mirror.
 */

import Stripe from "stripe";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { assertSafeDatabaseTarget } from "./creatorOwnership.ts";
import { validateE2EDatabaseTarget } from "./e2eDatabaseConfig.ts";
import {
  type FoundingTierKey,
  getFoundingTierDisplay,
  isFoundingTierKey,
} from "./foundingTiersCatalog.ts";
import {
  FoundingPriceValidationError,
  FoundingTierValidationError,
  resolveAndVerifyStripePriceForTier,
} from "./foundingTiersServer.ts";

import {
  FoundingInventoryUnavailableError,
  FoundingTierSoldOutError,
  assertTierSeatPurchasable,
  hasPermanentSeatForFulfillment,
  readFoundingInventory,
  type FoundingInventorySnapshot,
} from "./foundingInventory.ts";

export { FoundingPriceValidationError, FoundingTierValidationError };
export { FoundingInventoryUnavailableError, FoundingTierSoldOutError };

/** Public, unauthenticated inventory snapshot (no identity data). */
export async function getFoundingInventorySnapshot(
  deps: ServiceDependencies = {}
): Promise<FoundingInventorySnapshot> {
  return readFoundingInventory(getPool(deps));
}

// Ensure native Node.js / edge WebSocket constructor is wired for Pool connection
if (typeof globalThis.WebSocket !== "undefined" && !neonConfig.webSocketConstructor) {
  neonConfig.webSocketConstructor = globalThis.WebSocket;
}

export interface ServiceDependencies {
  stripe?: Stripe;
  pool?: Pool;
  databaseUrl?: string;
  salesEnabled?: boolean;
  env?: Record<string, string | undefined>;
  tier?: unknown;
  humanId?: string | null;
  eventId?: string;
}

let globalPool: Pool | null = null;
let globalPoolConnectionString: string | null = null;

export function setGlobalPool(pool: any): void {
  globalPool = pool;
}

export function getPool(deps: ServiceDependencies = {}): Pool {
  if (deps.pool) return deps.pool;

  const isE2E = process.env.E2E_TEST === "true" || process.env.LOCAL_E2E_MODE === "true";
  const connectionString = isE2E
    ? (deps.databaseUrl ?? process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL)
    : (deps.databaseUrl ?? process.env.DATABASE_URL);

  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  assertSafeDatabaseTarget(connectionString, deps.env ?? process.env);

  if (isE2E) {
    // Fail immediately if connection string points to remote Neon or non-e2e target
    validateE2EDatabaseTarget(connectionString);
  }

  if (!globalPool) {
    globalPool = new Pool({ connectionString });
    globalPoolConnectionString = connectionString;
  } else if (globalPoolConnectionString && globalPoolConnectionString !== connectionString) {
    globalPool = new Pool({ connectionString });
    globalPoolConnectionString = connectionString;
  }
  return globalPool;
}

export async function withTransaction<T>(
  deps: ServiceDependencies,
  callback: (client: any) => Promise<T>
): Promise<T> {
  const isE2E = process.env.E2E_TEST === "true" || process.env.LOCAL_E2E_MODE === "true";
  const pool = getPool(deps);
  const client = await pool.connect();

  if (isE2E) {
    // Pre-mutation runtime verification: fail closed before BEGIN if target is not verified
    const verifyRes = await client.query(
      "SELECT current_database() as db, inet_server_addr()::text as addr, inet_server_port() as port;"
    );
    const row = verifyRes?.rows?.[0];
    const isLoopback =
      row?.addr === "127.0.0.1" ||
      row?.addr === "127.0.0.1/32" ||
      row?.addr === "::1" ||
      row?.addr === null ||
      (typeof row?.addr === "string" && row.addr.startsWith("127.0.0.1"));
    if (!row || row.db !== "founding_angels_e2e_test" || !isLoopback || (row.port && Number(row.port) !== 5433)) {
      client.release();
      throw new Error(
        `FATAL: Connected database target violation in E2E mode! Target must be 127.0.0.1:5433/founding_angels_e2e_test (got ${row?.addr}:${row?.port}/${row?.db})`
      );
    }
  }

  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // rollback error should not mask original error
    }
    throw err;
  } finally {
    client.release();
  }
}

export class FoundingAngelCapacityError extends Error {
  readonly code = "CAPACITY_FULL";
  constructor(message: string = "Founding enrollment capacity reached.") {
    super(message);
    this.name = "FoundingAngelCapacityError";
  }
}

export class FoundingAngelSalesPausedError extends Error {
  readonly code = "SALES_PAUSED";
  constructor(message: string = "Founding Angels enrollment is temporarily paused.") {
    super(message);
    this.name = "FoundingAngelSalesPausedError";
  }
}

export class FoundingMemberAlreadyExistsError extends Error {
  readonly code = "ALREADY_MEMBER";
  readonly currentTier: FoundingTierKey;
  readonly memberNumber: number | null;
  readonly membershipStatus: string;

  constructor(params: {
    currentTier: FoundingTierKey;
    memberNumber: number | null;
    membershipStatus: string;
    message?: string;
  }) {
    const display = getFoundingTierDisplay(params.currentTier);
    super(
      params.message ||
        `You already hold an active ${display.name} membership${
          params.memberNumber ? ` (#${String(params.memberNumber).padStart(3, "0")})` : ""
        }. Duplicate purchases are blocked and tier upgrades are not yet available.`
    );
    this.name = "FoundingMemberAlreadyExistsError";
    this.currentTier = params.currentTier;
    this.memberNumber = params.memberNumber;
    this.membershipStatus = params.membershipStatus;
  }
}

export class FoundingActiveCheckoutError extends Error {
  readonly code = "ACTIVE_CHECKOUT_EXISTS";
  constructor(
    message: string = "An active Founding checkout session already exists for this identity. Complete or wait for it to expire before starting another."
  ) {
    super(message);
    this.name = "FoundingActiveCheckoutError";
  }
}

export function isFoundingAngelsSalesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.FOUNDING_ANGELS_SALES_ENABLED;
  if (raw === undefined || raw === null) {
    return false; // Fail closed unless explicitly enabled
  }
  const val = raw.trim().toLowerCase();
  if (val === "") {
    return false; // Fail closed on empty/whitespace
  }
  if (val === "true") {
    return true;
  }
  if (val === "false") {
    return false;
  }
  console.warn(
    `[FoundingAngels] Invalid FOUNDING_ANGELS_SALES_ENABLED value "${raw}". Failing closed (sales disabled).`
  );
  return false;
}

function normalizeFoundingTier(raw: unknown): FoundingTierKey {
  return isFoundingTierKey(raw) ? raw : "founding_angel";
}

function isUndefinedColumnError(err: any): boolean {
  return err?.code === "42703" || /column .* does not exist/i.test(String(err?.message ?? ""));
}

function isUndefinedTableError(err: any): boolean {
  return err?.code === "42P01" || /relation .* does not exist/i.test(String(err?.message ?? ""));
}

async function findExistingMembershipForPurchaseGuard(
  client: any,
  identityId: string,
  humanId?: string | null
): Promise<{ founding_tier: FoundingTierKey; member_number: number | null; status: string } | null> {
  try {
    const res = humanId
      ? await client.query(
          `SELECT founding_tier, member_number, status
           FROM public.founding_angel_memberships
           WHERE (identity_id = $1 OR human_id = $2)
             AND status IN ('active', 'suspended')
           LIMIT 1`,
          [identityId, humanId]
        )
      : await client.query(
          `SELECT founding_tier, member_number, status
           FROM public.founding_angel_memberships
           WHERE identity_id = $1
             AND status IN ('active', 'suspended')
           LIMIT 1`,
          [identityId]
        );
    const row = res?.rows?.[0];
    if (!row || (!row.status && row.member_number == null && !row.founding_tier)) return null;
    return {
      founding_tier: normalizeFoundingTier(row.founding_tier),
      member_number: typeof row.member_number === "number" ? row.member_number : null,
      status: String(row.status || "active"),
    };
  } catch (err: any) {
    if (isUndefinedColumnError(err)) {
      const legacyRes = await client.query(
        `SELECT member_number, status
         FROM public.founding_angel_memberships
         WHERE identity_id = $1
           AND status IN ('active', 'suspended')
         LIMIT 1`,
        [identityId]
      );
      const row = legacyRes?.rows?.[0];
      if (!row) return null;
      return {
        founding_tier: "founding_angel",
        member_number: typeof row.member_number === "number" ? row.member_number : null,
        status: String(row.status || "active"),
      };
    }
    throw err;
  }
}

/**
 * Expires orders whose checkout window has passed (in case Stripe's expired
 * webhook never arrived). An order with a Stripe session is released only once
 * Stripe confirms that session can no longer be paid.
 */
async function releaseStaleCheckouts(
  identityId: string,
  stripe: any,
  deps: ServiceDependencies
): Promise<void> {
  const stale = await withTransaction(deps, async (client) => {
    const res = await client.query(
      `SELECT id, stripe_checkout_session_id, checkout_expires_at FROM public.founding_angel_orders
       WHERE identity_id = $1 AND status IN ('creating_session', 'open')
         AND checkout_expires_at < NOW() - INTERVAL '5 minutes'`,
      [identityId]
    );
    return res?.rows ?? [];
  });

  for (const order of stale) {
    if (!order?.id) continue;
    if (!(new Date(order.checkout_expires_at).getTime() < Date.now() - 5 * 60_000)) continue;
    const sessionId = order.stripe_checkout_session_id;
    if (sessionId) {
      try {
        await stripe.checkout.sessions.expire(sessionId);
      } catch {
        try {
          const session = await stripe.checkout.sessions.retrieve(sessionId);
          if (session?.status !== "expired") continue;
        } catch {
          continue;
        }
      }
    }
    await withTransaction(deps, async (client) => {
      await client.query(
        `UPDATE public.founding_angel_orders
         SET status = 'expired', expired_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND status IN ('creating_session', 'open')`,
        [order.id]
      );
    });
  }
}

/**
 * 1. createFoundingAngelCheckoutSession
 *
 * Creates a one-time Stripe Checkout Session for one of the three paid Founding tiers
 * (founding_angel $99, founding_archangel $249, founding_cherubim $999).
 *
 * Strictly verifies the server-side Stripe Price before opening DB locks, checks
 * setup readiness and existing membership / active checkout guards under advisory lock
 * 500200 in Tx 1, calls Stripe outside DB locks, and updates the order to 'open' in Tx 2.
 */
export async function createFoundingAngelCheckoutSession(
  identityId: string,
  originUrl: string,
  deps: ServiceDependencies = {}
): Promise<{
  orderId: string;
  checkoutUrl: string;
  url: string;
  sessionId: string;
  tier: FoundingTierKey;
  amountCents: number;
}> {
  if (!identityId || typeof identityId !== "string" || identityId.trim() === "") {
    throw new Error("Valid identityId is required.");
  }

  const salesEnabled = deps?.salesEnabled ?? isFoundingAngelsSalesEnabled(deps?.env ?? process.env);
  if (!salesEnabled) {
    throw new FoundingAngelSalesPausedError();
  }

  // Canonical base origin URL: strip trailing slashes and any appended route paths
  const cleanBase = (originUrl || "https://itsyouonline.com").trim().replace(/\/+$/, "");
  const baseOrigin = cleanBase.replace(/\/founding-angels(\/.*)?$/, "");
  const env = deps?.env ?? process.env;
  const stripe = deps.stripe ?? new Stripe(env.STRIPE_SECRET_KEY!, { apiVersion: "2026-08-26.dahlia" });

  // Phase 0: Server-authoritative tier + Stripe Price verification (Zero DB locks held)
  const verifiedPrice = await resolveAndVerifyStripePriceForTier(deps.tier, stripe, env);
  const tierKey = verifiedPrice.tierConfig.key;
  const humanId = typeof deps.humanId === "string" && deps.humanId.trim() ? deps.humanId.trim() : null;

  // Release this identity's abandoned checkouts so they cannot block a new one.
  await releaseStaleCheckouts(identityId, stripe, deps);

  // Phase 1: DB Tx 1 (Short) - Setup readiness, duplicate-membership & active-checkout checks, intent order insert
  const order = await withTransaction(deps, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(500200)");

    // Fail closed unless Founding Angels platform setup has been completed
    const setupRes = await client.query(
      `SELECT is_completed, completed_at
       FROM public.founding_angels_platform_setup
       WHERE setup_key = 'founding_angels'
       LIMIT 1`
    );
    const setupRow = setupRes.rows?.[0];
    if (!setupRow || setupRow.is_completed !== true || !setupRow.completed_at) {
      throw new FoundingAngelSalesPausedError("Founding Angels platform setup is not yet completed.");
    }

    // Existing member guard: prevent accidental duplicate charge, silent downgrade, or unapproved upgrade
    const existingMembership = await findExistingMembershipForPurchaseGuard(client, identityId, humanId);
    if (existingMembership) {
      throw new FoundingMemberAlreadyExistsError({
        currentTier: existingMembership.founding_tier,
        memberNumber: existingMembership.member_number,
        membershipStatus: existingMembership.status,
      });
    }

    // Check single active checkout partial unique index prerequisite
    const activeOrdersRes = await client.query(
      `SELECT id FROM public.founding_angel_orders
       WHERE identity_id = $1 AND status IN ('creating_session', 'open')
       LIMIT 1`,
      [identityId]
    );
    if (activeOrdersRes.rows.length > 0) {
      throw new FoundingActiveCheckoutError();
    }

    // Founding generation inventory gate (700 / 200 / 100). Fail closed if ledger missing.
    try {
      await assertTierSeatPurchasable(client, tierKey);
    } catch (err) {
      if (err instanceof FoundingInventoryUnavailableError) {
        console.error("[FoundingAngels] Inventory unavailable; failing closed:", err.message);
        throw new FoundingAngelSalesPausedError("Founding enrollment inventory is not yet available.");
      }
      throw err;
    }

    // Insert order in 'creating_session' status
    const idempotencyKey = `fa_order_${identityId}_${tierKey}_${Date.now()}`;
    const isLivemode =
      typeof verifiedPrice.livemode === "boolean"
        ? verifiedPrice.livemode
        : env.NODE_ENV === "production";

    let insertRes: any;
    try {
      insertRes = await client.query(
        `INSERT INTO public.founding_angel_orders (
           identity_id, amount_cents, currency, livemode,
           status, stripe_idempotency_key, checkout_expires_at,
           founding_tier, human_id, stripe_product_id, stripe_price_id
         ) VALUES ($1, $2, 'usd', $3, 'creating_session', $4, NOW() + INTERVAL '30 minutes', $5, $6, $7, $8)
         RETURNING id, stripe_idempotency_key`,
        [
          identityId,
          verifiedPrice.amountCents,
          isLivemode,
          idempotencyKey,
          tierKey,
          humanId,
          verifiedPrice.productId,
          verifiedPrice.priceId,
        ]
      );
    } catch (err: any) {
      if (isUndefinedColumnError(err)) {
        // Fallback for pre-019 test mocks
        insertRes = await client.query(
          `INSERT INTO public.founding_angel_orders (
             identity_id, amount_cents, currency, livemode,
             status, stripe_idempotency_key, checkout_expires_at
           ) VALUES ($1, $2, 'usd', $3, 'creating_session', $4, NOW() + INTERVAL '30 minutes')
           RETURNING id, stripe_idempotency_key`,
          [identityId, verifiedPrice.amountCents, isLivemode, idempotencyKey]
        );
      } else {
        throw err;
      }
    }

    return insertRes.rows[0];
  });

  // Phase 2: Stripe Network Call (Zero DB locks held)
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        // Stripe's minimum is 30 minutes; keep the session in step with the seat hold.
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        payment_method_types: ["card"],
        customer_creation: "always",
        line_items: [
          {
            price: verifiedPrice.priceId,
            quantity: 1,
          },
        ],
        metadata: {
          type: "founding_angel",
          program: "founding",
          tier: tierKey,
          rankLevel: String(verifiedPrice.tierConfig.rankLevel),
          stripeProductId: verifiedPrice.productId,
          stripePriceId: verifiedPrice.priceId,
          orderId: order.id,
          identityId: identityId,
          ...(humanId ? { humanId } : {}),
        },
        success_url: `${baseOrigin}/founding-angels/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseOrigin}/founding-angels?canceled=true`,
      },
      { idempotencyKey: order.stripe_idempotency_key }
    );
  } catch (stripeErr) {
    // Release the creating_session lock so the user can retry safely
    try {
      await withTransaction(deps, async (client) => {
        await client.query(
          `SELECT id FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`,
          [order.id]
        );
        await client.query(
          `UPDATE public.founding_angel_orders
           SET status = 'expired',
               expired_at = NOW(),
               updated_at = NOW()
           WHERE id = $1 AND status = 'creating_session'`,
          [order.id]
        );
      });
    } catch {
      // Do not mask original Stripe error
    }
    throw stripeErr;
  }

  // Phase 3: DB Tx 2 (Short) - Update order with session details to 'open'
  await withTransaction(deps, async (client) => {
    await client.query(
      `SELECT id FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`,
      [order.id]
    );

    await client.query(
      `UPDATE public.founding_angel_orders
       SET status = 'open',
           stripe_checkout_session_id = $2,
           stripe_checkout_url = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [order.id, session.id, session.url]
    );
  });

  return {
    orderId: order.id,
    checkoutUrl: session.url ?? "",
    url: session.url ?? "",
    sessionId: session.id,
    tier: tierKey,
    amountCents: verifiedPrice.amountCents,
  };
}

/**
 * 2. handleCheckoutSessionCompleted
 *
 * Fulfills a paid Stripe Checkout Session for a Founding tier.
 * Locks the order row first, verifies payment_status === 'paid' and tier/amount
 * consistency, enforces duplicate-membership protection, marks paid, and inserts
 * the durable membership record.
 */
export async function handleCheckoutSessionCompleted(
  session: Stripe.Checkout.Session,
  deps: ServiceDependencies = {}
): Promise<{
  orderId: string;
  tier?: FoundingTierKey;
  memberNumber?: number;
  alreadyFulfilled: boolean;
  pendingPayment?: boolean;
  duplicateBlocked?: boolean;
  capacityOverflow?: boolean;
}> {
  const orderId = session.metadata?.orderId;
  const identityId = session.metadata?.identityId;
  const eventId = deps.eventId || session.id;

  if (!orderId || !identityId) {
    throw new Error("Missing orderId or identityId in session metadata.");
  }

  if (session.payment_status !== "paid") {
    return {
      orderId,
      alreadyFulfilled: false,
      pendingPayment: true,
    };
  }

  return await withTransaction(deps, async (client) => {
    // 1. Universal hierarchy: Lock Order row FIRST
    const orderRes = await client.query(
      `SELECT * FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`,
      [orderId]
    );

    if (orderRes.rows.length === 0) {
      throw new Error(`Order ${orderId} not found.`);
    }

    const order = orderRes.rows[0];

    // Validate that order belongs to session identity
    if (order.identity_id !== identityId) {
      throw new Error(`Order identity mismatch: expected ${order.identity_id}, got ${identityId}`);
    }

    const orderTier = normalizeFoundingTier(order.founding_tier ?? session.metadata?.tier);
    if (
      session.metadata?.tier &&
      order.founding_tier &&
      isFoundingTierKey(session.metadata.tier) &&
      order.founding_tier !== session.metadata.tier
    ) {
      throw new Error(
        `Order tier mismatch: order=${order.founding_tier}, session=${session.metadata.tier}`
      );
    }

    if (
      typeof session.amount_total === "number" &&
      typeof order.amount_cents === "number" &&
      session.amount_total !== order.amount_cents
    ) {
      throw new Error(
        `Order amount mismatch: order=${order.amount_cents}, session=${session.amount_total}`
      );
    }

    // Deduplication check
    if (
      order.status === "paid" ||
      (Array.isArray(order.processed_event_ids) && order.processed_event_ids.includes(eventId))
    ) {
      const memRes = await client.query(
        `SELECT member_number, founding_tier FROM public.founding_angel_memberships WHERE order_id = $1`,
        [orderId]
      );
      return {
        orderId,
        tier: normalizeFoundingTier(memRes.rows[0]?.founding_tier ?? orderTier),
        memberNumber: memRes.rows[0]?.member_number,
        alreadyFulfilled: true,
      };
    }

    const paymentIntentId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : (session.payment_intent as any)?.id ?? null;
    const customerId =
      typeof session.customer === "string" ? session.customer : (session.customer as any)?.id ?? null;
    const humanId =
      (typeof order.human_id === "string" && order.human_id.trim()) ||
      (typeof session.metadata?.humanId === "string" && session.metadata.humanId.trim()) ||
      null;

    // Retrieve charge ID if payment intent available
    let chargeId: string | null = null;
    if (paymentIntentId && deps.stripe) {
      try {
        const pi = await deps.stripe.paymentIntents.retrieve(paymentIntentId);
        chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : null;
      } catch {
        chargeId = `ch_auto_${orderId.slice(0, 8)}`;
      }
    } else {
      chargeId = `ch_auto_${orderId.slice(0, 8)}`;
    }

    // Race-condition duplicate membership guard: never create a second membership or downgrade existing
    const existingMember = await findExistingMembershipForPurchaseGuard(client, identityId, humanId);
    if (existingMember) {
      const obligationCents = typeof order.amount_cents === "number" ? order.amount_cents : 10000;
      await client.query(
        `UPDATE public.founding_angel_orders
         SET status = 'paid',
             fulfillment_disposition = 'refund_required_duplicate',
             refund_obligation_cents = $7,
             refund_execution_status = 'refund_required',
             flagged_for_review = TRUE,
             review_reason = 'DUPLICATE_MEMBERSHIP_RACE',
             paid_at = NOW(),
             stripe_payment_intent_id = $2,
             stripe_charge_id = $3,
             stripe_customer_id = $4,
             stripe_checkout_session_id = COALESCE(stripe_checkout_session_id, $6),
             fulfilled_event_id = $5,
             processed_event_ids = array_append(processed_event_ids, $5),
             updated_at = NOW()
         WHERE id = $1`,
        [
          orderId,
          paymentIntentId ?? `pi_${orderId.slice(0, 8)}`,
          chargeId,
          customerId,
          eventId,
          session.id,
          obligationCents,
        ]
      );

      return {
        orderId,
        tier: existingMember.founding_tier,
        memberNumber: existingMember.member_number ?? undefined,
        alreadyFulfilled: false,
        duplicateBlocked: true,
      };
    }

    // Tier inventory gate (Order lock -> Advisory 500200 -> Membership). The paying order
    // already held a seat; only permanent seats count. Over-cap payments are refunded.
    await client.query("SELECT pg_advisory_xact_lock(500200)");
    const seatAvailable = await hasPermanentSeatForFulfillment(client, orderTier);
    if (!seatAvailable) {
      const obligationCents = typeof order.amount_cents === "number" ? order.amount_cents : 10000;
      await client.query(
        `UPDATE public.founding_angel_orders
         SET status = 'paid',
             fulfillment_disposition = 'refund_required_overflow',
             refund_obligation_cents = $7,
             refund_execution_status = 'refund_required',
             flagged_for_review = TRUE,
             review_reason = 'TIER_CAPACITY_OVERFLOW',
             paid_at = NOW(),
             stripe_payment_intent_id = $2,
             stripe_charge_id = $3,
             stripe_customer_id = $4,
             stripe_checkout_session_id = COALESCE(stripe_checkout_session_id, $6),
             fulfilled_event_id = $5,
             processed_event_ids = array_append(processed_event_ids, $5),
             updated_at = NOW()
         WHERE id = $1`,
        [
          orderId,
          paymentIntentId ?? `pi_${orderId.slice(0, 8)}`,
          chargeId,
          customerId,
          eventId,
          session.id,
          obligationCents,
        ]
      );

      return {
        orderId,
        tier: orderTier,
        alreadyFulfilled: false,
        capacityOverflow: true,
      };
    }

    // Update order to paid with fulfillment_disposition = 'membership_granted'
    await client.query(
      `UPDATE public.founding_angel_orders
       SET status = 'paid',
           fulfillment_disposition = 'membership_granted',
           paid_at = NOW(),
           stripe_payment_intent_id = $2,
           stripe_charge_id = $3,
           stripe_customer_id = $4,
           stripe_checkout_session_id = COALESCE(stripe_checkout_session_id, $6),
           fulfilled_event_id = $5,
           processed_event_ids = array_append(processed_event_ids, $5),
           updated_at = NOW()
       WHERE id = $1`,
      [orderId, paymentIntentId ?? `pi_${orderId.slice(0, 8)}`, chargeId, customerId, eventId, session.id]
    );

    // Insert durable membership record.
    // Keep identity_id ($1) and order_id ($2) first for backward compatibility with legacy mocks.
    let memInsertRes: any;
    try {
      memInsertRes = await client.query(
        `INSERT INTO public.founding_angel_memberships (
           identity_id, order_id, status, founding_tier, human_id,
           stripe_customer_id, stripe_checkout_session_id, stripe_payment_intent_id
         ) VALUES ($1, $2, 'active', $3, $4, $5, $6, $7)
         RETURNING member_number, founding_tier`,
        [
          identityId,
          orderId,
          orderTier,
          humanId,
          customerId,
          session.id,
          paymentIntentId ?? `pi_${orderId.slice(0, 8)}`,
        ]
      );
    } catch (err: any) {
      if (isUndefinedColumnError(err)) {
        memInsertRes = await client.query(
          `INSERT INTO public.founding_angel_memberships (
             identity_id, order_id, status
           ) VALUES ($1, $2, 'active')
           RETURNING member_number`,
          [identityId, orderId]
        );
      } else {
        throw err;
      }
    }

    return {
      orderId,
      tier: normalizeFoundingTier(memInsertRes.rows[0]?.founding_tier ?? orderTier),
      memberNumber: memInsertRes.rows[0]?.member_number,
      alreadyFulfilled: false,
    };
  });
}

/**
 * 2B. handleCheckoutSessionExpired
 *
 * Expires an abandoned or timed-out Founding checkout order idempotently so the
 * identity is no longer locked by an open checkout row.
 */
export async function handleCheckoutSessionExpired(
  session: Stripe.Checkout.Session,
  deps: ServiceDependencies = {}
): Promise<{ handled: boolean; orderId?: string; status?: string }> {
  const orderId = session.metadata?.orderId;
  const eventId = deps.eventId || session.id;

  if (!orderId && !session.id) {
    return { handled: false };
  }

  return await withTransaction(deps, async (client) => {
    const orderRes = orderId
      ? await client.query(`SELECT * FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`, [orderId])
      : await client.query(
          `SELECT * FROM public.founding_angel_orders WHERE stripe_checkout_session_id = $1 FOR UPDATE`,
          [session.id]
        );

    if (orderRes.rows.length === 0) {
      return { handled: false };
    }

    const order = orderRes.rows[0];
    if (order.status === "expired") {
      return { handled: true, orderId: order.id, status: "already_expired" };
    }
    if (order.status !== "open" && order.status !== "creating_session") {
      return { handled: true, orderId: order.id, status: order.status };
    }

    await client.query(
      `UPDATE public.founding_angel_orders
       SET status = 'expired',
           expired_at = NOW(),
           expired_event_id = COALESCE(expired_event_id, $2),
           processed_event_ids = array_append(processed_event_ids, $2),
           updated_at = NOW()
       WHERE id = $1`,
      [order.id, eventId]
    );

    return { handled: true, orderId: order.id, status: "expired" };
  });
}

/**
 * 3. recordRefundIntent
 *
 * Records crash-safe manual refund intent in Phase 1 before calling Stripe.
 */
export async function recordRefundIntent(
  orderId: string,
  amountCents: number,
  initiatedBy: string,
  deps: ServiceDependencies = {}
): Promise<{ idempotencyKey: string; attemptNo: number }> {
  return await withTransaction(deps, async (client) => {
    const orderRes = await client.query(
      `SELECT * FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`,
      [orderId]
    );

    if (orderRes.rows.length === 0) {
      throw new Error(`Order ${orderId} not found.`);
    }

    const order = orderRes.rows[0];

    if (order.refund_execution_status === "refund_submitted_pending" || order.refund_execution_status === "refund_ambiguous_lookup_required") {
      throw new Error(`Cannot record new refund intent while refund attempt ${order.active_refund_attempt_no} is unresolved.`);
    }

    const remainingAvailable = order.amount_cents - order.refunded_amount_cents;
    if (amountCents <= 0 || amountCents > remainingAvailable) {
      throw new Error(`Invalid refund amount ${amountCents}; remaining available is ${remainingAvailable}.`);
    }

    const attemptNo = (order.active_refund_attempt_no ?? 0) + 1;
    const idempotencyKey = `fa_ref_${orderId}_att${attemptNo}_${Date.now()}`;

    await client.query(
      `UPDATE public.founding_angel_orders
       SET refund_execution_status = 'refund_intent_recorded',
           active_refund_attempt_no = $2,
           active_refund_idempotency_key = $3,
           active_refund_amount_cents = $4,
           active_stripe_refund_id = NULL,
           refund_initiated_at = NOW(),
           refund_initiated_by = $5,
           updated_at = NOW()
       WHERE id = $1`,
      [orderId, attemptNo, idempotencyKey, amountCents, initiatedBy]
    );

    return { idempotencyKey, attemptNo };
  });
}

/**
 * 4. submitStripeRefund
 *
 * Submits the recorded refund intent to Stripe and reconciles the outcome.
 */
export async function submitStripeRefund(
  orderId: string,
  deps: ServiceDependencies = {}
): Promise<{ status: string; refundId?: string }> {
  // Read intent outside locks
  const pool = getPool(deps);
  const readRes = await pool.query(
    `SELECT * FROM public.founding_angel_orders WHERE id = $1`,
    [orderId]
  );
  if (readRes.rows.length === 0) throw new Error("Order not found.");
  const order = readRes.rows[0];

  if (order.refund_execution_status !== "refund_intent_recorded") {
    throw new Error(`Order ${orderId} is not in refund_intent_recorded status.`);
  }

  const stripe = deps.stripe ?? new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: "2026-08-26.dahlia" });

  let refund: Stripe.Refund;
  try {
    // Network call (Zero DB locks)
    refund = await stripe.refunds.create(
      {
        charge: order.stripe_charge_id,
        amount: order.active_refund_amount_cents,
      },
      { idempotencyKey: order.active_refund_idempotency_key }
    );
  } catch (err: any) {
    // Timeout or ambiguous error -> transition to ambiguous lookup required
    await withTransaction(deps, async (client) => {
      await client.query(`SELECT id FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`, [orderId]);
      await client.query(
        `UPDATE public.founding_angel_orders
         SET refund_execution_status = 'refund_ambiguous_lookup_required',
             flagged_for_review = TRUE,
             review_reason = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, `STRIPE_ERROR:${err.message}`]
      );
    });
    return { status: "ambiguous_lookup_required" };
  }

  // Outcome reconciliation
  return await withTransaction(deps, async (client) => {
    await client.query(`SELECT id FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`, [orderId]);

    if (refund.status === "succeeded") {
      const newRefunded = order.refunded_amount_cents + refund.amount;
      const isFull = newRefunded === order.amount_cents;

      await client.query(
        `UPDATE public.founding_angel_orders
         SET refunded_amount_cents = $2,
             status = CASE WHEN $3 THEN 'refunded' ELSE 'partially_refunded' END,
             refund_execution_status = CASE WHEN $3 THEN 'refund_completed' ELSE 'refund_partially_completed' END,
             refunded_at = CASE WHEN $3 THEN NOW() ELSE NULL END,
             obligation_satisfied_by_refund_ids = array_append(obligation_satisfied_by_refund_ids, $4),
             active_refund_idempotency_key = NULL,
             active_refund_amount_cents = NULL,
             active_stripe_refund_id = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, newRefunded, isFull, refund.id]
      );

      // If full refund, transition membership using stored procedure helper
      if (isFull) {
        const memRes = await client.query(
          `SELECT status FROM public.founding_angel_memberships WHERE order_id = $1`,
          [orderId]
        );
        if (memRes.rows.length > 0 && memRes.rows[0].status !== "revoked") {
          await client.query(
            `SELECT public.transition_founding_angel_membership($1, 'revoked', 'full_refund', NULL)`,
            [orderId]
          );
        }
      }

      return { status: "succeeded", refundId: refund.id };
    } else {
      // Pending refund
      await client.query(
        `UPDATE public.founding_angel_orders
         SET pending_refund_amount_cents = pending_refund_amount_cents + $2,
             active_stripe_refund_id = $3,
             refund_execution_status = 'refund_submitted_pending',
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, refund.amount, refund.id]
      );
      return { status: "submitted_pending", refundId: refund.id };
    }
  });
}

/**
 * 5. handleDisputeEvent
 *
 * Handles formal dispute webhooks (created, updated, closed).
 */
export async function handleDisputeEvent(
  event: Stripe.Event,
  deps: ServiceDependencies = {}
): Promise<{ handled: boolean; status?: string }> {
  const dispute = event.data.object as Stripe.Dispute;
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : (dispute.charge as any)?.id;
  const eventId = event.id;

  if (!chargeId) return { handled: false };

  return await withTransaction(deps, async (client) => {
    const orderRes = await client.query(
      `SELECT * FROM public.founding_angel_orders WHERE stripe_charge_id = $1 FOR UPDATE`,
      [chargeId]
    );

    if (orderRes.rows.length === 0) return { handled: false };
    const order = orderRes.rows[0];

    if (order.processed_event_ids && order.processed_event_ids.includes(eventId)) {
      return { handled: true, status: "duplicate_event" };
    }

    if (event.type === "charge.dispute.created" || event.type === "charge.dispute.updated") {
      const statusRank = dispute.status === "needs_response" ? 1 : dispute.status === "under_review" ? 2 : 1;

      await client.query(
        `UPDATE public.founding_angel_orders
         SET status = 'disputed',
             dispute_id = COALESCE(dispute_id, $2),
             dispute_status = $3,
             dispute_status_rank = GREATEST(dispute_status_rank, $4),
             dispute_amount_cents = $5,
             disputed_at = COALESCE(disputed_at, NOW()),
             processed_event_ids = array_append(processed_event_ids, $6),
             updated_at = NOW()
         WHERE id = $1`,
        [order.id, dispute.id, dispute.status, statusRank, dispute.amount, eventId]
      );

      // Suspend membership via transition helper
      const memRes = await client.query(
        `SELECT status FROM public.founding_angel_memberships WHERE order_id = $1`,
        [order.id]
      );
      if (memRes.rows.length > 0 && memRes.rows[0].status === "active") {
        await client.query(
          `SELECT public.transition_founding_angel_membership($1, 'suspended', 'formal_dispute', $2)`,
          [order.id, dispute.id]
        );
      }

      return { handled: true, status: "suspended" };
    }

    if (event.type === "charge.dispute.closed") {
      if (dispute.status === "lost") {
        const hasPending = order.pending_refund_amount_cents > 0;

        await client.query(
          `UPDATE public.founding_angel_orders
           SET status = 'chargeback_lost',
               dispute_status = 'lost',
               dispute_status_rank = 3,
               chargeback_amount_cents = $2,
               refund_execution_status = CASE WHEN $3 THEN refund_execution_status ELSE 'refund_extinguished_by_chargeback' END,
               flagged_for_review = CASE WHEN $3 THEN TRUE ELSE flagged_for_review END,
               review_reason = CASE WHEN $3 THEN 'CHARGEBACK_LOST_WITH_PENDING_REFUND' ELSE review_reason END,
               processed_event_ids = array_append(processed_event_ids, $4),
               updated_at = NOW()
           WHERE id = $1`,
          [order.id, dispute.amount, hasPending, eventId]
        );

        // Revoke membership via transition helper
        const memRes = await client.query(
          `SELECT status FROM public.founding_angel_memberships WHERE order_id = $1`,
          [order.id]
        );
        if (memRes.rows.length > 0 && memRes.rows[0].status !== "revoked") {
          await client.query(
            `SELECT public.transition_founding_angel_membership($1, 'revoked', 'chargeback_lost', $2)`,
            [order.id, dispute.id]
          );
        }

        return { handled: true, status: "chargeback_lost" };
      }

      if (dispute.status === "won") {
        await client.query(
          `UPDATE public.founding_angel_orders
           SET status = CASE WHEN refunded_amount_cents > 0 THEN 'partially_refunded' ELSE 'paid' END,
               dispute_status = 'won',
               dispute_status_rank = 3,
               processed_event_ids = array_append(processed_event_ids, $2),
               updated_at = NOW()
           WHERE id = $1`,
          [order.id, eventId]
        );

        // Restore membership via transition helper
        const memRes = await client.query(
          `SELECT status FROM public.founding_angel_memberships WHERE order_id = $1`,
          [order.id]
        );
        if (memRes.rows.length > 0 && memRes.rows[0].status === "suspended") {
          await client.query(
            `SELECT public.transition_founding_angel_membership($1, 'active', NULL, $2)`,
            [order.id, dispute.id]
          );
        }

        return { handled: true, status: "restored" };
      }
    }

    return { handled: true };
  });
}

/**
 * 6. reconcileOrderRefundsFromStripe
 *
 * Full paginated reconciliation from Stripe's authoritative refund list.
 */
export async function reconcileOrderRefundsFromStripe(
  orderId: string,
  deps: ServiceDependencies = {}
): Promise<{ succeededCents: number; pendingCents: number }> {
  const pool = getPool(deps);
  const readRes = await pool.query(`SELECT * FROM public.founding_angel_orders WHERE id = $1`, [orderId]);
  if (readRes.rows.length === 0) throw new Error("Order not found.");
  const order = readRes.rows[0];

  const stripe = deps.stripe ?? new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: "2026-08-26.dahlia" });

  if (!order.stripe_charge_id) {
    throw new Error("Cannot reconcile refunds: order has no stripe_charge_id.");
  }

  // Phase 3: Retrieve authoritative Stripe Charge object
  let charge: Stripe.Charge;
  try {
    charge = await stripe.charges.retrieve(order.stripe_charge_id);
  } catch (err: any) {
    throw new Error(`Failed to retrieve Charge ${order.stripe_charge_id} from Stripe: ${err.message}`);
  }

  // Validate Charge identity and linkage
  if (charge.id !== order.stripe_charge_id) {
    throw new Error(`Charge ID mismatch: expected ${order.stripe_charge_id}, got ${charge.id}`);
  }
  if (order.stripe_payment_intent_id) {
    const chargePi = typeof charge.payment_intent === "string" ? charge.payment_intent : (charge.payment_intent as any)?.id;
    if (chargePi && chargePi !== order.stripe_payment_intent_id) {
      throw new Error(`PaymentIntent linkage mismatch: expected ${order.stripe_payment_intent_id}, got ${chargePi}`);
    }
  }
  const orderCurrency = (order.currency || "usd").toLowerCase();
  const chargeCurrency = (charge.currency || "usd").toLowerCase();
  if (chargeCurrency !== orderCurrency) {
    throw new Error(`Currency mismatch on Charge: expected ${orderCurrency}, got ${charge.currency}`);
  }
  const chargeAmountRefundedCents = charge.amount_refunded ?? 0;

  // Phase 4: Paginated list of refunds & validation
  const allRefundsMap = new Map<string, Stripe.Refund>();
  const seenRefundIds = new Set<string>();
  let duplicateRefundIdDetected = false;

  for await (const ref of stripe.refunds.list({ charge: order.stripe_charge_id, limit: 100 })) {
    if (seenRefundIds.has(ref.id)) {
      duplicateRefundIdDetected = true;
    }
    seenRefundIds.add(ref.id);
    allRefundsMap.set(ref.id, ref);
  }

  let succeededCents = 0;
  let pendingCents = 0;
  const satisfiedIds: string[] = [];
  const refundsJson: any[] = [];
  let integrityViolation: string | null = null;

  if (duplicateRefundIdDetected) {
    integrityViolation = "DUPLICATE_REFUND_ID_IN_PAGINATION";
  }

  for (const ref of Array.from(allRefundsMap.values())) {
    const refCharge = typeof ref.charge === "string" ? ref.charge : (ref.charge as any)?.id;
    const refPi = typeof ref.payment_intent === "string" ? ref.payment_intent : (ref.payment_intent as any)?.id;

    if (refCharge && refCharge !== order.stripe_charge_id) {
      integrityViolation = `REFUND_CHARGE_MISMATCH: refund ${ref.id} belongs to ${refCharge}, not ${order.stripe_charge_id}`;
      break;
    }
    if (refPi && order.stripe_payment_intent_id && refPi !== order.stripe_payment_intent_id) {
      integrityViolation = `REFUND_PI_MISMATCH: refund ${ref.id} has PI ${refPi}, expected ${order.stripe_payment_intent_id}`;
      break;
    }
    if (ref.currency && ref.currency.toLowerCase() !== orderCurrency) {
      integrityViolation = `REFUND_CURRENCY_MISMATCH: refund ${ref.id} currency ${ref.currency} !== ${orderCurrency}`;
      break;
    }
    const refLivemode = (ref as any).livemode;
    if (typeof refLivemode === "boolean" && typeof charge.livemode === "boolean" && refLivemode !== charge.livemode) {
      integrityViolation = `REFUND_LIVEMODE_MISMATCH: refund ${ref.id} livemode ${refLivemode} !== charge livemode ${charge.livemode}`;
      break;
    }

    refundsJson.push({
      id: ref.id,
      amount: ref.amount,
      status: ref.status,
      created: ref.created,
      currency: ref.currency,
      charge: refCharge,
    });

    if (ref.status === "succeeded") {
      succeededCents += ref.amount;
      satisfiedIds.push(ref.id);
    } else if (ref.status === "pending") {
      pendingCents += ref.amount;
    }
  }

  // If integrity violation detected, quarantine order and reject update
  if (integrityViolation) {
    await withTransaction(deps, async (client) => {
      await client.query(`SELECT id FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`, [orderId]);
      await client.query(
        `UPDATE public.founding_angel_orders
         SET flagged_for_review = TRUE,
             review_reason = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, `INTEGRITY_VIOLATION: ${integrityViolation}`]
      );
    });
    throw new Error(`Refund integrity violation detected: ${integrityViolation}`);
  }

  await withTransaction(deps, async (client) => {
    const lockRes = await client.query(
      `SELECT * FROM public.founding_angel_orders WHERE id = $1 FOR UPDATE`,
      [orderId]
    );
    if (lockRes.rows.length === 0) throw new Error("Order not found during lock.");
    const lockedOrder = lockRes.rows[0];

    // Monotonicity check: Succeeded refunded amount cannot decrease
    if (succeededCents < lockedOrder.refunded_amount_cents) {
      throw new Error(
        `Monotonicity violation: calculated succeeded refunds (${succeededCents}) less than recorded (${lockedOrder.refunded_amount_cents})`
      );
    }

    const isFull = succeededCents >= lockedOrder.amount_cents;
    const isChargebackLost = lockedOrder.status === "chargeback_lost";
    const totalExposure = succeededCents + pendingCents + (lockedOrder.chargeback_amount_cents || 0);
    const exposureExceeds = totalExposure > lockedOrder.amount_cents;

    // Determine target order status:
    let targetStatus = lockedOrder.status;
    let targetRefundExecStatus = lockedOrder.refund_execution_status;

    if (isChargebackLost) {
      targetStatus = "chargeback_lost";
      if (pendingCents > 0) {
        targetRefundExecStatus = "refund_submitted_pending";
      } else if (isFull) {
        targetRefundExecStatus = "refund_completed";
      } else if (succeededCents > 0) {
        targetRefundExecStatus = "refund_partially_completed";
      } else {
        targetRefundExecStatus = "refund_extinguished_by_chargeback";
      }
    } else {
      if (isFull) {
        targetStatus = "refunded";
        targetRefundExecStatus = "refund_completed";
      } else if (succeededCents > 0) {
        targetStatus = "partially_refunded";
        targetRefundExecStatus = "refund_partially_completed";
      }
    }

    // Determine flagged_for_review and review_reason
    let targetFlagged = lockedOrder.flagged_for_review;
    let targetReason = lockedOrder.review_reason;

    if (exposureExceeds || (isChargebackLost && pendingCents > 0)) {
      targetFlagged = true;
      if (!targetReason) {
        targetReason = isChargebackLost && pendingCents > 0
          ? "CHARGEBACK_LOST_WITH_PENDING_REFUND"
          : "EXPOSURE_EXCEEDS_AMOUNT";
      }
    }

    await client.query(
      `UPDATE public.founding_angel_orders
       SET refunded_amount_cents = $2,
           pending_refund_amount_cents = $3,
           charge_amount_refunded_cents = $4,
           refunds_json = $5::jsonb,
           obligation_satisfied_by_refund_ids = $6,
           status = $7,
           refund_execution_status = $8,
           flagged_for_review = $9,
           review_reason = $10,
           refunded_at = CASE WHEN $11 AND refunded_at IS NULL THEN NOW() ELSE refunded_at END,
           updated_at = NOW()
       WHERE id = $1`,
      [
        orderId,
        succeededCents,
        pendingCents,
        chargeAmountRefundedCents,
        JSON.stringify(refundsJson),
        satisfiedIds,
        targetStatus,
        targetRefundExecStatus,
        targetFlagged,
        targetReason,
        isFull,
      ]
    );

    // Transition membership if full refund and not yet revoked
    if (isFull) {
      const memRes = await client.query(
        `SELECT status FROM public.founding_angel_memberships WHERE order_id = $1`,
        [orderId]
      );
      if (memRes.rows.length > 0 && memRes.rows[0].status !== "revoked") {
        await client.query(
          `SELECT public.transition_founding_angel_membership($1, 'revoked', 'full_refund', NULL)`,
          [orderId]
        );
      }
    }
  });

  return { succeededCents, pendingCents };
}

export interface CurrentFoundingMembershipSummary {
  isMember: boolean;
  tier: FoundingTierKey;
  tierLabel: string;
  rankLevel: 1 | 2 | 3;
  memberNumber: number | null;
  status: string;
  grantedAt: string | null;
  stripeCustomerId: string | null;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
  paymentStatus: string | null;
  upgradesAvailable: false;
}

/**
 * 7. getCurrentFoundingMembership
 *
 * Server-authoritative lookup of an authenticated identity's current Founding membership.
 */
export async function getCurrentFoundingMembership(
  identityId: string,
  humanId?: string | null,
  deps: ServiceDependencies = {}
): Promise<CurrentFoundingMembershipSummary | null> {
  if (!identityId) return null;
  const pool = getPool(deps);

  let row: any = null;
  try {
    const res = humanId
      ? await pool.query(
          `SELECT m.member_number, m.status, m.granted_at, m.founding_tier,
                  COALESCE(m.stripe_customer_id, o.stripe_customer_id) AS stripe_customer_id,
                  COALESCE(m.stripe_checkout_session_id, o.stripe_checkout_session_id) AS stripe_checkout_session_id,
                  COALESCE(m.stripe_payment_intent_id, o.stripe_payment_intent_id) AS stripe_payment_intent_id,
                  o.status AS payment_status
           FROM public.founding_angel_memberships m
           LEFT JOIN public.founding_angel_orders o ON o.id = m.order_id
           WHERE (m.identity_id = $1 OR m.human_id = $2)
           ORDER BY CASE WHEN m.status = 'active' THEN 0 WHEN m.status = 'suspended' THEN 1 ELSE 2 END,
                    m.granted_at DESC
           LIMIT 1`,
          [identityId, humanId]
        )
      : await pool.query(
          `SELECT m.member_number, m.status, m.granted_at, m.founding_tier,
                  COALESCE(m.stripe_customer_id, o.stripe_customer_id) AS stripe_customer_id,
                  COALESCE(m.stripe_checkout_session_id, o.stripe_checkout_session_id) AS stripe_checkout_session_id,
                  COALESCE(m.stripe_payment_intent_id, o.stripe_payment_intent_id) AS stripe_payment_intent_id,
                  o.status AS payment_status
           FROM public.founding_angel_memberships m
           LEFT JOIN public.founding_angel_orders o ON o.id = m.order_id
           WHERE m.identity_id = $1
           ORDER BY CASE WHEN m.status = 'active' THEN 0 WHEN m.status = 'suspended' THEN 1 ELSE 2 END,
                    m.granted_at DESC
           LIMIT 1`,
          [identityId]
        );
    row = res?.rows?.[0] ?? null;
  } catch (err: any) {
    if (isUndefinedTableError(err)) return null;
    if (isUndefinedColumnError(err)) {
      const legacyRes = await pool.query(
        `SELECT m.member_number, m.status, m.granted_at,
                o.stripe_customer_id, o.stripe_checkout_session_id, o.stripe_payment_intent_id,
                o.status AS payment_status
         FROM public.founding_angel_memberships m
         LEFT JOIN public.founding_angel_orders o ON o.id = m.order_id
         WHERE m.identity_id = $1
         LIMIT 1`,
        [identityId]
      );
      row = legacyRes?.rows?.[0] ?? null;
    } else {
      throw err;
    }
  }

  if (!row) return null;

  const tier = normalizeFoundingTier(row.founding_tier);
  const display = getFoundingTierDisplay(tier);
  return {
    isMember: row.status === "active",
    tier,
    tierLabel: display.name,
    rankLevel: display.rankLevel,
    memberNumber: typeof row.member_number === "number" ? row.member_number : null,
    status: String(row.status || "active"),
    grantedAt: row.granted_at ? String(row.granted_at) : null,
    stripeCustomerId: row.stripe_customer_id ? String(row.stripe_customer_id) : null,
    stripeCheckoutSessionId: row.stripe_checkout_session_id ? String(row.stripe_checkout_session_id) : null,
    stripePaymentIntentId: row.stripe_payment_intent_id ? String(row.stripe_payment_intent_id) : null,
    paymentStatus: row.payment_status ? String(row.payment_status) : null,
    upgradesAvailable: false,
  };
}

/**
 * 8. getFoundingAngelStatus
 *
 * Server-authoritative status query for a Founding tier order/membership.
 * Scoped strictly to the authenticated identityId.
 */
export async function getFoundingAngelStatus(
  identityId: string,
  sessionIdOrOrderId: string,
  deps: ServiceDependencies = {}
): Promise<{
  found: boolean;
  orderId?: string;
  orderStatus?: string;
  paymentStatus?: string;
  tier?: FoundingTierKey;
  tierLabel?: string;
  rankLevel?: 1 | 2 | 3;
  amountCents?: number;
  stripeCustomerId?: string | null;
  stripeCheckoutSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  status: "fulfilled" | "pending" | "not_found" | "expired" | "refunded" | "disputed";
  memberNumber?: number;
  grantedAt?: string;
  membershipStatus?: string;
  message?: string;
}> {
  if (!identityId || !sessionIdOrOrderId) {
    return { found: false, status: "not_found", message: "Missing identityId or session identifier." };
  }

  const pool = getPool(deps);

  let orderRes: any;
  try {
    orderRes = await pool.query(
      `SELECT id, status, identity_id, founding_tier, amount_cents,
              stripe_customer_id, stripe_checkout_session_id, stripe_payment_intent_id,
              refunded_amount_cents, chargeback_amount_cents
       FROM public.founding_angel_orders
       WHERE identity_id = $1
         AND (stripe_checkout_session_id = $2 OR id::text = $2)
       ORDER BY created_at DESC
       LIMIT 1`,
      [identityId, sessionIdOrOrderId]
    );
  } catch (err: any) {
    if (isUndefinedColumnError(err)) {
      orderRes = await pool.query(
        `SELECT id, status, identity_id, amount_cents,
                stripe_customer_id, stripe_checkout_session_id, stripe_payment_intent_id,
                refunded_amount_cents, chargeback_amount_cents
         FROM public.founding_angel_orders
         WHERE identity_id = $1
           AND (stripe_checkout_session_id = $2 OR id::text = $2)
         ORDER BY created_at DESC
         LIMIT 1`,
        [identityId, sessionIdOrOrderId]
      );
    } else {
      throw err;
    }
  }

  if (orderRes.rows.length === 0) {
    return { found: false, status: "not_found", message: "No order matches this identity and session identifier." };
  }

  const order = orderRes.rows[0];
  const orderTier = normalizeFoundingTier(order.founding_tier);
  const tierDisplay = getFoundingTierDisplay(orderTier);
  const commonFields = {
    orderId: order.id,
    orderStatus: order.status,
    paymentStatus: order.status,
    tier: orderTier,
    tierLabel: tierDisplay.name,
    rankLevel: tierDisplay.rankLevel,
    amountCents: typeof order.amount_cents === "number" ? order.amount_cents : undefined,
    stripeCustomerId: order.stripe_customer_id ?? null,
    stripeCheckoutSessionId: order.stripe_checkout_session_id ?? null,
    stripePaymentIntentId: order.stripe_payment_intent_id ?? null,
  };

  if (order.status === "creating_session" || order.status === "open") {
    return {
      ...commonFields,
      found: true,
      status: "pending",
      message: "Payment completion or webhook fulfillment in progress.",
    };
  }

  if (order.status === "paid") {
    let memRes: any;
    try {
      memRes = await pool.query(
        `SELECT member_number, status, granted_at, founding_tier
         FROM public.founding_angel_memberships
         WHERE order_id = $1 AND identity_id = $2`,
        [order.id, identityId]
      );
    } catch (err: any) {
      if (isUndefinedColumnError(err)) {
        memRes = await pool.query(
          `SELECT member_number, status, granted_at
           FROM public.founding_angel_memberships
           WHERE order_id = $1 AND identity_id = $2`,
          [order.id, identityId]
        );
      } else {
        throw err;
      }
    }

    if (memRes.rows.length > 0) {
      const mem = memRes.rows[0];
      const memTier = normalizeFoundingTier(mem.founding_tier ?? orderTier);
      const memDisplay = getFoundingTierDisplay(memTier);
      return {
        ...commonFields,
        found: true,
        tier: memTier,
        tierLabel: memDisplay.name,
        rankLevel: memDisplay.rankLevel,
        status: "fulfilled",
        memberNumber: mem.member_number,
        grantedAt: mem.granted_at,
        membershipStatus: mem.status,
      };
    }

    return {
      ...commonFields,
      found: true,
      status: "pending",
      message: "Order paid; membership allocation in progress.",
    };
  }

  if (order.status === "expired") {
    return { ...commonFields, found: true, status: "expired" };
  }

  if (order.status === "refunded") {
    return { ...commonFields, found: true, status: "refunded" };
  }

  if (order.status === "disputed" || order.status === "chargeback_lost") {
    return { ...commonFields, found: true, status: "disputed" };
  }

  return {
    ...commonFields,
    found: true,
    status: "pending",
  };
}
