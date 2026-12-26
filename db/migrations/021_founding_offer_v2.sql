-- =============================================================================
-- Migration 021: Founding offer v2 ($99 / $249 / $999; claims 1 / 3 / 10)
--
-- STATUS: PROPOSED — NOT EXECUTED
-- Depends on: 019, 020.
-- Allocations (700 / 200 / 100) are unchanged. Earlier amounts stay valid so
-- historical orders and their terms are preserved.
-- =============================================================================
BEGIN;

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_amount_check,
  ADD CONSTRAINT founding_angel_orders_amount_check CHECK (
    amount_cents IN (10000, 20000, 25000, 50000, 9900, 24900, 99900)
  );

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_tier_amount_check,
  ADD CONSTRAINT founding_angel_orders_tier_amount_check CHECK (
    (founding_tier = 'founding_angel' AND amount_cents IN (9900, 10000, 20000))
    OR
    (founding_tier = 'founding_archangel' AND amount_cents IN (24900, 25000))
    OR
    (founding_tier = 'founding_cherubim' AND amount_cents IN (99900, 50000))
  );

ALTER TABLE public.founding_tier_inventory
  DISABLE TRIGGER trg_enforce_founding_tier_inventory_immutability;
ALTER TABLE public.founding_tier_inventory
  DROP CONSTRAINT IF EXISTS founding_tier_inventory_terms_check;

UPDATE public.founding_tier_inventory SET price_cents = 9900,  bonus_claims = 0 WHERE tier_key = 'founding_angel';
UPDATE public.founding_tier_inventory SET price_cents = 24900, bonus_claims = 2 WHERE tier_key = 'founding_archangel';
UPDATE public.founding_tier_inventory SET price_cents = 99900, bonus_claims = 9 WHERE tier_key = 'founding_cherubim';

ALTER TABLE public.founding_tier_inventory
  ADD CONSTRAINT founding_tier_inventory_terms_check CHECK (
    (tier_key = 'founding_angel'     AND seat_cap = 700 AND price_cents = 9900  AND bonus_claims = 0)
    OR
    (tier_key = 'founding_archangel' AND seat_cap = 200 AND price_cents = 24900 AND bonus_claims = 2)
    OR
    (tier_key = 'founding_cherubim'  AND seat_cap = 100 AND price_cents = 99900 AND bonus_claims = 9)
  );
ALTER TABLE public.founding_tier_inventory
  ENABLE TRIGGER trg_enforce_founding_tier_inventory_immutability;

COMMIT;
