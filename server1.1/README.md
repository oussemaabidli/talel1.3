# Talel Server 1.1 — Database Foundation

Independent Node.js/TypeScript, Express, Zod, Prisma 6 and PostgreSQL foundation. It does not import or share code, schema, migration history, generated client or runtime state with root `server/`.

## Requirements and local configuration

- Node.js 20.19 or newer, below 25
- npm 10 or newer
- PostgreSQL 15 or newer for database-backed use

From this directory only:

```powershell
npm install
Copy-Item .env.example .env
```

Set `DATABASE_URL` to the dedicated development database using the `talel_dev_app` runtime role and `MIGRATOR_DATABASE_URL` to the same database using the separate `talel_dev_migrator` role. The example file shows the required URL shapes. Commands that inspect or deploy migrations reject other database names, roles, hosts, or URL overrides. No connection URL or password is logged. Keep `.env` private; no credentials are committed. `.env` is ignored by Git. The server can start without a database URL, but readiness will be HTTP 503.

The separate `TEST_DATABASE_URL` should be left unset until a disposable database named with `server_1_1` and `test` has been created. Integration scripts use only that URL, never `DATABASE_URL`, and refuse other database names. They use migration deployment; they never reset, drop, truncate or seed a database. Ensure the test database is dedicated and disposable before setting the variable.

## Development, tests and build

```powershell
npm run dev
npm test
npm run typecheck
npm run build
npm start
```

`npm test` runs unit and HTTP tests. `npm run test:integration` requires a dedicated loopback `TEST_DATABASE_URL` targeting exactly `talel_server_1_1_test`, applies migrations using `prisma migrate deploy`, then runs the PostgreSQL integration suite. It refuses other hosts or database names. Database integration is not verified until this command succeeds against that separate database.

`npm run db:validate`, `npm run db:generate`, and `npm run db:migrate:diff` use an offline placeholder URL and do not connect to a database. `npm run db:migrate:initial` generates the initial migration from an empty schema and appends documented PostgreSQL constraints; it refuses to overwrite an existing migration file. Migration name: `20261024120000_initial_foundation`.

For a dedicated development database only, use `npm run db:status:dev` to inspect migration state, `npm run db:migrate:dev -- --name describe_change` to create a development migration, and `npm run db:deploy:dev` to deploy pending migrations. Use `npm run db:seed:dev` only after deploying to the dedicated dev database; it upserts the 24 governorates verified from the existing product source and 12 marketplace categories from the existing product catalog.

To create the first local Host account after deployment, set `INITIAL_HOST_EMAIL`, `INITIAL_HOST_PASSWORD`, and an E.164 `INITIAL_HOST_PHONE` in the ignored `server1.1/.env` file, then run `npm run db:create-host:dev`. The command accepts only the guarded development database, creates only a new account, marks its two contacts verified as part of this controlled local bootstrap, and never changes an existing account or password. Remove all three bootstrap values from `.env` after successful creation. This development bootstrap is not a production Host-provisioning procedure.

For the one-time production Host setup, inject `NODE_ENV=production`, `INITIAL_HOST_SETUP_DATABASE_URL`, `INITIAL_HOST_SETUP_ACK=CREATE_THE_FIRST_TALEL_HOST`, `INITIAL_HOST_EMAIL`, `INITIAL_HOST_PHONE`, and `INITIAL_HOST_PASSWORD` through the production secret manager, then run `npm run host:create-initial:production` from `server1.1`. The command accepts only a remote PostgreSQL database whose name identifies both `server_1_1` and `prod`/`production`, refuses if a Host or either identifier already exists, creates no session, and writes an append-only `HOST_INITIAL_SETUP` audit event. It marks the bootstrap email and phone verified; the Host then signs in with the password. Do not commit these values or store the database URL/password in a shared development `.env`. The project owner must retain exclusive control of the bootstrap operation and provision the separate two-key emergency recovery controls documented below.

For a production Host handover, inject `NODE_ENV=production`, `INITIAL_HOST_SETUP_DATABASE_URL`, `HOST_HANDOVER_ACK=CREATE_TALEL_HOST_AND_REVOKE_OTHERS`, `INITIAL_HOST_EMAIL`, `INITIAL_HOST_PHONE`, and `INITIAL_HOST_PASSWORD` through the production secret manager, then run `npm run host:handover:production` from `server1.1`. The command accepts only a remote production database for this project, refuses if the replacement email or phone is already registered or no current Host exists, then creates the new Host and revokes all previous Host roles, devices, and sessions in one serializable transaction. It preserves the previous user accounts and their marketplace and audit history and records append-only audit events. Do not store production connection details or passwords in the shared development `.env`.

`npm run db:deploy:test` applies migrations to the guarded test database without running tests. On 2026-11-28, all five current migrations applied successfully to both guarded local dev and test databases. The dev status-mapping migration was reordered to change the Seller default before updating legacy status rows, avoiding PostgreSQL's pending-trigger restriction on later table DDL. The migration history preserves the earlier failed attempt as rolled back; the corrected migration is applied. `npm run test:integration` then confirmed no pending migrations and passed all 7 PostgreSQL integration tests. No staging or production database was accessed.

## Health endpoints

- `GET /health` is database-independent liveness and returns HTTP 200 `{ "status": "ok" }`.
- `GET /health/ready` checks database connectivity and verifies that all required migrations are applied. It returns HTTP 200 `{ "status": "ready", "checks": { "database": "ok" } }` only when both checks pass. Missing configuration returns 503 `DATABASE_NOT_CONFIGURED`; an unavailable DB returns 503 `DATABASE_UNAVAILABLE`; an incomplete schema returns 503 `DATABASE_SCHEMA_NOT_READY`. Error responses never include the URL or driver error.

Importing `createApp()` does not construct a Prisma client or connect. The first readiness request creates the lazy client; graceful shutdown stops the HTTP listener and disconnects Prisma.

## Authentication foundation

All four portals use the central Auth app for authentication; the previous password-only registration and login endpoints return `410 CENTRAL_AUTH_REQUIRED`. Central routes are under `/api/v1/central/*`, SSO routes under `/api/v1/sso/*`, and account-specific compatibility/data routes remain under their existing application families. Passwords use Node.js scrypt. Session cookies contain random opaque tokens while PostgreSQL stores only SHA-256 token hashes. Cookies are HttpOnly, Secure in production, and SameSite=Lax for the configured same-site deployment; application session cookies have separate names and the central SSO cookie is separate. These cookies are host-only on the configured API origin. Each app’s intended production domain and reverse-proxy/BFF routing must be verified before claiming an app-domain host-only cookie. Every state-changing `/api/v1` request must carry an exact configured Origin, and credentialed CORS is restricted to configured portal origins. Seller commercial middleware requires SELLER role and APPROVED verification status. Host accounts are provisioned out of band; public Host registration is not exposed.

Production configuration refuses to start without `DATABASE_URL`, private storage paths, HTTPS-only origins and SSO callbacks for Auth, Client, Seller and Admin, `TRUST_PROXY_HOPS`, independent authentication and outbox encryption secrets, configured SMS and email providers for SMS-dependent recovery and sensitive-action delivery, plus email delivery for registration and password recovery, and two distinct owner emergency-recovery public keys. Normal password sign-in does not depend on SMS delivery. `SESSION_INACTIVITY_DAYS` defaults to 30 days and `SESSION_ABSOLUTE_DAYS` defaults to 90 days. Inactivity expiry refreshes only through explicit activity endpoints after trusted user input; ordinary protected reads, background polling and health checks do not refresh it. Authentication endpoints use process-local rate limits; deployments with multiple API replicas must enforce shared limits at the gateway before scaling horizontally.

Central authentication is mounted under `/api/v1/central/*` and `/api/v1/sso/*`. Normal login verifies the password and creates a central SSO session without SMS. Authorization uses exact callback URI lists in `SSO_REDIRECT_URIS`, PKCE S256, one-time state validation, and a required per-request nonce bound and checked during code exchange. The public `/api/v1/central/capabilities` endpoint reports whether SMS and email delivery are configured without disclosing provider details; Auth disables flows that cannot complete, while login only requires the API capability check to succeed. Set `AUTH_APP_URL`, `AUTH_CHALLENGE_SECRET`, `NOTIFICATION_ENCRYPTION_KEY`, and paired SMS/email adapter URLs and bearer tokens. When `EMAIL_DELIVERY_URL=https://api.resend.com/emails`, the email adapter sends directly to Resend using `EMAIL_DELIVERY_TOKEN` as its API key and `EMAIL_DELIVERY_FROM` as its sender (default `onboarding@resend.dev`). It renders the existing email templates into HTML and text; verification and recovery links are HTML-escaped. Other email URLs and all SMS URLs retain the existing JSON adapter contract (`channel`, `to`, `template`, `payload`) for compatibility. Resend requests carry the outbox deduplication key in `Idempotency-Key`; the outbox records provider acceptance, which does not prove mailbox delivery. Provider callbacks or delivery-status polling are not implemented. Account creation can create a pending identity without email delivery, but email activation and password recovery cannot complete until email delivery is configured; SMS-dependent recovery, phone verification, and sensitive actions also require SMS delivery; normal login remains password-based. Rejected and system-blocked password attempts are audited without storing submitted identifiers or credentials.

The default `onboarding@resend.dev` sender is for testing. Resend restricts test-sender delivery to the email address associated with the Resend account; sending to other recipients requires adding and verifying a domain, then setting `EMAIL_DELIVERY_FROM` to an address on that domain. Resend retains idempotency keys for 24 hours; a prolonged outage followed by replay after that window can allow a duplicate email.

The unified-auth migration intentionally fails before changing data if existing role/profile invariants are inconsistent or if more than one Host exists. Review and resolve those rows manually before deployment. Apply migrations only after taking a protected backup, confirming the target database, and ensuring the guarded migration role owns existing PostgreSQL types and tables that later migrations alter. On 2026-11-28, after the user transferred `SellerVerificationStatus` ownership to each local migration role, all auth migrations applied to dev and test. A failed dev status-mapping attempt was marked rolled back through the guarded `npm run db:resolve:dev:map-failed` command after correcting the DDL order; retry then applied cleanly. No staging or production database was touched. See [current implementation status](../TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md), [project-owner Host emergency recovery](docs/host-emergency-recovery.md), and [application-origin API routing](../docs/identity-domain-routing.md).

### Unified-auth migration rollout and rollback

1. Take and verify a protected PostgreSQL backup, and run the migration against a restored staging copy first.
2. Resolve data guards manually and verify the migration role owns every existing type or table the pending migrations alter. Do not merge identities or assign ambiguous roles automatically. Resolve a failed migration marker as rolled back only after confirming that migration committed no changes.
3. Schedule a maintenance window. The migration revokes legacy single-factor sessions, preserves account and marketplace IDs/history, and adds the new auth tables/constraints.
4. Deploy the shared API and all four frontends together, then verify registration, SSO, role denial, session revocation, recovery and existing marketplace operations.
5. Before new auth writes are accepted, a failed deployment can be rolled back by restoring the verified pre-migration backup. Once new identities, challenges or sessions have been created, do not restore over those writes; use a forward corrective migration to preserve them. There is intentionally no destructive automatic down migration.

## Data model and integrity

See [database design](docs/database-design.md) for entities, states, deletion policy, monetary representation, constraints and transaction boundaries. `BigInt` minor units store TND **millimes** (1 TND = 1,000 millimes); HTTP serializers must convert to decimal strings before JSON output. The database does not model or claim payment collection, commission, refunds or payouts.

See [Phase 3.2 database verification and Windows PostgreSQL setup](docs/phase-3.2-verification.md) for dedicated local dev/test database provisioning, safe migration and integration commands, and the Prisma transitive dependency advisory review.

The initial migration was generated and schema-validated offline. Apply it only against a positively confirmed dedicated `server_1_1` development or test database. The migration does not reset or drop data.

## Seller verification documents

Seller uploads are raw PDF, JPEG, PNG, or WebP files up to 5 MiB. Submit one file per kind (`RNE_DOC`, `TAX_DOC`, `ADDRESS_DOC`, `AUTHORIZATION_DOC`) to `POST /api/v1/seller/documents?kind=...`, using the matching `Content-Type` and optional `X-File-Name` header. The server checks file signatures, computes SHA-256, and stores generated opaque keys. API responses never contain storage keys or public URLs. Sellers can list/download only their own files; Hosts can review metadata and download for review. Seller verification uses `NOT_SUBMITTED`, `PENDING_REVIEW`, `UNDER_REVIEW`, `ADDITIONAL_INFORMATION_REQUIRED`, `APPROVED`, `REJECTED`, and `REVOKED`. All four latest required document kinds must be submitted before review and approved before the Host can approve the Seller. Commercial operations require `APPROVED`; the migration retains legacy enum labels for rollback compatibility and maps existing `VERIFIED` records to `APPROVED`.

Development uses private local storage under `DOCUMENT_STORAGE_DIR` (default `./var/private-documents`, ignored by Git); set this variable in `.env` to choose another local directory. Production startup requires an explicit `DOCUMENT_STORAGE_DIR`. The filesystem adapter applies restrictive directory/file permissions where supported, generates names, and checks keys before reads. Local disk is not shared between replicas, is not an object-store backup, and needs private volume encryption, backup/retention policy, malware scanning, and operational access controls before production use. Do not expose the storage directory through a static web server.

Pending offers expire after seven days. Reads may reconcile expiry immediately; a background worker also scans every minute and records `EXPIRED` state events without requiring an API request. It starts with the API only when `DATABASE_URL` is configured and stops during graceful shutdown.

## Frontend compatibility

The endpoint-by-endpoint inventory and staged migration approach are in [frontend API contracts](docs/frontend-api-contracts.md). Authentication, profiles, requests, offers, orders, private seller documents, notifications, Host support conversations, and Host moderation routes exist under `/api/v1`. Client–Seller marketplace messaging is removed. All frontends use a same-origin `/api/v1` path; their Vite development servers proxy it to port 4101, while production routes it through each app's domain proxy. A database must still be configured and migrated before database-backed workflows are available.

Private document storage currently uses local disk; production-grade shared object storage and security operations remain outstanding. Live PostgreSQL verification is reported separately from offline validation.
