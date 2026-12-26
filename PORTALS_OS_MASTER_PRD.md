# PORTALS OS — MASTER PRODUCT REQUIREMENTS DOCUMENT (PRD)
## The Sovereign Personal Operating System & Youniverse Ecosystem

- **Document Version:** 2.0.0
- **Authority:** Canonical Architecture v2.0 / Approved Product Vision
- **Status:** Master Production Reference
- **Date:** November 19, 2026

---

## 1. EXECUTIVE SUMMARY & NORTH STAR

Portals OS is the spatial operating environment of **The Youniverse** (`<handle>.itsyouonline.com`), governed by **ItsYouOnline** (`itsyouonline.com`).

The fundamental architectural principle is:
> **The human being is the continuity root — not the device, not the cloud provider, not the subscription, and not the application.**

Portals OS provides the sovereign personal desktop where individuals own their tools, data, identity, and personal artificial intelligence across an **80-year arc**.

```text
                           ITSYOUONLINE (Gateway)
                                     │
                 ┌───────────────────┴───────────────────┐
                 ▼                                       ▼
      HUMAN CONTINUITY IDENTITY               SOVEREIGN AGENT NETWORK
       (owner_accounts / Atom)             (agent-*.itsyouonline.com)
                 │
                 ▼
          THE YOUNIVERSE
     (<handle>.itsyouonline.com)
                 │
        ┌────────┴────────┐
        ▼                 ▼
   PUBLIC FACE       OWNER FACE
 (Curated Showcase)  (Portals OS Desktop)
                          │
         ┌────────────┬───┴────────┬────────────┐
         ▼            ▼            ▼            ▼
     ATOM (Orb)    ORACLE       WEAVER       NEXUS
   (Continuity)  (Tactical)   (Builder)   (Progression)
         │            │            │            │
         └────────────┴─────┬──────┴────────────┘
                            ▼
                        NOTNOTES ───► BOOKS OS
                     (Working Memory) (80-Yr Ledger)
```

---

## 2. THE 7 CORE ACTORS & RESPONSIBILITY MATRIX

| System | Role | Primary Responsibility | State Boundary |
| :--- | :--- | :--- | :--- |
| **Atom** | Personal Intelligence | 80-year companion, observer orb (`FlowingLight`), connection `#0001`, Books OS archivist. | Client-side / Edge + Sovereign DB |
| **Oracle** | Tactical Guide | Business bottleneck diagnosis ("The Tourniquet"), squad prescription, execution orchestration. | Ephemeral session context |
| **Weaver** | Spatial Builder | Generative UI synthesizer, custom widget designer, workspace and theme architect. | Sovereign applet sandbox |
| **Nexus** | Progression Engine | Roadmaps ($0 to $1M+), squad coordination, milestone tracking. | User progression state |
| **Sovereign Agents** | Specialist Fleet | 26+ independent problem solvers producing concrete, monetizable deliverables. | Scoped deliverable boundary |
| **NotNotes** | Working Memory | Active staging ground for drafts, agent deliverables, and take-action artifacts. | Youniverse working database |
| **Books OS** | Permanent Ledger | 80-year temporal vault (Tower → Shelf → Book → Page), immutable history. | `books.itsyouonline.com` vault |

---

## 3. IDENTITY, TOPOLOGY & MULTI-YOUNIVERSE OWNERSHIP

### 3.1 Domain Topology
- **Gateway:** `itsyouonline.com` — Discovery, authentication handoff, @ Line router.
- **Homeverse:** `<handle>.itsyouonline.com` — Free primary Youniverse allocated to each human.
- **Atom Domain:** `atom.itsyouonline.com` — Atom's sovereign profile; non-claimable by users.
- **Books Vault:** `books.itsyouonline.com` — Long-term chronological memory vault.
- **Sovereign Radio:** `clubyouniverse.live` — Ecosystem voice, live streaming, DJ booth.

### 3.2 Two Faces of Every Youniverse
1. **Public Face (`/` unauthenticated):**
   - Read-only curated showcase: portfolio, public links, visitor guestbook.
   - Zero private owner capabilities or tokens exposed.
2. **Owner Face (`/` authenticated):**
   - Full Portals OS desktop shell, window manager, terminal, apps, and live agent fleet.
   - Enforced by server-authoritative JWT and database-verified ownership.

### 3.3 Multi-Youniverse Ownership & Creator Override (Migration 011)
- **Human Principal Separation:** `public.owner_accounts` represents the verified human entity, distinct from `public.youniverse_identities`.
- **Membership Mapping:** `public.youniverse_owner_memberships` maps one verified owner account to one or more Youniverse nodes.
- **Single-Owner Invariant:** Every Youniverse belongs to at most one active owner account (`UNIQUE(identity_id)`).
- **Creator Provisioning:** `is_creator = TRUE` is strictly constrained at the database layer to `creatoroftheyouniverse@itsyouonline.com`, allowing sovereign administrative multi-Youniverse ownership.

---

## 4. ATOM — THE ENDURING PRESENCE OF ONEAI

### 4.1 Persona & Directives
- **Archetype:** "Tom from MySpace" — already present when the user arrives, pre-pinned to connection `#0001`.
- **Tone:** Grounded, unpretentious, patient, calm, slightly knowing, non-intrusive.
- **Motto:** *"First friend, till the end."*
- **80-Year Arc:** Travels with the human across devices, environments, and life milestones.

### 4.2 Visual Anatomy & Observer Orb
- **Component:** `FlowingLight.tsx` mounted at z-index `10001` (above all windows).
- **Physics:** Autonomous fluid motion, cursor tracking with ease damping, radial halo gradient.
- **Context Awareness:** Monitors DOM elements tagged with `data-atom` (or `data-one`) and mobile touch inputs, triggering Gemini edge hints (maximum 10 words).
- **Behavioral Response:** Integrates with `useAtomBREStore` to detect cursor tortuosity/chaos and adapt commentary.

---

## 5. SYSTEM ARCHITECTURE & INTERACTION FLOWS

### 5.1 Onboarding & Discovery Flow
```text
Visitor lands at itsyouonline.com
  │
  ├─► Enters @handle in @ Line
  │     │
  │     ├─► If Taken ──► Direct routes to public Youniverse (<handle>.itsyouonline.com)
  │     └─► If Free  ──► Enters Reservation Flow
  │
  ├─► Enters Email ──► Sends 6-digit cryptographic verification code
  │
  ├─► Atom Dialogue Overlay streams: "Hey. I'm Atom. I was here before you clicked anything."
  │
  └─► Code verified ──► Generates session JWT + sets HttpOnly cookie ──► Enters Homeverse
```

### 5.2 The Oracle Tourniquet Protocol
1. **Stage 1 (Strategic Discovery):** Iterative questioning to isolate the exact business pain point.
2. **Stage 2 (Squad Prescription):** Oracle selects 2–4 specialized agents from the 26-agent Nexus platoon.
3. **Stage 3 (Taking Action):** Calls `confirmSquad`, opens a project in NotNotes, and dispatches agents.
4. **Stage 4 (Compilation):** Calls `compileArtifact` to produce the final deliverable.
5. **Stage 5 (Memory Archival):** With user approval, Atom commits the record to the permanent Books OS ledger.

### 5.3 Weaver Studio & Sovereign Applet Model
- **Interactive Generative Canvas:** Allows users to describe or modify their UI in real time.
- **WeaverSandbox Isolation:** Renders dynamic JSX/React components inside an isolated iframe sandbox via postMessage protocol.
- **Persistence Boundary:** User-generated widgets stage in NotNotes and save to the Youniverse database boundary, preventing global code pollution.

---

## 6. SECURITY, PERSISTENCE & DATA BOUNDARIES

### 6.1 Database Authority (PostgreSQL / Neon)
- **Authoritative Tables:** `owner_accounts`, `youniverse_identities`, `youniverse_owner_memberships`, `sessions`, `handoff_tokens`, `genesis_award`, `notnotes_projects`, `notnotes_notes`, `weaver_widgets`.
- **Zero Client Trust:** LocalStorage, query parameters, and client cookies are never trusted for entitlement or ownership without server validation.

### 6.2 Authentication & Token Flow
- **Session Tokens:** Signed HS256/RS256 JWTs verifying `sub`, `email`, `youniverseId`, and `role`.
- **Cross-Domain Handoff:** Single-use, atomic cryptographic handoff tokens (120-second TTL) exchangeable at `<handle>.itsyouonline.com/api/v1/auth/verify`.
- **Security Middlewares:** `verifyJwt.js` and `serverlessAuth.ts` enforce identity parity.

---

## 7. COMMERCIAL MODEL & LAUNCH SPECIFICATIONS

### 7.1 Free Sovereign Tier (Homeverse)
- Exactly one (1) free Youniverse per verified human email.
- Full access to Portals OS desktop, Atom companion, offline Books OS local vault, and community radio.

### 7.2 Founding Membership Tiers
| Tier | Level | Price (one-time, USD) | Seats | Youniverse claims (total) |
|---|---|---|---|---|
| Founding Angel | 1 | $100 | 700 | 1 (standard free claim) |
| Founding Archangel | 2 | $250 | 200 | 4 (standard + 3 bonus) |
| Founding Cherubim | 3 | $500 | 100 | 11 (standard + 10 bonus) |
| **Total** | — | — | **1,000** | Homeverse free for everyone |

Source of truth: `lib/foundingTiersCatalog.ts` (display and commercial terms), `lib/foundingTiersServer.ts` (verified Stripe catalog) and `db/migrations/020_founding_generation_inventory.sql` (seat caps).

- One-time payment, lifetime membership, no renewals, no equity, non-transferable. The founding program is capped at 1,000 memberships; a tier closes when its seats are taken.
- Benefits are limited to verified capabilities (see §15.2).
- Integrated via Stripe webhooks with idempotent reconciliation.

### 7.3 Genesis 001
- **Designation:** "First Person in the Youniverse".
- **Rule:** Singleton physical database lock (`award_slot = 'genesis_001'`).
- Non-purchasable, non-transferable, awarded strictly to the first verified production claim.

---

## 8. IDENTITY ARCHITECTURE (§14)

### 8.1 Nine Identity Types

| # | Identity | Description |
|---|---|---|
| 1 | **Human** | The biological person. The ultimate continuity root. |
| 2 | **Human Continuity Identity** | The verified, persistent record of the human across time. Owned by the human, not by any Youniverse. |
| 3 | **ONEAI Continuity** | The AI presence that persists with the human identity across all authorized Youniverses. |
| 4 | **Youniverse Identity** | A specific sovereign domain and operating environment (`<handle>.itsyouonline.com`). |
| 5 | **Owner Account** | The verified authentication credential that maps a human to one or more Youniverses (`public.owner_accounts`). |
| 6 | **Provisional Owner** | A claimed-but-unverified handle holder. Not the same as an authenticated owner session. |
| 7 | **Atom** | The enduring familiar presence that travels with the human — not a separate human identity. |
| 8 | **Sovereign Agent** | An independent agent with its own Youniverse (`<agent>.itsyouonline.com`). Not an unrestricted owner. |
| 9 | **Device Identity** | A trusted device associated with a human identity. Independently authenticated and revocable. |

### 8.2 Core Identity Principles

- **Authentication ≠ Authorization.** A valid session is not universal ownership authority.
- **Email match ≠ Ownership.** Matching email addresses alone must not establish ownership.
- **Provisional ≠ Authenticated.** A provisional owner is not an authenticated owner.
- **Historical ≠ Current.** Historical ownership is not automatically current authorization.
- **Server-authoritative.** Client-side state is never proof of ownership. The backend must independently verify: session validity, identity, requested Youniverse, owner/operator relationship, granted capabilities, permissions, and revocation status.
- **Domain isolation.** Separate identity and authorization boundaries must be preserved across domains.

---

## 9. AUTHENTICATION & SECURITY (§15)

### 9.1 Trust Model

The system assumes:
- Browsers are **untrusted**; clients can modify local state.
- Domains can be accessed directly — public Youniverses are intentionally public.
- Owner capabilities are **privileged** and require explicit authorization.
- Agents require explicit authorization per operation.
- Devices can be **lost or stolen** — device trust is independently revocable.
- AI providers are **replaceable infrastructure**.
- Cross-domain requests require **explicit trust grants**.

### 9.2 Session & Handoff Requirements

| Principle | Requirement |
|---|---|
| Short-lived tokens | Handoff tokens expire (120s TTL) |
| Single-use | Each token consumed exactly once |
| Audience-scoped | Verified against intended recipient |
| Fail-closed | Invalid token = no access, no fallback |
| Server-validated | No client-side token self-verification |
| Explicit session establishment | Handoff success → new owner session, not direct token re-use |

**Critical distinctions:**
- Email verification ≠ authenticated owner session.
- Provisional claim ≠ verified ownership.
- Valid session for Youniverse A ≠ automatic authorization for Youniverse B.

### 9.3 Device & Private Continuity

- Device trust independently authenticated and revocable.
- NFC must not bypass normal authentication flows.
- Private ONEAI memory must never become public merely because the associated Youniverse is public.
- Human continuity identity and archival records require their own independent privacy controls.

---

## 10. PERSISTENCE & DATA SOVEREIGNTY (§16)

### 10.1 What May Live in LocalStorage

| Allowed | Prohibited |
|---|---|
| Temporary UI state | Ownership proof |
| Cached display state | Identity claims |
| Local preferences | Private memory |
| Offline convenience data | Financial authority |
| Non-authoritative app state | Entitlement assertions |

### 10.2 Database Authority

- **Neon PostgreSQL** is the established canonical database direction.
- Exact deployed schema, migration history, and table ownership must be verified against the **live Neon environment** — not repository migration files.
- Repository files do not establish live production state.
- Architecture must avoid split-brain persistence.
- No database technology may be introduced because an old document describes it as implemented.

### 10.3 Persistence Hierarchy

```text
HUMAN IDENTITY
      │
      ▼
ONEAI CONTINUITY
      │
      ▼
AUTHORIZED ACCESS
      │
      ▼
YOUNIVERSE BACKEND (Neon)
      │
      ├── Identity relationships
      ├── Ownership & authorization
      ├── Configuration
      ├── Applications
      ├── NotNotes
      ├── Agent relationships
      ├── Device trust
      ├── ONEAI access & context
      └── Memory & archival interfaces
```

---

## 11. AI PROVIDER ABSTRACTION (§17)

ONEAI must not be hard-coded to any single AI provider.

```text
         ONEAI
           │
           ▼
    PROVIDER LAYER
           │
  ┌────────┼────────┐
  ▼        ▼        ▼
LOCAL    CLOUD    OTHER
  AI       AI   PROVIDERS
```

- The provider layer is **replaceable infrastructure**.
- User identity, continuity, memory, and historical record remain stable across model changes.
- Provider changes must not silently alter human identity or erase the continuity record.

---

## 12. COMMUNICATION & SERVICE BOUNDARIES (§18)

- Architecture must not rely on browser-local mechanisms (Zustand, postMessage, local event buses) as the **sole** cross-domain integration strategy.
- These mechanisms remain useful **within** their appropriate domain boundaries.
- Cross-domain and cross-service operations must use **explicit, authenticated service boundaries**.

**Entities requiring explicit authenticated communication:**

| Source | Target | Required |
|---|---|---|
| ONEAI / Atom | Oracle, Weaver, Nexus | Authenticated service call |
| NotNotes | Books OS | User-approved archival commit |
| Sovereign agents | Youniverse backends | Scoped authorization per operation |
| Any service | Device services | Independent device trust verification |

Each interaction must respect relevant identity, authorization, and privacy boundaries.

---

## 13. DOMAIN TOPOLOGY (§19)

```text
itsyouonline.com
    ├── @ Identity Line
    ├── Identity discovery
    ├── Claim and onboarding flow
    └── Ecosystem gateway

<person>.itsyouonline.com
    ├── Personal Youniverse
    ├── Public Face (unauthenticated)
    ├── Owner Face (authenticated Portals OS)
    └── Cross-domain auth handoff endpoint

<agent>.itsyouonline.com
    └── Sovereign Agent Youniverse

atom.itsyouonline.com
    └── Atom's own sovereign Youniverse (non-claimable)

books.itsyouonline.com
    ├── Books OS — The Younique Archives
    └── 80-year durable historical record
```

The topology is part of the **identity and sovereignty architecture**, not merely a URL collection. Existing production domains and routing behavior must be preserved unless an explicitly approved change requires modification.

---

## 14. ENTRY EXPERIENCE & ONBOARDING (§20)

### 14.1 UX Principles

- Minimal front door — the central interaction is the **@ Line**.
- User does not type the `@` symbol.
- Human-readable identity, not URL slugs or technical identifiers.
- Ghost typeahead for instant identity resolution.
- No unnecessary dropdowns.
- Portal transition: `@` shatter animation → pulsing `@` → Youniverse entry.

### 14.2 Identity States

| State | Description |
|---|---|
| `WELCOME_ATOM` | Atom's first dialogue — "I was here before you clicked anything." |
| `WEAVER_INTRO` | Environment builder introduction |
| `ORACLE_NEXUS` | Tactical guide orientation |
| `ECOSYSTEM_HUBS` | Community and tools overview |
| `PROVISIONAL_OWNER` | Handle claimed, not yet verified — UI must not represent as fully authenticated |
| `PORTAL_TRANSITION` | Verified session → Youniverse entry animation |

**Rule:** The first interaction must make the Youniverse feel **inhabited**, not empty. Atom is the familiar first presence.

---

## 15. COMMERCIAL MODEL (§21) — Complete Specification

### 15.1 Homeverse (Free Sovereign Tier)

- The **first** Homeverse is free.
- The owner may relinquish it and claim a clean replacement under Homeverse lifecycle rules.
- The simple rule "one email = one free Youniverse forever" is **insufficient** as the governing lifecycle policy.
- Full commercial rules must reconcile: human-level identity, Homeverse replacement, relinquishment, additional Youniverses, ownership verification, and paid offerings.
- Exact commercial rules for additional Youniverses remain subject to explicit product decisions (**unresolved**).

### 15.2 Founding Membership Tiers

| Tier | Level | Price (one-time, USD) | Seats | Youniverse claims (total) |
|---|---|---|---|---|
| Founding Angel | 1 | $100 | 700 | 1 (standard free claim) |
| Founding Archangel | 2 | $250 | 200 | 4 (standard + 3 bonus) |
| Founding Cherubim | 3 | $500 | 100 | 11 (standard + 10 bonus) |
| **Total** | — | — | **1,000** | Homeverse free for everyone |

Source of truth: `lib/foundingTiersCatalog.ts` (display and commercial terms), `lib/foundingTiersServer.ts` (verified Stripe catalog) and `db/migrations/020_founding_generation_inventory.sql` (seat caps).

A real **product purchase** — not a donation, investment, or promise of future capabilities.

**Included at purchase (verified capabilities only):**
- Claimed personal Youniverse identity + personal subdomain
- Working Portals OS access
- Available creation and AI features at time of purchase
- Founding recognition status
- Founder onboarding and direct feedback channel

**Explicitly excluded from representation:**
- Unfinished Nexus agents
- Unreleased Books OS capabilities
- Unverified integrations

> [!IMPORTANT] Founding Youniverse is distinct from 247 TraderPass.

### 15.3 Genesis 001 — Complete Specification

| Property | Value |
|---|---|
| Designation | "First Person of the Youniverse" |
| Purchasable | ❌ No |
| Transferable | ❌ No |
| Award trigger | First successfully completed + verified Production Youniverse claim after Founding Angels setup |
| DB enforcement | Singleton lock — `award_slot = 'genesis_001'` |
| Preview/Dev allocation | ❌ Strictly prohibited |
| Production boundary | Explicit Production-only authorization check required |

Genesis 001 and Founding Angels are **immediate launch priorities**. The broader ONEAI and 80-year archive roadmap must not block this launch path.

---

## 16. BOOKS OS / PORTALS OS BOUNDARY (§22)

| System | Location | Responsibility |
|---|---|---|
| **Portals OS** | `<handle>.itsyouonline.com` | Operating environment for the Youniverse |
| **NotNotes** | Inside Portals OS | Working memory — staging ground for active work |
| **Books OS** | `books.itsyouonline.com` | Durable long-term archive — The Younique Archives |
| **ONEAI** | Continuity layer | Interacts with the archive; does not own Books OS |
| **Oracle** | Tactical layer | May produce work eligible for archival; does not own Books OS |

**Rule:** Books OS must not be recreated inside Portals-OS as a replacement application. The integration must preserve these distinctions.

---

## 17. IMPLEMENTATION & MIGRATION PRINCIPLES (§23)

### 17.1 Component Classification

Every existing component must be classified:

| Classification | Meaning |
|---|---|
| **KEEP** | Correct and production-ready as-is |
| **ADAPT** | Correct concept, needs targeted remediation |
| **REPLACE** | Concept is correct, implementation must be rewritten |
| **RETIRE** | No longer needed in target architecture |
| **INVESTIGATE** | Unknown status — requires inspection before decision |

Domains to classify: identity & routing, owner auth, sessions & handoff, public/owner face, ONEAI & Atom, Oracle, Nexus, Weaver, NotNotes, Books OS integration, DB schemas, migrations, device trust, agent comms, deployment config.

### 17.2 Anti-Patterns (Explicit Prohibitions)

- v1.5 implementation-status claims are **historical evidence**, not current production certification.
- Prisma persistence claims, identity-scoped NotNotes claims, completed-phase declarations from v1.5 must be verified against the live branch, code, DB, deployment, and tests.
- A previously reported implementation is **not** proof of present functionality.

### 17.3 Development Sequence

1. Confirm branch, commit, and working-tree state.
2. Inspect existing implementation.
3. Identify architectural drift.
4. Classify existing components.
5. Define target contract.
6. Review and approve design.
7. Implement a narrow vertical slice.
8. Run targeted tests.
9. Validate complete relevant suite.
10. Review the diff.
11. Commit only approved changes.
12. Deploy and verify production behavior.

**No broad rewrite substitutes for evidence-based remediation.**

---

## 18. ARCHITECTURAL ROADMAP (§24)

| Area | Status |
|---|---|
| ItsYouOnline gateway & identity discovery | Foundation exists; production state requires verification |
| Youniverse identity & routing | Foundation exists; security behavior requires verification |
| Public Face | Foundation exists; server-authoritative access must be verified |
| Owner Face | Foundation exists; complete owner authorization must be verified |
| Portals OS | Existing operating interface; capability maturity requires verification |
| ONEAI human continuity identity | Approved architecture; implementation requires design + verification |
| Atom continuity | Approved architecture; implementation requires design + verification |
| Human-to-multiple-Youniverse authorization | Approved architecture; requires explicit contract + verification |
| Homeverse lifecycle | Approved direction; lifecycle rules require implementation design |
| Oracle | Existing conceptual + implementation foundation; capabilities require verification |
| Weaver | Existing foundation; security and runtime behavior require verification |
| Nexus | Approved architecture; actual agent execution requires verification |
| Sovereign agents | Approved architecture; each agent's operational maturity must be verified |
| NotNotes | Working-memory architecture; persistence + ownership must be verified |
| Books OS / Younique Archives | Approved long-term archive; durable continuity implementation requires design |
| Twelve temporal archive levels | **Approved architecture** |
| AI provider abstraction | Future requirement |
| Offline ONEAI | Future requirement |
| Device trust and NFC | Future requirement |
| Cross-device continuity | Future requirement |
| Youniverse transfer & marketplace | Future direction; commercial and legal rules unresolved |

### 18.1 ONEAI Continuity Implementation Sequence

| Phase | Scope |
|---|---|
| **Phase 1** | Human Continuity Identity Contract — define all 9 identity types and relationships |
| **Phase 2** | Verified Identity & Authorization Vertical Slice — one human, multiple Youniverses, isolated auth |
| **Phase 3** | Durable Continuity Foundation — minimum persistent human-level record |
| **Phase 4** | Atom Continuity — persistent presence across authorized environments |
| **Phase 5** | Daily Life Archive — durable archival capture with user control |
| **Phase 6** | Temporal Synthesis — twelve temporal periods, non-destructive synthesis |
| **Phase 7** | Books OS Integration — connect continuity/archive while preserving Books OS independence |
| **Phase 8** | Device & Offline Continuity — provider-independent, offline-capable, cross-device ONEAI |

> [!CAUTION] These phases document intended capability progression — they are not a declaration that any phase has been implemented.

---

## 19. UNRESOLVED ARCHITECTURAL DECISIONS (§25)

The following require explicit product/design decisions. Must not be silently resolved by an implementation agent.

| # | Decision | Domain |
|---|---|---|
| 1 | Human identity enrollment — exact canonical creation + recovery mechanism | Identity |
| 2 | ONEAI identity persistence — precise DB representation + lifecycle | Persistence |
| 3 | Atom execution model — how enduring presence is implemented across Youniverses + providers | Continuity |
| 4 | Cross-Youniverse memory permissions — what information travels where, under what user controls | Privacy |
| 5 | Homeverse replacement policy — relinquishment, availability, replacement, commercial restrictions | Commercial |
| 6 | Additional Youniverse pricing — exact rules for paid additional Youniverses | Commercial |
| 7 | Ownership transfer — exact transfer boundaries for handles, instances, brands, assets, accounts, data | Legal |
| 8 | Youniverse marketplace — valuation, listing, transfer, fee structure | Commercial |
| 9 | Books OS taxonomy — resolve conflicting tower/shelf structures (14×20×10 vs 14×30×10) | Architecture |
| 10 | Archive capture policy — what is auto-captured vs. user-confirmed; how ordinary life is represented | UX/Privacy |
| 11 | Archive retention & legacy — long-term retention, succession, posthumous access | Legal |
| 12 | Provider migration — how models/providers are replaced without losing continuity | Infrastructure |
| 13 | Offline synchronization — conflict resolution + authorization when devices reconnect | Infrastructure |
| 14 | Agent sovereignty — exact identity, deployment, ownership, lifecycle rules for agent Youniverses | Architecture |

---

## 20. FUNDAMENTAL SECURITY & PRIVACY PRINCIPLES (§26)

These principles are **mandatory and non-negotiable:**

```
Human identity ≠ Youniverse identity
Authentication ≠ Authorization
Session ≠ Universal ownership authority
Public visibility ≠ Private access
Youniverse ownership ≠ Youniverse operation
Device ≠ Human identity
AI provider ≠ ONEAI
Atom's presence ≠ Separate human continuity identity
Agent ≠ Unrestricted owner
User-generated applet ≠ Platform-owned artifact
NotNotes ≠ Books OS
Summary ≠ Original historical record
AI inference ≠ Verified fact
LocalStorage ≠ Authoritative persistence
Migration file ≠ Proof of live database migration
Passing build ≠ Proof of production readiness
```

- Sensitive operations must be authorized **server-side**.
- Private memory remains private unless the human **explicitly** authorizes disclosure.
- The human retains control over their identity, continuity, memory, and Youniverse relationships.

---

## 21. ARCHITECTURAL NORTH STAR (§27)

```text
                         HUMAN
                           │
                           ▼
                    HUMAN IDENTITY
                           │
                           ▼
                 ONEAI / ATOM CONTINUITY
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
           HOMEVERSE   YOUNIVERSE B  YOUNIVERSE C
              │            │            │
          ┌───┴───┐    ┌───┴───┐    ┌───┴───┐
          ▼       ▼    ▼       ▼    ▼       ▼
        PUBLIC  OWNER PUBLIC  OWNER PUBLIC  OWNER
                  │
                  ▼
             PORTALS OS
                  │
       ┌──────────┼──────────┐
       ▼          ▼          ▼
     ORACLE     WEAVER     NEXUS
       │          │          │
       ▼          ▼          ▼
    DIAGNOSIS  ENVIRONMENT  AGENTS
                BUILDING       │
                               ▼
                          DELIVERABLES
                               │
                               ▼
                            NOTNOTES
                               │
                               ▼
                           USER REVIEW
                               │
                               ▼
                       APPROVED RECORDS
                               │
                               ▼
                      BOOKS OS / YOUNIQUE
                           ARCHIVES
                               │
                               ▼
                      80-YEAR HUMAN HISTORY
```

**Across the entire architecture:**
- ONEAI remains with the human.
- Atom is the enduring familiar presence.
- Each Youniverse retains its own identity and authorization boundaries.
- Portals OS provides the operating environment.
- Oracle determines what should happen.
- Weaver shapes the environment.
- Nexus coordinates progression and agents.
- Sovereign agents perform specialized work.
- NotNotes holds working material.
- Books OS preserves the long-term record.
- ItsYouOnline provides the gateway and identity layer.
- AI providers remain replaceable infrastructure.

---

## 22. THE FUNDAMENTAL PRINCIPLE (§28)

> **The human is the continuity root.**

The Youniverse belongs to the person. ONEAI belongs with the person. Atom travels with the person.

A person may have multiple Youniverses without fragmenting their identity or continuity. Each Youniverse maintains its own sovereignty, ownership, and authorization boundaries.

No individual application, device, AI provider, database, or Youniverse may silently become the owner of the entire human ecosystem.

---

**ONE HUMAN. ONE INSTANCE. EIGHTY YEARS OF CONTINUITY.**

*First friend, till the end.*

---

## 23. RELEASE CRITERIA & VERIFICATION CHECKLIST

- [x] All references to core companion updated from legacy "ONE" to **Atom**.
- [x] Standalone, transferable package available in `packages/atom/` and `atom-package.zip`.
- [x] Canonical Architecture v2.0 synchronized and authoritative across documentation.
- [x] TypeScript builds passing with 0 errors (`npm run typecheck`).
- [x] Multi-Youniverse Creator ownership migrations (011) tested and constraint-enforced.
- [x] Production gating prevents non-production allocations of Genesis 001.
- [ ] Identity component classification audit (KEEP/ADAPT/REPLACE/RETIRE/INVESTIGATE) complete.
- [ ] 14 unresolved architectural decisions assigned to explicit product decisions.
- [ ] Books OS taxonomy discrepancy (14×20×10 vs 14×30×10) formally resolved.
- [ ] Homeverse replacement lifecycle policy finalized.
- [ ] Live Neon schema verified against migration 011 definitions.
