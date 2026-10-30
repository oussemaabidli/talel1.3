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

Set `DATABASE_URL` to a dedicated development database named with both `server_1_1` and `dev` (for example `talel_server_1_1_dev`). Commands that deploy or create migrations reject names outside this dedicated pattern. No connection URL or password is logged. Keep `.env` private; no credentials are committed. `.env` is ignored by Git. The server can start without a database URL, but readiness will be HTTP 503.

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

For a dedicated development database only, use `npm run db:migrate:dev -- --name describe_change` to create a development migration, then `npm run db:deploy:dev` to deploy pending migrations. Use `npm run db:seed:dev` only after deploying to the dedicated dev database; it upserts the 24 governorates verified from the existing product source and 12 marketplace categories from the existing product catalog.

To create the first local Host account after deployment, set `INITIAL_HOST_EMAIL` and `INITIAL_HOST_PASSWORD` in the ignored `server1.1/.env` file, then run `npm run db:create-host:dev`. The command accepts only the guarded development database, requires a password of at least 12 characters, creates only a new account, and never changes an existing account or password. Remove the two bootstrap values from `.env` after successful creation. This development bootstrap is not a production Host-provisioning procedure.

`npm run db:deploy:test` applies migrations to the guarded test database without running tests. No migration or seed command was run during this implementation.

## Health endpoints

- `GET /health` is database-independent liveness and returns HTTP 200 `{ "status": "ok" }`.
- `GET /health/ready` runs `SELECT 1` using the configured Prisma client. It returns HTTP 200 `{ "status": "ready", "checks": { "database": "ok" } }` only after a real successful DB query. Missing configuration returns 503 `DATABASE_NOT_CONFIGURED`; unavailable DB returns 503 `DATABASE_UNAVAILABLE`. Error responses never include the URL or driver error.

Importing `createApp()` does not construct a Prisma client or connect. The first readiness request creates the lazy client; graceful shutdown stops the HTTP listener and disconnects Prisma.

## Authentication foundation

Client registration and login use `/api/v1/client/auth/register` and `/api/v1/client/auth/login`; seller registration and login use `/api/v1/auth/register` and `/api/v1/auth/login`; Host login is `/api/v1/host/auth/login`. Shared logout is `/api/v1/auth/logout`, with role-specific `/auth/me` routes. Auth responses include the legacy portal fields (`data.user` for Client, and lowercase `data.verificationStatus` plus `data.profile` for Seller) alongside the normalized API user fields. Passwords are stored as Node.js scrypt hashes. Session cookies contain random opaque tokens while PostgreSQL stores only SHA-256 token hashes. Session cookies are HttpOnly; production uses Secure and SameSite=None, and every state-changing `/api/v1` request must carry an exact configured Origin to protect cookie-authenticated flows. Credentialed CORS is restricted to the configured portal origins. Seller commercial middleware can require both SELLER role and VERIFIED status. Host accounts can only sign in if provisioned out of band; public Host registration is not exposed.

Production configuration refuses to start without `DATABASE_URL` and HTTPS-only `ALLOWED_ORIGINS`. `SESSION_TTL_HOURS` controls session lifetime (default 720, maximum 2160). Authentication endpoints allow 10 attempts per client address per 15 minutes in this single-process implementation; deployments with multiple API replicas must enforce a shared limit at the gateway before scaling horizontally.

## Data model and integrity

See [database design](docs/database-design.md) for entities, states, deletion policy, monetary representation, constraints and transaction boundaries. `BigInt` minor units store TND **millimes** (1 TND = 1,000 millimes); HTTP serializers must convert to decimal strings before JSON output. The database does not model or claim payment collection, commission, refunds or payouts.

See [Phase 3.2 database verification and Windows PostgreSQL setup](docs/phase-3.2-verification.md) for dedicated local dev/test database provisioning, safe migration and integration commands, and the Prisma transitive dependency advisory review.

The initial migration was generated and schema-validated offline. Apply it only against a positively confirmed dedicated `server_1_1` development or test database. The migration does not reset or drop data.

## Seller verification documents

Seller uploads are raw PDF, JPEG, PNG, or WebP files up to 5 MiB. Submit one file per kind (`RNE_DOC`, `TAX_DOC`, `ADDRESS_DOC`, `AUTHORIZATION_DOC`) to `POST /api/v1/seller/documents?kind=...`, using the matching `Content-Type` and optional `X-File-Name` header. The server checks file signatures, computes SHA-256, and stores generated opaque keys. API responses never contain storage keys or public URLs. Sellers can list/download only their own files; Hosts can review metadata and download for review. Seller verification requires all four document kinds to be approved.

Development uses private local storage under `DOCUMENT_STORAGE_DIR` (default `./var/private-documents`, ignored by Git); set this variable in `.env` to choose another local directory. Production startup requires an explicit `DOCUMENT_STORAGE_DIR`. The filesystem adapter applies restrictive directory/file permissions where supported, generates names, and checks keys before reads. Local disk is not shared between replicas, is not an object-store backup, and needs private volume encryption, backup/retention policy, malware scanning, and operational access controls before production use. Do not expose the storage directory through a static web server.

Pending offers expire after seven days. Reads may reconcile expiry immediately; a background worker also scans every minute and records `EXPIRED` state events without requiring an API request. It starts with the API only when `DATABASE_URL` is configured and stops during graceful shutdown.

## Frontend compatibility

The endpoint-by-endpoint inventory and staged migration approach are in [frontend API contracts](docs/frontend-api-contracts.md). Authentication, profiles, requests, offers, orders, private seller documents, messaging, notifications, and Host moderation routes exist under `/api/v1`. The Client, Seller, and Admin portals default to this API on port 4101; a database must still be configured and migrated before database-backed workflows are available.

Private document storage currently uses local disk; production-grade shared object storage and security operations remain outstanding. Live PostgreSQL verification is reported separately from offline validation.
