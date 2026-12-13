# TALEL identity, authentication and security audit — baseline snapshot

**Scope:** Read-only comparison of the proposed identity/authentication specification with `server1.1` and current Client, Seller and Admin integrations.
**Audit date:** 2026-11-22
**Authorization:** Audit only. No implementation or tests were run, and no database was accessed.

> This is the pre-implementation baseline. The implementation status and remaining release gaps are tracked in [TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md](TALEL_UNIFIED_AUTH_IMPLEMENTATION_STATUS.md); findings below describe the code at the time of this baseline audit.

## Executive summary

`server1.1` is a useful shared API and identity foundation, but it is not yet the centralized authentication system described in the specification. It currently implements password-only role-specific login, immediate public registration with an immediately usable session, and a single generic application session model. There is no email or phone verification, SMS OTP, SSO/OIDC authorization-code flow, recovery, app-specific session lifecycle, or account closure workflow. These gaps are release-blocking against the stated policy, especially because a successful password login currently grants access without SMS.

The most important data-model mismatch is `UserRoleAssignment`: its composite primary key allows multiple roles per identity and the design document explicitly says roles may be added later. The schema has no database invariant for exactly one Host, one permanent role, unique verified phone, or role/profile consistency. `User.isActive` combines account availability with operational suspension; there is no identity-state enum or separate restricted/suspended/closed lifecycle.

## Findings by specification area

| Area | Status | Findings |
|---|---|---|
| Shared identity and password credentials | Partial / reusable | `User`, `UserCredential`, normalized unique email and transactional Client/Seller creation already exist. Passwords use salted scrypt. Public registration creates a role and profile atomically. |
| Permanent single role | Contradiction | Role assignments are multiple rows; `(userId, role)` only prevents duplicate assignment of the same role. No constraint prevents a second role or role mutation. `docs/database-design.md` says roles may be granted later. |
| Exactly one Host | Missing | Host creation is out of band and public Host registration is absent, but the schema and setup script do not enforce a single Host account. There is no controlled production emergency recovery process. |
| Email/phone verification and uniqueness | Missing | Registration accepts an email and phone but immediately creates a usable account/session. No verification state/challenge exists. Normalized email is unique; phone is nullable and has no normalized/unique representation. |
| Mandatory SMS MFA | Critical gap | Login verifies only email/password and immediately issues a session. There is no SMS adapter, OTP challenge, purpose, lifecycle, expiry, attempt counter, resend control, or delivery tracking. No fallback logic exists because SMS is not implemented. |
| Central SSO / PKCE | Missing | Existing routes are `/client/auth/*`, `/auth/*`, and `/host/auth/*`; no authorization endpoint, code exchange, PKCE, client registry, redirect allowlist, state/nonce, central SSO session, or app-session exchange was found. Frontends call the shared API directly. |
| Application-specific sessions | Contradiction / partial | `Session` stores one generic token hash, expiry and revocation, and `talel_session` is the cookie for all routes. It has no app, device, SSO parent, last activity, absolute/inactivity deadlines, or session listing. If all production apps use the same API origin, this cookie will be shared by them despite being host-only. |
| Session revocation and lifecycle | Partial | Current-session logout and expiry/revocation checks exist. There is no global logout, other-device revocation, session list, meaningful-activity refresh, password-reset revocation, or central-vs-app expiry enforcement. |
| Authentication failure behavior | Partial | Login and protected routes return unavailable when DB is missing or errors, and invalid sessions fail closed. However, no SMS or SSO state exists to fail closed on; successful password login is presently enough. |
| Sensitive operations / reauthentication | Missing | No sensitive-operation password + fresh SMS gate was found for contact/password changes or closure. |
| Password recovery / lost-phone recovery | Missing | No public reset token, generic recovery endpoint, recovery request, independent proof, Host review, or replacement-phone verification flow exists. `reset-host-password` is a local-development utility only. |
| Seller onboarding and verification | Partial | Seller profile and private document upload/review exist. Seller verification uses only `PENDING_VERIFICATION`, `VERIFIED`, `REJECTED`; rejection history is captured in `SellerVerificationEvent`, but document records are upserted by `(sellerId, kind)`, so each new submission overwrites the previous version/metadata. This does not meet the required immutable submission/correction history or full verification-state vocabulary. |
| Seller commercial authorization | Partial | Verified-seller route middleware exists and checks seller profile status. Audit did not establish that every commercial route consistently uses it; some routes use ordinary seller role middleware. |
| Host restrictions and appeals | Partial / contradiction | Host moderation can toggle `User.isActive` and writes audit events. This field conflates suspension with other activation semantics; the route accepts an optional reason, although Host actions require a reason. No restricted/appeal state or appeal routes were found. Existing business session checks do re-read `isActive` via the auth store (see reuse note). |
| Client/Seller closure and identifier release | Missing | No closure request, business blockers, coordinated Seller closure, retention/anonymization workflow, 30-day identifier reservation, or automatic release job found. |
| Audit history | Partial | `AuditEvent`, seller verification events and business event tables exist, and some Host actions are transactionally logged. There are no auth/security audit events for login/OTP/session/recovery/contact changes, no IP/device/correlation fields, and no DB-level append-only protection. Some seller document APIs permit deletion/replacement, conflicting with preserving every submission. |
| Notification delivery | Partial | In-app `Notification` rows exist. No transactional outbox, email/SMS provider adapter, delivery attempts/status, deduplication or delivery monitoring found. |
| Rate limiting | Partial / risk | Authentication routes use 10 requests per IP per 15 minutes in a process-local map. No account/phone/device dimensions or shared-store coordination exist. The README itself requires a shared gateway limit before multi-replica deployment. |
| Browser / API protections | Partial | Helmet, exact configured CORS origins, HTTPS-only production origins, exact Origin checks for state-changing API requests, and HTTP-only cookies exist. Cookie uses `SameSite=None` in production. CSRF protections rely on Origin enforcement; no separate CSRF token mechanism was found. Production secret-management, domain configuration and edge HTTPS behavior are deployment concerns not verifiable from this repository. |
| Private seller documents | Partial / reusable | Private storage adapter uses opaque generated keys and file signature checks. README identifies local-disk limitations, and production storage, encryption, backup/retention, scanning and operations remain open. |
| Database uniqueness / migration | Partial / high risk | Unique normalized email and business uniqueness constraints exist. No phone unique constraint, role cardinality, one-Host singleton, profile-role consistency, or identity state constraint. The initial schema is a new independent `server1.1` migration history, separate from legacy `server/`; live migration execution/integration is explicitly unverified in README. |
| Data retention/privacy | Missing / open | No account retention/anonymization policy or lifecycle jobs are represented. Specification appropriately leaves durations to applicable law and operational analysis. |

## Existing code to reuse

- `User`, `UserCredential`, `UserRoleAssignment`, `ClientProfile`, `SellerProfile`, and normalized email storage as the starting point, with schema and migration changes needed before policy compliance.
- Scrypt password helpers in `src/auth/password.ts`.
- Opaque random session tokens with SHA-256-at-rest in `src/auth/session.ts`, plus fail-closed DB checks in `src/auth/authorize.ts` and `src/auth/store.ts`.
- `createRequireTrustedOrigin`, exact origin allowlisting, CORS configuration and Helmet middleware.
- Existing `AuditEvent`, seller review events, seller document private storage and transaction patterns, while extending their coverage and preserving immutable history.
- Existing route conventions and frontend API compatibility docs as inputs to future SSO/API contract design.

## Key risks and migration considerations

1. Enabling verification/MFA changes registration and login response timing and removes the current immediate usable session. Client, Seller and Admin login/register flows must be coordinated with this behavior.
2. Replacing the role model requires checking every existing assignment and profile before adding a single-role invariant. The current schema explicitly permits multiple assignments.
3. Phone uniqueness cannot be safely added until existing phone values are normalized, validated, deduplicated and confirmed. Phone verification must be modeled independently from the raw contact field.
4. The generic session table/cookie cannot express central SSO plus separate app sessions. Cookie behavior also depends on the eventual API hostname and deployment topology, neither configured here.
5. `isActive` moderation semantics must be mapped to distinct identity states without accidentally reactivating suspended accounts. Admin route mutations and compatibility routes need review together.
6. Seller document upserts overwrite prior submissions. Retrofitting historical preservation may require versioned submission records and a data migration; overwritten history cannot be reconstructed from the current row alone.
7. `server1.1` has its own initial migration and does not share legacy `server/` schema/migration state. Rollout needs an explicit data import/cutover/rollback plan and must preserve compatibility until replacement behavior is verified.
8. Rate limiting is process-local, so horizontally scaled authentication requires a shared enforcement layer. OTP limits need separate account/phone/IP/device controls without easy permanent lockout.
9. Audit rows are application-managed; append-only behavior is convention only. Security-critical audit integrity needs a restricted DB role/trigger or external protected sink design.

## Open decisions / audit limits

- SMS provider, production/development SSO domains, final session lifetimes, detailed notification templates, retention periods, and final API contracts remain unresolved as specified.
- Source inspection only. No tests were run, no DB was connected, and no live production DNS/hosting/provider configuration was available to inspect.
- This is an architecture gap audit, not a penetration test, legal opinion, production readiness approval, or migration plan.

## Overall disposition

The shared backend and parts of identity, password hashing, origin checks, seller review, and session token handling are reusable. The current implementation does not meet the approved authentication policy and should not be treated as SSO/MFA-ready. The largest release blockers are password-only login, immediate account/session activation, lack of verified contact state, multi-role-capable schema, and absence of SSO and account recovery/lifecycle models. No implementation was performed under the current authorization.
