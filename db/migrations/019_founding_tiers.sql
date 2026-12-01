-- =============================================================================
-- Migration 019: Three Paid Founding Tiers (Angel, Archangel, Cherubim)
--
-- STATUS: PROPOSED LOCAL MIGRATION — NOT EXECUTED AGAINST PRODUCTION
--
-- Extends Migration 007 (historical migration preserved unmodified) to support:
--   - founding_angel      ($100 / 10000 cents, or legacy 20000 cents)
--   - founding_archangel  ($250 / 25000 cents)
--   - founding_cherubim   ($500 / 50000 cents)
--
-- Key invariants preserved & extended:
--   1. Removes the legacy 500-member cap without inventing new numeric caps.
--   2. Records human_id, founding_tier, stripe_product_id, stripe_price_id,
--      and Stripe customer/session/payment_intent linkage durably.
--   3. Enforces one Founding membership per identity_id and per human_id
--      (when human_id is present) to prevent duplicate purchases or silent downgrades.
--   4. Preserves acyclic universal lock hierarchy (Order FOR UPDATE -> Advisory
--      Lock 500200 -> Membership) and immutability triggers.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. EXTEND public.founding_angel_orders
-- =============================================================================
ALTER TABLE public.founding_angel_orders
  ADD COLUMN IF NOT EXISTS founding_tier TEXT NOT NULL DEFAULT 'founding_angel',
  ADD COLUMN IF NOT EXISTS human_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS stripe_product_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS stripe_price_id TEXT NULL;

ALTER TABLE public.founding_angel_orders
  ALTER COLUMN amount_cents DROP DEFAULT;

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_founding_tier_check,
  ADD CONSTRAINT founding_angel_orders_founding_tier_check CHECK (
    founding_tier IN ('founding_angel', 'founding_archangel', 'founding_cherubim')
  );

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_amount_check,
  ADD CONSTRAINT founding_angel_orders_amount_check CHECK (
    amount_cents IN (10000, 20000, 25000, 50000)
  );

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_tier_amount_check,
  ADD CONSTRAINT founding_angel_orders_tier_amount_check CHECK (
    (founding_tier = 'founding_angel' AND amount_cents IN (10000, 20000))
    OR
    (founding_tier = 'founding_archangel' AND amount_cents = 25000)
    OR
    (founding_tier = 'founding_cherubim' AND amount_cents = 50000)
  );

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_refund_obligation_check,
  ADD CONSTRAINT founding_angel_orders_refund_obligation_check CHECK (
    refund_obligation_cents = 0 OR refund_obligation_cents = amount_cents
  );

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_refund_exec_consistency_check,
  ADD CONSTRAINT founding_angel_orders_refund_exec_consistency_check CHECK (
    (
      refund_execution_status = 'not_applicable'
      AND active_refund_attempt_no = 0
      AND active_refund_idempotency_key IS NULL
      AND active_refund_amount_cents IS NULL
      AND active_stripe_refund_id IS NULL
      AND refund_initiated_at IS NULL
      AND refund_initiated_by IS NULL
      AND refund_obligation_cents = 0
    )
    OR
    (
      refund_execution_status = 'refund_required'
      AND refund_obligation_cents = amount_cents
      AND active_refund_idempotency_key IS NULL
      AND active_refund_amount_cents IS NULL
      AND active_stripe_refund_id IS NULL
      AND refund_initiated_at IS NULL
      AND refund_initiated_by IS NULL
      AND pending_refund_amount_cents = 0
    )
    OR
    (
      refund_execution_status = 'refund_intent_recorded'
      AND active_refund_attempt_no >= 1
      AND active_refund_idempotency_key IS NOT NULL
      AND active_refund_amount_cents IS NOT NULL
      AND active_refund_amount_cents > 0
      AND active_refund_amount_cents <= (amount_cents - refunded_amount_cents)
      AND refund_initiated_at IS NOT NULL
      AND refund_initiated_by IS NOT NULL
      AND active_stripe_refund_id IS NULL
    )
    OR
    (
      refund_execution_status = 'refund_submitted_pending'
      AND active_refund_attempt_no >= 1
      AND active_refund_idempotency_key IS NOT NULL
      AND active_refund_amount_cents IS NOT NULL
      AND active_refund_amount_cents > 0
      AND refund_initiated_at IS NOT NULL
      AND refund_initiated_by IS NOT NULL
      AND active_stripe_refund_id IS NOT NULL
      AND pending_refund_amount_cents > 0
    )
    OR
    (
      refund_execution_status = 'refund_ambiguous_lookup_required'
      AND active_refund_attempt_no >= 1
      AND active_refund_idempotency_key IS NOT NULL
      AND active_refund_amount_cents IS NOT NULL
      AND refund_initiated_at IS NOT NULL
      AND flagged_for_review = TRUE
    )
    OR
    (
      refund_execution_status = 'refund_partially_completed'
      AND refunded_amount_cents > 0
      AND refunded_amount_cents < amount_cents
      AND cardinality(obligation_satisfied_by_refund_ids) >= 1
    )
    OR
    (
      refund_execution_status = 'refund_completed'
      AND refunded_amount_cents = amount_cents
      AND pending_refund_amount_cents = 0
      AND refunded_at IS NOT NULL
      AND cardinality(obligation_satisfied_by_refund_ids) >= 1
    )
    OR
    (
      refund_execution_status = 'refund_extinguished_by_chargeback'
      AND status = 'chargeback_lost'
      AND dispute_status = 'lost'
      AND chargeback_amount_cents > 0
    )
  );

ALTER TABLE public.founding_angel_orders
  DROP CONSTRAINT IF EXISTS founding_angel_orders_disposition_state_check,
  ADD CONSTRAINT founding_angel_orders_disposition_state_check CHECK (
    (
      status = 'creating_session'
      AND fulfillment_disposition IS NULL
      AND paid_at IS NULL
      AND refunded_amount_cents = 0
      AND pending_refund_amount_cents = 0
      AND chargeback_amount_cents = 0
      AND refund_obligation_cents = 0
      AND refund_execution_status = 'not_applicable'
      AND dispute_id IS NULL
      AND stripe_checkout_session_id IS NULL
      AND stripe_payment_intent_id IS NULL
      AND stripe_charge_id IS NULL
    )
    OR
    (
      status = 'open'
      AND fulfillment_disposition IS NULL
      AND paid_at IS NULL
      AND refunded_amount_cents = 0
      AND pending_refund_amount_cents = 0
      AND chargeback_amount_cents = 0
      AND refund_obligation_cents = 0
      AND refund_execution_status = 'not_applicable'
      AND dispute_id IS NULL
      AND stripe_checkout_session_id IS NOT NULL
    )
    OR
    (
      status = 'expired'
      AND fulfillment_disposition IS NULL
      AND paid_at IS NULL
      AND refunded_amount_cents = 0
      AND pending_refund_amount_cents = 0
      AND chargeback_amount_cents = 0
      AND refund_obligation_cents = 0
      AND refund_execution_status = 'not_applicable'
      AND dispute_id IS NULL
      AND expired_at IS NOT NULL
    )
    OR
    (
      status = 'paid'
      AND fulfillment_disposition IS NOT NULL
      AND paid_at IS NOT NULL
      AND stripe_payment_intent_id IS NOT NULL
      AND refunded_amount_cents = 0
      AND chargeback_amount_cents = 0
      AND (
        (fulfillment_disposition = 'membership_granted' AND refund_execution_status IN ('not_applicable', 'refund_required', 'refund_intent_recorded', 'refund_submitted_pending', 'refund_ambiguous_lookup_required'))
        OR
        (fulfillment_disposition IN ('refund_required_overflow', 'refund_required_duplicate') AND refund_obligation_cents = amount_cents AND refund_execution_status IN ('refund_required', 'refund_intent_recorded', 'refund_submitted_pending', 'refund_ambiguous_lookup_required'))
      )
      AND (dispute_status IS NULL OR dispute_status = 'won')
    )
    OR
    (
      status = 'partially_refunded'
      AND fulfillment_disposition IS NOT NULL
      AND paid_at IS NOT NULL
      AND stripe_payment_intent_id IS NOT NULL
      AND stripe_charge_id IS NOT NULL
      AND refunded_amount_cents > 0
      AND refunded_amount_cents < amount_cents
      AND chargeback_amount_cents = 0
      AND refund_execution_status IN ('refund_partially_completed', 'refund_required', 'refund_intent_recorded', 'refund_submitted_pending', 'refund_ambiguous_lookup_required')
      AND (dispute_status IS NULL OR dispute_status = 'won')
    )
    OR
    (
      status = 'refunded'
      AND fulfillment_disposition IS NOT NULL
      AND paid_at IS NOT NULL
      AND stripe_payment_intent_id IS NOT NULL
      AND stripe_charge_id IS NOT NULL
      AND refunded_amount_cents = amount_cents
      AND pending_refund_amount_cents = 0
      AND chargeback_amount_cents = 0
      AND refunded_at IS NOT NULL
      AND refund_execution_status = 'refund_completed'
      AND (dispute_status IS NULL OR dispute_status = 'won')
    )
    OR
    (
      status = 'disputed'
      AND fulfillment_disposition IS NOT NULL
      AND paid_at IS NOT NULL
      AND stripe_payment_intent_id IS NOT NULL
      AND stripe_charge_id IS NOT NULL
      AND dispute_id IS NOT NULL
      AND dispute_status IN ('needs_response', 'under_review')
      AND chargeback_amount_cents = 0
      AND (
        (refunded_amount_cents < amount_cents)
        OR
        (refunded_amount_cents = amount_cents AND refunded_at IS NOT NULL AND refund_execution_status = 'refund_completed')
      )
    )
    OR
    (
      status = 'chargeback_lost'
      AND fulfillment_disposition IS NOT NULL
      AND paid_at IS NOT NULL
      AND stripe_payment_intent_id IS NOT NULL
      AND stripe_charge_id IS NOT NULL
      AND dispute_id IS NOT NULL
      AND dispute_status = 'lost'
      AND chargeback_amount_cents > 0
      AND (
        (flagged_for_review = FALSE AND (refunded_amount_cents + pending_refund_amount_cents + chargeback_amount_cents <= amount_cents))
        OR
        (flagged_for_review = TRUE AND (refunded_amount_cents + pending_refund_amount_cents + chargeback_amount_cents <= amount_cents * 2))
      )
      AND (pending_refund_amount_cents = 0 OR flagged_for_review = TRUE)
      AND refund_execution_status IN (
        'refund_extinguished_by_chargeback',
        'refund_submitted_pending',
        'refund_ambiguous_lookup_required',
        'refund_partially_completed',
        'refund_completed'
      )
    )
  );

-- =============================================================================
-- 2. EXTEND public.founding_angel_memberships
-- =============================================================================
ALTER TABLE public.founding_angel_memberships
  ADD COLUMN IF NOT EXISTS founding_tier TEXT NOT NULL DEFAULT 'founding_angel',
  ADD COLUMN IF NOT EXISTS human_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT NULL;

ALTER TABLE public.founding_angel_memberships
  DROP CONSTRAINT IF EXISTS founding_angel_memberships_founding_tier_check,
  ADD CONSTRAINT founding_angel_memberships_founding_tier_check CHECK (
    founding_tier IN ('founding_angel', 'founding_archangel', 'founding_cherubim')
  );

-- Remove legacy 500-member cap without inventing any unapproved numeric cap
ALTER TABLE public.founding_angel_memberships
  DROP CONSTRAINT IF EXISTS founding_angel_memberships_number_check,
  ADD CONSTRAINT founding_angel_memberships_number_check CHECK (
    member_number >= 1
  );

CREATE UNIQUE INDEX IF NOT EXISTS founding_angel_memberships_human_id_uq
  ON public.founding_angel_memberships (human_id)
  WHERE human_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS founding_angel_memberships_tier_idx
  ON public.founding_angel_memberships (founding_tier, status);

-- =============================================================================
-- 3. UPDATE TRIGGERS FOR MULTI-TIER SUPPORT & UNBOUNDED SEQUENTIAL NUMBERING
-- =============================================================================

CREATE OR REPLACE FUNCTION public.assign_and_verify_founding_angel_member_number()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_expected_next INTEGER;
  v_order RECORD;
BEGIN
  -- 1. Lock parent order row FIRST (universal acyclic lock hierarchy)
  SELECT status, fulfillment_disposition, refunded_amount_cents,
         pending_refund_amount_cents, chargeback_amount_cents, dispute_status,
         founding_tier
    INTO v_order
  FROM public.founding_angel_orders
  WHERE id = NEW.order_id
    AND identity_id = NEW.identity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced order (%) does not exist for identity (%)', NEW.order_id, NEW.identity_id;
  END IF;

  -- 2. Entitlement & tier verification
  IF v_order.fulfillment_disposition IS DISTINCT FROM 'membership_granted'
     OR v_order.status IS DISTINCT FROM 'paid'
     OR v_order.refunded_amount_cents <> 0
     OR v_order.pending_refund_amount_cents <> 0
     OR v_order.chargeback_amount_cents <> 0
     OR (v_order.dispute_status IS NOT NULL AND v_order.dispute_status <> 'won') THEN
    RAISE EXCEPTION 'Cannot grant membership: order (%) has invalid entitlement state (status=%, disposition=%, refunded=%, pending=%, chargeback=%, dispute_status=%)',
      NEW.order_id, v_order.status, v_order.fulfillment_disposition,
      v_order.refunded_amount_cents, v_order.pending_refund_amount_cents,
      v_order.chargeback_amount_cents, v_order.dispute_status;
  END IF;

  IF NEW.founding_tier IS DISTINCT FROM v_order.founding_tier THEN
    RAISE EXCEPTION 'Membership founding_tier (%) does not match parent order founding_tier (%) for order_id=%',
      NEW.founding_tier, v_order.founding_tier, NEW.order_id;
  END IF;

  -- 3. Initial membership lifecycle cleanliness enforcement
  IF NEW.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'New Founding membership must begin in active state, not % (order_id=%)',
      NEW.status, NEW.order_id;
  END IF;

  IF NEW.suspended_at IS NOT NULL
     OR NEW.suspension_reason IS NOT NULL
     OR NEW.suspended_by_dispute_id IS NOT NULL
     OR NEW.last_suspended_at IS NOT NULL
     OR NEW.last_restored_at IS NOT NULL
     OR NEW.last_restored_from_dispute_id IS NOT NULL
     OR NEW.revoked_at IS NOT NULL
     OR NEW.revocation_reason IS NOT NULL THEN
    RAISE EXCEPTION 'New Founding membership cannot be inserted with non-empty lifecycle history (order_id=%)',
      NEW.order_id;
  END IF;

  -- 4. Acquire Advisory Lock 500200 SECOND
  PERFORM pg_advisory_xact_lock(500200);

  -- 5. Allocate sequential member number (legacy 500 cap removed)
  SELECT COALESCE(MAX(member_number), 0) + 1
    INTO v_expected_next
  FROM public.founding_angel_memberships;

  IF NEW.member_number IS NULL THEN
    NEW.member_number := v_expected_next;
  ELSIF NEW.member_number <> v_expected_next THEN
    RAISE EXCEPTION 'Non-sequential member_number % rejected; expected %.', NEW.member_number, v_expected_next;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_founding_angel_order_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'founding_angel_orders rows cannot be deleted (order_id=%)', OLD.id;
  END IF;

  -- 1. Identity & order parameter immutability
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.identity_id IS DISTINCT FROM OLD.identity_id
     OR NEW.founding_tier IS DISTINCT FROM OLD.founding_tier
     OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.livemode IS DISTINCT FROM OLD.livemode
     OR NEW.stripe_idempotency_key IS DISTINCT FROM OLD.stripe_idempotency_key
     OR NEW.checkout_expires_at IS DISTINCT FROM OLD.checkout_expires_at THEN
    RAISE EXCEPTION 'Immutable order identity/tier/financial columns cannot be modified on founding_angel_orders (id=%)', OLD.id;
  END IF;

  IF OLD.human_id IS NOT NULL AND NEW.human_id IS DISTINCT FROM OLD.human_id THEN
    RAISE EXCEPTION 'human_id is immutable once set on founding_angel_orders (id=%)', OLD.id;
  END IF;

  IF OLD.stripe_product_id IS NOT NULL AND NEW.stripe_product_id IS DISTINCT FROM OLD.stripe_product_id THEN
    RAISE EXCEPTION 'stripe_product_id is immutable once set on founding_angel_orders (id=%)', OLD.id;
  END IF;

  IF OLD.stripe_price_id IS NOT NULL AND NEW.stripe_price_id IS DISTINCT FROM OLD.stripe_price_id THEN
    RAISE EXCEPTION 'stripe_price_id is immutable once set on founding_angel_orders (id=%)', OLD.id;
  END IF;

  -- 2. Immutable-once-set fields
  IF OLD.fulfillment_disposition IS NOT NULL
     AND NEW.fulfillment_disposition IS DISTINCT FROM OLD.fulfillment_disposition THEN
    RAISE EXCEPTION 'fulfillment_disposition is immutable once set on founding_angel_orders (id=%)', OLD.id;
  END IF;

  IF OLD.paid_at IS NOT NULL AND NEW.paid_at IS DISTINCT FROM OLD.paid_at THEN
    RAISE EXCEPTION 'paid_at is immutable once set (id=%, old=%, new=%)', OLD.id, OLD.paid_at, NEW.paid_at;
  END IF;

  IF OLD.stripe_customer_id IS NOT NULL AND NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id THEN
    RAISE EXCEPTION 'stripe_customer_id is immutable once set (id=%)', OLD.id;
  END IF;

  IF OLD.stripe_checkout_session_id IS NOT NULL
     AND NEW.stripe_checkout_session_id IS DISTINCT FROM OLD.stripe_checkout_session_id THEN
    RAISE EXCEPTION 'stripe_checkout_session_id is immutable once set (id=%)', OLD.id;
  END IF;

  IF OLD.stripe_payment_intent_id IS NOT NULL
     AND NEW.stripe_payment_intent_id IS DISTINCT FROM OLD.stripe_payment_intent_id THEN
    RAISE EXCEPTION 'stripe_payment_intent_id is immutable once set (id=%)', OLD.id;
  END IF;

  IF OLD.stripe_charge_id IS NOT NULL
     AND NEW.stripe_charge_id IS DISTINCT FROM OLD.stripe_charge_id THEN
    RAISE EXCEPTION 'stripe_charge_id is immutable once set (id=%)', OLD.id;
  END IF;

  IF OLD.dispute_id IS NOT NULL AND NEW.dispute_id IS DISTINCT FROM OLD.dispute_id THEN
    RAISE EXCEPTION 'dispute_id is immutable once set on founding_angel_orders (old=%, new=%)',
      OLD.dispute_id, NEW.dispute_id;
  END IF;

  IF OLD.disputed_at IS NOT NULL AND NEW.disputed_at IS DISTINCT FROM OLD.disputed_at THEN
    RAISE EXCEPTION 'disputed_at is immutable once set (id=%)', OLD.id;
  END IF;

  -- 3. Monotonic financial totals
  IF NEW.refunded_amount_cents < OLD.refunded_amount_cents THEN
    RAISE EXCEPTION 'Succeeded refunded_amount_cents cannot decrease (id=%, old=%, new=%)',
      OLD.id, OLD.refunded_amount_cents, NEW.refunded_amount_cents;
  END IF;

  -- 3B. Final dispute outcome immutability
  IF OLD.dispute_status IN ('won', 'lost')
     AND NEW.dispute_status IS DISTINCT FROM OLD.dispute_status THEN
    RAISE EXCEPTION 'Final dispute status (%) cannot be altered to % (order_id=%)',
      OLD.dispute_status, NEW.dispute_status, OLD.id;
  END IF;

  -- 4. Monotonic dispute status rank
  IF OLD.dispute_id IS NOT NULL
     AND NEW.dispute_id = OLD.dispute_id
     AND NEW.dispute_status_rank < OLD.dispute_status_rank THEN
    RAISE EXCEPTION 'dispute_status_rank cannot regress for dispute_id=% (old=%, new=%)',
      OLD.dispute_id, OLD.dispute_status_rank, NEW.dispute_status_rank;
  END IF;

  -- 5. Terminal chargeback_lost state
  IF OLD.status = 'chargeback_lost' AND NEW.status IS DISTINCT FROM 'chargeback_lost' THEN
    RAISE EXCEPTION 'chargeback_lost is a terminal order state and cannot transition to % (id=%)',
      NEW.status, OLD.id;
  END IF;

  -- 6. Monotonic processed_event_ids array
  IF NOT (OLD.processed_event_ids <@ NEW.processed_event_ids)
     OR cardinality(NEW.processed_event_ids) < cardinality(OLD.processed_event_ids) THEN
    RAISE EXCEPTION 'processed_event_ids array can only grow (id=%, old_len=%, new_len=%)',
      OLD.id, cardinality(OLD.processed_event_ids), cardinality(NEW.processed_event_ids);
  END IF;

  -- 7. flagged_for_review durability and evidence enforcement
  IF OLD.flagged_for_review = TRUE AND NEW.flagged_for_review = FALSE THEN
    IF NEW.review_reason IS NULL OR NOT (NEW.review_reason LIKE 'RESOLVED:%' OR NEW.review_reason LIKE 'RESOLVED_BY:%') THEN
      RAISE EXCEPTION 'flagged_for_review cannot be cleared without an operator resolution note in review_reason prefixed with RESOLVED: or RESOLVED_BY: (id=%)', OLD.id;
    END IF;

    IF NEW.refund_execution_status = 'refund_ambiguous_lookup_required' THEN
      RAISE EXCEPTION 'Cannot clear flagged_for_review while refund_execution_status is refund_ambiguous_lookup_required (order_id=%)', OLD.id;
    END IF;

    IF NEW.status = 'chargeback_lost' AND NEW.pending_refund_amount_cents > 0 THEN
      RAISE EXCEPTION 'Cannot clear flagged_for_review while pending_refund_amount_cents > 0 on chargeback_lost order (order_id=%)', OLD.id;
    END IF;

    IF (NEW.refunded_amount_cents + NEW.pending_refund_amount_cents + NEW.chargeback_amount_cents) > NEW.amount_cents THEN
      RAISE EXCEPTION 'Cannot clear flagged_for_review while combined exposure (%) exceeds amount_cents (%) (order_id=%)',
        (NEW.refunded_amount_cents + NEW.pending_refund_amount_cents + NEW.chargeback_amount_cents), NEW.amount_cents, OLD.id;
    END IF;
  END IF;

  -- 8. Auto-maintain updated_at
  NEW.updated_at := NOW();

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_founding_angel_membership_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_order RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'founding_angel_memberships rows cannot be deleted; member_number % is permanently consumed', OLD.member_number;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- 1. Identity & tier immutability (no silent downgrade / rewrite)
    IF NEW.member_number IS DISTINCT FROM OLD.member_number
       OR NEW.identity_id IS DISTINCT FROM OLD.identity_id
       OR NEW.order_id IS DISTINCT FROM OLD.order_id
       OR NEW.founding_tier IS DISTINCT FROM OLD.founding_tier
       OR NEW.granted_at IS DISTINCT FROM OLD.granted_at THEN
      RAISE EXCEPTION 'Permanent Founding membership identity/tier columns (member_number, identity_id, order_id, founding_tier, granted_at) are immutable after insertion';
    END IF;

    IF OLD.human_id IS NOT NULL AND NEW.human_id IS DISTINCT FROM OLD.human_id THEN
      RAISE EXCEPTION 'human_id is immutable once set on founding_angel_memberships (member_number=%)', OLD.member_number;
    END IF;

    IF OLD.stripe_customer_id IS NOT NULL AND NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id THEN
      RAISE EXCEPTION 'stripe_customer_id is immutable once set on founding_angel_memberships (member_number=%)', OLD.member_number;
    END IF;

    IF OLD.stripe_checkout_session_id IS NOT NULL AND NEW.stripe_checkout_session_id IS DISTINCT FROM OLD.stripe_checkout_session_id THEN
      RAISE EXCEPTION 'stripe_checkout_session_id is immutable once set on founding_angel_memberships (member_number=%)', OLD.member_number;
    END IF;

    IF OLD.stripe_payment_intent_id IS NOT NULL AND NEW.stripe_payment_intent_id IS DISTINCT FROM OLD.stripe_payment_intent_id THEN
      RAISE EXCEPTION 'stripe_payment_intent_id is immutable once set on founding_angel_memberships (member_number=%)', OLD.member_number;
    END IF;

    -- 1B. Lifecycle metadata immutability on same-status update
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
      IF NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
         OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
         OR NEW.suspended_by_dispute_id IS DISTINCT FROM OLD.suspended_by_dispute_id
         OR NEW.last_suspended_at IS DISTINCT FROM OLD.last_suspended_at
         OR NEW.last_restored_at IS DISTINCT FROM OLD.last_restored_at
         OR NEW.last_restored_from_dispute_id IS DISTINCT FROM OLD.last_restored_from_dispute_id
         OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
         OR NEW.revocation_reason IS DISTINCT FROM OLD.revocation_reason THEN
        RAISE EXCEPTION 'Founding membership lifecycle metadata is immutable when status is unchanged (member_number=%)',
          OLD.member_number;
      END IF;
    END IF;

    -- 2. Terminal state protection
    IF OLD.status = 'revoked' AND NEW.status IS DISTINCT FROM 'revoked' THEN
      RAISE EXCEPTION 'Revoked Founding membership (member_number=%) is terminal and cannot be reactivated', OLD.member_number;
    END IF;

    -- 3. Lifecycle transition enforcement with parent order evidence
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      SELECT status, dispute_id, dispute_status, refunded_amount_cents,
             amount_cents, chargeback_amount_cents, flagged_for_review
        INTO v_order
      FROM public.founding_angel_orders
      WHERE id = NEW.order_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Parent order % not found for membership %', NEW.order_id, NEW.member_number;
      END IF;

      -- 3A. active -> suspended
      IF OLD.status = 'active' AND NEW.status = 'suspended' THEN
        IF v_order.status IS DISTINCT FROM 'disputed'
           OR v_order.dispute_id IS DISTINCT FROM NEW.suspended_by_dispute_id
           OR v_order.dispute_status NOT IN ('needs_response', 'under_review') THEN
          RAISE EXCEPTION 'Cannot suspend membership % without active formal dispute on order (order_status=%, dispute_id=%, dispute_status=%)',
            NEW.member_number, v_order.status, v_order.dispute_id, v_order.dispute_status;
        END IF;

      -- 3B. suspended -> active
      ELSIF OLD.status = 'suspended' AND NEW.status = 'active' THEN
        IF v_order.dispute_status IS DISTINCT FROM 'won'
           OR v_order.status NOT IN ('paid', 'partially_refunded')
           OR v_order.refunded_amount_cents >= v_order.amount_cents
           OR v_order.chargeback_amount_cents <> 0 THEN
          RAISE EXCEPTION 'Cannot restore membership % to active unless dispute won and financial state eligible (order_status=%, dispute_status=%, refunded=%, chargeback=%)',
            NEW.member_number, v_order.status, v_order.dispute_status, v_order.refunded_amount_cents, v_order.chargeback_amount_cents;
        END IF;

      -- 3C. (active | suspended) -> revoked
      ELSIF (OLD.status IN ('active', 'suspended')) AND NEW.status = 'revoked' THEN
        IF NEW.revocation_reason = 'full_refund' THEN
          IF v_order.refunded_amount_cents <> v_order.amount_cents THEN
            RAISE EXCEPTION 'Cannot revoke membership % for full_refund when refunded_amount_cents (%) <> amount_cents (%)',
              NEW.member_number, v_order.refunded_amount_cents, v_order.amount_cents;
          END IF;
        ELSIF NEW.revocation_reason = 'chargeback_lost' THEN
          IF v_order.status IS DISTINCT FROM 'chargeback_lost' OR v_order.dispute_status IS DISTINCT FROM 'lost' THEN
            RAISE EXCEPTION 'Cannot revoke membership % for chargeback_lost when order status is % and dispute_status is %',
              NEW.member_number, v_order.status, v_order.dispute_status;
          END IF;
        ELSIF NEW.revocation_reason = 'operator_revoked' THEN
          IF v_order.flagged_for_review IS NOT TRUE THEN
            RAISE EXCEPTION 'operator_revoked requires flagged_for_review = TRUE on parent order %', NEW.order_id;
          END IF;
        ELSE
          RAISE EXCEPTION 'Invalid revocation_reason % for membership %', NEW.revocation_reason, NEW.member_number;
        END IF;

      ELSE
        RAISE EXCEPTION 'Illegal membership status transition from % to % for member_number %',
          OLD.status, NEW.status, NEW.member_number;
      END IF;
    END IF;

    -- 4. Auto-maintain updated_at
    NEW.updated_at := NOW();
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
