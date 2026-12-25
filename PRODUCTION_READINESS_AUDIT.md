# Talel production readiness audit

## A. Executive summary

**Decision — DO NOT PUBLISH.** The supported backend does not pass its production TypeScript check. Marketplace offer expiry has a confirmed failing test and a matching runtime reference error. Other tests fail, the proposed separate-domain deployment lacks complete routing configuration, and no production database, email, storage or browser session was verified. The platform has a credible implementation foundation, but it is not release-ready.

This audit covers the working tree as found, including uncommitted changes. The only requested output file is this report. No dependencies were installed, migrations run, environment files changed, commits made or pushes performed. The legacy `server/` was not executed or modified. The root scripts still expose legacy commands, so deployment must explicitly select `server1.1/`.

### Evidence and status conventions

- **VERIFIED** means the stated narrow check was observed in this audit. It does not certify a live deployment.
- **PARTIALLY VERIFIED** means static inspection and/or isolated tests support part of the feature.
- **NOT VERIFIED** means the necessary live environment, browser, credentials or safe test target was unavailable or deliberately not exercised.
- **FAILED** means an observed check failed or the inspected implementation contradicts the stated requirement.
- Severity describes release impact. CRITICAL blocks a viable release, HIGH requires resolution or explicit risk acceptance before launch, MEDIUM needs a planned mitigation, and LOW is maintenance or polish. No exploitable vulnerability is asserted without evidence.

The audit used in-memory Vite builds with file output disabled and environment-file loading disabled, and TypeScript compiler checks with emission and incremental state disabled. It ran selected local unit tests only. It did not run normal build scripts, Prisma generation, migration commands, integration tests, live requests, credentialed browser flows or network vulnerability scanners. Tests use existing installed dependencies and existing generated artifacts. The report distinguishes these limits from deployment readiness.

### Feature assessment

| Feature | Status | Evidence and limits |
| --- | --- | --- |
| Architecture and entry points | VERIFIED | Four Vite apps, shared source and Express entry inspected in section B. |
| Client, Seller, Admin, Auth Vite bundling | VERIFIED | In-memory production bundling succeeded, section C. Full clean builds remain unverified. |
| Frontend TypeScript | VERIFIED | All four app configurations and applicable Vite node configurations produced zero diagnostics. |
| Supported backend build | FAILED | Production TypeScript configuration reports three diagnostics, F01–F02. |
| Unit test suite | FAILED | 11 failures across the executed suites, section D. |
| Database schema and migration execution | PARTIALLY VERIFIED | SQL history and generated schema fingerprint inspected; live migration and drift checks were not run. |
| Registration, login and SSO | PARTIALLY VERIFIED | Code and mocked tests inspected; real email activation and cross-origin browser flows untested. |
| Roles and session revocation | PARTIALLY VERIFIED | Server-side checks, hashed tokens and selected tests exist. Live multi-host behavior untested. |
| CORS, CSRF and headers | PARTIALLY VERIFIED | Middleware and unit checks exist; actual proxy/TLS/browser policy untested. |
| Rate limiting | PARTIALLY VERIFIED | Process-local buckets exist; distributed enforcement unverified. |
| Private uploads | PARTIALLY VERIFIED | Size, signature, ownership and integrity checks inspected and mocked tests run; durable storage untested. |
| Email delivery | PARTIALLY VERIFIED | Resend and generic adapter, encrypted outbox and mocked tests inspected; real delivery untested. |
| SMS removal for sign-in and phone verification | VERIFIED | Login OTP route returns 410 and verification outbox entries are cancelled. A conditional Host recovery completion SMS remains, F08. |
| Marketplace requests, offers and orders | FAILED | Two backend tests return 500 on exercised paths; offer expiry references an undefined variable. Other business flows have isolated coverage only. |
| Messaging, notifications and support | PARTIALLY VERIFIED | Routes and unit tests exist; notification filter and legacy expectations fail. External delivery untested. |
| Seller verification and moderation | PARTIALLY VERIFIED | Registration and latest migration auto-approve sellers; no independent business verification established. |
| Admin management | PARTIALLY VERIFIED | Role-gated routes and UI inspected; no real Host session or database writes tested. |
| Health, logging and shutdown | PARTIALLY VERIFIED | Liveness, readiness, JSON logging and shutdown code inspected; live operational behavior untested. |
| French localization and accessibility | FAILED | Visible English remains and the design-system tests fail on contrast and accessible-label expectations. |
| Vercel, Supabase and separate API | NOT VERIFIED | Feasible with additional configuration and validation; no hosted deployment was accessed. |
| CI and deployment automation | PARTIALLY VERIFIED | CI and an Nginx template exist; no successful current CI run or production rollout was observed. |

## B. Architecture and entry points

```text
Browser
  ├─ Auth / landing ─────── auth/src/main.tsx
  ├─ Client workspace ──── client/src/main.tsx → App.tsx
  ├─ Seller workspace ──── seller/src/main.tsx → App.tsx
  └─ Host workspace ────── admin/src/main.tsx → App.tsx
          │ HTTPS /api/v1, credentialed cookies, SSO code + PKCE
          ▼
  Express server1.1/src/main.ts → app.ts
          ├─ Auth / authorization / marketplace / support routes
          ├─ Prisma → PostgreSQL
          ├─ Private filesystem → request images
          └─ In-process workers → notification outbox → email provider
                              └─ offer and pending-registration expiry
```

The landing page and authentication share the Auth app. Client routes include dashboard, requests/new and request detail, offers and offer detail, orders and order detail, notifications, profile, support and search. Seller routes include dashboard, requests and request/offer detail, offers, orders and order detail, inventory/brand coverage, sales, notifications and profile. Admin routes include overview, users, clients, sellers, requests, offers, orders, reports, categories, activity, settings and support. Each workspace also handles its root, SSO callback and fallback routes. Auth dispatches landing, login/registration, verification/recovery UI and Host emergency recovery from its entry and page components.

Evidence — `client/src/App.tsx`, `seller/src/App.tsx`, `admin/src/App.tsx`, `auth/src/main.tsx`, `auth/src/page.tsx`, `shared/unifiedAuth.ts`, `server1.1/src/app.ts`. Route declarations were inspected. Every route was not exercised in a browser; authenticated role, data-dependent, error and responsive states require staging coverage.

## C. Production build results

| Application | Result | Evidence |
| --- | --- | --- |
| Client | VERIFIED, partial build | Vite in memory succeeded, 27 outputs / 24 chunks / 661,797 bytes; app and node TS configurations 0 diagnostics. |
| Seller | VERIFIED, partial build | Vite succeeded, 25 outputs / 23 chunks / 932,884 bytes; app and node TS 0 diagnostics. |
| Admin | VERIFIED, partial build | Vite succeeded, 20 outputs / 18 chunks / 958,072 bytes; app and node TS 0 diagnostics. |
| Auth | VERIFIED, partial build | Vite succeeded, 4 outputs / 1 chunk / 1,182,883 bytes; TS 0 diagnostics. |
| Design system | VERIFIED, partial build | Vite library succeeded, 2 outputs / 1 chunk / 113,891 bytes; declaration configuration checked with no emission, 0 diagnostics. |
| Supported backend | FAILED | `server1.1/tsconfig.build.json`, 44 source files, 3 diagnostics. Full `npm run build` also invokes Prisma generation and was not run. |

Output bytes are the sum of returned uncompressed assets and chunks, not transfer size. Vite ran with `configLoader: "runner"`, `envFile: false`, `build.write: false` and `emptyOutDir: false`. The apps used the existing design-system package outputs through local junctions. A clean install, regenerated declarations and production variables may produce different results. No files were written to build outputs by these checks. See F01, F02 and F06.

## D. Tests and TypeScript

| Suite | Files | Passed | Failed | Total | Status |
| --- | ---: | ---: | ---: | ---: | --- |
| Client Node tests | 8 | 36 | 1 | 37 | FAILED |
| Seller Node tests | 2 | 8 | 0 | 8 | VERIFIED |
| Admin Node tests | 1 | 4 | 0 | 4 | VERIFIED |
| Auth Node tests | 4 | 10 | 0 | 10 | VERIFIED |
| Design-system Node tests | 2 | 7 | 3 | 10 | FAILED |
| Backend Vitest unit subset | 39 | 280 | 7 | 287 | FAILED |
| **Executed total** | **56** | **345** | **11** | **356** | **FAILED** |

Backend results were 34 passed and 5 failed files. Vitest used `--configLoader runner --no-cache --maxWorkers 2` and excluded `database.integration.test.ts`, `database-command-guard.test.ts` and `schema.test.ts`. The last two spawn database-command or Prisma CLI processes. They were excluded to avoid any migration or tool-side writes. The integration command itself runs migration deployment and was not invoked. No claim is made about those three files. No tests were skipped or marked todo in the Node summaries.

Backend `tsconfig.json` also reports exactly 3 errors, the same as `tsconfig.build.json`. Client, Seller and Admin app/node configs, Auth config and design-system build config all returned 0 diagnostics using the local compiler API without emit. Normal `tsc -b` and Prisma generation were not run.

Failure detail

- `client/tests/unified-auth-logout.test.mjs:25` expects English `sign-out could not be completed`. `shared/unifiedAuth.ts` throws French `Impossible de terminer la déconnexion de Talel.`. This is an assertion mismatch, not proof that logout works live.
- `packages/design-system/tests/components.test.mjs:49,61` expects `Dismiss notification` and `Close dialog`. The existing dist uses French labels. `packages/design-system/src/components.tsx` also contains French labels. Rebuild and align assertions before relying on artifact tests.
- `packages/design-system/tests/contrast.test.mjs:26` fails `--tds-color-border-default on #FFFFFF`. Source `packages/design-system/src/styles.css:10` sets `#D4D4D4`. The tested border falls below the test’s 3:1 target. Check whether each use is essential to identifying a control, then adjust applicable tokens.
- `server1.1/tests/central-logout.test.ts:107,121` expects device sign-out notifications, but creation was not called. `server1.1/tests/login-otp.test.ts:91` fails for both CLIENT and SELLER for the corresponding sign-in notification. `server1.1/src/marketplace/communication-routes.ts:40` now excludes device events from the feed. These four failures may reflect changed product behavior. Confirm the intended policy and update either behavior or tests.
- `server1.1/tests/communication.test.ts:29` expects `type: { not: 'MESSAGE_RECEIVED' }` while the route uses `notIn` with three additional device event types. Align the contract after confirming the policy.
- `server1.1/tests/offer.test.ts:290` expected 200 and received 500 on expiry. The source references out-of-scope `config` at `server1.1/src/marketplace/offer-routes.ts:139–140`.
- `server1.1/tests/request.test.ts:240` expected 201 and received 500. The fixture supplies `notification.createMany`, while `server1.1/src/marketplace/request-routes.ts:251` now calls `createInAppNotification`, which uses `tx.notification.create`. This explains a mock mismatch; a real PostgreSQL transaction was not tested.

## E. Database migration readiness

**PARTIALLY VERIFIED.** The PostgreSQL datasource is in `server1.1/prisma/schema.prisma:5–8` and uses `DATABASE_URL` and `SHADOW_DATABASE_URL`. There are 14 migration directories in the working tree, from `20261024120000_initial_foundation` to `20261221100000_auto_approve_seller_accounts`, plus `migration_lock.toml` with provider `postgresql`. The last migration is untracked. The history includes destructive inventory removal and a bulk seller approval update. Do not assume these are safe for an existing production database.

The generated client’s schema matches the source under the canonical comparison used by `server1.1/scripts/ensure-prisma-client.mjs`, and the stored fingerprint matches. This checks the local artifacts only. The generated schema differs in formatting, which is why raw file equality was false. No SQL was applied, no live migration history was queried, and no schema drift or data compatibility was established.

`server1.1/src/db/prisma.ts` checks only eight named migrations in `REQUIRED_MIGRATIONS`. It omits later migrations including `20261221100000_auto_approve_seller_accounts`. A 200 readiness result would not prove the complete current schema is installed. See F05 and F06.

Before launch, rehearse the full history on an isolated PostgreSQL database matching the target, inspect `_prisma_migrations` and compare the resulting schema and critical constraints to the source. Verify data retention and approval policy with the owner. Never use `migrate dev` or a shadow database against production. Use a separately authorized migration role and a direct or session-mode connection for controlled deployment. The runtime uses a least-privilege role and a connection URL suitable for the chosen topology. See the [Supabase Prisma guide](https://supabase.com/docs/guides/database/prisma).

## F. Findings and security risks

Each item includes the evidence, impact and recommended action. These are findings about the inspected working tree unless explicitly marked unverified.

### F01 — CRITICAL · FAILED · Backend release cannot pass TypeScript

**Evidence.** `server1.1/src/auth/central-routes.ts:504` gives TS18047, `'challenge.user' is possibly 'null'`. `server1.1/src/marketplace/offer-routes.ts:139–140` gives TS2304 twice, `Cannot find name 'config'`. Both backend configurations reproduce the errors.

**Impact.** `server1.1/package.json` runs `prisma generate && tsc -p tsconfig.build.json`. The compiler exits unsuccessfully. Emitted files, if any, do not make this a successful build.

**Recommendation.** Narrow the nullable challenge user before use and pass the required notification configuration into `expireOffers`. Run both checks and a clean Linux production build after the audit.

### F02 — HIGH · FAILED · Offer expiry can fail at runtime

**Evidence.** `server1.1/src/marketplace/offer-routes.ts:132–140` declares `expireOffers(prisma, where, now)` and uses undefined `config` when an expired offer is found. The seller and client list handlers call it at lines 267 and 363. `server1.1/tests/offer.test.ts:290` received 500 instead of 200.

**Impact.** A list request that encounters an expired pending offer can abort its transaction. The separate scheduled worker passes a different configuration path, so its existence does not prove these handlers work.

**Recommendation.** Fix the helper dependency, test expiry with real and mocked transactions, and verify both list paths and the worker.

### F03 — HIGH · FAILED · Separate-origin role routing is incomplete

**Evidence.** `auth/src/workspace-routing.mjs` maps roles to relative `/client/`, `/seller/` and `/admin/`. `auth/src/page.tsx:106,171–174` navigates to those paths after a direct login or an existing session without a continuation. `auth/src/main.tsx` renders Auth for non-root paths. The per-workspace `VITE_AUTH_BASE_URL` fallback in `client/src/App.tsx:12`, `seller/src/App.tsx:9` and `admin/src/App.tsx` is localhost. No Vercel routing files were found.

**Impact.** With independent frontend domains, direct Auth entry can navigate to the Auth domain’s workspace paths, which are not the workspace apps. Missing build variables also send users to localhost. The unified development gateway masks the problem.

**Recommendation.** Choose and implement a production routing contract. Prefer a single public origin with path routing and same-origin API forwarding, or configure explicit workspace origins and initiate SSO at the destination. Test direct landing login, registration, role routing, refresh and logout on the actual domains.

### F04 — HIGH · PARTIALLY VERIFIED · Seller approval is not business verification

**Evidence.** `server1.1/src/auth/central-routes.ts:350` sets `verificationStatus: 'APPROVED'` on registration. `server1.1/prisma/migrations/20261221100000_auto_approve_seller_accounts/migration.sql` changes the default and updates every non-approved seller to APPROVED with a null rejection reason. `auth/src/landing/LandingPage.tsx` advertises “Professionnels vérifiés”.

**Impact.** Email activation proves email control, not business identity. Existing rejected or revoked profiles would also be approved by the migration. This is a documented product-policy choice, but the public trust claim is not substantiated by these mechanisms.

**Recommendation.** Obtain an explicit business decision on verification and historical statuses before migration. If verification is required, implement evidence and review; otherwise describe sellers accurately and avoid presenting automatic approval as a verified business.

### F05 — HIGH · PARTIALLY VERIFIED · Readiness omits recent migrations

**Evidence.** `server1.1/src/db/prisma.ts:6–15` lists eight migrations. The repository has later migrations for support, delivery phone, inventory removal and automatic approval. `health/ready` in `server1.1/src/health/routes.ts` uses this probe.

**Impact.** A partially migrated database can pass readiness while required columns or behavior are absent.

**Recommendation.** Generate or maintain a release-specific complete migration expectation and add drift checks in deployment. Test readiness against an intentionally lagging staging database.

### F06 — HIGH · PARTIALLY VERIFIED · Release artifacts and migration safety

**Evidence.** `server1.1/prisma/migrations/20261217100000_remove_seller_inventory/migration.sql:2–5` explicitly drops inventory tables and type. The latest auto-approval migration and `server1.1/src/notifications/user-notification.ts` are untracked according to `git status`. The tree contains many other pre-existing modifications and deletions. `server1.1/package.json` runs Prisma generation during build.

**Impact.** A Git-based deployment will omit untracked files and can differ from this audit. Inventory history can be permanently lost on migration. A clean release build and rollback were not verified.

**Recommendation.** Review the release manifest and destructive SQL, preserve required data in a tested backup, rehearse on a copy, and have the owner approve the intended version-control changes before a release. Do not deploy the legacy backend or use the working tree as proof of a reproducible release.

### F07 — HIGH · PARTIALLY VERIFIED · Upload storage is local and not proven durable

**Evidence.** `server1.1/src/storage/private-document-storage.ts` uses local `mkdir` and `open`; `server1.1/src/marketplace/request-image-routes.ts:23–49` stores request images through that implementation. Production requires `REQUEST_IMAGE_STORAGE_DIR` in `server1.1/src/config/env.ts`.

**Impact.** Ephemeral filesystems lose uploads on restart and multiple replicas may not see the same files. Database and file writes are separate, so cleanup can leave orphans. Image signature checks do not establish full content safety.

**Recommendation.** Use a backed-up private persistent volume on a single instance or implement a shared private object-storage adapter before horizontal scaling. Validate permissions, encryption, retention, orphan cleanup, restore and content scanning. Test upload, retrieval and deletion across restarts and replicas.

### F08 — MEDIUM · PARTIALLY VERIFIED · SMS remains conditional for Host recovery notices

**Evidence.** `server1.1/src/auth/central-routes.ts:598–599` returns 410 for login OTP. `server1.1/src/notifications/outbox-worker.ts:28–32` cancels SMS verification templates. `server1.1/src/auth/central-routes.ts:255` can still queue `HOST_EMERGENCY_RECOVERY_COMPLETED` via SMS when a previously verified phone and provider configuration exist. `README.md:566` describes this exception.

**Impact.** SMS verification is neutralized in the inspected paths. SMS delivery is not globally disabled. Actual provider settings were not inspected.

**Recommendation.** Confirm whether the Host completion notice is still allowed. If all SMS must be off, remove the adapter and residual queue path in a separately reviewed change; otherwise leave the optional SMS variables unset and monitor the outbox. Test the chosen policy in staging.

### F09 — HIGH · PARTIALLY VERIFIED · Rate limits do not coordinate across replicas

**Evidence.** `server1.1/src/auth/rate-limit.ts:6–20` uses a process-local `Map` with periodic expiry cleanup. `server1.1/src/auth/central-routes.ts:129–147` sets login and recovery limits. `server1.1/src/app.ts` trusts a configured number of proxy hops.

**Impact.** Each replica has its own allowance and restart resets buckets. Incorrect proxy trust can distort client IPs or permit spoofing. The app has no shared rate-limit store in the inspected code.

**Recommendation.** Set the actual trusted proxy chain, prevent direct public access to the origin and enforce shared edge or distributed limits for login, recovery and expensive routes. Verify forwarded headers and multi-instance limits.

### F10 — HIGH · PARTIALLY VERIFIED · Public Host recovery challenge can invalidate another challenge

**Evidence.** `server1.1/src/auth/central-routes.ts:170–195` exposes a rate-limited challenge endpoint that expires all pending Host challenges before creating another. Completion requires two distinct Ed25519 signatures in `server1.1/src/auth/host-emergency.ts`.

**Impact.** Repeated unauthenticated challenge issuance can disrupt an ongoing recovery ceremony, especially across IPs or replicas. The two-signature requirement limits takeover risk; this finding concerns availability.

**Recommendation.** Preserve independent outstanding challenges or require an authenticated owner-controlled issuance mechanism. Apply shared limits and alert on unusual issuance. Test recovery under concurrent requests and document a break-glass process.

### F11 — HIGH · PARTIALLY VERIFIED · Production email is a hard dependency

**Evidence.** `server1.1/src/config/env.ts:69–71` requires email URL and token. `server1.1/src/notifications/provider.ts` defaults the Resend sender to `onboarding@resend.dev` when `EMAIL_DELIVERY_FROM` is absent. `server1.1/src/notifications/outbox-worker.ts` retries delivery up to eight attempts.

**Impact.** Configuration presence does not prove sender authorization, delivery, DNS or quota. Registration activation, password recovery and sensitive actions depend on email. Generic provider URLs receive the configured bearer token.

**Recommendation.** Configure a verified production sender and approved HTTPS endpoint, test real delivery to Tunisian mailboxes, monitor failures and quota, and restrict provider credentials. Avoid logging tokens or codes.

### F12 — MEDIUM · PARTIALLY VERIFIED · Browser cookie and CSRF deployment constraints

**Evidence.** `server1.1/src/auth/central-routes.ts:52,656` issues host-only `HttpOnly`, production `Secure`, `SameSite=Lax` cookies scoped to `/api/v1`. `server1.1/src/http/middleware/require-origin.ts` rejects unsafe methods without an allowed Origin. `server1.1/src/app.ts` uses credentialed CORS and Helmet.

**Impact.** Cross-site fetches cannot rely on Lax cookies, and browser privacy controls may block third-party cookies. An API hosted on a different site from the UI is not equivalent to same-origin proxying. Non-browser clients must also provide an allowed Origin for mutations. The middleware protects against browser CSRF, but Origin is not authentication.

**Recommendation.** Prefer same-origin API rewrites or a carefully tested same-site topology. Preserve Set-Cookie and Origin through the proxy, disallow caching of authenticated responses and test real browsers with restrictive cookie settings. Verify TLS and security headers at each public edge.

### F13 — MEDIUM · PARTIALLY VERIFIED · Production configuration and examples need care

**Evidence.** `server1.1/.env.example:14–16` includes empty SMS URL and token. `server1.1/src/config/env.ts:39–40` treats the URL as optional but validates a supplied empty value as a URL. An in-memory synthetic production config was accepted with SMS unset and rejected with empty `SMS_DELIVERY_URL`. `NODE_ENV` defaults to development.

**Impact.** Copying the example literally can fail startup; omitting production mode skips production-only requirements. Actual deployed values were unavailable.

**Recommendation.** Omit optional SMS variables when disabled, explicitly set production mode, use a secret manager, and validate the production configuration in a staging process without printing values. See section G.

### F14 — MEDIUM · FAILED · Automated accessibility and localization checks fail

**Evidence.** `packages/design-system/tests/contrast.test.mjs:26` fails the border contrast check. `client/src/App.tsx:96` displays `Checking…` during session retry. The component label tests also fail as detailed in section D.

**Impact.** Some controls may be hard to distinguish, and users can encounter English in a French interface. The failed label assertions may be stale tests, so they do not by themselves establish an accessibility defect.

**Recommendation.** Review essential control boundaries and keyboard focus, translate remaining visible strings, rebuild the shared package and align tests. Run keyboard, screen-reader, zoom and responsive checks on each role’s real routes.

### F15 — MEDIUM · PARTIALLY VERIFIED · Deployment and recovery automation are incomplete

**Evidence.** `.github/workflows/ci.yml` provisions PostgreSQL 17 and runs backend validation, generation, type checking, unit and integration tests plus a build. Frontend jobs build the shared package before app builds. `deploy/nginx/talel-apps.conf.template` provides TLS and `/api/v1/` proxy rules. No Dockerfile, Compose, Terraform or Vercel JSON was found outside dependencies and Git metadata.

**Impact.** CI is useful but its current successful run is unverified. The Nginx template does not configure Vercel, managed storage, backups, monitoring or a production migration release job.

**Recommendation.** Add reviewed infrastructure and environment-specific deployment configuration, protect release approvals and validate rollback and restore in staging. Record the exact build artifact and migration revision.

### F16 — MEDIUM · PARTIALLY VERIFIED · Observability and scaling need operational validation

**Evidence.** `server1.1/src/observability/logger.ts` writes JSON to stdout/stderr. `server1.1/src/app.ts` logs method, status and duration. `server1.1/src/health/routes.ts` exposes liveness and database readiness. `server1.1/src/main.ts` starts three workers per process. `server1.1/src/notifications/envelope.ts` uses synchronous scrypt on each seal/open.

**Impact.** No configured log aggregation, traces, alerting or metrics were found in deployment files. Per-replica workers poll the database; synchronous key derivation can block the event loop during notification activity. Readiness does not check provider delivery or storage.

**Recommendation.** Collect structured logs, add request correlation and metrics for latency, errors, outbox backlog and storage, load-test notification throughput and set database pool budgets. Monitor worker leases and confirm graceful termination under load.

### F17 — MEDIUM · PARTIALLY VERIFIED · Dependency and deployment provenance

**Evidence.** `server1.1/package.json` declares Express 5, Prisma 6.19.3, Helmet, CORS, Zod and dotenv. Each frontend has its own package and lockfile; three depend on `file:../packages/design-system`. `shared/unifiedAuth.ts` and shared money/label modules are imported across app roots.

**Impact.** Local builds rely on existing installed packages and generated artifacts. A Vercel root that excludes shared files or fails to build the library first can fail. No current vulnerability-advisory scan or clean install was performed.

**Recommendation.** Pin a supported Node version, reproduce the CI install/build sequence on Linux, include shared source in each project and run dependency/secret scanning in an authorized CI environment. Review findings before release.

### F18 — LOW · PARTIALLY VERIFIED · Operational error messages and evidence need refinement

**Evidence.** `server1.1/src/http/middleware/error-handler.ts` returns generic English error messages and logs only the error name for unhandled failures. `shared/frenchMessages.ts` provides frontend message mapping.

**Impact.** Some errors can remain in English or be difficult to diagnose. Actual disclosure and translation coverage across all browser states were not verified.

**Recommendation.** Add safe structured error context and correlation IDs, retain generic public errors, and test the French fallback behavior without exposing credentials or stack traces.

### F19 — HIGH · FAILED · New accounts cannot use the advertised phone login

**Evidence.** `auth/src/page.tsx:250` labels the identifier “Adresse e-mail ou téléphone”. `server1.1/src/auth/central-routes.ts:342` stores `phoneNormalized: null` during registration, while lines 520–523 look up phone login by `phoneNormalized`. The contact-change confirmation at line 848 also clears that field.

**Impact.** A newly registered account has no normalized phone login identifier even after email activation. Existing accounts with a populated field may behave differently. This conflicts with the UI promise and the current contact-only phone policy.

**Recommendation.** Decide whether login is email-only or supports a separately secured phone identifier. Align the UI and lookup with that decision and test newly registered, existing and contact-changed accounts. Do not treat an unverified phone as proof of ownership.

### F20 — MEDIUM · PARTIALLY VERIFIED · Login timing differs for unknown accounts

**Evidence.** `server1.1/src/auth/central-routes.ts:524` calls `hashPassword` for a missing credential before `verifyPassword`. `server1.1/src/auth/password.ts:17–31` performs scrypt in both operations.

**Impact.** Unknown accounts can incur two password derivations while a known account with an incorrect password normally incurs one. This creates a potential account-enumeration timing signal and extra CPU load. No timing experiment was performed.

**Recommendation.** Use a precomputed valid dummy hash for missing accounts, maintain comparable response paths and measure timing and load in staging. Retain abuse controls.

### F21 — MEDIUM · FAILED · Notification contracts and tests disagree

**Evidence.** `server1.1/tests/central-logout.test.ts:107,121` and `server1.1/tests/login-otp.test.ts:91` expect device notifications that were not created. `server1.1/tests/communication.test.ts:29` expects a different filter from `server1.1/src/marketplace/communication-routes.ts:40`. `server1.1/tests/request.test.ts:240` received 500 with a fixture that supplies `notification.createMany`, while `server1.1/src/notifications/user-notification.ts:45` calls `notification.create`.

**Impact.** The suite cannot establish the intended notification contract. The request failure may be a stale mock rather than a database defect. The device-event failures could represent either deliberate suppression or a regression.

**Recommendation.** Confirm the notification policy, align tests and implementation, and exercise request creation and notification delivery against a disposable database in CI.

## G. Production environment inventory

No production environment was connected or inspected. Therefore actual missing deployed values are **NOT VERIFIED**. The following are required or operationally necessary based on `server1.1/src/config/env.ts` and the frontend sources. Examples are development-only and contain placeholders.

| Variable | Requirement and production value |
| --- | --- |
| `NODE_ENV` | Required operational setting `production`; default is development. |
| `DATABASE_URL` | Required PostgreSQL runtime URL with TLS and least-privilege credentials. Use the Supabase connection type appropriate to the hosting network. |
| `REQUEST_IMAGE_STORAGE_DIR` | Required private durable writable directory; verify mount and backups. |
| `TRUST_PROXY_HOPS` | Required value 1–5 matching the actual trusted proxy chain. Restrict direct origin access. |
| `AUTH_APP_URL` | HTTPS Auth origin with no path. |
| `ALLOWED_ORIGINS` | Comma-separated exact HTTPS Auth and workspace origins, no paths or duplicates. |
| `SSO_REDIRECT_URIS` | JSON object with nonempty CLIENT, SELLER and ADMIN arrays of exact HTTPS callback URLs. Include every deployed callback origin in CORS. |
| `AUTH_CHALLENGE_SECRET` | Required independent random secret of at least 32 characters. |
| `NOTIFICATION_ENCRYPTION_KEY` | Required independent secret of at least 32 characters. Plan rotation for existing encrypted outbox records. |
| `EMAIL_DELIVERY_URL`, `EMAIL_DELIVERY_TOKEN` | Required pair. Use an approved HTTPS provider endpoint and token. |
| `EMAIL_DELIVERY_FROM` | Optional in code, operationally required for a verified production sender with Resend. |
| `HOST_EMERGENCY_PUBLIC_KEY_1`, `HOST_EMERGENCY_PUBLIC_KEY_2` | Required distinct base64url DER SPKI Ed25519 public keys. Keep private keys offline with separate custodians. |
| `PORT`, `API_BIND_HOST`, `LOG_LEVEL` | Defaults 4101, 0.0.0.0 and info. Match hosting ingress and logging policy. |
| `SESSION_INACTIVITY_DAYS`, `SESSION_ABSOLUTE_DAYS` | Defaults 30 and 90. Review retention and security policy. |
| `SMS_DELIVERY_URL`, `SMS_DELIVERY_TOKEN` | Optional pair for the remaining Host recovery notice. Omit both when disabled. |
| `SHADOW_DATABASE_URL` | Prisma schema references it for development shadow operations; not a runtime requirement. Never point it at production. |
| `MIGRATOR_DATABASE_URL` | Used by guarded development commands; production migration tooling needs a separately controlled direct/session URL and role. Do not assume this variable is wired to production deployment. |
| `INITIAL_HOST_SETUP_DATABASE_URL`, `INITIAL_HOST_EMAIL`, `INITIAL_HOST_PASSWORD`, `INITIAL_HOST_PHONE`, `INITIAL_HOST_SETUP_ACK` | One-time Host bootstrap only, via `server1.1/scripts/create-host-production.ts` and `src/config/host-bootstrap.ts`. Supply securely for the authorized operation and remove afterward. |
| `HOST_HANDOVER_ACK` | Separate explicit acknowledgment for the Host handover procedure; never set by default. |
| `VITE_API_BASE_URL` | Build-time frontend setting, generally `/api/v1` with same-origin proxy. Seller/Admin also support legacy `VITE_API_URL`. |
| `VITE_AUTH_BASE_URL` | Build-time Client/Seller/Admin setting; set the actual HTTPS Auth origin. Auth uses its own origin unless API base is explicitly configured. |

Do not put secrets in `VITE_*` variables. `server1.1/.env.example` is not a production configuration. The synthetic config check used generated ephemeral public keys and fixture values only, with no network access.

## H. Hosting compatibility

**Vercel frontends — feasible, NOT VERIFIED.** Each Vite app can be a separate project with output `dist`. Include files outside the root, build `packages/design-system` before installing/building consumers as CI does, and provide SPA fallback rules for deep links. Route `/api/v1/*` to the API before SPA fallback, preserving request and response cookies and Origin. Avoid caching authenticated responses. A single public origin requires a gateway routing each workspace prefix to its app and consistent Vite base paths and SSO callbacks. The checked-in production Vite bases are `/`; the prefixed bases in `client/vite.config.ts` and peers are development-only. Separate origins instead need F03 fixed. See [Vercel Vite guidance](https://vercel.com/docs/frameworks/frontend/vite), [monorepo guidance](https://vercel.com/docs/monorepos/monorepo-faq) and [rewrites](https://vercel.com/docs/routing/rewrites).

**Supabase PostgreSQL — feasible, NOT VERIFIED.** Prisma uses standard PostgreSQL types, constraints, JSONB and SQL. Choose direct or session-mode migration connectivity; assess IPv4 availability and transaction pooler limitations for runtime. Validate TLS, connection limits, roles, schema permissions and any Prisma pool settings. Disable public Data API access to application tables unless intentionally secured. Supabase database backups do not include Storage API objects, and local volume backups are separate. See [Supabase Prisma](https://supabase.com/docs/guides/database/prisma), [pooling limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits) and [backups](https://supabase.com/docs/guides/platform/backups).

**Separate Express host — feasible, NOT VERIFIED.** Use a long-running Node service with TLS ingress, a persistent volume or shared private storage, health probes and graceful SIGTERM handling. `server1.1/src/main.ts` runs workers alongside HTTP, so avoid scale-out until shared limits, storage and worker behavior are tested. The Nginx template is an example, not a deployed configuration. No provider was provisioned.

## I. Critical blockers to publication

1. F01 and F02 — backend compilation fails and offer-expiry list behavior fails.
2. F03 — the proposed independent-domain routing is incomplete without a production routing contract.
3. F06 and F05 — untracked release inputs, destructive migrations and incomplete readiness checks require a rehearsed release and recovery plan.
4. F04 — resolve the trust claim and auto-approval policy before publishing.
5. Section D, F11, F19 and F21 — reconcile failing tests and login behavior, then verify real authentication, email, database and upload flows in staging.
6. F07, F09 and F10 — establish durable storage, shared abuse controls and a safe Host recovery ceremony for the chosen production topology.

## J. Non-critical improvements

Prioritize F08, F12–F18 and F20 according to the chosen topology. Improve accessibility and localization, configure monitoring, and establish capacity and restore targets. These items may become launch blockers if the corresponding production feature or traffic profile requires them.

## K. Recommended deployment architecture

Use Vercel for static frontend builds, a separately hosted long-running Express service for `server1.1`, and Supabase PostgreSQL in a nearby region. Prefer one public origin with explicit path routing and an API reverse proxy if the frontend base paths and Auth role routing are made compatible. Otherwise use custom same-site subdomains, each forwarding `/api/v1` to the same backend, and explicitly configure role destinations and exact callback allowlists. Validate host-only cookies on each origin. Do not depend on cross-site cookies between unrelated default hosting domains.

Use a least-privilege runtime database role, a separate migration role, durable private image storage, verified email sender, offline Host recovery keys and centralized logs. Start with one API replica until shared rate limiting and storage are ready. Maintain independent database and image backups with a tested restore procedure.

## L. Step-by-step deployment roadmap

1. **Resolve source defects.** Fix F01–F02, review failing tests and reconcile notification policy, improve the tested contrast and remove remaining English. Review F04 with the product owner.
2. **Review release contents.** Inventory all modified, deleted and untracked files. Obtain approval for the intended release revision and migration changes. Keep `server/` out of the supported deployment.
3. **Reproduce clean builds.** In an authorized clean CI environment, install from lockfiles, generate Prisma, build the shared package and all four apps, run type checks and unit tests. Run integration tests only against an isolated disposable database.
4. **Rehearse migrations.** Create a staging database, review destructive SQL, apply the full migration history through an authorized migration job, check drift and constraints, and rehearse backup restoration. Verify readiness against the exact release.
5. **Provision hosting.** Set up TLS, DNS, Vercel projects or a path-routing gateway, the separate API service, private durable storage and database access controls. Configure SPA fallbacks and API rewrites in the correct order.
6. **Configure secrets.** Set production values from section G in the appropriate secret stores. Verify independent recovery keys, sender domain, proxy trust and callback origins. Keep secrets out of frontend bundles and logs.
7. **Bootstrap Host safely.** Follow the guarded one-time procedure with authorized custodians only after migration and backup approval. Remove one-time credentials and acknowledgments afterward.
8. **Run staging acceptance.** Test landing-to-registration, real email activation, login/logout, password recovery, SSO and role isolation across all four apps. Test requests, offers, expiry, order acceptance, support, admin moderation, uploads, notifications and negative authorization cases.
9. **Exercise failure modes.** Test database outage, provider failure, expired sessions, concurrent offers, proxy headers, rate limits, storage restart and worker retries. Verify health checks, alerts, backups and recovery objectives.
10. **Release gradually.** Use an approved migration window and rollback plan, deploy compatible API and frontend versions, run smoke checks on production domains, and monitor error rates and outbox backlog. Stop rollout if checks fail.

### Audit boundary

No production credentials, database contents, provider accounts, live deployment, actual browser session or load-test environment were available for verification. No migration, dependency installation, normal write-producing build, commit or push was performed. The results are a snapshot of the existing working tree and local installed artifacts. Recheck after fixes and before publication.
