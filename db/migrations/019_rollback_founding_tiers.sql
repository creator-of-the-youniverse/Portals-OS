-- =============================================================================
-- Migration 019 Rollback: Founding Tiers Schema Extension
--
-- Pre-conditions: ZERO non-legacy multi-tier orders or memberships exist.
-- Aborts immediately if any order has founding_tier <> 'founding_angel',
-- amount_cents <> 20000, or any membership has member_number > 500 or
-- founding_tier <> 'founding_angel'.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_non_legacy_orders INTEGER := 0;
  v_non_legacy_memberships INTEGER := 0;
BEGIN
  SELECT count(*)::int INTO v_non_legacy_orders
  FROM public.founding_angel_orders
  WHERE founding_tier <> 'founding_angel' OR amount_cents <> 20000;

  IF v_non_legacy_orders > 0 THEN
    RAISE EXCEPTION 'Rollback aborted: % multi-tier or non-20000 orders exist in public.founding_angel_orders.', v_non_legacy_orders;
  END IF;

  SELECT count(*)::int INTO v_non_legacy_memberships
  FROM public.founding_angel_memberships
  WHERE founding_tier <> 'founding_angel' OR member_number > 500;

  IF v_non_legacy_memberships > 0 THEN
    RAISE EXCEPTION 'Rollback aborted: % multi-tier or >500 memberships exist in public.founding_angel_memberships.', v_non_legacy_memberships;
  END IF;
END;
$$;

DROP INDEX IF EXISTS public.founding_angel_memberships_human_id_uq;
DROP INDEX IF EXISTS public.founding_angel_memberships_tier_idx;

ALTER TABLE public.founding_angel_memberships
  DROP CONSTRAINT IF EXISTS founding_angel_memberships_founding_tier_check,
  DROP CONSTRAINT IF EXISTS founding_angel_memberships_number_check,
  ADD CONSTRAINT founding_angel_memberships_number_check CHECK (
    member_number >= 1 AND member_number <= 500
  ),
  DROP COLUMN IF EXISTS stripe_payment_intent_id,
  DROP COLUMN IF EXISTS stripe_checkout_session_id,
  DROP COLUMN IF EXISTS stripe_customer_id,
  DROP COLUMN IF EXISTS human_id,
  DROP COLUMN IF EXISTS founding_tier;

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_tier_amount_check,
  DROP CONSTRAINT IF EXISTS founding_angel_orders_founding_tier_check,
  DROP CONSTRAINT IF EXISTS founding_angel_orders_amount_check,
  ADD CONSTRAINT founding_angel_orders_amount_check CHECK (amount_cents = 20000),
  ALTER COLUMN amount_cents SET DEFAULT 20000,
  DROP CONSTRAINT IF EXISTS founding_angel_orders_refund_obligation_check,
  ADD CONSTRAINT founding_angel_orders_refund_obligation_check CHECK (
    refund_obligation_cents IN (0, 20000)
  ),
  DROP COLUMN IF EXISTS stripe_price_id,
  DROP COLUMN IF EXISTS stripe_product_id,
  DROP COLUMN IF EXISTS human_id,
  DROP COLUMN IF EXISTS founding_tier;

COMMIT;
