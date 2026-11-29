# Staging Readiness & First Release Preparation Report
## ItsYouOnline / The Youniverse / Portals OS / ONEAI

**Repository:** `c:\Users\toidi\OneDrive\Desktop\Portals-OS\Portals-OS`  
**Branch / HEAD:** `main` @ `c0905e09e65e6751ef7b67d4b516a052bd27fd94` (uncommitted Phase 2 & staging remediation worktree preserved)  
**Date:** 2026-11-21  

---

## Final Verdict

### **STAGING READY — APPROVAL REQUIRED**

All code, SQL migration (`012`, `013`, `014`), rollback (`012_rollback`, `014_rollback`), AuthN/AuthZ, handoff, packaging, and test-suite defects surfaced during preparation and independent review have been resolved and re-verified (`0` failures across all 15 automated test suites, `tsc --noEmit` exit `0`, `vite build` exit `0`, and independent reviewer approval `CODE & SQL REMEDIATION APPROVED FOR MERGE`).

Execution against Neon and deployment to Vercel were intentionally withheld per governance boundaries. Proceeding to live staging requires the explicit founder approval actions itemized in Section 7.

---

## 1. Phase 1 — Migration 014 & Cross-Migration Schema Corrections

| File | Defect Identified | Resolution Implemented | Verification |
|---|---|---|---|
| [014_passkey_recovery_homeverse_cooldown.sql](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/db/migrations/014_passkey_recovery_homeverse_cooldown.sql) | `homeverse_relinquishments.identity_id` and `replacement_identity_id` declared as `UUID` while canonical `youniverse_identities.identity_id` is `TEXT` (`001_create_youniverse_identities.sql`, `003_neon_session_layer.sql`). Also `014` dropped only `hya_verification_status_check` while `012` created an auto-named constraint (`human_youniverse_associations_verification_status_check`). | Changed both columns to `TEXT NOT NULL REFERENCES public.youniverse_identities(identity_id) ON DELETE RESTRICT`; added idempotent `ALTER TABLE public.webauthn_challenges ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ`; dropped both `hya_verification_status_check` and `human_youniverse_associations_verification_status_check` prior to adding the `'relinquished'` check. | `MSR-01`, `MSR-02`, `MSR-03`, `MSR-04`, `MSR-07` in [migration-schema-readiness.test.mjs](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/tests/migration-schema-readiness.test.mjs) |
| [012_human_continuity_credentials.sql](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/db/migrations/012_human_continuity_credentials.sql) | Unnamed CHECK constraints on `provider_type` / `verification_status`; `webauthn_challenges` lacked `consumed_at`; `human_passkeys.transports` was nullable (`TEXT[]`). | Explicitly named `CONSTRAINT human_auth_subjects_provider_type_check` and `CONSTRAINT hya_verification_status_check`; added `consumed_at TIMESTAMPTZ` to `webauthn_challenges`; aligned `human_passkeys.transports TEXT[] NOT NULL DEFAULT '{}'`. | `MSR-02`, `MSR-04` |
| [013_session_human_continuity_backfill.sql](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/db/migrations/013_session_human_continuity_backfill.sql) | Commented Option 3 block and Rollback comment referenced non-existent `sessions.updated_at`. | Removed `updated_at` from Option 3 comments and replaced rollback `WHERE` clause with `WHERE human_id IS NOT NULL`; verified active Option 2 `SELECT 1 ... 'option_2_no_op'` makes zero mutations. | `MSR-05` |
| [012_rollback_human_continuity_credentials.sql](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/db/migrations/012_rollback_human_continuity_credentials.sql) | Used `DROP TABLE ... CASCADE`, omitted 014 dependency guard, and checked only subset of tables. | Added `to_regclass` check refusing rollback if `014` tables exist; expanded `DO $$` data guard across all 012 tables + migrated `sessions`; switched all drops to `RESTRICT`. | `MSR-06` |
| [014_rollback_passkey_recovery_homeverse_cooldown.sql](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/db/migrations/014_rollback_passkey_recovery_homeverse_cooldown.sql) | Lacked `DO $$` data-preservation guard; dropped `012`-owned `human_passkeys` and `webauthn_challenges.consumed_at`; used `CASCADE`; dropped only `hya_verification_status_check`. | Added `DO $$` guard checking `manual_recovery_cases`, `homeverse_relinquishments`, `human_recovery_codes`, `relinquished` associations, and `webauthn` subjects; drops both check constraint names; drops only `014` tables with `RESTRICT`; preserves `human_passkeys` and `webauthn_challenges.consumed_at`. | `MSR-06` |

Repository-wide FK scan (`MSR-03`) confirmed every FK referencing `youniverse_identities(identity_id)` across `003`, `004`, `006`, `007`, `008`, `011`, `012`, and `014` is `TEXT`, and every FK referencing `human_continuity_identities(human_id)` or `human_auth_subjects(id)` is `UUID`.

---

## 2. Phase 2 — Minimum Neon Migration Set & Dependency Matrix

### Minimum Migration Set Decision
- **Minimum for Password-Based Owner Sign-In Only (Schema):** **`012` + `013`**.
  - Password login requires `012` tables (`human_continuity_identities`, `human_auth_subjects`, `human_passwords`, `human_youniverse_associations`, `sessions.human_id`, `sessions.auth_subject_id`).
  - `013` executes Option 2 (no-op legacy session preservation) so pre-existing `sessions` rows with `human_id IS NULL` continue authorizing via the legacy branch in [context.ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/api/youniverse/%5Bhandle%5D/context.ts) without forced logouts or unsafe email-equality auto-merging (Option A invariant).
- **Recommended Staging Migration Set:** **`012` + `013` + `014` (full Phase 2 package)** — `014` is additive/safe once `identity_id` is fixed to `TEXT` and enables passkeys (`'webauthn'`), Layer 2 recovery codes, Layer 3 manual recovery, and Homeverse relinquishment cooldown (`/api/cron/process-relinquishments`).

### Complete Dependency Matrix

| Migration | Schema Objects Created / Altered | Dependent Application Code | Required for Password Owner Sign-In? | Required Only for Passkeys / Recovery / Relinquishment? | Existing Records Affected | Constraints, Indexes & FKs | Rollback Behavior & Data-Loss Risk | Ordering Dependencies |
|---|---|---|---|---|---|---|---|---|
| **012** `012_human_continuity_credentials.sql` | **Tables:** `human_continuity_identities`, `human_auth_subjects`, `human_passwords`, `human_passkeys`, `human_youniverse_associations`, `human_password_resets`, `webauthn_challenges`<br>**Altered:** `sessions` (`+human_id`, `+auth_subject_id`) | `api/auth/password/login.ts`, `set.ts`, `recover.ts`, `reset.ts`; `api/auth/enroll.ts`; `api/auth/logout.ts`; `api/youniverse/[handle]/context.ts`; `lib/humanContinuity.ts`; `lib/neonSession.ts` | **YES** (all core continuity & password tables + `sessions` columns). `human_passkeys`, `human_password_resets`, `webauthn_challenges` are passive until used. | `human_passkeys` & `webauthn_challenges` (Passkeys); `human_password_resets` (Password reset) | **Zero existing rows modified.** `sessions.human_id` and `sessions.auth_subject_id` are nullable (`NULL` for legacy rows). `youniverse_identities` untouched. | `ON DELETE RESTRICT` on `human_id`/`identity_id` in associations & auth; partial unique index `human_singleton_homeverse_idx`; unique `(provider_type, subject_identifier)`; `ON DELETE CASCADE` on reset tokens & `sessions.human_id`. | `012_rollback`: **Refuses (`RAISE EXCEPTION`)** if any `014` table exists OR any row exists in `012` tables / migrated `sessions`. Drops with `RESTRICT`. Never drops `youniverse_identities` or `sessions`. | Requires `001` (`youniverse_identities`) & `003` (`sessions`). **Must run before `013` & `014`.** |
| **013** `013_session_human_continuity_backfill.sql` | **No DDL objects.** Executes active Option 2 strategy (`SELECT 1 ... 'option_2_no_op'`). *(Options 1 & 3 remain commented out).* | `api/youniverse/[handle]/context.ts` (else branch handles `sessions.human_id IS NULL`), `api/auth/enroll.ts` | **Schema-optional, Policy-required:** Formalizes Option 2 compatibility contract so legacy sessions remain intact until explicit `/api/auth/enroll`. | No | **Zero records modified** under Option 2. *(Option 1 would revoke legacy sessions; Option 3 would backfill `human_id`).* | None added | No-op under Option 2 (zero risk). *(Option 1 revocation is irreversible without Neon snapshot restore).* | Requires `012` (`sessions.human_id` referenced in policy). **Runs after `012`.** |
| **014** `014_passkey_recovery_homeverse_cooldown.sql` | **Tables:** `human_recovery_codes`, `homeverse_relinquishments`, `manual_recovery_cases`<br>**Altered:** `human_auth_subjects_provider_type_check` (`+'webauthn'`), `hya_verification_status_check` (`+'relinquished'`), `webauthn_challenges` (`+consumed_at`), `human_passkeys.transports` default | `api/auth/passkey/options.ts`, `verify.ts`; `api/auth/recovery/codes.ts`, `redeem.ts`, `manual.ts`; `api/auth/homeverse/relinquish.ts`, `cancel.ts`, `status.ts`; `api/cron/process-relinquishments.ts`; `lib/webauthnAuth.ts`; `lib/recoveryCode.ts`; `lib/manualRecovery.ts`; `lib/homeverseRelinquishment.ts` | **NO** | **YES** (all tables and `'webauthn'` / `'relinquished'` constraint extensions serve Phase 2 Decisions A/B/C). | **Zero existing rows modified.** Strictly extends allowed enum values on existing CHECK constraints. | `homeverse_relinquishments.identity_id` & `replacement_identity_id` (`TEXT` FK -> `youniverse_identities`, `ON DELETE RESTRICT`), `human_id` (`UUID` FK `ON DELETE RESTRICT`); partial index on `status = 'pending'`; `human_recovery_codes.code_hash` `UNIQUE`. | `014_rollback`: **Refuses (`RAISE EXCEPTION`)** if any recovery case, relinquishment, recovery code, `'relinquished'` assoc, or `'webauthn'` subject exists. Drops only `014` tables with `RESTRICT`. Preserves `012` tables & `webauthn_challenges.consumed_at`. | Requires `012` (`human_continuity_identities`, `human_auth_subjects`, `human_youniverse_associations`, `human_passkeys`, `webauthn_challenges`) & `001`/`003`. **Runs after `012` & `013`.** |

---

## 3. Phase 3 — Safe Staging Database Runbook

The reproducible database runbook is authored in [NEON_MIGRATION_EXECUTION_RUNBOOK.md](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/NEON_MIGRATION_EXECUTION_RUNBOOK.md), specifying:
- Exact target endpoint guard (`ep-aged-lake-avdgndee` staging Neon; hard abort on `ep-aged-dew-av9711nr`).
- Neon snapshot/branch backup & PITR requirements before DDL.
- Pre-migration and post-migration schema/constraint/row-count SQL verification queries.
- Exact `psql -v ON_ERROR_STOP=1` execution commands in order `012 -> 013 -> 014`.
- Dedicated test fixture provisioning (`@staging-test-owner` and `@staging-test-visitor` — zero collision with existing identities) and full 8-step live staging verification + reverse-order rollback instructions.

---

## 4. Phase 4 — Vercel Staging Application Readiness

| Staging Area | Current Configuration / Code Behavior | Finding / Constraint for Vercel Staging | Required Pre-Deploy Action |
|---|---|---|---|
| **API Routes & Function Cap** | `api/` consolidates all HTTP routes into **12 active Vercel Serverless Functions** (`api/auth/[route].ts`, `api/not-notes/[action].ts`, `api/youniverse/[handle]/[action].ts`, plus 9 existing routes) while excluding 20 dev/disabled/shim files via `.vercelignore` and mounting all handlers in [server.js](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/server.js). | Satisfies Vercel Hobby’s **12-function cap (`12 / 12`)**; verified by `.vercel/output/functions` generation and `sync-vercel-typescript-runtime.mjs` (`MAX_VERCEL_HOBBY_FUNCTIONS = 12`). See [FREE_TIER_DEPLOYMENT_READINESS.md](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/FREE_TIER_DEPLOYMENT_READINESS.md). | Deploy prebuilt 12-function package on Vercel Hobby for staging (zero hosting cost; evaluate Netlify Free for $0 commercial launch). |
| **Node `24.x` ESM `.ts` Runtime Packaging** | `.vercel/project.json` sets `nodeVersion: "24.x"`. All `api/auth/**/*.ts` and `api/cron/*.ts` handlers use relative `.ts` imports (`../../../lib/*.ts`). `package.json` `"build"` runs `vite build`, while `"package:vercel"` runs [sync-vercel-typescript-runtime.mjs](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/scripts/sync-vercel-typescript-runtime.mjs). Updated Step 3 now validates **all** compiled `.func` handlers (not just legacy 8). | Without running `npm run package:vercel` after `vercel build`, Node `24.x` can fail at runtime with `ERR_MODULE_NOT_FOUND` on relative `.ts` imports inside `.func` bundles. | Deploy using `vercel build && npm run package:vercel && vercel deploy --prebuilt` (or configure Vercel build command accordingly). |
| **Session Cookies (`__youniverse_session`) & HTTPS** | [buildSessionCookieHeader](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/lib/creatorOwnership.ts#L521-L543) emits `HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`, adds `Domain=.itsyouonline.com; Secure` for `itsyouonline.com` & `<handle>.itsyouonline.com`, and emits `Secure` (host-only) when `VERCEL_ENV === "preview" \| "production"`. | On `itsyouonline.com` subdomains, cookies share smoothly across gateway and personal spaces. On raw `*.vercel.app` preview hosts, cookie is host-only (`Secure`), while `?@=<handle>` routing works under [youniverseRouting.ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/lib/youniverseRouting.ts#L66-L97). | Use a gateway domain under `itsyouonline.com` for cross-subdomain staging browser testing, or test host-only `?@=<handle>` routing with `X-Portals-Internal` / origin alignment below. |
| **CSRF Allowlist & `VERCEL_ENV=preview`** | [enforceAntiCsrf](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/lib/creatorOwnership.ts#L291-L338) trusts strictly `https://itsyouonline.com`, `https://welcome.itsyouonline.com`, or `X-Portals-Internal: <PORTALS_INTERNAL_SECRET>`. `isLocalDevCsrfAllowed()` fails closed (`false`) whenever `VERCEL_ENV === "preview"` or `"production"`. | **Crucial Staging Constraint:** Raw `https://<branch>.vercel.app` browser mutations (`POST /api/auth/password/login`, `/logout`, `/enroll`) are rejected with `403 csrf_rejected` by fail-closed policy. Also `isProductionRuntime()` (`VERCEL_ENV === "preview"`) in [cryptoHandoff.ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/lib/cryptoHandoff.ts#L41-L48) causes `/api/v1/auth/verify` to redirect to `https://<handle>.itsyouonline.com` and `/api/verify-token` to reject `*.vercel.app`. | Keep production fail-closed policy intact. Either route staging through a controlled gateway host mapped to `itsyouonline.com` / `welcome.itsyouonline.com`, or execute preview API mutation verification using `X-Portals-Internal: $PORTALS_INTERNAL_SECRET`. |
| **Handoff Token Acceptance UI** | [ArrivalCeremony.tsx](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/components/ArrivalCeremony.tsx#L54-L90) now passes `credentials: "include"` and accepts cookie-authenticated `/api/verify-token` `200` responses without demanding `data.sessionToken`. | Previously broken because `api/verify-token.ts` omitted `sessionToken` from JSON for cookie security. | Fixed in code; re-verified in build & `tsc`. |
| **Passkey RP ID & Allowed Origins** | [passkeyScaffolding.ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/lib/passkeyScaffolding.ts#L13-L28) defines `rpID: "itsyouonline.com"` and strict HTTPS subdomain checks (`isAllowedWebAuthnOrigin`). Localhost origins (`5174`, `3002`, `5173`, `3000`) added cleanly for local dev. | WebAuthn ceremonies cannot cross registrable domains onto `*.vercel.app` (browser WebAuthn spec rejects `rpID = "itsyouonline.com"` on `.vercel.app`). Passkeys function only when served from `itsyouonline.com` / `localhost`. | Expected behavior; requires custom `itsyouonline.com` staging domain to test WebAuthn passkeys live. |
| **Cron Registration** | [vercel.json](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/vercel.json#L27-L32) schedules `GET /api/cron/process-relinquishments` at `"0 3 * * *"` (valid daily 03:00 UTC). Handler accepts `GET` & `POST`, enforces `X-Portals-Internal` or `Authorization: Bearer <CRON_SECRET>`. | Vercel Cron Jobs trigger automatically only on Production deployments; in Preview/Staging, invoke manually with `CRON_SECRET` or `PORTALS_INTERNAL_SECRET`. | Configure `CRON_SECRET` and `PORTALS_INTERNAL_SECRET` in Vercel environment settings. |
| **Neon Client & Transactions** | [manualRecovery.ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/lib/manualRecovery.ts#L378-L450) uses Neon HTTP `sql.transaction(txQueries)` (v1.1.0 compatible); [emailVerification.ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/lib/emailVerification.ts#L202-L250) uses Neon WebSocket `Pool`. | Verified compatible with Neon serverless runtime in Node `24.x`. | Ensure `DATABASE_URL` points to Staging Neon (`ep-aged-lake-avdgndee`) in Preview env. |
| **Error Handling & Token Hygiene** | Login, recovery, verify, verify-token, enroll, passkey verify, and recovery redeem omit raw session tokens from JSON responses (`Set-Cookie` only) and return safe generic `401` messages without secret logging. | Verified in source and `r4-acceptance`, `sequences-a-f`, `owner-journey-e2e`, and `claim-flow-verification`. | Maintain hygiene when adding any future logs. |

### Vercel Environment Variable Audit (Key Names Only — Secret Values Never Accessed or Printed)

| Variable Name | Preview (`.vercel/.env.preview.local`) | Production (`.vercel/.env.production.local`) | Classification for Owner Sign-In Staging |
|---|---|---|---|
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | **Present** | **Present** | **REQUIRED** (must target `ep-aged-lake-avdgndee` for Staging) |
| `HANDOFF_PRIVATE_KEY`, `HANDOFF_PUBLIC_KEY` | **Present** | **MISSING** | **REQUIRED** for Youniverse switching (`?handoff=1`), claim/verify handoffs |
| `PORTALS_INTERNAL_SECRET` | **MISSING** | **MISSING** | **REQUIRED** for manual recovery execute, cron auth, internal API staging tests |
| `CRON_SECRET` | **MISSING** | **MISSING** | **REQUIRED** for Vercel Cron (`0 3 * * *`) on `/api/cron/process-relinquishments` |
| `RECOVERY_REVIEWER_HUMAN_IDS` | **MISSING** | **MISSING** | **REQUIRED** (or internal secret) if testing Layer 3 `?action=review` |
| `RESEND_API_KEY`, `EMAIL_FROM` | **Present** | **MISSING** | **REQUIRED** for `/api/claim` email dispatch; optional for direct password sign-in |
| `APP_URL` | **MISSING** | **MISSING** | **RECOMMENDED** so verification links avoid fallback to transient `VERCEL_URL` |
| `GEMINI_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | **MISSING** | **MISSING** | **OPTIONAL** for owner sign-in gate; required for Weaver AI / Stripe paid flows |
| `CREATOR_PROVISIONING_SECRET` | **MISSING** | **MISSING** | **OPTIONAL** (Production-only; Creator override intentionally blocked in Preview) |

---

## 5. Phase 5 — Local Acceptance Baseline & Git Preservation

All checks ran **after** the final code, migration, rollback, and test edits:

| Verification Check | Result | Process Exit Code |
|---|---|---|
| `tests/migration-schema-readiness.test.mjs` (`MSR-01`..`MSR-08`) | **8 passed, 0 failed** | **0** |
| `tests/owner-journey-e2e.test.mjs` (positive owner, persistence, non-owner `isOwner: false`, invalid `401`, unauth `401`, logout/revocation) | **8 subtests passed, 0 failed** | **0** |
| `tests/local-auth-environment.test.mjs` (CSRF isolation, route contracts) | **16 passed, 0 failed** | **0** |
| `tests/sequences-a-f.test.mjs` (6 continuity/recovery sequences) | **42 passed, 0 failed** | **0** |
| `tests/r5-remediation.test.mjs` | **26 passed, 0 failed** | **0** |
| `tests/r4-acceptance.test.mjs` | **45 passed, 0 failed** | **0** |
| `tests/r5-recovery.test.mjs` | **13 passed, 0 failed** | **0** |
| `tests/r5-passkey.test.mjs` | **12 passed, 0 failed** | **0** |
| `tests/r5-homeverse.test.mjs` | **12 passed, 0 failed** | **0** |
| `tests/owner-auth-continuity.test.mjs` | **17 passed, 0 failed** | **0** |
| `tests/group1-security.test.mjs` | **26 passed, 0 failed** | **0** |
| `tests/claim-flow-verification.test.mjs` | **17 passed, 0 failed** | **0** |
| `tests/phase1-session.test.mjs` | **10 passed, 0 failed** | **0** |
| `tests/phase2-owner-context.test.mjs` | **10 passed, 0 failed** | **0** |
| `tests/handoff-verification.test.mjs` | **7 passed, 0 failed** | **0** |
| **Combined 15-Suite Automated Baseline** | **0 failures across all 15 suites** (`62` Node test runner cases + `208` custom assertions) | **0** |
| `npm run typecheck` (`tsc --noEmit`) | **Pass (0 errors)** | **0** |
| `npm run build` (`vite build`) | **Pass (`dist/` built in 1m 23s)** | **0** |

*All pre-existing tracked modifications and untracked files in the repository worktree remain preserved (`git status -s` clean of any resets, commits, or destructive actions; `scratch/env.prod` untouched; zero writes to Neon).*

---

## 6. Phase 6 — Independent Review Summary & Resolution

An independent `research` reviewer (`f2e502b9-3e79-476a-9ca6-842292304b67`) audited the migrations, rollbacks, AuthN/AuthZ handlers, frontend handoff, staging configuration, and test coverage, identifying 9 blocking code/SQL defects that were **all resolved and verified**:

1. `012` vs `014` CHECK constraint naming mismatch blocking `'relinquished'` -> Named constraints in `012`; dual-drop in `014` & `014_rollback`.
2. `014_rollback` dropping `012`-owned `webauthn_challenges.consumed_at` and `human_passkeys` -> Removed drops from `014_rollback` and fixed `MSR-06`.
3. `012_rollback` using `CASCADE` without `014` check -> Added `to_regclass` `014` check + full row-count guards + `RESTRICT`.
4. `lib/humanContinuity.ts` allowing `'relinquished'` status to fall through to `isOwner: true` -> Enforced fail-closed `verificationStatus !== "verified"` + fixed null `verified_at` and TS unions; verified in `MSR-07`.
5. `api/auth/password/set.ts` unauthenticated password overwrite -> Enforced `401` on missing session & `403 session_identity_mismatch` on legacy cross-identity attempts; verified in `MSR-08`.
6. `api/auth/enroll.ts` `sessionValidation.humanId` cross-handle hijack -> Required exact `existingRecord.human.humanId === sessionValidation.humanId`; verified in `MSR-08`.
7. `lib/manualRecovery.ts` & `api/auth/recovery/manual.ts` FK/conflict error + open reviewer check + client-trusted `humanId` -> Fixed SQL parent insert & upsert conflict, enforced `PORTALS_INTERNAL_SECRET` / `RECOVERY_REVIEWER_HUMAN_IDS` on `?action=review`, and resolved `humanId` server-side; verified in `MSR-08`.
8. `api/auth/passkey/verify.ts` & `api/auth/recovery/redeem.ts` passing `null` to `sessions.identity_id` -> Added non-null `human_youniverse_associations` fallback.
9. `components/ArrivalCeremony.tsx` rejecting cookie-only `/api/verify-token` + `sync-vercel-typescript-runtime.mjs` missing auth `.func` validation + `localTestDb.ts` `'human'` typo -> Remediated across all three files.

**Independent Reviewer Final Verdict:** **`CODE & SQL REMEDIATION APPROVED FOR MERGE`** *(non-blocking edge cases noted for future hardening: provisional humans with zero Youniverse rows cannot mint `sessions.identity_id` without a handle due to `003` NOT NULL FK; WebAuthn `consumeChallenge` TOCTOU refinement; timingSafeEqual on internal secret checks).*

---

## 7. Exact Approval Actions Required to Advance

1. **Approve & Execute Staging Neon Migrations (`ep-aged-lake-avdgndee` only):**
   - Create Neon snapshot/branch checkpoint, then run `012 -> 013 -> 014` following [NEON_MIGRATION_EXECUTION_RUNBOOK.md](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/NEON_MIGRATION_EXECUTION_RUNBOOK.md).
2. **Approve Staging Test Identity Provisioning:**
   - Provision dedicated `@staging-test-owner` and `@staging-test-visitor` fixtures on `ep-aged-lake-avdgndee`.
3. **Configure Vercel Hobby Preview Environment & Deploy (Zero Cost):**
   - Confirm `.vercel/output/functions` stays at **`<= 12` functions** (currently `12 / 12` via [FREE_TIER_DEPLOYMENT_READINESS.md](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/FREE_TIER_DEPLOYMENT_READINESS.md)) and set missing Preview environment variables (`PORTALS_INTERNAL_SECRET`, `CRON_SECRET`, `RECOVERY_REVIEWER_HUMAN_IDS`, `APP_URL`).
   - Run prebuilt deployment (`vercel build && npm run package:vercel && vercel deploy --prebuilt`) and execute Section 8 verification in [NEON_MIGRATION_EXECUTION_RUNBOOK.md](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/NEON_MIGRATION_EXECUTION_RUNBOOK.md).
4. **Prior to Future Production Cutover (`ep-aged-dew-av9711nr`):**
   - Configure missing Production Vercel secrets (`HANDOFF_PRIVATE_KEY`, `HANDOFF_PUBLIC_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `PORTALS_INTERNAL_SECRET`, `CRON_SECRET`, `RECOVERY_REVIEWER_HUMAN_IDS`, `APP_URL`, Stripe/Gemini keys as required) and obtain separate Production migration authorization.
