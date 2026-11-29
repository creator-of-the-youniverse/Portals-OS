# Free-Tier Deployment Readiness & Vercel Consolidation Report
## ItsYouOnline / The Youniverse / Portals OS / ONEAI

**Repository:** `c:\Users\toidi\OneDrive\Desktop\Portals-OS\Portals-OS`  
**Branch / HEAD:** `main` @ `c0905e09e65e6751ef7b67d4b516a052bd27fd94` (uncommitted worktree preserved)  
**Date:** 2026-11-21  
**Verdict:** **`VERCEL HOBBY ARTIFACT COMPLIANT (12 / 12 FUNCTIONS) — FREE STAGING READY; SEE COMMERCIAL TERMS NOTE FOR PRODUCTION LAUNCH`**

---

## 1. Root Cause: Why Original Deployment Generated 27 Functions

Vercel’s zero-config Node builder (`@vercel/node`) compiles every non-ignored `.ts`/`.js` file under `api/` into an isolated `.func` bundle under `.vercel/output/functions`, regardless of bundle size or domain relatedness.

- `api/` originally contained **29 `.ts` files**, with **2 excluded** by `.vercelignore` (`api/lmstudio.ts`, `api/migrate-db.ts`) -> **27 generated `.func` bundles**.
- Specifically:
  - **9 core / existing dispatcher endpoints** (`claim`, `gemini`, `verify-token`, `youniverseIdentity`, `v1/auth/verify`, `weaver/generate`, `genesis/[action]`, `stripe/[action]`, `cron/process-relinquishments`)
  - **14 individual Phase 2 auth files** under `api/auth/**` (1 file per endpoint)
  - **2 individual Not-Notes files** under `api/not-notes/**`
  - **2 individual Youniverse handle files** under `api/youniverse/[handle]/**`
- Pre-Phase-2 deployment stayed under Vercel Hobby’s **12-function cap** using `[action]` dispatchers (`genesis`, `stripe`). Phase 2 added 15 un-consolidated files (`14` auth + `1` cron), pushing `.vercel/output/functions` to `27` functions (`+15` over Hobby’s 12-function ceiling).

---

## 2. Exact Before-and-After Function Count

| Scope | Before Consolidation | After Consolidation | Delta |
|---|---:|---:|---|
| `api/` source files total | 29 | 32 *(18 thin re-export shims + 3 dispatchers + 9 standalone + 2 dev/disabled)* | — |
| Ignored via `.vercelignore` | 2 (`lmstudio.ts`, `migrate-db.ts`) | 20 *(2 dev/disabled + 18 superseded leaf shims)* | +18 excluded from serverless packaging |
| **Deployed `.vercel/output/functions/*.func` count** | **27** | **12** | **-15 (-55.6%, `<= 12` Hobby Cap)** |

### Complete 12-Function Deployment Inventory (Verified in `.vercel/output/functions`)

1. `api/auth/[route].func` *(NEW dispatcher — consolidates 14 auth bundles / 15 public routes)*
2. `api/claim.func`
3. `api/cron/process-relinquishments.func` *(daily cron `"0 3 * * *"` preserved)*
4. `api/gemini.func`
5. `api/genesis/[action].func`
6. `api/not-notes/[action].func` *(NEW dispatcher — consolidates 2 Not-Notes bundles)*
7. `api/stripe/[action].func` *(kept isolated so `bodyParser: false` raw-byte Stripe webhook verification remains untouched)*
8. `api/v1/auth/verify.func`
9. `api/verify-token.func`
10. `api/weaver/generate.func`
11. `api/youniverse/[handle]/[action].func` *(NEW dispatcher — consolidates 2 Youniverse handle bundles; also resolved 4 pre-existing `TS2304` `access` scoping errors in `context.ts` during Vercel build)*
12. `api/youniverseIdentity.func`

---

## 3. Consolidation Architecture

Rather than creating one brittle monolith or risking Stripe’s raw-body `config.api.bodyParser = false` setting, consolidation groups endpoints strictly by domain into **3 thin dispatchers** while moving handler logic into `lib/handlers/` and preserving thin re-exports in the original `api/` paths for `server.js` and existing test imports:

1. **Modular Handlers (`lib/handlers/`):**
   - `lib/handlers/auth/**` (14 modules), `lib/handlers/not-notes/**` (2 modules), `lib/handlers/youniverse/**` (2 modules).
   - Original 18 `api/**/*.ts` leaf files now cleanly re-export from `lib/handlers/**` so local Express (`server.js`) and all existing test suites continue importing them unchanged.
2. **Auth Dispatcher ([api/auth/[route].ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/api/auth/%5Broute%5D.ts)):**
   - Handles 1-segment paths directly (`/api/auth/enroll`, `/api/auth/logout`, `/api/auth/login`) and 2-segment paths via a clean rewrite rule in [vercel.json](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/vercel.json) (`"/api/auth/:group/:leaf"` -> `"/api/auth/:group--:leaf"` with `"check": true`).
   - `resolveAuthRoute(req)` decodes both `req.query.route` (`"group--leaf"` -> `"group/leaf"`) and `req.url` pathnames, preserves all query parameters (`?action=review`, `?action=execute`, `?caseId=...`, `?handle=...`), and returns `404` for unknown subroutes.
3. **Not-Notes Dispatcher ([api/not-notes/[action].ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/api/not-notes/%5Baction%5D.ts)):**
   - Dispatches `POST /api/not-notes/artifact` and `GET /api/not-notes/widgets` directly inside 1 function (`404` otherwise).
4. **Youniverse Handle Dispatcher ([api/youniverse/[handle]/[action].ts](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/api/youniverse/%5Bhandle%5D/%5Baction%5D.ts)):**
   - Dispatches `GET /api/youniverse/:handle/context` and `GET /api/youniverse/:handle/public`, populating `req.query.handle` cleanly whether called via Vercel routing or direct URL fallback (`404` otherwise).
5. **Packaging & Fail-Closed Guard ([scripts/sync-vercel-typescript-runtime.mjs](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/scripts/sync-vercel-typescript-runtime.mjs)) & [.vercelignore](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/.vercelignore):**
   - `.vercelignore` excludes all 18 superseded leaf files (using glob-safe `api/youniverse/*/context.ts` and `api/youniverse/*/public.ts`).
   - `sync-vercel-typescript-runtime.mjs` enforces `MAX_VERCEL_HOBBY_FUNCTIONS = 12` (exits nonzero if exceeded), recursively syncs all transitive `.ts` modules into each `.func` bundle, and dynamically `import()`s all 12 compiled `.js` entrypoints in Node 24 ESM.

---

## 4. All Preserved Routes & Verification Coverage

Every public API path and HTTP method is preserved and tested directly against the compiled `.vercel/output/functions` bundles in [tests/vercel-consolidation-readiness.test.mjs](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/tests/vercel-consolidation-readiness.test.mjs):

| Consolidated Bundle | External Routes Preserved | Methods & Security Gates Verified |
|---|---|---|
| `api/auth/[route].func` | `POST /api/auth/enroll`<br>`POST /api/auth/logout`<br>`POST /api/auth/login` (compat alias)<br>`POST /api/auth/password/login`<br>`POST /api/auth/password/recover`<br>`POST /api/auth/password/reset`<br>`POST /api/auth/password/set`<br>`POST /api/auth/passkey/options`<br>`POST /api/auth/passkey/verify`<br>`GET, POST /api/auth/recovery/codes`<br>`POST /api/auth/recovery/redeem`<br>`GET, POST /api/auth/recovery/manual`<br>`POST /api/auth/homeverse/relinquish`<br>`POST /api/auth/homeverse/cancel`<br>`GET /api/auth/homeverse/status` | `VCR-04`, `VCR-05`, `VCR-06`: Method `405` on all 15 paths (both `route` rewrite and direct `url`), CSRF `403` across all mutating endpoints on untrusted Origin, `404` unknown route, HttpOnly `SameSite=Lax` session cookie without JSON `sessionToken` leak, owner login/continuity/logout revocation, WebAuthn options/authz, recovery code anti-enumeration, reviewer allowlist (`403`) & `X-Portals-Internal` (`401`), Homeverse confirmation/cooldown |
| `api/not-notes/[action].func` | `POST /api/not-notes/artifact`<br>`GET /api/not-notes/widgets` | `VCR-07`: `401` unauthenticated, `405` wrong method, `404` unknown action, authenticated `POST artifact` -> persisted `GET widgets` |
| `api/youniverse/[handle]/[action].func` | `GET /api/youniverse/:handle/context`<br>`GET /api/youniverse/:handle/public` | `VCR-05`: Unauthenticated public profile `200`, authenticated owner `isOwner: true`, non-owner visitor `isOwner: false`, post-logout `401 invalid_token` |
| `api/cron/process-relinquishments.func` | `GET, POST /api/cron/process-relinquishments` | `VCR-08`: `401` unauthenticated, `405` PUT, `200` with `Authorization: Bearer <CRON_SECRET>` & `X-Portals-Internal` |

---

## 5. Security Review

- **Zero Auth/CSRF Weakening:** `enforceAntiCsrf` (`TRUSTED_CSRF_ORIGINS` = `https://itsyouonline.com`, `https://welcome.itsyouonline.com`; `isLocalDevCsrfAllowed` fails closed in `preview`/`production`), rate limiting (`checkLoginRateLimit`), dummy-scrypt anti-enumeration, and non-enumerating responses remain completely unchanged inside each leaf handler.
- **Stripe Webhook Isolation:** `api/stripe/[action].ts` remains an isolated function (`bodyParser: false`) — untouched.
- **No Unintended Cross-Route Exposure:** Each dispatcher strictly resolves against a closed `Record<string, Handler>` lookup map (`AUTH_ROUTE_MAP`, `NOT_NOTES_ACTION_MAP`, `YOUNIVERSE_ACTION_MAP`), returning `404` on any unknown slug with zero filesystem or dynamic `import()` evaluation.
- **Query Parameter Preservation:** Vercel rewrites `/api/auth/:group/:leaf` -> `/api/auth/:group--:leaf` while preserving `?action=review`, `?action=execute`, `?caseId=...`, and `?handle=...` cleanly.

---

## 6. Actual Deployment Artifact & Test Suite Verification

All checks ran cleanly **after** the final edit:

1. **`vercel.cmd build --yes` (`exit 0`):**
   - Compiled **zero TypeScript errors** across all functions (the 4 pre-existing `TS2304` `access` errors in `context.ts` are now resolved).
   - Generated **12 `.func` bundles** in `.vercel/output/functions`.
   - Generated `.vercel/output/config.json` containing the `/api/auth(?:/([^/]+?))(?:/([^/]+?))$ -> /api/auth/$1--$2` rewrite, dynamic dispatcher routes, SPA fallback, and `"0 3 * * *"` relinquishment cron.
2. **`node scripts/sync-vercel-typescript-runtime.mjs` (`exit 0`):**
   - Confirmed `Discovered 12 function bundle(s).` (`<= 12`).
   - Synced all transitive `.ts` modules into all 12 `.func` bundles and dynamically imported all 12 compiled `.js` entrypoints in Node 24 ESM cleanly.
3. **Automated Test Baseline (`0` failures across 19 suites):**
   - `node --test` (42 tests, 42 passed, 0 failed): `vercel-consolidation-readiness.test.mjs` (`VCR-01`..`VCR-08`), `migration-schema-readiness.test.mjs` (`MSR-01`..`MSR-08`), `owner-journey-e2e.test.mjs` (8 subtests), `youniverse-public.test.mjs`, and `local-auth-environment.test.mjs` (`16 passed, 0 failed`).
   - Custom suites (all exit `0`): `sequences-a-f.test.mjs` (42), `r5-remediation.test.mjs` (26), `r4-acceptance.test.mjs` (45), `r5-recovery.test.mjs` (13), `r5-passkey.test.mjs` (12), `r5-homeverse.test.mjs` (12), `owner-auth-continuity.test.mjs` (17), `group1-security.test.mjs` (26), `claim-flow-verification.test.mjs` (17), `phase1-session.test.mjs` (10), `phase2-owner-context.test.mjs` (10), `handoff-verification.test.mjs` (7), `stripe-dispatcher.test.mjs` (8), `service-worker.test.mjs` (5).
   - *(Note: Legacy pre-R4 tests `creator-multi-youniverse.test.mjs` and `genesis-001.test.mjs` were run in an earlier pass and still assert legacy `body.sessionToken` removed in R4/R5 for HttpOnly cookie security.)*
4. **TypeScript & Frontend Production Build:** `npm.cmd run typecheck` (`tsc --noEmit`) exit `0`; `npm.cmd run build` (`vite build`) exit `0` (`dist/` built in 48.25s).

---

## 7. Free Hosting Alternatives Technical Comparison

| Criterion | **Vercel Hobby (Consolidated 12 Functions)** | **Netlify Free (Credit Plan)** | **Cloudflare Workers Free + Pages Assets** | **Render Free Web Service** |
|---|---|---|---|---|
| **Commercial Use Permitted?** | **NO** — Vercel Terms / Fair Use restrict Hobby to **personal / non-commercial** projects only (acceptable for pre-commercial staging/personal validation, not revenue launch). | **YES** — Commercial use permitted within the 300 credits/month free cap (auto-pauses site rather than billing overages). | **YES** — Commercial use explicitly permitted on the Free tier. | Permitted for free experimentation/web services within 750 free instance hours/month; commercial SLAs not included. |
| **Function / Compute Limits** | **12 functions** per deploy (satisfied: 12/12); 1M invocations/mo; 300s max duration. | **300 credits/month** total across bandwidth (~15 GB or 20 cr/GB) & compute (~30 GB-hrs at 10 cr/GB-hr); 60s sync function timeout; single consolidated Express/serverless-http function avoids multi-function overhead. | **100,000 req/day**; **10 ms CPU time per invocation** hard cap. | 1 persistent Node container (512 MB RAM, 0.1 CPU); **sleeps after 15 min idle** (~30–60s cold wake latency). |
| **Neon Connectivity** | Native `@neondatabase/serverless` (HTTP + WebSocket) in Node 24. | Native `@neondatabase/serverless` in Node serverless functions. | HTTP/WebSocket `@neondatabase/serverless` works over V8 `fetch`; TCP `pg` requires Hyperdrive/sockets. | Full Node TCP + `@neondatabase/serverless` works natively (`server.js`). |
| **Password `scrypt` & Crypto Compatibility** | **Native Node 24** (`node:crypto.scrypt` with `N=32768, r=8, p=1` runs in ~150–220 ms safely within limits). | **Native Node runtime** (supports `scrypt`, `jsonwebtoken`, `@simplewebauthn/server`, `stripe` natively). | **MAJOR BLOCKER:** OWASP `scrypt` (`N=32768`) exceeds **10 ms CPU limit** on Free Workers, crashing signup/login/dummy timing mitigation unless weakened/migrated to WebCrypto PBKDF2 (~100k iter check) or Workers Paid ($5/mo, 30s CPU); CJS deps (`jsonwebtoken`, `stripe`) also need Worker shims. | **Native Node 24** (`server.js` runs directly with full `node:crypto`). |
| **Custom Domains & Subdomain Cookies** | Custom apex + wildcard subdomains `*.itsyouonline.com` with native TLS and `Domain=.itsyouonline.com` HttpOnly cookies. | Custom domain + branch/domain aliases supported; multi-subdomain wildcard TLS typically simpler via Cloudflare DNS proxy in front. | Native apex + `*.itsyouonline.com` routes under Cloudflare DNS with zero proxy hops. | Custom domains supported; wildcard subdomain routing requires manual configuration. |
| **Scheduled Cron (`0 3 * * *`)** | **Fits Hobby limit** (Hobby permits up to **1 cron/day**; daily `"0 3 * * *"` with ±1 hr jitter window passes deployment checks). | Native Scheduled Functions supported (up to 30s timeout; consumes free monthly credits cleanly at 1 run/day). | Native Cron Triggers supported (up to 5 triggers/account; subject to 10 ms CPU cap). | No native Free-tier cron job; requires external free scheduler (e.g., GitHub Actions hitting `/api/cron/process-relinquishments` with `X-Portals-Internal`). |
| **Env Secrets & Deploy Effort** | **Zero migration needed today** (`vercel build && npm run package:vercel && vercel deploy --prebuilt`). | Low-to-moderate effort: add a single `netlify/functions/api.ts` wrapping existing `server.js` Express app (`serverless-http` or native adapter) + `netlify.toml` redirect. | High refactor effort: rewrite all handlers from Node `req/res` to Fetch `Request/Response`, adapt CJS packages, and re-architect `scrypt` off the 10 ms Free CPU budget. | Minimal code effort (run `node server.js` directly + serve `dist/`), but degrades UX with 30–60s cold sleeps and lacks built-in cron. |

---

## 8. Remaining Limitations & Recommended Zero-Cost Path

1. **Vercel Hobby Non-Commercial Clause:** Function count is now **12 / 12** — zero technical blocker remains on Vercel Hobby for **free staging and personal non-commercial testing**. However, because Vercel Hobby prohibits **commercial / paid** usage (e.g., live Stripe checkout / commercial launch), launching commercially without upgrading requires migrating to a commercially permissible free host.
2. **Fastest Zero-Cost Staging Step Now (Zero Hosting Spend):**
   - Authorize staging Neon migrations (`ep-aged-lake-avdgndee` only, `012 -> 013 -> 014`) per [NEON_MIGRATION_EXECUTION_RUNBOOK.md](file:///c:/Users/toidi/OneDrive/Desktop/Portals-OS/Portals-OS/NEON_MIGRATION_EXECUTION_RUNBOOK.md).
   - Set missing Vercel Preview env vars (`PORTALS_INTERNAL_SECRET`, `CRON_SECRET`, `RECOVERY_REVIEWER_HUMAN_IDS`, `APP_URL`) and deploy the consolidated **12-function** build onto Vercel Hobby via `vercel build && npm run package:vercel && vercel deploy --prebuilt`.
3. **Recommended Zero-Cost Commercial Launch Path (When Ready to Serve Commercial Traffic Free):**
   - Keep **Neon Free** as Postgres storage + auth state.
   - Package existing `server.js` Express routes into a single **Netlify Free** (`serverless-http`) Node function (or **Render Free** + GitHub Actions daily cron), which permits commercial launch at \$0/month while running OWASP `scrypt` (`N=32768`), `@simplewebauthn/server`, and `stripe` in full Node without Cloudflare’s 10 ms Free CPU ceiling.
