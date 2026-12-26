-- =============================================================================
-- Migration 020: Founding Generation Inventory (700 / 200 / 100 = 1,000)
--
-- STATUS: PROPOSED LOCAL MIGRATION — NOT EXECUTED AGAINST PRODUCTION
-- Depends on: 007, 010, 019.
--
-- Commercial specification (final):
--   founding_angel      $100 once · lifetime · 700 places
--   founding_archangel  $250 once · lifetime · 200 places
--   founding_cherubim   $500 once · lifetime · 100 places
--   Program total: 1,000 memberships.
--
-- Seat accounting:
--   seats_taken = memberships in tier with status IN ('active','suspended').
--                 A revoked membership (full refund / chargeback lost / operator)
--                 returns its seat to inventory. member_number stays permanently
--                 consumed (Migration 007 invariant) and is never reissued.
--   seats_held  = orders in tier with status IN ('creating_session','open') whose
--                 checkout has not yet expired (30-minute Stripe session hold).
--
-- Enforcement layers:
--   1. Service: checkout refuses when seats_taken + seats_held >= seat_cap.
--   2. Service: fulfillment routes over-cap payments to refund_required_overflow.
--   3. DB backstop: BEFORE INSERT trigger rejects any membership beyond seat_cap.
--      Named trg_zz_* so it fires AFTER trg_assign_founding_angel_member_number,
--      preserving the acyclic lock hierarchy (Order FOR UPDATE -> Advisory 500200).
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.founding_angel_memberships') IS NULL
     OR to_regclass('public.founding_angel_orders') IS NULL THEN
    RAISE EXCEPTION 'Migration 020 precondition failed: Founding tables (007) do not exist';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'founding_angel_memberships'
      AND column_name = 'founding_tier'
  ) THEN
    RAISE EXCEPTION 'Migration 020 precondition failed: Migration 019 (founding_tier) not applied';
  END IF;
END $$;

-- =============================================================================
-- 1. Canonical seat caps (immutable commercial terms enforced by CHECK)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.founding_tier_inventory (
  tier_key TEXT PRIMARY KEY
    CONSTRAINT founding_tier_inventory_tier_check CHECK (
      tier_key IN ('founding_angel', 'founding_archangel', 'founding_cherubim')
    ),
  seat_cap INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  bonus_claims INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT founding_tier_inventory_terms_check CHECK (
    (tier_key = 'founding_angel'     AND seat_cap = 700 AND price_cents = 10000 AND bonus_claims = 0)
    OR
    (tier_key = 'founding_archangel' AND seat_cap = 200 AND price_cents = 25000 AND bonus_claims = 3)
    OR
    (tier_key = 'founding_cherubim'  AND seat_cap = 100 AND price_cents = 50000 AND bonus_claims = 10)
  )
);

INSERT INTO public.founding_tier_inventory (tier_key, seat_cap, price_cents, bonus_claims)
VALUES
  ('founding_angel',     700, 10000, 0),
  ('founding_archangel', 200, 25000, 3),
  ('founding_cherubim',  100, 50000, 10)
ON CONFLICT (tier_key) DO NOTHING;

-- Terms are fixed: block edits and deletes outright.
CREATE OR REPLACE FUNCTION public.enforce_founding_tier_inventory_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'public.founding_tier_inventory is immutable; % is prohibited (commercial terms change requires a new migration)', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_founding_tier_inventory_immutability ON public.founding_tier_inventory;
CREATE TRIGGER trg_enforce_founding_tier_inventory_immutability
  BEFORE UPDATE OR DELETE ON public.founding_tier_inventory
  FOR EACH ROW EXECUTE FUNCTION public.enforce_founding_tier_inventory_immutability();

-- =============================================================================
-- 2. Live inventory view
-- =============================================================================
CREATE INDEX IF NOT EXISTS founding_angel_orders_tier_active_checkout_idx
  ON public.founding_angel_orders (founding_tier, status, checkout_expires_at)
  WHERE status IN ('creating_session', 'open');

CREATE OR REPLACE VIEW public.founding_tier_inventory_status AS
SELECT
  i.tier_key,
  i.seat_cap,
  i.price_cents,
  i.bonus_claims,
  (
    SELECT COUNT(*)::int
    FROM public.founding_angel_memberships m
    WHERE m.founding_tier = i.tier_key
      AND m.status IN ('active', 'suspended')
  ) AS seats_taken,
  (
    SELECT COUNT(*)::int
    FROM public.founding_angel_orders o
    WHERE o.founding_tier = i.tier_key
      AND o.status IN ('creating_session', 'open')
      AND o.checkout_expires_at > NOW()
  ) AS seats_held
FROM public.founding_tier_inventory i;

-- =============================================================================
-- 3. DB backstop: never insert a membership beyond the tier seat cap
-- =============================================================================
CREATE OR REPLACE FUNCTION public.enforce_founding_tier_seat_cap()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_cap INTEGER;
  v_taken INTEGER;
BEGIN
  -- Re-entrant within the transaction; trg_assign_* already took it after the order lock.
  PERFORM pg_advisory_xact_lock(500200);

  SELECT seat_cap INTO v_cap
  FROM public.founding_tier_inventory
  WHERE tier_key = NEW.founding_tier;

  IF v_cap IS NULL THEN
    RAISE EXCEPTION 'No inventory row for founding_tier %; refusing membership insert', NEW.founding_tier;
  END IF;

  SELECT COUNT(*)::int INTO v_taken
  FROM public.founding_angel_memberships
  WHERE founding_tier = NEW.founding_tier
    AND status IN ('active', 'suspended');

  IF v_taken >= v_cap THEN
    RAISE EXCEPTION 'FOUNDING_TIER_SOLD_OUT: % capacity is full (% of % seats taken)',
      NEW.founding_tier, v_taken, v_cap
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zz_enforce_founding_tier_seat_cap ON public.founding_angel_memberships;
CREATE TRIGGER trg_zz_enforce_founding_tier_seat_cap
  BEFORE INSERT ON public.founding_angel_memberships
  FOR EACH ROW EXECUTE FUNCTION public.enforce_founding_tier_seat_cap();

-- =============================================================================
-- 4. Post-condition: existing data must already fit within caps
-- =============================================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT tier_key, seat_cap, seats_taken FROM public.founding_tier_inventory_status LOOP
    IF r.seats_taken > r.seat_cap THEN
      RAISE EXCEPTION 'Migration 020 aborted: % already has % active/suspended memberships (cap %)',
        r.tier_key, r.seats_taken, r.seat_cap;
    END IF;
  END LOOP;
END $$;

COMMIT;
