# Neon Migration Execution Runbook — Staging & First Release

**Scope:** Controlled execution of Phase 2 Human Continuity Migrations (`012`, `013`, `014`) against the Staging / Local Test Neon database  
**Status:** Prepared and Verified — **Awaiting Explicit Founder Authorization Before Execution**  
**Repository Baseline:** `c:\Users\toidi\OneDrive\Desktop\Portals-OS\Portals-OS`

---

## 1. Target Database & Safety Boundary

| Environment | Neon Endpoint Identifier | Role | Authorized for Staging Runbook? |
|---|---|---|---|
| **Staging / Test Neon** | `ep-aged-lake-avdgndee` | Pre-production staging validation | **YES (upon explicit approval)** |
| **Primary Production Neon** | `ep-aged-dew-av9711nr` | Live production data | **NO — Blocked during staging validation** |

**Hard Safety Precondition:** Before executing any DDL, confirm `$STAGING_DATABASE_URL_UNPOOLED` targets `ep-aged-lake-avdgndee` and does **NOT** contain `ep-aged-dew-av9711nr`. Always use the **unpooled** connection string (`DATABASE_URL_UNPOOLED` / `POSTGRES_URL_NON_POOLING`) for DDL migrations so session-level `BEGIN ... COMMIT` transactions and `SET LOCAL` timeouts execute reliably outside PgBouncer transaction pooling.

---

## 2. Backup & Recovery Safeguards

Before applying any migration:
1. Create a Neon snapshot or point-in-time branch checkpoint in the Neon Console (e.g., `pre-012-014-staging-<YYYYMMDD-HHMM>`) on project `ep-aged-lake-avdgndee`.
2. Record the exact pre-migration LSN / branch timestamp for instantaneous point-in-time restore.
3. Verify no long-running write transactions hold locks on `public.youniverse_identities` or `public.sessions`.

---

## 3. Pre-Migration Schema Inspection Queries

Run these read-only queries first (`psql "$STAGING_DATABASE_URL_UNPOOLED"`):

```sql
-- 3.1 Confirm endpoint identity & server version
SELECT current_database(), current_user, version(), inet_server_addr();

-- 3.2 Confirm prerequisite tables (001-011) exist
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'youniverse_identities',
    'sessions',
    'email_verification_tokens',
    'handoff_tokens'
  )
ORDER BY table_name;

-- 3.3 Confirm canonical identity_id data type is TEXT (NOT uuid)
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('youniverse_identities', 'sessions')
ORDER BY table_name, ordinal_position;

-- 3.4 Capture pre-migration baseline row counts
SELECT 'youniverse_identities' AS table_name, COUNT(*) AS row_count FROM public.youniverse_identities
UNION ALL
SELECT 'sessions', COUNT(*) FROM public.sessions
UNION ALL
SELECT 'sessions_active', COUNT(*) FROM public.sessions WHERE revoked_at IS NULL AND expires_at > NOW();

-- 3.5 Verify Phase 2 tables are absent prior to initial run
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'human_continuity_identities',
    'human_auth_subjects',
    'human_passwords',
    'human_passkeys',
    'human_youniverse_associations',
    'human_password_resets',
    'webauthn_challenges',
    'human_recovery_codes',
    'homeverse_relinquishments',
    'manual_recovery_cases'
  );
```

**Expected Preflight Pass Criteria:**
- All 4 prerequisite tables exist.
- `youniverse_identities.identity_id` has `data_type = 'text'`.
- Baseline row counts recorded.

---

## 4. Migration Order & Preflight Checks

Execute **strictly in sequence**:

1. `db/migrations/012_human_continuity_credentials.sql`
   - Introduces core human continuity tables (`human_continuity_identities`, `human_auth_subjects`, `human_passwords`, `human_passkeys`, `human_youniverse_associations`, `human_password_resets`, `webauthn_challenges`) and adds nullable `human_id` and `auth_subject_id` columns to `public.sessions`.
2. `db/migrations/013_session_human_continuity_backfill.sql`
   - Applies Option 2 (no-op legacy session preservation) after `012` creates `sessions.human_id`.
3. `db/migrations/014_passkey_recovery_homeverse_cooldown.sql`
   - Extends `human_auth_subjects_provider_type_check` (`'webauthn'`) and `hya_verification_status_check` (`'relinquished'`), ensures `webauthn_challenges.consumed_at` exists, and creates `human_recovery_codes`, `homeverse_relinquishments` (`identity_id TEXT`, `replacement_identity_id TEXT`), and `manual_recovery_cases`.

*(Local automated static verification of these files can be re-run before execution via `node --test tests/migration-schema-readiness.test.mjs`.)*

---

## 5. Execution Commands

Each migration script includes its own `BEGIN; ... COMMIT;` transaction block. Execute with `ON_ERROR_STOP=1` and lock/statement timeouts set via `PGOPTIONS`:

```bash
# Guard: abort immediately if connection string targets Production Neon
if echo "$STAGING_DATABASE_URL_UNPOOLED" | grep -q "ep-aged-dew-av9711nr"; then
  echo "ABORT: Refusing to run staging runbook against Production Neon endpoint."
  exit 1
fi

export PGOPTIONS="-c lock_timeout=3000 -c statement_timeout=15000"

# Step 1: Apply Migration 012
psql "$STAGING_DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f db/migrations/012_human_continuity_credentials.sql

# Step 2: Apply Migration 013 (Option 2 Legacy Session Preservation)
psql "$STAGING_DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f db/migrations/013_session_human_continuity_backfill.sql

# Step 3: Apply Migration 014 (Passkeys, Recovery Codes, Homeverse Cooldown, Manual Recovery)
psql "$STAGING_DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f db/migrations/014_passkey_recovery_homeverse_cooldown.sql
```

---

## 6. Post-Migration Verification Queries

Run immediately after Step 3:

```sql
-- 6.1 Verify all Phase 2 tables exist
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'human_continuity_identities',
    'human_auth_subjects',
    'human_passwords',
    'human_passkeys',
    'human_youniverse_associations',
    'human_password_resets',
    'webauthn_challenges',
    'human_recovery_codes',
    'homeverse_relinquishments',
    'manual_recovery_cases'
  )
ORDER BY table_name;

-- 6.2 Verify canonical TEXT/UUID foreign-key column types
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'homeverse_relinquishments' AND column_name IN ('human_id', 'identity_id', 'replacement_identity_id'))
    OR (table_name = 'human_youniverse_associations' AND column_name IN ('human_id', 'identity_id', 'is_homeverse', 'verification_status'))
    OR (table_name = 'webauthn_challenges' AND column_name = 'consumed_at')
    OR (table_name = 'sessions' AND column_name IN ('human_id', 'auth_subject_id'))
  )
ORDER BY table_name, column_name;

-- 6.3 Verify updated CHECK constraints & singleton partial unique index
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid IN ('public.human_auth_subjects'::regclass, 'public.human_youniverse_associations'::regclass)
  AND contype = 'c';

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('human_singleton_homeverse_idx', 'sessions_human_id_idx', 'homeverse_relinquishments_pending_human_idx');

-- 6.4 Confirm zero loss of pre-existing identity and session rows
SELECT 'youniverse_identities' AS table_name, COUNT(*) AS row_count FROM public.youniverse_identities
UNION ALL
SELECT 'sessions', COUNT(*) FROM public.sessions;
```

**Expected Post-Migration Criteria:**
- 10 tables present in query `6.1`.
- `homeverse_relinquishments.identity_id` and `replacement_identity_id` report `data_type = 'text'`.
- `human_youniverse_associations.identity_id` reports `data_type = 'text'`; `human_id` columns report `data_type = 'uuid'`.
- `hya_verification_status_check` allows `'relinquished'` and `human_auth_subjects_provider_type_check` allows `'webauthn'`.
- Existing row counts in `youniverse_identities` and `sessions` remain unchanged.

---

## 7. Dedicated Staging Test-Owner & Test-Visitor Provisioning Procedure

**Strict Isolation Rule:** Never reuse, modify, or remap existing Neon handles (such as `test` / `P62pLpfQvY0fmtQ-yiLVV` or `creatoroftheyouniverse@itsyouonline.com`). Provision dedicated staging-only handles (`staging-test-owner` and `staging-test-visitor`) via controlled runtime enrollment or parameterized SQL with OWASP asynchronous `scrypt-v1` hashes generated via `lib/passwordAuth.ts` (`hashPassword()`).

### Step 7.1 Generate Scrypt Credentials Locally (No Hardcoded Hashes / No Secret Echo)
Use an interactive one-off Node snippet reading the chosen staging test passwords from temporary shell prompts/env variables and writing parameterized rows via `@neondatabase/serverless` `Pool` against `$STAGING_DATABASE_URL_UNPOOLED`:
1. Generate scrypt hash + salt for dedicated Owner (`staging-owner@example.invalid` — replace with controlled internal test mailbox if email delivery is tested) and Visitor (`staging-visitor@example.invalid`).
2. Insert deterministic dedicated test records:
   - `youniverse_identities`:
     - Handle `staging-test-owner` (`identity_id = 'stg_owner_001'`, `identity_type = 'person'`, `plan = 'free'`, `is_live = TRUE`, `email_verified_at = NOW()`)
     - Handle `staging-test-visitor` (`identity_id = 'stg_visitor_001'`, `identity_type = 'person'`, `plan = 'free'`, `is_live = TRUE`, `email_verified_at = NOW()`)
   - `human_continuity_identities`: two dedicated `UUID` principals (`status = 'active'`).
   - `human_auth_subjects`: `'password'`, `'active'`, `verified_at = NOW()`.
   - `human_passwords`: `scrypt-v1` hash + salt derived by `hashPassword()`.
   - `human_youniverse_associations`:
     - Owner principal -> `'stg_owner_001'`, `role = 'owner'`, `verification_status = 'verified'`, `is_homeverse = TRUE`, `verified_at = NOW()`.
     - Visitor principal -> `'stg_visitor_001'`, `role = 'owner'`, `verification_status = 'verified'`, `is_homeverse = TRUE`, `verified_at = NOW()` (zero association with `'stg_owner_001'`).

*(Alternatively, claim `@staging-test-owner` via `POST /api/claim`, click verification link `/api/v1/auth/verify`, and call `POST /api/auth/enroll` with `{ email, password, handle: "staging-test-owner" }`.)*

---

## 8. End-to-End Staging Verification Checklist

Run against the Vercel staging deployment after Migrations `012`–`014` and test provisioning:

1. **Public Arrival:** Open `https://welcome.itsyouonline.com` (or configured staging gateway) and enter `@staging-test-owner`; confirm public face renders without owner controls.
2. **Owner Authentication:** Open Sign In modal and submit `staging-owner` email + password (`POST /api/auth/password/login`). Expect `HTTP 200`, `{ success: true, humanId }`, no raw token in JSON body, and `Set-Cookie: __youniverse_session=...; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800; Domain=.itsyouonline.com; Secure`.
3. **Human Continuity & Ownership Gate:** Navigate to `@staging-test-owner` (`GET /api/youniverse/staging-test-owner/context`). Expect `HTTP 200` with `{ success: true, isOwner: true }`.
4. **Owner Face Entry & Reload Persistence:** Confirm Portals OS `<Desktop>` opens (`@staging-test-owner Portals OS`), reload the browser tab, and confirm Owner Face persists via HttpOnly cookie.
5. **Logout & Revocation:** Trigger `POST /api/auth/logout`. Confirm `Set-Cookie: __youniverse_session=; Max-Age=0` and re-querying `/api/youniverse/staging-test-owner/context` returns `HTTP 401`.
6. **Non-Owner Isolation:** Sign in as `@staging-test-visitor` credentials, navigate to `@staging-test-owner`, confirm `/api/youniverse/staging-test-owner/context` returns `{ success: true, isOwner: false }`, `<Desktop>` never renders, and public face remains visible.
7. **Invalid Credentials & CSRF:** Verify wrong password returns `HTTP 401 invalid_credentials` and missing/untrusted `Origin` returns `HTTP 403 csrf_rejected`.
8. **Cron Endpoint Smoke Test (Optional):** Trigger `/api/cron/process-relinquishments` with `X-Portals-Internal: $PORTALS_INTERNAL_SECRET` and verify `HTTP 200 { ok: true, processed: 0 }`; verify unauthenticated call returns `HTTP 401`.

---

## 9. Rollback Procedure & Limitations

### Exact Order
Rollback scripts **must execute in reverse order**:
1. First: `db/migrations/014_rollback_passkey_recovery_homeverse_cooldown.sql`
2. Never needed for Option 2 no-op: `013_session_human_continuity_backfill.sql`
3. Second (only if tearing down Phase 2 schema completely): `db/migrations/012_rollback_human_continuity_credentials.sql`

```bash
psql "$STAGING_DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f db/migrations/014_rollback_passkey_recovery_homeverse_cooldown.sql
psql "$STAGING_DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f db/migrations/012_rollback_human_continuity_credentials.sql
```

### Rollback Guards & Limitations
- **Post-Cutover Safety Abort:** Both `014_rollback` and `012_rollback` include `DO $$` data-preservation guards that `RAISE EXCEPTION` if any credential, recovery, relinquishment, passkey, association, or linked session rows exist.
- **Staging Test Cleanup Prior to Rollback:** To roll back a staging rehearsal after running the Section 8 verification tests, an authorized operator must first explicitly delete ONLY the synthetic staging test rows (`WHERE identity_id IN ('stg_owner_001', 'stg_visitor_001')` and their linked `sessions` / `human_*` rows) or restore the pre-migration Neon branch checkpoint (`pre-012-014-staging-*`).
- **Production Boundary:** Once real users enroll passwords/passkeys in production, **do not run DDL rollbacks**; perform Neon PITR restore or application-level fallback instead. Neither `012_rollback` nor `014_rollback` ever drops core `youniverse_identities` or `sessions` tables.
