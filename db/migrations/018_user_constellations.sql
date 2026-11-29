-- =============================================================================
-- Migration 018: User Constellations & Starfield Coordinate Persistence
--
-- Purpose:
--   Stores authenticated human-scoped constellation groupings, link edges, and
--   custom star coordinates for the Living Youniverse Starfield.
--
-- Privacy & Ownership Invariants:
--   - Keyed strictly to the authenticated human principal (`owner_identity_id`,
--     canonical `human_id` or legacy `identity_id` TEXT).
--   - Only the authenticated human owner may read or write their constellation
--     layout and star coordinate overrides.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_constellations (
  owner_identity_id TEXT PRIMARY KEY,
  constellations JSONB NOT NULL DEFAULT '[]'::jsonb
    CONSTRAINT user_constellations_constellations_is_array
    CHECK (jsonb_typeof(constellations) = 'array'),
  star_overrides JSONB NOT NULL DEFAULT '{}'::jsonb
    CONSTRAINT user_constellations_star_overrides_is_object
    CHECK (jsonb_typeof(star_overrides) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_constellations_updated_at
  ON public.user_constellations (updated_at DESC);

COMMIT;
