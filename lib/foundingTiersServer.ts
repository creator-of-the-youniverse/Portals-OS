/**
 * lib/foundingTiersServer.ts
 *
 * Server-only trusted Stripe catalog resolution & verification for the three
 * paid Founding tiers.
 *
 * SECURITY INVARIANTS:
 *  - NEVER import this module from browser/React code.
 *  - Only trusted full one-time prices are mapped here; upgrade-difference
 *    prices (live: price_1UgFY6..., price_1UgFZu..., price_1UgFaG...;
 *    test: price_1UgHAe..., price_1UgHAt..., price_1UgHBC...) are strictly excluded.
 *  - Automatically selects the verified Stripe Test Mode catalog when
 *    STRIPE_SECRET_KEY starts with `sk_test_` (unless explicitly overridden via env).
 *  - Rejects unknown tiers, inactive prices, recurring prices, non-USD prices,
 *    wrong-product prices, livemode mismatches, and amount mismatches before
 *    creating Checkout Sessions.
 */

import type Stripe from "stripe";
import {
  type FoundingTierKey,
  isFoundingTierKey,
} from "./foundingTiersCatalog.ts";

export interface TrustedFoundingTierConfig {
  key: FoundingTierKey;
  displayName: string;
  rankLevel: 1 | 2 | 3;
  productId: string;
  priceId: string;
  expectedAmountCents: number;
  currency: "usd";
  discordRoleName: string;
}

export interface VerifiedStripeTierPrice {
  tierConfig: TrustedFoundingTierConfig;
  priceId: string;
  productId: string;
  amountCents: number;
  currency: "usd";
  livemode: boolean;
}

export class FoundingTierValidationError extends Error {
  readonly code = "INVALID_TIER";
  constructor(message: string = "Invalid or unsupported Founding tier.") {
    super(message);
    this.name = "FoundingTierValidationError";
  }
}

export class FoundingPriceValidationError extends Error {
  readonly code = "INVALID_PRICE";
  constructor(message: string = "Configured Stripe price failed server verification.") {
    super(message);
    this.name = "FoundingPriceValidationError";
  }
}

interface CatalogEntry {
  displayName: string;
  rankLevel: 1 | 2 | 3;
  productId: string;
  priceId: string;
  expectedAmountCents: number;
  discordRoleName: string;
  productEnvKey: string;
  priceEnvKey: string;
}

const LIVE_STRIPE_CATALOG: Record<FoundingTierKey, CatalogEntry> = {
  founding_angel: {
    displayName: "Founding Angel",
    rankLevel: 1,
    productId: "prod_VheqtyGR0nqCs5",
    priceId: "price_1UgFWb6Q96imWgeoPInV6gL1",
    expectedAmountCents: 10000,
    discordRoleName: "Founding Angel",
    productEnvKey: "STRIPE_PRODUCT_FOUNDING_ANGEL",
    priceEnvKey: "STRIPE_PRICE_FOUNDING_ANGEL",
  },
  founding_archangel: {
    displayName: "Founding Archangel",
    rankLevel: 2,
    productId: "prod_Vheq71qMXCYMbl",
    priceId: "price_1UgFX36Q96imWgeoziMdQxi3",
    expectedAmountCents: 25000,
    discordRoleName: "Founding Archangel",
    productEnvKey: "STRIPE_PRODUCT_FOUNDING_ARCHANGEL",
    priceEnvKey: "STRIPE_PRICE_FOUNDING_ARCHANGEL",
  },
  founding_cherubim: {
    displayName: "Founding Cherubim",
    rankLevel: 3,
    productId: "prod_VherUKJrLMeat3",
    priceId: "price_1UgFXV6Q96imWgeoU0pG95bi",
    expectedAmountCents: 50000,
    discordRoleName: "Founding Cherubim",
    productEnvKey: "STRIPE_PRODUCT_FOUNDING_CHERUBIM",
    priceEnvKey: "STRIPE_PRICE_FOUNDING_CHERUBIM",
  },
};

const TEST_STRIPE_CATALOG: Record<FoundingTierKey, CatalogEntry> = {
  founding_angel: {
    displayName: "Founding Angel",
    rankLevel: 1,
    productId: "prod_VhgWYN1WhOd2dg",
    priceId: "price_1UgH9s6Q96imWgeoMj9QOpol",
    expectedAmountCents: 10000,
    discordRoleName: "Founding Angel",
    productEnvKey: "STRIPE_PRODUCT_FOUNDING_ANGEL",
    priceEnvKey: "STRIPE_PRICE_FOUNDING_ANGEL",
  },
  founding_archangel: {
    displayName: "Founding Archangel",
    rankLevel: 2,
    productId: "prod_VhgXL75B5iSNrj",
    priceId: "price_1UgHA96Q96imWgeok3pJ2kFZ",
    expectedAmountCents: 25000,
    discordRoleName: "Founding Archangel",
    productEnvKey: "STRIPE_PRODUCT_FOUNDING_ARCHANGEL",
    priceEnvKey: "STRIPE_PRICE_FOUNDING_ARCHANGEL",
  },
  founding_cherubim: {
    displayName: "Founding Cherubim",
    rankLevel: 3,
    productId: "prod_VhgXElu7YL8OQq",
    priceId: "price_1UgHAP6Q96imWgeo7a8LkgM3",
    expectedAmountCents: 50000,
    discordRoleName: "Founding Cherubim",
    productEnvKey: "STRIPE_PRODUCT_FOUNDING_CHERUBIM",
    priceEnvKey: "STRIPE_PRICE_FOUNDING_CHERUBIM",
  },
};

function isTestModeSecretKey(env: Record<string, string | undefined>): boolean {
  const key = env.STRIPE_SECRET_KEY?.trim() || "";
  return key.startsWith("sk_test_");
}

function isLiveModeSecretKey(env: Record<string, string | undefined>): boolean {
  const key = env.STRIPE_SECRET_KEY?.trim() || "";
  return key.startsWith("sk_live_");
}

export function getTrustedFoundingTierConfig(
  tier: unknown,
  env: Record<string, string | undefined> = process.env
): TrustedFoundingTierConfig {
  if (!isFoundingTierKey(tier)) {
    throw new FoundingTierValidationError(
      `Unsupported Founding tier "${String(tier ?? "")}". Expected founding_angel, founding_archangel, or founding_cherubim.`
    );
  }

  const catalog = isTestModeSecretKey(env) ? TEST_STRIPE_CATALOG : LIVE_STRIPE_CATALOG;
  const base = catalog[tier];
  const envProductId = env[base.productEnvKey]?.trim();
  const envPriceId = env[base.priceEnvKey]?.trim();

  return {
    key: tier,
    displayName: base.displayName,
    rankLevel: base.rankLevel,
    productId: envProductId || base.productId,
    priceId: envPriceId || base.priceId,
    expectedAmountCents: base.expectedAmountCents,
    currency: "usd",
    discordRoleName: base.discordRoleName,
  };
}

export async function resolveAndVerifyStripePriceForTier(
  tier: unknown,
  stripe: Pick<Stripe, "prices"> | any,
  env: Record<string, string | undefined> = process.env
): Promise<VerifiedStripeTierPrice> {
  const tierConfig = getTrustedFoundingTierConfig(tier, env);

  if (!stripe || typeof stripe?.prices?.retrieve !== "function") {
    throw new FoundingPriceValidationError(
      "Stripe prices client is unavailable to verify configured Founding tier price."
    );
  }

  let price: any;
  try {
    price = await stripe.prices.retrieve(tierConfig.priceId);
  } catch (err: any) {
    throw new FoundingPriceValidationError(
      `Unable to verify Stripe Price ${tierConfig.priceId} for ${tierConfig.displayName}: ${err?.message || "retrieve failed"}`
    );
  }

  if (!price || typeof price !== "object") {
    throw new FoundingPriceValidationError(
      `Stripe returned an empty price record for ${tierConfig.priceId}.`
    );
  }

  if (price.id !== tierConfig.priceId) {
    throw new FoundingPriceValidationError(
      `Stripe Price ID mismatch: expected ${tierConfig.priceId}, got ${String(price.id)}.`
    );
  }

  if (price.active !== true) {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} for ${tierConfig.displayName} is inactive.`
    );
  }

  if (price.type !== "one_time" || price.recurring != null) {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} for ${tierConfig.displayName} must be a one-time price (got type=${String(price.type)}).`
    );
  }

  const currency = typeof price.currency === "string" ? price.currency.toLowerCase() : "";
  if (currency !== tierConfig.currency) {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} currency mismatch: expected ${tierConfig.currency}, got ${currency || "unknown"}.`
    );
  }

  if (price.unit_amount !== tierConfig.expectedAmountCents) {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} amount mismatch for ${tierConfig.displayName}: expected ${tierConfig.expectedAmountCents} cents, got ${String(price.unit_amount)}.`
    );
  }

  if (price.metadata?.kind === "upgrade") {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} is an upgrade price and is not enabled for purchase.`
    );
  }

  if (isTestModeSecretKey(env) && price.livemode === true) {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} is a live-mode price while STRIPE_SECRET_KEY is in test mode.`
    );
  }

  if (isLiveModeSecretKey(env) && price.livemode === false) {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} is a test-mode price while STRIPE_SECRET_KEY is in live mode.`
    );
  }

  const resolvedProductId =
    typeof price.product === "string"
      ? price.product
      : typeof price.product?.id === "string"
        ? price.product.id
        : null;

  if (!resolvedProductId || resolvedProductId !== tierConfig.productId) {
    throw new FoundingPriceValidationError(
      `Stripe Price ${tierConfig.priceId} product mismatch: expected ${tierConfig.productId}, got ${String(resolvedProductId)}.`
    );
  }

  if (typeof price.product === "object" && price.product !== null && price.product.active === false) {
    throw new FoundingPriceValidationError(
      `Stripe Product ${tierConfig.productId} for ${tierConfig.displayName} is inactive.`
    );
  }

  return {
    tierConfig,
    priceId: price.id,
    productId: resolvedProductId,
    amountCents: price.unit_amount,
    currency: "usd",
    livemode: Boolean(price.livemode),
  };
}
