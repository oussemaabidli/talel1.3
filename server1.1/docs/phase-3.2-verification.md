# Phase 3.2 — database and dependency verification

## Current environment result

At the Phase 3.2 check, this Windows environment had no `psql`, `pg_isready`, `postgres`, `initdb`, Docker, or Podman command on `PATH`; `127.0.0.1:5432` refused the probe; `DATABASE_URL` and `TEST_DATABASE_URL` were absent; and `server1.1/.env` and `.env.test` did not exist. The Windows service query was blocked by sandbox permissions. No PostgreSQL installer, service, paid service, or database was provisioned, and no database was contacted. The initial migration remains unapplied.

At the Phase 4 follow-up, PostgreSQL 17.11 is accepting connections at `127.0.0.1:55433`. The existing legacy configuration points to the maintenance database `postgres`, but its credentials fail authentication when used by the backend process; those credentials were not printed or changed. `server1.1/.env` is still absent. pgAdmin has an existing `postgres` connection with the read-only identity query prepared, but the pgAdmin confirmation dialog could not be reached after the window was minimized. Database names, migration history, and the dedicated test database's existence remain unverified; no migration or write query has run.

## Reproducible local PostgreSQL setup (Windows)

Use the existing local PostgreSQL instance. Do not install another server or create databases until the connected server and the existing database list have been verified. In pgAdmin, use the existing connection and run this read-only query first:

```sql
SELECT
  current_database() AS connected_database,
  inet_server_addr()::text AS server_address,
  inet_server_port() AS server_port,
  current_setting('server_version') AS server_version,
  (
    SELECT json_agg(datname ORDER BY datname)
    FROM pg_database
    WHERE datname IN ('talel_server_1_1_dev', 'talel_server_1_1_test')
  ) AS server11_databases;
```

Verify the address is loopback, the port is `55433`, and the server version is the intended PostgreSQL instance. Reuse the already-created development database if it is listed. Create only the specifically named test database if it is confirmed absent, using the existing PostgreSQL administrator connection. Do not run `CREATE ROLE` unless a separately reviewed need is established. Never drop, reset, truncate, or overwrite a database.

Open PowerShell in this directory, then connect to the new local server as its PostgreSQL administrator. If `psql` is not on `PATH`, use its installed path, commonly `C:\Program Files\PostgreSQL\<major>\bin\psql.exe`:

```powershell
psql -h 127.0.0.1 -p 55433 -U postgres -d postgres -W
```

Only after verifying the server and confirming the test database is absent, create that one test database. This is a database-changing command: it creates a new, empty database named exactly `talel_server_1_1_test`, owned by the selected administrator. Check the connection address and port again immediately before running it. Do not run this if the database already exists:

```sql
CREATE DATABASE talel_server_1_1_test OWNER talel_server_1_1 TEMPLATE template0;
```

Exit with `\q`. Keep using the existing database role configured for your local PostgreSQL connection; do not reset passwords or change authentication rules.

Create the ignored local environment file and set the two URLs there (replace the placeholder username/password; percent-encode reserved password characters for URL use):

```powershell
Set-Location C:\Users\user\Desktop\talel\server1.1
Copy-Item .env.example .env
notepad .env
```

Set `DATABASE_URL` to the verified `talel_server_1_1_dev` database and `TEST_DATABASE_URL` to the separate `talel_server_1_1_test` database, both on `127.0.0.1:55433`. Use the real local role and password in this ignored `.env` file; do not paste credentials or complete URLs into chat, logs, or reports. Before each database command, confirm locally that the selected URL has the intended exact database name. Test commands additionally enforce the exact test database name and loopback host without printing the URL.

The development and test databases must be new and empty. The test suite's cleanup removes only its randomized test records, but migration deployment changes the test database schema. Do not set `TEST_DATABASE_URL` to the development database or any other database. Do not use `prisma migrate reset`, `prisma db push`, `DROP`, or `TRUNCATE`.

From `server1.1/`, run:

```powershell
npm ci
npm run db:validate
npm run db:deploy:dev
npm run db:deploy:test
npm run test:integration
```

`db:deploy:dev` applies the checked-in migration to the new dev database. `db:deploy:test` applies the same migration to the separate new test database; `test:integration` uses only `TEST_DATABASE_URL`, deploys pending migrations, and then runs the integration suite. Expected integration coverage includes normalized email uniqueness, foreign keys, duplicate order prevention, negative inventory and monetary values, idempotency uniqueness, transaction rollback, and client disconnect/reconnect. A successful command is necessary evidence; do not treat missing-URL refusal or offline migration generation as database verification.

After deployment, verify migration history and catalog objects with `psql -h 127.0.0.1 -p 55433 -U <verified-local-role> -d talel_server_1_1_test -W` and these read-only queries:

```sql
SELECT migration_name, finished_at, rolled_back_at
FROM "_prisma_migrations"
ORDER BY started_at;

SELECT tablename FROM pg_tables
WHERE schemaname = 'public' ORDER BY tablename;

SELECT t.typname FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public' AND t.typtype = 'e'
ORDER BY t.typname;

SELECT c.conrelid::regclass AS table_name, c.conname, c.contype
FROM pg_constraint c
WHERE c.connamespace = 'public'::regnamespace
ORDER BY table_name::text, c.conname;

SELECT tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' AND indexdef ILIKE '%UNIQUE%'
ORDER BY tablename, indexname;
```

The integration suite exercises behavior for the critical unique/check/FK constraints. The catalog queries provide separate evidence that the migration history, enums, constraints, and indexes exist. Keep output free of credentials; catalog query results contain schema names only.

## GHSA-ggr8-5vv4-36mx investigation

The advisory affects `deepmerge-ts` versions below 8.0.0 and describes stack exhaustion when merging two recursive/self-referential object graphs. Prisma 6.19.3's `@prisma/config` pins `deepmerge-ts` 7.1.5. Its only call site imports the plain `deepmerge` function as the `c12` config merger; this is Prisma configuration-file processing, not a request-body merge. `effect` is pinned by `@prisma/config` to 3.21.0 and is outside the earlier affected range.

Prisma merged [PR #30189](https://github.com/prisma/orm/pull/30189) to use `deepmerge-ts` 8.0.2 in its config package. The PR's review identifies the relevant v8 behavior changes (Map merging and `deepmergeInto` mutation); the Prisma config call site only calls plain `deepmerge` on config objects, and upstream reports config tests and builds passing. Prisma 6.19.3 itself still publishes an exact 7.1.5 pin, so this project uses a narrowly scoped npm override for `@prisma/config` only. It does not change Prisma's major version or override the package for unrelated consumers.

The override was installed and verified in this project with Prisma schema validation, generation (via typecheck/build), migration SQL generation, unit tests, typecheck, build, `npm ls`, and npm audit. Revisit the override when the Prisma 6 line publishes a config package that includes the fix, then remove it and re-run the same checks. Avoid accepting arbitrary serialized or remote Prisma config files; Prisma config files are trusted local code.

The upstream issue notes that practical reachability is limited to an operator-controlled Prisma config file, which is executed by the config loader. The finding is still recorded by npm audit; this narrower exposure is not a reason to represent the dependency as unaffected.
