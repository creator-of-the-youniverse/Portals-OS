-- =============================================================================
-- Rollback 018: User Constellations & Starfield Coordinate Persistence
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_user_constellations_updated_at;
DROP TABLE IF EXISTS public.user_constellations;

COMMIT;
