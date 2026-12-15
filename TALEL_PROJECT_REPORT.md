# TALEL Project Report

**Report date:** 2026-11-28  
**Scope:** Current workspace architecture, user and marketplace flows, implementation gaps, and recommended next steps.  
**Review type:** Source/document review plus a local development login and migration smoke test. No provider, staging database, production domain, or CI workflow was exercised.

**Current-state update (2026-12-14):** Order records now preserve accepted offers only. Fulfillment status/timeline tracking and order cancellation routes have been removed from both server implementations and the three portal apps; the accompanying migrations define removal of their stored fields/events when applied.

## 1. Executive summary

TALEL is a multi-application spare-parts marketplace with four browser applications backed by one intended shared API. The current target backend is `server1.1/`; `server/` is an older backend retained for compatibility and maintenance. PostgreSQL and Prisma are the persistence layer.

The workspace contains a substantial unified identity and authentication implementation: a central Auth application, Client/Seller/Host roles, email and phone verification, password-based normal sign-in, authorization-code SSO with PKCE, per-application sessions, account recovery, Seller onboarding, Host moderation, and marketplace APIs. A one-port local gateway is available at `localhost:3000`; after password authentication, the API role determines the workspace. SMS phone verification is an optional post-registration step that users can skip; SMS remains part of SMS-dependent recovery and sensitive actions, but is not required on normal login. Focused mocked backend tests now exercise direct SSO session creation without SMS configuration; no real-account login was attempted. All five current migrations have now applied to guarded local dev and test databases. The implementation is **not production-ready**: SMS/email providers and production routing are not configured, restored-staging migration remains unverified, the updated CI workflow has not yet had a remote run, and some lifecycle requirements lack required business records or retention controls.

There is also a repository delivery risk: many current identity files are untracked and many existing files are modified. The latest Git commit shown in this workspace is `81a377e` from 2026-11-17, so the full current implementation is not represented by that commit. Preserve the current worktree and establish a reviewed commit before treating it as a reproducible release candidate.

## 2. Architecture at a glance

| Component | Current responsibility | Technology / location |
|---|---|---|
| Auth | Registration, verification, sign-in, recovery, central SSO session and sensitive account actions | React/Vite, `auth/` |
| Client | Marketplace requests, offers, orders, messages, notifications and profile | React/Vite, `client/` |
| Seller | Seller onboarding/status, business profile, offers, orders, inventory and messages | React/Vite, `seller/` |
| Admin / Host | User and Seller review, moderation, marketplace oversight and settings | React/Vite, `admin/` |
| Shared API | Identity/authentication, authorization, marketplace and Host routes | Express/TypeScript, `server1.1/` |
| Local one-port gateway | Routes browser paths to Auth, Client, Seller, Host/Admin and the API | Node HTTP/WebSocket proxy in `scripts/` |
| Data | Identity, profiles, marketplace records, sessions, challenges, audit and outbox | PostgreSQL, Prisma schema/migrations in `server1.1/prisma/` |
| Legacy API | Older marketplace API and schema retained for maintenance | `server/` |
| Production routing example | Routes four app domains to the one shared API while keeping browser cookies host-only | Nginx template in `deploy/nginx/` |

`npm run dev:all` exposes one local browser origin, `http://localhost:3000`: Auth is `/`, Client is `/client/`, Seller is `/seller/`, Host/Admin is `/admin/`, and `/api/v1/` reaches the shared API. The API and four Vite servers run as loopback-only upstreams. Individual app development commands remain available. Production is still designed around the four proposed subdomains, with each app's `/api/v1` path proxied to the same backend. The template is a deployment starting point, not proof that DNS, TLS, network policy, or production hosting is configured.

```mermaid
flowchart LR
  Auth[Auth app] -->|same-origin /api/v1| API[server1.1 shared API]
  Client[Client app] -->|same-origin /api/v1| API
  Seller[Seller app] -->|same-origin /api/v1| API
  Admin[Admin / Host app] -->|same-origin /api/v1| API
  API --> DB[(PostgreSQL / Prisma)]
  API --> Outbox[Notification outbox]
  Outbox --> SMS[SMS adapter - not configured]
  Outbox --> Email[Email adapter - not configured]
  API --> Docs[Private Seller document storage]
```

### Identity and sign-in flow

Each identity is intended to have exactly one permanent role: `CLIENT`, `SELLER`, or `HOST`. Public registration creates Client or Seller identities; Host creation is controlled separately. Seller identity activation and Seller business approval are separate. Seller commercial routes require an approved Seller profile. The schema contains separate credentials, role assignment, client/seller profile, central SSO session, app session, challenge, device, recovery, closure, appeal, notification-outbox and audit records.

```mermaid
sequenceDiagram
  participant U as User
  participant W as Client / Seller / Admin app
  participant A as Auth app
  participant S as server1.1 API
  participant D as PostgreSQL
  U->>W: Open a protected workspace
  W->>A: Redirect with state and PKCE parameters
  A->>S: Password login
  S->>D: Check identity, role and credential
  S-->>A: Create SMS challenge
  A->>S: Submit one-time SMS code
  S->>D: Verify and consume challenge; establish central session
  A-->>W: Redirect with one-time authorization code
  W->>S: Exchange code, verifier, state and nonce through its own origin
  S->>D: Validate code and role; create app session linked to SSO session
  S-->>W: Host-only application cookie
```

The central session and each application session are distinct. Cookies are intended to be host-only, HTTP-only, secure in production and scoped to `/api/v1`; the app-origin proxy is what lets one backend issue the right host-only cookie for each application. Session inactivity is refreshed through explicit trusted-input activity endpoints, rather than every protected read. The proposal uses 30-day inactivity and 90-day absolute limits.

### Marketplace flow

1. A Client publishes a spare-part request with vehicle and part details.
2. Eligible Sellers browse open requests and submit offers.
3. The Client compares offers and accepts one.
4. Acceptance creates an order; Seller and Client update fulfillment through the order lifecycle.
5. Messaging, notifications and private Seller verification documents support the transaction.
6. Host reviews Seller documents/status, manages users and oversees marketplace records.

The current system models order values and order status. It does **not** implement or claim payment collection, escrow, commissions, refunds, or payouts.

## 3. What is present in the current implementation

- Central Auth and workspace SSO integrations, with exact callback allowlists, PKCE S256, one-time codes, state checks and nonce binding.
- Scrypt password hashes, opaque session tokens with hashes stored in PostgreSQL, password-based normal sign-in, and fail-closed behavior when the database/session service is unavailable. SMS phone verification is optional after registration; SMS remains on recovery and sensitive-action paths that require it.
- Email/phone verification, password reset, contact change, sensitive-action reauthentication, lost-phone request and Host review, session listing/revocation, global logout, and Host emergency recovery using two distinct Ed25519 signing keys.
- One-port local entry through `npm run dev:all`: central Auth at `/`, role workspaces at `/client/`, `/seller/`, and `/admin/`, with the role taken from the authenticated API response. Workspace callbacks are path-specific; an existing central session resumes the SSO exchange without another login prompt.
- Flow tracing after the sign-in smoke found that workspace guards could redirect directly to Auth without initiating SSO, leaving no app-specific session after direct login. Client, Seller and Admin guards now start the PKCE authorize flow when the app session is missing; their three builds and frontend test suites pass after the fix.
- Client/Seller profiles, Seller document uploads and review, expanded Seller verification states, marketplace request/offer/order routes, inventory, conversations, notifications and Host oversight.
- Account restrictions, suspensions, appeals, Client/Seller closure workflows and audit-event records.
- A seven-day pending-registration expiry worker closes unverified identities, releases their unverified identifiers, removes password hashes/history, expires associated challenges and unsent outbox work, and preserves the audit event. Three focused tests now cover expiry, concurrent activation, and 30-day identifier release.
- Notification outbox and replaceable provider adapters. The outbox records provider acceptance, which is not the same as confirmed SMS or email delivery.
- Private local document storage, signature/type checks and opaque document keys. Production-grade shared storage and document scanning are not present.
- Legacy `server/` is still present. The root README marks `server1.1/` as the target and `server/` as legacy-only; both have separate Prisma schemas and migration histories.

## 4. Bugs, gaps and risks

Severity refers to the effect on a reliable release, not a claim that an exploit has been demonstrated.

| Priority | Finding | Impact and evidence |
|---|---|---|
| **P1 — release gate** | **The corrected CI workflow has not yet been run by GitHub Actions.** | [`.github/workflows/ci.yml`](.github/workflows/ci.yml) now targets `server1.1/`, provisions an isolated PostgreSQL 17 test database with separate migration/runtime roles, runs schema generation, typecheck, backend unit/integration tests and build, and includes Auth, Client, Seller and Admin frontend tests/builds. A successful remote run is still needed to verify runner setup and integration permissions. |
| **P1 — release blocker** | **Database rollout is verified only on guarded local dev/test databases.** | All five current migrations apply to both local databases after the enum-owner correction and the mapping migration DDL-order fix; the PostgreSQL integration suite passes 7 tests against the dedicated test database. Restored-staging migration, rollback/restore drill and production data review remain outstanding. A verified ACL-restricted dev backup exists; no staging/production DB was accessed. See [implementation status](TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md). |
| **P1 — release blocker** | **Real authentication delivery is not configured.** | No SMS or email provider is selected or provisioned. Email activation requires email provider settings; SMS phone verification is optional, while SMS-dependent recovery and sensitive-action flows require SMS provider settings. Production delivery, monitoring and operational ownership still need configuration. Provider delivery-status callbacks/polling are absent. |
| **P1 — release blocker** | **App-domain SSO and host-only cookies are not operationally proven.** | The Nginx template and app code are present, but DNS, TLS, proxy trust, API network restrictions and live browser flows across the four origins are unverified. The cookie security guarantee depends on deploying the same-origin API proxy correctly. |
| **P1 — policy gap** | **Lost-phone proof does not yet meet the independent-evidence requirement.** | The current status describes an email proof plus Host review and an evidence summary. The specification requires independent identity evidence and secure evidence handling. Design and implement that evidence process before enabling recovery in production. |
| **P1 — policy gap** | **Closure cannot verify all required blockers.** | Current records do not model disputes, outstanding financial obligations or all pending financial transactions. Client closure checks only the relevant marketplace/support records that exist; Seller closure uses Host coordination for active orders. The system cannot establish that every policy blocker is clear. |
| **P1 — lifecycle gap** | **Automatic identifier release has no retention/hold gate.** | `pending-registration-worker.ts` releases expired `ReservedIdentifier` rows and clears due closed-account identifier reservations. There is no visible legal/security/financial hold model for delaying release. The approved policy allows release after 30 days only when no such restriction applies; the implementation needs a hold condition before production. |
| **P1 — delivery risk** | **The current identity work is not committed as a reproducible change set.** | `git status` shows numerous modified files and untracked identity source, migrations, tests, Auth app and deployment files. The latest commit shown was `81a377e` (2026-11-17). A clean reviewed commit/branch is required before another developer or CI can reliably reproduce the current workspace state. |
| **P2 — scale/security** | **Rate limits are process-local.** | [`server1.1/src/auth/rate-limit.ts`](server1.1/src/auth/rate-limit.ts) stores limits in process memory. Limits reset on restart and are not shared by multiple API replicas. Keep a single-instance limit or move enforcement to a shared gateway/store before scaling. |
| **P2 — sensitive data** | **Seller documents use local disk without production safeguards.** | [`server1.1/README.md`](server1.1/README.md) notes that local files are not shared across replicas or an object-store backup. Production still needs encrypted durable storage, backup/restore tests, malware scanning/quarantine, access monitoring and retention procedures. |
| **P2 — policy/open decision** | **Retention and anonymization rules remain incomplete.** | No legal retention durations are defined, and closing an identity does not by itself establish the retention/anonymization schedule for profile, order, message, document, recovery and audit data. The 30-day identifier release is only one part of data retention. |
| **P2 — legacy hazard** | **Old direct-login/register components remain in the frontend tree.** | For example, Seller `LoginPage` and `RegisterPage` still reference old `/auth/login` and `/auth/register` endpoints, while current `seller/src/App.tsx` redirects through central SSO. These components appear unused in the current router, but can confuse future edits and must not be reconnected without migrating them to central Auth. |
| **P2 — demo-data risk** | **Mock datasets remain imported by frontend stores and some Seller pages.** | Client, Seller and Admin Zustand stores initialize many entities from `data/mockData.ts`; several Seller views still import mock categories. Confirm each production route replaces or suppresses demo data and that failed API loads never look like successful real marketplace results. |
| **P2 — reporting scope** | **“Transactions” are not payments.** | Admin screens can display order values and order statuses, but there is no payment processor or financial ledger. Keep labels and reports explicit that these are order amounts, not collected revenue or completed payouts. |
| **P2 — build reproducibility** | **Native Prisma API build has a recorded Windows file-lock failure.** | The implementation status records that `prisma generate`/package build hit `EPERM` while replacing the Windows query engine DLL. TypeScript compile passed separately, but a clean package build remains unverified on this machine. Resolve the file lock and include the target API build in CI. |
| **P3 — documentation drift** | **Older audit documents describe the pre-SSO implementation.** | `TALEL_IDENTITY_AUTH_SECURITY_AUDIT.md` is explicitly a 2026-11-22 pre-implementation baseline, and older remediation notes describe `seller/server` as the shared backend. Keep them labelled historical and use this report plus the dated implementation status for current state. |

## 5. Verification evidence and limits

The latest local verification recorded in [TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md](TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md), dated 2026-11-28, reports:

- After the policy update, the full `server1.1` API suite passed 279 tests across 40 files, including password-based session creation and retired-endpoint checks. The PostgreSQL integration suite passed 7 tests.
- Frontend tests passing: Auth 8, Client 29, Seller 2 and Admin 4 (43 total).
- 29 Client tests passing.
- TypeScript no-emit/build compiles and Prisma schema validation passing.
- Auth, Client, Seller and Admin frontend builds passing in the latest local verification.
- `git diff --check` passing with line-ending normalization warnings.

The full API suite, backend TypeScript no-emit check, focused health tests, all four frontend test/build commands, and Auth production build were run locally through 2026-11-28. Dev and test migration deployment succeeded, and the PostgreSQL integration suite passed 7 tests. The CI workflow has been updated to cover `server1.1/` and all four frontends, but no GitHub Actions run has been observed. There is no full cross-origin browser SSO run, provider delivery run, backup restoration drill or production readiness review recorded. No production systems were contacted.

On 2026-11-28, the updated `server1.1` suite passed 279 tests across 40 files, the PostgreSQL integration suite passed 7 tests, and the Auth suite passed 8 tests; Auth production build and a direct backend TypeScript no-emit check passed. The backend `npm run typecheck` command could not complete Prisma generation because the Windows query-engine DLL was locked by the running local development process. The new backend route verifies the password, creates the central SSO session, records a success audit, and returns the role without relying on SMS. Auth enables normal sign-in when the authentication capability endpoint is reachable even when SMS is unconfigured; registration requires email activation, while SMS phone verification can be skipped and completed later. Password recovery requires email. A refreshed live Auth page showed the updated password sign-in copy and an enabled button with SMS still unconfigured; no credentials were submitted, so successful real-account login remains unverified. The older live smoke that returned `503 SMS_UNAVAILABLE` occurred before this policy update. Provider delivery, cross-app SSO, staging migration and production interaction remain unverified. Client and Seller role choices render, with Seller business fields, and public Host registration is excluded. Read-only gateway checks returned HTTP 200 for Auth, Client, Seller and Admin; API capabilities report both providers unconfigured and readiness returns `200 {"status":"ready","checks":{"database":"ok"}}`. All five auth migrations are applied to local dev and test. A read-only preflight found no role/profile, normalized-phone, or Seller document uniqueness conflicts. The foundation migration applied and revoked 21 prior sessions. The Seller mapping migration was reordered after PostgreSQL rejected its DDL following a row update with queued trigger events. A local dump was created and archive-verified before migration.

The 2026-11-28 registration update uses three stages: create a pending account without email/SMS provider setup, verify email to activate it, then optionally verify the phone. Email activation still gates sign-in. Users who skip phone verification can sign in with an unverified phone and verify later from Account Security; SMS-dependent recovery and sensitive actions continue to require phone verification. The Auth production build and backend TypeScript no-emit compilation passed after the update. Live provider delivery and a real-account flow remain unverified.

## 6. Recommended implementation plan

### Phase 0 — Establish a safe baseline

1. Preserve the current worktree and create a reviewable branch/commit containing the intended unified-auth changes, migrations, tests and Auth app. Do not discard or reset the uncommitted work.
2. Separate historical audits from current status. Update root documentation to consistently call `server1.1/` the target backend and `server/` legacy-only.
3. Decide ownership for API, Auth, provider credentials, Host emergency keys, deployment configuration and incident response.

**Exit criteria:** A clean checkout contains the reviewed implementation; dependencies install reproducibly; no auth files are only present as local untracked work.

### Phase 1 — Make CI cover the product that will ship

1. The workflow now adds a `server1.1` CI job with Node 22, Prisma validation/generation, TypeScript, API unit tests, guarded migration deploy to ephemeral PostgreSQL and integration tests.
2. The frontend matrix now includes Auth, Client, Seller and Admin tests/builds.
3. Add and run a cross-app browser runner for authorize/password-login/code exchange, wrong-role denial, logout, session revocation, registration verification and recovery journeys.

**Exit criteria:** The same backend and four frontend applications that are deployed are built and tested in CI; browser tests use disposable deterministic accounts and never share production data.

### Phase 2 — Clear database and release safety

1. Local dev and test enum ownership has been aligned with the guarded migration roles. The known failed dev mapping record was resolved through the guarded recovery command after correcting the migration DDL order; do not bypass the intended migration role with broader runtime credentials.
2. Rebuild a clean disposable test database, deploy every migration in order, run integration tests, and review existing-data guards. The current local test database has all migrations applied and its integration suite passes 7 tests.
3. Run the same migration sequence against a protected restored staging copy, then rehearse rollback/forward recovery and backup restoration.
4. Resolve the Windows Prisma query-engine lock and verify `npm run build:api` from a fresh process.

**Exit criteria:** All migrations apply cleanly in CI and restored staging; integration and rollback/restore results are recorded; the target API package build passes.

### Phase 3 — Configure authentication operations

1. Select and contract an SMS provider, configure a separate email adapter, provision secrets from a secret manager, and test delivery failure, retry, duplicate suppression, rate limits and alerting.
2. Add provider callbacks or polling if delivery evidence is required; do not treat provider acceptance as delivery.
3. Generate and custody the two owner recovery private keys independently; configure public keys and complete a supervised recovery exercise.
4. Finalize session lifetime values, notification templates, supported contact formats and the development/production domain allowlists.

**Exit criteria:** End-to-end verification and OTP flows work on real test numbers/mailboxes; a provider outage fails closed and pages an operator; Host recovery succeeds only with both owner keys and leaves an audit record.

### Phase 4 — Finish lifecycle and privacy requirements

1. Design secure independent evidence collection and review for lost-phone recovery.
2. Add authoritative dispute, payment-obligation and pending-transaction records, then make closure checks transactionally protect against concurrent business activity.
3. Add a legal/security retention hold model and make identifier release respect it; document deletion/anonymization by data category.
4. Confirm Seller closure behavior for inventory visibility, public profile visibility, active orders, team notification and retained history.

**Exit criteria:** Closure and recovery flows meet their blockers under concurrency, preserve required records, and release identifiers only when the hold check permits it.

### Phase 5 — Production infrastructure and launch review

1. Configure exact DNS/TLS origins and trusted proxy hops; restrict direct API access to trusted proxy paths.
2. Use durable private document storage, encryption, malware scanning/quarantine, backup and restore tests, access logging and retention controls.
3. Move rate limits to shared enforcement before horizontal scaling; add monitoring for auth failures, delivery delays, outbox retries and session abuse.
4. Run full cross-origin browser tests on the real deployment topology, threat modeling, dependency review and a production readiness review.

**Exit criteria:** Security, operations, privacy and product owners sign off on the actual deployment; no test result is inferred from local builds alone.

## 7. Decisions still needed

- SMS provider and service-level/alerting expectations.
- Final 30-day inactivity / 90-day absolute session duration policy.
- Production domain, TLS, proxy and hosting configuration.
- Applicable legal retention durations and data-subject handling.
- Seller document obligations by business/legal type.
- Independent lost-phone evidence and review procedure.
- Disputes, payments and financial obligations as domain models.
- Exact API contracts and error-code compatibility after the current backend conventions are finalized.

## 8. Source map

- Current workspace overview and scripts: [README.md](README.md)
- Target API and data model: [server1.1/README.md](server1.1/README.md), [server1.1/prisma/schema.prisma](server1.1/prisma/schema.prisma)
- Current SSO and application-origin proxy design: [docs/identity-domain-routing.md](docs/identity-domain-routing.md), [shared/unifiedAuth.ts](shared/unifiedAuth.ts)
- Central authentication routes: [server1.1/src/auth/central-routes.ts](server1.1/src/auth/central-routes.ts)
- Production app proxy template: [deploy/nginx/talel-apps.conf.template](deploy/nginx/talel-apps.conf.template)
- Current implementation and verification status: [TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md](TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md)
- Historical pre-implementation identity audit: [TALEL_IDENTITY_AUTH_SECURITY_AUDIT.md](TALEL_IDENTITY_AUTH_SECURITY_AUDIT.md)
