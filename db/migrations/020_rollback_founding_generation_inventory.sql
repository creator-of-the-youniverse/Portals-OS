-- =============================================================================
-- Migration 020 Rollback: Founding Generation Inventory
--
-- Removes seat-cap enforcement and the inventory ledger. Does NOT touch
-- orders or memberships. After rollback, tier inventory is uncapped again
-- (Migration 019 behaviour) — pause sales first:
--   FOUNDING_ANGELS_SALES_ENABLED=false
-- =============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_zz_enforce_founding_tier_seat_cap ON public.founding_angel_memberships;
DROP FUNCTION IF EXISTS public.enforce_founding_tier_seat_cap();

DROP VIEW IF EXISTS public.founding_tier_inventory_status;
DROP INDEX IF EXISTS public.founding_angel_orders_tier_active_checkout_idx;

DROP TRIGGER IF EXISTS trg_enforce_founding_tier_inventory_immutability ON public.founding_tier_inventory;
DROP FUNCTION IF EXISTS public.enforce_founding_tier_inventory_immutability();
DROP TABLE IF EXISTS public.founding_tier_inventory;

COMMIT;
