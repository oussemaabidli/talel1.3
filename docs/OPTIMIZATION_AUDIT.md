# Talel codebase optimization audit

**Branch:** `codex/foundation-completion`  
**Audit date:** 2026-11-10  
**Working tree at baseline:** clean  
**Scope:** Client, Seller, Admin, `server1.1`, legacy `server/`, PostgreSQL/Prisma configuration, tests, and build outputs.

## Baseline

- Repository contains three Vite/React applications (`client/`, `seller/`, `admin/`), the intended Express/Prisma/PostgreSQL API (`server1.1/`), and a separate legacy Express/Prisma API (`server/`). Root README and all three API clients identify port 4101 / `server1.1` as the default production-facing API. The legacy server remains present; its database and migration history are independent.
- Branch is `codex/foundation-completion`, tracking `talel1.2/codex/foundation-completion`; local working tree was clean before this audit.
- Client, Seller, and Admin already lazy-load page routes with React `lazy` and `Suspense`.
- Baseline production build output (Vite reported emitted JavaScript sizes): Client entry `345.78 kB`, Seller entry `336.25 kB`, Admin entry `342.33 kB`; Seller also emits a `363.62 kB` chart chunk and Admin a `389.22 kB` chart chunk. These are build artifact sizes, not compressed download or browser performance measurements. Recharts is only declared in Seller and Admin and chart pages are route-lazy-loaded.
- Backend tests: `npm test -- --reporter=dot` in `server1.1/` passed **162/162 tests in 22 files** when run with permission to bind loopback ports. The sandboxed first attempt failed 80 HTTP tests with `EACCES` while binding local ports; it was an environment restriction, not a baseline code failure.
- Backend TypeScript check (`npm run typecheck`) passed. Offline Prisma schema validation (`npm run db:validate`) passed without connecting to PostgreSQL.
- Client, Seller, and Admin production builds passed. No browser performance, request timing, memory, or live PostgreSQL query measurements were available.
- `npm run test:integration` exited at its safety guard because `TEST_DATABASE_URL` is not configured; no database was contacted and no integration workflow was verified.

## Findings and proposed improvements

| Area | Current condition | Problem / evidence | Priority | Proposed improvement |
|---|---|---|---|---|
| Frontend | All route pages are already lazy-loaded. Client initial JS entry is 345.78 kB; Seller/Admin entries are 336.25/342.33 kB. | No browser trace or transfer-size measurement exists, so no further render bottleneck is established. Chart chunks are sizeable (363.62/389.22 kB) but route-split. | Medium | Use browser profiling and compressed transfer measurements before changing dependencies or component boundaries. Preserve lazy routing. |
| Backend | `server1.1` has modular auth, profile, request, offer, order, communication, seller, image, and admin route modules. Collections use pagination or explicit caps in reviewed routes. | No production latency/query telemetry or live database is configured; query performance claims cannot be measured. | Medium | Profile real query timings and volume after a dedicated database environment is available; then tune specific Prisma queries/indexes. |
| Database | Prisma schema includes restrictive FKs, unique constraints, workflow indexes, and a single initial migration. | `server1.1` schema/history is independent from legacy `server/`; data compatibility is unverified. Integration tests cannot run without a guarded test database. | High | Keep both backends/data histories intact; produce and validate an explicit data migration plan before any production cutover. Add indexes only from observed query plans. |
| Security | API uses opaque hashed sessions, role middleware, origin checks, credentialed allowlisted CORS, Zod validation, private local file storage, and Host audit events. | Login rate limits are process-local (`server1.1/src/auth/rate-limit.ts`); documentation already warns deployments with multiple replicas need a shared gateway limit. Local filesystem storage is not shared/durable. | High | Keep current protections; require shared gateway throttling and secured durable private storage before horizontal scale/production. Review permissions with DB integration tests. |
| Reliability | Seller restores authentication without logging out on non-401 failures. | `admin/src/App.tsx` catches every `/host/auth/me` failure and logs out, so a network/5xx outage is treated as an invalid session. | High | Only clear local auth on 401; present a retryable session-check error for other failures. |
| Dependencies | React, React Router, Zustand are shared by all three portals; Recharts is used by Seller/Admin. Prisma 6.19.3 and Express 5 are pinned/ranged in `server1.1`. | Manifest inspection alone does not establish unused packages or vulnerable versions. No dependency audit was run as part of baseline. | Low | Avoid dependency removals/upgrades without usage and advisory evidence; run an approved lockfile audit separately. |
| Testing | API unit/HTTP suite has 162 passing tests; separate PostgreSQL integration suite is guarded. Frontend production builds compile TypeScript. | Integration and browser end-to-end workflows were not executed; tests requiring PostgreSQL remain unverified. | High | Configure a dedicated disposable `server_1_1` test database, then run the guarded integration suite. Add browser E2E only with deterministic fixtures and environment. |

## Boundaries

No database migration, reset, seed, external service call, commit, or push was performed. Build chunk sizes are reproducible artifact observations, not proof of user-perceived speed. Security observations above are source-level review unless covered by the passing API tests; live access control and persistence workflows still require PostgreSQL integration verification.

## Changes and after-checks

- `admin/src/App.tsx`: session restoration now logs out only when the API returns HTTP 401. Network errors, 5xx responses, and data hydration failures show a retryable Host-session error instead of clearing local authentication. The error view is rendered before protected routes, so stale local state does not grant access; API authorization remains authoritative.
- Admin production build passed after the change. Its emitted entry chunk changed from `342.33 kB` (`103.72 kB` gzip) to `343.00 kB` (`103.95 kB` gzip), an increase of `0.67 kB` raw / `0.23 kB` gzip from the reliability UI. No performance improvement is claimed.
- Client and Seller production builds passed again; emitted entry sizes remained `345.78 kB` and `336.25 kB`. The Seller chart chunk remained `363.62 kB`; Admin chart chunk remained `389.22 kB`.
- Backend unit/HTTP suite passed again: **162/162 tests in 22 files**. The first sandboxed rerun again hit loopback `EACCES`; rerunning with loopback permission passed.
- PostgreSQL integration remained unavailable because `TEST_DATABASE_URL` is unset. No browser-level Admin session outage test exists in the current frontend test setup; the Admin change was typechecked by its production build, but retry behavior was not exercised in a browser.
- `git diff --check` passed (Git reports only its standard LF-to-CRLF working-copy notice for the edited TSX file).
