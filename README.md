# Talel — Tunisian Automotive Spare Parts Marketplace

![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.19.0-brightgreen) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-blue) ![React](https://img.shields.io/badge/React-19-61dafb) ![TypeScript](https://img.shields.io/badge/TypeScript-5.8%2B-3178c6) ![Prisma](https://img.shields.io/badge/Prisma-6.19-2D3748) ![Status](https://img.shields.io/badge/Status-Pre--Production-orange)

> A three-sided marketplace platform connecting Tunisian car owners with verified spare-parts sellers, overseen by a platform administrator. Built on Express 5, React 19, and PostgreSQL 17.

---

## Table of Contents

1. [What is Talel](#1-what-is-talel)
2. [Product Vision](#2-product-vision)
3. [User Roles](#3-user-roles)
4. [Marketplace Workflow](#4-marketplace-workflow)
5. [Technology Stack](#5-technology-stack)
6. [System Architecture](#6-system-architecture)
7. [Repository Structure](#7-repository-structure)
8. [Frontend Architecture](#8-frontend-architecture)
   - [Client Workspace (`/client/`)](#81-client-workspace-client-local-vite-upstream-port-3001)
   - [Seller Workspace (`/seller/`)](#82-seller-workspace-seller-local-vite-upstream-port-3002)
   - [Admin / Host Workspace (`/admin/`)](#83-admin--host-workspace-admin-local-vite-upstream-port-3003)
9. [Backend Architecture](#9-backend-architecture)
10. [Database Architecture](#10-database-architecture)
11. [API Reference](#11-api-reference)
12. [Feature Catalogue](#12-feature-catalogue)
13. [Security Architecture](#13-security-architecture)
14. [File Storage](#14-file-storage)
15. [Testing](#15-testing)
16. [Current Project Status](#16-current-project-status)
17. [Known Issues & Technical Debt](#17-known-issues--technical-debt)
18. [Development Roadmap](#18-development-roadmap)
19. [Installation & Setup](#19-installation--setup)
20. [Environment Variables Reference](#20-environment-variables-reference)
21. [Development Commands](#21-development-commands)
22. [Creating the Initial Host Account](#22-creating-the-initial-host-account)
23. [Troubleshooting](#23-troubleshooting)
24. [Production Deployment Notes](#24-production-deployment-notes)
25. [Investigation Report](#25-investigation-report)

---

## 1. What is Talel

**Talel** is a B2C/B2B marketplace platform for automotive spare parts in Tunisia. It allows:

- **Car owners (Clients)** to publish spare-part requests describing what they need.
- **Spare-parts sellers (Sellers)** to browse open requests and submit competitive offers.
- **Platform administrators (Host)** to verify sellers, monitor activity, manage categories, and handle support.

The platform targets the Tunisian market exclusively, with:
- Currency: **TND (Tunisian Dinar)**, stored internally as millimes (1 TND = 1,000 millimes)
- Geography: 24 Tunisian governorates for location-based filtering
- Locale: `fr-TN` number formatting
- Planned legal compliance with **Law 2000-83** (e-commerce) and **Law 2004-63/INPDP** (data protection)

> [!IMPORTANT]
> **Talel is not ready for public production launch.** No payment gateway is implemented. TND amounts in the system represent agreed order values, not processed payments.

---

## 2. Product Vision

Talel is built around a **trust-first, platform-mediated** model:

| Principle | Implementation |
|-----------|---------------|
| **Demand-led discovery** | Clients post requests; sellers find them — not the other way round |
| **Anti-disintermediation** | The server enforces contact-sharing restrictions to keep transactions on-platform |
| **Verified supply** | Sellers must upload 4 legal documents (RNE, tax, address, authorization) and be manually approved by Host before submitting offers |
| **Transparent negotiation** | All offers are time-boxed (7-day expiry), visible to the client, and atomic on acceptance |
| **Audit trail** | Every order state transition is logged as an `OrderEvent`; all admin actions logged as `AuditEvent` |

**Planned revenue models** (not yet implemented): seller subscriptions, paid leads, transaction commission.

---

## 3. User Roles

| Role | Portal | Description |
|------|--------|-------------|
| `CLIENT` | `/client/` (local Vite upstream: 3001) | Car owner who creates spare-part requests, reviews offers, and places orders |
| `SELLER` | `/seller/` (local Vite upstream: 3002) | Spare-parts supplier who must pass business verification before trading. Can manage inventory and analytics |
| `HOST` | `/admin/` (local Vite upstream: 3003) | Platform administrator with full oversight: user management, seller review, category management, platform settings, support chat |

All three workspaces use the same central Auth page at `/`. Registration creates a pending account, then requires email activation before sign-in. The following SMS phone-verification step is optional and can be skipped. Normal sign-in requires the account identifier and password. SMS remains required for SMS-dependent recovery and sensitive actions. The API returns the account's server-held role and the Auth page routes the browser to its workspace. The backend independently enforces that role on every protected request. Legacy password-only registration/login endpoints return `410 CENTRAL_AUTH_REQUIRED`; current identity routes are under `/api/v1/central/*` and SSO routes under `/api/v1/sso/*`.

---

## 4. Marketplace Workflow

```
CLIENT                          PLATFORM                        SELLER
  │                                                               │
  │── 1. Register & verify email ──────────────────────────────► │
  │                                                               │── 1. Register (4-step wizard)
  │                                                               │── 2. Upload 4 KYB documents
  │                                                               │        ◄── HOST reviews & approves
  │                                                               │── 3. Receives VERIFIED status
  │                                                               │
  │── 2. Create Request ──────────────────────────────────────── │
  │      (vehicle, part, budget, location, photos)               │
  │                                                               │── 4. Browse open requests
  │                                                               │── 5. Submit Offer
  │                                                               │      (price, quantity, warranty,
  │                                                               │       delivery terms, 7-day expiry)
  │◄── 3. Receive offer notification ──────────────────────────── │
  │── 4. Review offers ────────────────────────────────────────► │
  │── 5. Accept one offer ────────────────────────────────────── │
  │      (atomic: creates Order, closes competing offers)        │
  │◄── 6. Order created ───────────────────────────────────────► │
  │                                                               │── 7. SELLER_CONFIRMED
  │                                                               │── 8. PREPARING
  │                                                               │── 9. READY
  │                                                               │── 10. DISPATCHED
  │── 11. Mark COMPLETED ─────────────────────────────────────── │
  │                                                               │
  │◄──────── Messaging available throughout via Conversations ──► │
```

**Order State Machine:**

```
OFFER_ACCEPTED → SELLER_CONFIRMED → PREPARING → READY → DISPATCHED → COMPLETED
      └─────────────────── CANCELLED (by client or seller, before DISPATCHED) ──┘
```

Each transition logs an `OrderEvent`, sends a `Notification` to the other party, and syncs the parent `MarketplaceRequest` status.

---

## 5. Technology Stack

### Backend (`server1.1/`)

| Layer | Technology | Version |
|-------|-----------|---------|
| Runtime | Node.js (ES Modules) | ≥ 20.19.0 < 25 |
| Framework | Express | 5.1.0 |
| ORM | Prisma | 6.19.3 |
| Database | PostgreSQL | 17 |
| Validation | Zod | 4.6.7 |
| Security headers | Helmet | 8.1.0 |
| CORS | cors | 2.8.5 |
| Password hashing | Node native crypto (scrypt) | — |
| Testing | Vitest + Supertest | 5.0.5 / 7.1.0 |
| Language | TypeScript | 5.8+ strict mode |

### Frontend (Auth and three workspaces)

| Layer | Technology | Version |
|-------|-----------|---------|
| UI library | React | 19 / 19.2.8 |
| Build tool | Vite | 6 |
| Language | TypeScript | 5.8+ / ~6.0.2 (admin) |
| Routing | React Router | 7 / 7.18.4 |
| Styling | Tailwind CSS | 3 |
| State management | Zustand | 5 / 5.0.15 |
| Charts | Recharts | 3 |
| Testing | Vitest (client) / Node test runner (admin) | — |

---

## 6. System Architecture

```mermaid
flowchart TD
    subgraph Browsers
        B["🖥️ One local browser origin\nhttp://localhost:3000"]
    end

    subgraph Frontends["React Frontends (Vite)"]
        AUTH["auth/\nCentral sign-in + registration"]
        CF["client/\nReact 19 + Zustand\n(no persist)"]
        SF["seller/\nReact 19 + Zustand\n(persist)"]
        AF["admin/\nReact 19 + Zustand\n(persist)"]
    end

    subgraph API["server1.1/ — Express 5 API"]
        MW["Middleware Stack\n(Helmet, CORS, Body Parser,\nOrigin Guard, Logger)"]
        subgraph Routes["API Routers /api/v1/"]
            R0["/central/* + /sso/*\nIdentity, login, OTP, SSO"]
            R1["/client/*\nCLIENT role"]
            R2["/seller/*\nSELLER role"]
            R3["/host/* + /admin/*\nHOST role"]
            R4["/conversations/*\nAll roles"]
        end
        WORKER["Offer Expiration Worker\n(60s interval)"]
    end

    subgraph Storage["Persistence"]
        DB[("PostgreSQL 17\nPort 55433 (local)\nPrisma 6")]
        FS["Local Disk\n/var/private-documents\n/var/private-request-images"]
    end

    B --> AUTH
    B --> CF
    B --> SF
    B --> AF
    AUTH --> MW
    CF -- "HTTP + Cookie\nVITE_API_BASE_URL" --> MW
    SF -- "HTTP + Cookie\nCredentials: include" --> MW
    AF -- "HTTP + Cookie" --> MW
    MW --> Routes
    Routes --> DB
    Routes --> FS
    WORKER --> DB

    style API fill:#f0f4ff,stroke:#3b82f6
    style Storage fill:#fef3c7,stroke:#d97706
    style Browsers fill:#f0fdf4,stroke:#16a34a
```

> [!NOTE]
> The legacy `server/` directory (Port 4000) is **deprecated** and must not be used. All development targets `server1.1/` (Port 4101).

---

## 7. Repository Structure

```
talel/
├── auth/                     # Central sign-in, registration, OTP, recovery and account security
├── client/                   # Buyer workspace — React 19 SPA (local Vite upstream: Port 3001)
│   ├── src/
│   │   ├── api/client.ts     # Fetch wrapper, deduplication, base URL config
│   │   ├── pages/            # All page components (13 pages)
│   │   ├── store/            # Zustand store (no localStorage persist)
│   │   └── App.tsx           # Router, auth init on mount
│   └── package.json
│
├── seller/                   # Supplier workspace — React 19 SPA (local Vite upstream: Port 3002)
│   ├── src/
│   │   ├── pages/            # All page components (13 pages)
│   │   ├── store/            # Zustand store (persist enabled)
│   │   └── App.tsx
│   └── package.json
│
├── admin/                    # Platform admin workspace — React 19 SPA (local Vite upstream: Port 3003)
│   ├── src/
│   │   ├── pages/            # 14 admin pages
│   │   ├── store/            # Zustand store (persist; mockData.ts used as initial state only)
│   │   └── App.tsx
│   └── package.json
│
├── scripts/                  # One-origin development gateway and startup scripts
├── server1.1/                # ✅ ACTIVE shared API server — Express 5 (internal Port 4101)
│   ├── src/
│   │   ├── main.ts           # Startup, graceful shutdown
│   │   ├── app.ts            # Express app factory, middleware, route mounting
│   │   ├── config/env.ts     # Env var validation (Zod)
│   │   ├── auth/             # Sessions, passwords, rate limiting, role guards
│   │   ├── marketplace/      # All domain routers (requests, offers, orders, etc.)
│   │   ├── health/           # /health, /health/ready
│   │   ├── http/middleware/  # error-handler, not-found, require-origin
│   │   ├── db/prisma.ts      # Prisma client singleton
│   │   ├── domain/           # money.ts, email.ts value objects
│   │   └── storage/          # Private document/image file storage
│   ├── prisma/
│   │   ├── schema.prisma     # Complete data model (27 models)
│   │   ├── migrations/       # SQL migration history
│   │   └── seed.ts           # 24 governorates + 12 categories
│   ├── tests/                # Unit + integration tests (Vitest)
│   ├── scripts/              # db:create-host:dev and other utilities
│   ├── .env.example          # Environment template
│   └── package.json
│
├── server/                   # ⛔ DEPRECATED legacy API (Port 4000) — DO NOT USE
│
├── docs/                     # Product vision, roadmap, technical audit documents
│
├── .github/
│   └── workflows/ci.yml      # CI for server1.1 and all four frontends; remote run pending
│
└── mdp.txt                   # Empty scratchpad (0 bytes)
```

---

## 8. Frontend Architecture

### 8.1 Client Workspace (`/client/`; local Vite upstream: Port 3001)

**Location:** `client/`<br>
**State:** Zustand (no `persist` — session state lives in memory only)<br>
**Auth init:** the workspace restores its app session through `/api/v1/client/auth/me`; a missing session starts authorization-code SSO through the central Auth app, and the callback exchanges the code through the Client origin.

**API base URL:** `/api/v1` through the one-origin gateway. The isolated Vite setup can use `http://localhost:4101/api/v1`; override with `VITE_API_BASE_URL` only for that standalone setup.

**GET deduplication:** `activeGetRequests` Map in `api/client.ts` prevents duplicate in-flight GET requests (storm protection).

#### Routes

| Path | Component | Auth | Description |
|------|-----------|------|-------------|
| `/` | Central Auth redirect | Public | Opens the single sign-in page with Client registration context |
| `/register` | Central Auth redirect | Public | Opens the shared registration flow for CLIENT |
| `/dashboard` | ClientDashboard | ✅ CLIENT | Active requests, pending offers, orders in progress, recent activity |
| `/requests` | ClientRequests | ✅ CLIENT | Paginated request list with status badges |
| `/requests/new` | ClientCreateRequest | ✅ CLIENT | 4-step wizard (vehicle → part → budget → photos) |
| `/requests/:id` | ClientRequestDetail | ✅ CLIENT | Request detail + offer list with accept/reject actions |
| `/offers` | ClientOffers | ✅ CLIENT | All offers across all requests |
| `/orders` | ClientOrders | ✅ CLIENT | Paginated order list |
| `/orders/:id` | ClientOrderDetail | ✅ CLIENT | Full order timeline, mark COMPLETED, cancel |
| `/messages` | ClientMessages | ✅ CLIENT | Conversation list + threaded messages (5s poll) |
| `/notifications` | ClientNotifications | ✅ CLIENT | Notification list, mark read/all-read |
| `/profile` | ClientProfile | ✅ CLIENT | Edit profile, manage saved vehicles |
| `/support` | ClientSupport | ✅ CLIENT | Direct support chat with Host team (polls) |

#### Create Request Wizard (4 Steps)

1. **Vehicle info** — make, model, year, engine (manual entry — garage autofill NOT implemented)
2. **Part details** — name, category, OEM reference or `referenceUnavailable=true`, brand, condition, quantity
3. **Budget** — min/max TND (millime precision), governorate (required), delivery method
4. **Photos** — up to 5 images; uploads to `/client/request-photos` first, attaches by UUID. Client-side `Idempotency-Key` header required.

---

### 8.2 Seller Workspace (`/seller/`; local Vite upstream: Port 3002)

**Location:** `seller/`<br>
**State:** Zustand with `persist` (localStorage)<br>
**Auth init:** restores its application session; if absent, it starts SSO at the central Auth app. Seller login and registration use the same central page as Client and Host.<br>
**Cookie:** `credentials: 'include'` on all requests

#### Routes

| Path | Component | Auth | Description |
|------|-----------|------|-------------|
| `/` | Central Auth redirect | Public | Opens the shared sign-in page with Seller context |
| `/register` | Central Auth redirect | Public | Opens the shared registration flow for SELLER |
| `/seller/status` | StatusPage | Public | Verification pending info page |
| `/seller/dashboard` | Dashboard | ✅ SELLER | KPIs, revenue chart, low stock, recent activity |
| `/seller/requests` | Requests | ✅ SELLER | Browse marketplace requests (category/brand/condition filter) |
| `/seller/requests/:id` | RequestDetail | ✅ SELLER | Request detail for seller view |
| `/seller/requests/:id/offer` | CreateOffer | ✅ verifiedSeller | Offer creation form |
| `/seller/offers` | Offers | ✅ SELLER | Tabs: All / Pending / Accepted / Rejected |
| `/seller/orders` | Orders | ✅ SELLER | 5-step pipeline with transition modals |
| `/seller/orders/:id` | OrderDetail | ✅ verifiedSeller | Full order detail + status transitions |
| `/seller/inventory` | Inventory | ✅ SELLER | Parts catalog CRUD + stock adjustment |
| `/seller/sales` | Sales | ✅ SELLER | Revenue analytics (7d/30d/90d/All) |
| `/seller/messages` | Messages | ✅ verifiedSeller | Order/request-linked conversation threads |
| `/seller/notifications` | Notifications | ✅ SELLER | Unread count + mark read |
| `/seller/profile` | Profile | ✅ SELLER | Edit shop info (verification status read-only) |

#### Legacy Seller Registration Form (not used by the shared Auth entry point)

The active public Seller registration flow is in the central Auth app. The old four-step form remains in the codebase for compatibility but is not mounted as the sign-in/registration page.

1. **Compte** — name, email, phone, password (min 12 chars)
2. **Entreprise** — shop name, legal name, RNE number, tax ID, governorate (from API), address, city
3. **Activité** — categories (from API), products sold (new/used/both), sales type, experience years, brands
4. **Documents** — upload `RNE_DOC`, `TAX_DOC`, `ADDRESS_DOC`, `AUTHORIZATION_DOC` (each ≤ 5 MB; PDF/JPG/PNG/WebP)

> [!WARNING]
> `representativeRole` and `storeCount` are captured in step 3 of the form but are **silently dropped** from the registration POST payload and never sent to the server.

---

### 8.3 Admin / Host Workspace (`/admin/`; local Vite upstream: Port 3003)

**Location:** `admin/`<br>
**State:** Zustand with `persist`; `mockData.ts` used only as initial state — replaced by live API data on login via `hydrateHostStore()`<br>
**Auth init:** restores its Host app session through `/host/auth/me`; when no app session exists, it starts SSO through central Auth. Existing central sign-in is reused without another login prompt.<br>
**strictPort:** true for its local Vite upstream; use `/admin/` through the single-origin gateway.

#### Routes

| Path | Component | Auth | Description |
|------|-----------|------|-------------|
| `/` | Central Auth redirect | Public | Opens the shared sign-in page; only an authenticated HOST session can enter this workspace |
| `/admin/overview` | Overview | ✅ HOST | GMV, users, 12-month chart, audit feed |
| `/admin/users` | Users | ✅ HOST | Master directory, suspend/activate, registration modal |
| `/admin/clients` | Clients | ✅ HOST | Client directory |
| `/admin/sellers` | Sellers | ✅ HOST | Seller directory + KYB verification workflow |
| `/admin/requests` | Requests | ✅ HOST | Request oversight (read-only) |
| `/admin/offers` | Offers | ✅ HOST | Offer oversight (read-only) |
| `/admin/orders` | Orders | ✅ HOST | Order oversight + timeline modal |
| `/admin/transactions` | Transactions | ✅ HOST | GMV ledger ("Not connected" for payments/payouts) |
| `/admin/reports` | Reports | ✅ HOST | Date-filtered analytics, 4 chart tabs |
| `/admin/categories` | Categories | ✅ HOST | Full CRUD |
| `/admin/activity` | Activity | ✅ HOST | Audit log, search/filter by role |
| `/admin/settings` | Settings | ✅ HOST | Platform policy settings |
| `/admin/support` | Support | ✅ HOST | Client–Host support chat (8s inbox poll, 5s message poll) |

**KYB Verification Flow (RegistrationDetailsModal):**
1. Download each document (RNE, Tax, Address, Authorization)
2. Approve or reject each with optional reason
3. "Verify Seller" button enabled only when all 4 docs are `APPROVED`
4. Rejection of any document automatically sets seller verification to `REJECTED`

---

## 9. Backend Architecture

**Location:** `server1.1/`<br>
**Entry point:** `src/main.ts` → `src/app.ts`

### Middleware Stack (in order)

```
app.disable('x-powered-by')          // Hide Express fingerprint
helmet()                              // Security headers (CSP, HSTS, etc.)
cors({ credentials: true, ... })      // Dynamic origin allowlist from ALLOWED_ORIGINS env
express.json({ limit: '256kb' })      // JSON body parsing (strict mode)
Request logger                        // method, status, durationMs
/health routes                        // Unauthenticated health checks
createRequireTrustedOrigin on /api/v1 // CSRF guard (Origin header check for state-changing methods)
API routers on /api/v1               // All domain routers
notFoundHandler                       // 404 fallback
createErrorHandler                    // Structured error responses, no stack leaks in prod
```

### Module Map

```mermaid
flowchart TD
    main["src/main.ts\n(startup / graceful shutdown)"]
    app["src/app.ts\n(Express factory)"]
    env["src/config/env.ts\n(Zod-validated env)"]
    health["src/health/routes.ts\n(/health, /health/ready)"]
    auth["src/auth/\n(session, password, rate-limit,\nrequireRole, routes)"]
    mkt["src/marketplace/\n(request, offer, order,\ncommunication, profile,\nadmin, host-compat,\nimage, document routes)"]
    worker["src/marketplace/\noffer-expiration-worker.ts\n(60s sweep)"]
    db["src/db/prisma.ts\n(Prisma singleton)"]
    storage["src/storage/\nprivate-document-storage.ts"]
    domain["src/domain/\nmoney.ts, email.ts"]
    mw["src/http/middleware/\nerror-handler, not-found,\nrequire-origin"]

    main --> app
    main --> env
    main --> worker
    app --> health
    app --> auth
    app --> mkt
    app --> mw
    auth --> db
    mkt --> db
    mkt --> storage
    mkt --> domain
```

### Auth System Detail

| Component | Implementation |
|-----------|---------------|
| **Password hashing** | `scrypt` (native Node crypto), 16-byte random salt, 64-byte key |
| **Timing safety** | `timingSafeEqual` for comparison; dummy hash computed on failed lookups |
| **Session token** | 32-byte random, encoded as base64url (43 chars) |
| **Token storage** | Only SHA-256 hash stored in DB; raw token only in cookie |
| **Cookie name** | `talel_session` |
| **Cookie config** | `httpOnly`, `path=/api/v1`, `sameSite=lax` (dev) / `none` (prod), `secure=false` (dev) / `true` (prod) |
| **Session TTL** | 720 hours default (`SESSION_TTL_HOURS` env) |
| **Rate limiting** | 10 requests / 15 minutes / IP (in-memory bucket — not Redis) |

### Offer Expiration Worker

- Runs every **60 seconds**
- Finds all `PENDING` offers older than 7 days
- Sets status to `EXPIRED`
- Creates `OFFER_EXPIRED` notifications for affected sellers

---

## 10. Database Architecture

**Engine:** PostgreSQL 17<br>
**ORM:** Prisma 6.19.3<br>
**Local port:** 55433 (non-standard — see [Environment Variables](#20-environment-variables-reference))<br>
**Cascade policy:** All foreign keys use `onDelete: Restrict` — zero cascade deletes in the entire schema.

### ER Diagram (core relationships)

```mermaid
erDiagram
    User ||--o{ UserRoleAssignment : "has roles"
    User ||--o| UserCredential : "has credential"
    User ||--o| AuthIdentity : "has identity"
    User ||--o{ Session : "has sessions"
    User ||--o| ClientProfile : "has client profile"
    User ||--o| SellerProfile : "has seller profile"
    User ||--o{ Notification : "receives"
    User ||--o{ ConversationParticipant : "participates"
    User ||--o{ AuditEvent : "triggers"

    ClientProfile ||--o{ ClientVehicle : "owns"
    ClientProfile ||--o{ MarketplaceRequest : "creates"

    SellerProfile ||--o{ SellerCategory : "has categories"
    SellerProfile ||--o{ SellerDocument : "has documents"
    SellerProfile ||--o{ SellerVerificationEvent : "has events"
    SellerProfile ||--o{ Offer : "makes"
    SellerProfile ||--o{ InventoryItem : "has inventory"

    Category ||--o{ SellerCategory : "linked to"
    Category ||--o{ MarketplaceRequest : "referenced by"

    Governorate ||--o{ MarketplaceRequest : "located in"
    Governorate ||--o{ SellerProfile : "based in"
    Governorate ||--o{ ClientProfile : "based in"

    MarketplaceRequest ||--o{ RequestImage : "has images"
    MarketplaceRequest ||--o{ RequestEvent : "has events"
    MarketplaceRequest ||--o{ Offer : "receives offers"

    Offer ||--o{ OfferEvent : "has events"
    Offer ||--o| Order : "creates order"
    Offer ||--o{ Conversation : "linked to"

    Order ||--o{ OrderEvent : "has events"
    Order ||--o{ Conversation : "has conversations"

    Conversation ||--o{ ConversationParticipant : "has participants"
    Conversation ||--o{ Message : "contains"

    SupportCase ||--o{ Message : "contains"

    InventoryItem ||--o{ InventoryEvent : "has events"

    PlatformSetting }|--|| User : "last modified by"
    IdempotencyRecord }|--|| User : "owned by"
```

### Model Reference

| Model | Purpose | Key Fields |
|-------|---------|-----------|
| `User` | Base identity | `id`, `emailNormalized` (lowercase unique), `role` (deprecated — use `UserRoleAssignment`) |
| `UserRoleAssignment` | Role-per-user mapping | `userId`, `role` (CLIENT/SELLER/HOST) |
| `UserCredential` | Password storage | `passwordHash`, `salt` |
| `AuthIdentity` | Display identity | `displayName`, `email`, `phoneNumber` |
| `Session` | Active sessions | `tokenHash`, `expiresAt`, `createdByIp` |
| `ClientProfile` | Buyer profile | `userId`, `address`, `city`, `governorateId` |
| `ClientVehicle` | Saved vehicles | `make`, `model`, `year`, `engineCode` |
| `SellerProfile` | Seller business | `shopName`, `legalName`, `rneNumber`, `taxIdentifier`, `verificationStatus` |
| `SellerCategory` | Seller ↔ category junction | `sellerId`, `categoryId` |
| `SellerDocument` | KYB documents | `kind` (RNE_DOC/TAX_DOC/ADDRESS_DOC/AUTHORIZATION_DOC), `status`, `sha256` |
| `SellerVerificationEvent` | KYB audit trail | `event`, `actorId`, `reason` |
| `Category` | Part categories | `name`, `slug`, `isActive` |
| `Governorate` | Tunisian regions | `name`, `code` (24 rows seeded) |
| `PlatformSetting` | Platform config | `key`, `value`, `lastModifiedBy` |
| `MarketplaceRequest` | Spare-part request | `clientId`, `vehicleMake/Model/Year/Engine`, `partName`, `oemReference`, `referenceUnavailable`, `governorateId`, `budgetMinMillimes`, `budgetMaxMillimes`, `status`, `idempotencyKey` |
| `RequestImage` | Attached photos | `requestId`, `storageKey`, `mimeType`, `sha256`, `sizeBytes` |
| `RequestEvent` | Request audit | `requestId`, `event`, `actorId` |
| `Offer` | Seller offer | `requestId`, `sellerId`, `unitPriceMillimes`, `currency` (TND only), `quantity`, `condition`, `warrantyMonths`, `expiresAt`, `status` |
| `OfferEvent` | Offer audit | `offerId`, `event` |
| `Order` | Accepted trade | `offerId`, `requestId`, `status`, `totalMillimes` |
| `OrderEvent` | Order state log | `orderId`, `fromStatus`, `toStatus`, `actorId` |
| `InventoryItem` | Seller stock | `sellerId`, `partName`, `sku`, `priceMillimes`, `stockQuantity`, `status` |
| `InventoryEvent` | Stock audit | `itemId`, `delta`, `reason` |
| `Conversation` | Message thread | `orderId?`, `offerId?`, `requestId?` |
| `ConversationParticipant` | Thread members | `conversationId`, `userId` |
| `Message` | Individual message | `conversationId`, `senderId`, `body` (max 5000 chars) |
| `SupportCase` | Client–Host support | `clientId` |
| `Notification` | In-app alerts | `userId`, `type`, `isRead`, `payload` |
| `IdempotencyRecord` | Duplicate prevention | `key`, `userId`, `responseBody`, `expiresAt` |
| `AuditEvent` | Admin action log | `actorId`, `action`, `targetType`, `targetId`, `payload` |

### Database Constraints

| Constraint | Rule |
|-----------|------|
| `emailNormalized` | Must be lowercase (enforced at DB and app level) |
| Request quantity | Must be > 0 |
| Budget | `budgetMinMillimes` ≤ `budgetMaxMillimes`, both ≥ 0, max ≤ 1,000,000,000 millimes (1M TND) |
| Currency | Offer and Order currency column must equal `'TND'` |
| Pending offers | Partial unique index: max 1 `PENDING` offer per seller per request |
| Active orders | Partial unique index: max 1 non-cancelled order per request |

### Seed Data

Run `npm run db:seed` from `server1.1/`:

- **24 Tunisian governorates** (Tunis, Ariana, Ben Arous, Manouba, Nabeul, Zaghouan, Bizerte, Béja, Jendouba, Le Kef, Siliana, Sousse, Monastir, Mahdia, Sfax, Kairouan, Kasserine, Sidi Bouzid, Gabès, Medenine, Tataouine, Gafsa, Tozeur, Kebili)
- **12 marketplace categories**: Brake System, Engine Parts, Filters, Suspension, Electrical, Body Parts, Lighting, Cooling System, Transmission, Exhaust System, Interior Parts, Steering

---

## 11. API Reference

Base path: `http://localhost:3000/api/v1` through the local one-origin gateway, or the API's internal `http://localhost:4101/api/v1` during isolated backend work.

### Health

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/health` | None | `{ status: 'ok' }` |
| GET | `/health/ready` | None | Readiness, including required database migrations; returns 503 while the schema is incomplete |

### Central Identity and Authentication

All registration and login flows use the central Auth app and `/central/*` API family. Registration creates a pending account, then requires email activation before sign-in. The next step offers optional SMS phone verification, which can be skipped or completed later from account security settings. Normal login verifies the password and creates the central SSO session directly without SMS. SMS OTP remains available for recovery and sensitive-action flows that require it. Exact route request/response schemas are defined in `server1.1/src/auth/central-routes.ts`.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/central/capabilities` | None | Reports whether required email and SMS delivery is configured |
| POST | `/central/register` | None | Begin public CLIENT or SELLER registration and verification |
| POST | `/central/login` | None | Verify password and establish central SSO session; return the server-held role |
| POST | `/central/login/otp` | None | Retired; returns `410 LOGIN_OTP_REMOVED` |
| GET | `/central/session` | Central session | Inspect current central authentication state |
| GET | `/sso/authorize` | Central session or redirect to Auth | Begin an allowlisted application authorization flow |
| POST | `/sso/token` | PKCE verifier | Exchange one-time authorization code for an app-specific session |
| POST | `/sso/logout` | Session | Revoke central SSO session and linked application sessions |

Session-management routes are under `/api/v1/sessions/*`; verification, recovery, account lifecycle and step-up routes are under `/api/v1/central/*`.

The old password-only registration/login endpoints remain only as disabled compatibility routes and return `410 CENTRAL_AUTH_REQUIRED`.

### Client — Profiles & Reference Data

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/client/profile` | CLIENT | Profile + vehicles |
| PATCH | `/client/profile` | CLIENT | Update profile + replace vehicle list |
| GET | `/client/categories` | CLIENT | Active categories |
| GET | `/client/governorates` | CLIENT | 24 Tunisian governorates |

### Seller — Profiles

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/seller/profile` | SELLER | Seller profile + category links |
| PATCH | `/seller/profile` | SELLER | Update profile + category links |

### Client — Spare Part Requests

| Method | Path | Auth | Body / Notes | Description |
|--------|------|------|-------------|-------------|
| GET | `/client/requests` | CLIENT | `?page&limit` | Paginated requests with offer counts |
| POST | `/client/requests` | CLIENT | Requires `Idempotency-Key` header; `governorateId` required; OEM ref required unless `referenceUnavailable=true` | Create request |
| GET | `/client/requests/:id` | CLIENT | — | Request detail + offers + seller info |
| PATCH | `/client/requests/:id` | CLIENT | Only while `PUBLISHED` with no offers | Edit request |
| POST | `/client/requests/:id/cancel` | CLIENT | — | Cancel request; rejects all PENDING offers, notifies sellers |

### Client — Request Images

| Method | Path | Auth | Notes | Description |
|--------|------|------|-------|-------------|
| POST | `/client/request-photos` | CLIENT | Raw binary body, max 5 MiB, JPEG/PNG/WebP, magic byte checked, max 10 unattached/client | Upload image |
| DELETE | `/client/request-photos/:imageId` | CLIENT | Unattached images only | Delete image |
| GET | `/client/requests/:requestId/images/:imageId` | CLIENT | Integrity verified on serve | Serve image |

### Seller — Offers

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/seller/requests` | verifiedSeller | Open requests where seller has not yet made an offer |
| GET | `/seller/requests/:id` | verifiedSeller | Request detail from seller perspective |
| POST | `/seller/offers` | verifiedSeller | Create offer (7-day expiry; 1 pending offer per request enforced by DB) |
| GET | `/seller/offers` | verifiedSeller | Seller's offers (auto-sweeps expired) |
| PUT | `/seller/offers/:id` | verifiedSeller | Edit pending offer (before expiry and acceptance) |
| PATCH | `/seller/offers/:id` | verifiedSeller | Withdraw offer (PENDING → WITHDRAWN only) |

### Client — Offers

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/client/offers` | CLIENT | All offers on client's requests (auto-sweeps expired) |
| POST | `/client/offers/:id/reject` | CLIENT | Reject offer (PENDING → REJECTED, notifies seller) |
| POST | `/client/offers/:id/accept` | CLIENT | Accept offer (atomic: creates Order, closes competing offers, creates Conversation) |
| POST | `/client/offers/:id/conversation` | CLIENT | Find or create pre-acceptance conversation |

### Orders

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/client/orders` | CLIENT | Paginated client orders |
| GET | `/client/orders/:id` | CLIENT | Order detail (request, offer, seller, events, conversations) |
| GET | `/seller/orders` | verifiedSeller | Paginated seller orders |
| GET | `/seller/orders/:id` | verifiedSeller | Order detail (request, offer, client, events, conversations) |
| PATCH | `/orders/:id/status` | CLIENT or SELLER | State machine transitions (see Order State Machine above) |
| POST | `/seller/orders/:id/events` | verifiedSeller | Log order event with note |

### Conversations & Messaging

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/conversations` | Any | All conversations for authenticated user |
| GET | `/conversations/:id/messages` | Any | Paginated messages (max 100) |
| POST | `/conversations/:id/messages` | Any | Send message (max 5000 chars); creates Notification for other participants |
| GET | `/notifications` | Any | All notifications |
| PATCH | `/notifications/:id/read` | Any | Mark single notification read |
| PATCH | `/notifications/read-all` | Any | Mark all notifications read |

### Client — Support

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/client/support/conversation` | CLIENT | Get support conversation (or null) |
| POST | `/client/support/conversation` | CLIENT | Create support conversation |
| GET | `/client/support/conversation/messages` | CLIENT | Support messages with sender role |
| POST | `/client/support/conversation/messages` | CLIENT | Send message (notifies all HOST users) |

### Host — Support

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/host/support/conversations` | HOST | All support conversations |
| GET | `/host/support/conversations/:id/messages` | HOST | Messages in conversation |
| POST | `/host/support/conversations/:id/messages` | HOST | Reply (notifies client) |

### Seller — Documents

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/seller/documents?kind=...` | SELLER | Upload doc (`RNE_DOC`\|`TAX_DOC`\|`ADDRESS_DOC`\|`AUTHORIZATION_DOC`); max 5 MiB; PDF/JPEG/PNG/WebP; resets verification to PENDING |
| GET | `/seller/documents` | SELLER | List seller documents |
| DELETE | `/seller/documents/:kind` | SELLER | Delete PENDING or REJECTED doc only |
| GET | `/seller/documents/:documentId/content` | SELLER | Download (owner only) |
| GET | `/admin/seller-documents/:documentId/content` | HOST | Download (host only) |

### Seller — Inventory

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/seller/inventory` | SELLER | Paginated inventory (search, category filter) |
| GET | `/seller/inventory/:id` | SELLER | Item detail |
| POST | `/seller/inventory` | SELLER | Create item (price in TND millimes; creates InventoryEvent if stock > 0) |
| PATCH | `/seller/inventory/:id` | SELLER | Update item metadata (not stock) |
| POST | `/seller/inventory/:id/stock` | SELLER | Adjust stock (delta, transactional, never negative) |
| DELETE | `/seller/inventory/:id` | SELLER | Soft delete (status → ARCHIVED) |

### Seller — Dashboard & Analytics

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/seller/dashboard` | SELLER | KPIs: active requests, pending offers, orders in progress, completed orders, revenue, low stock alerts |
| GET | `/seller/sales` | SELLER | Date-filtered: completed sales, revenue TND, avg order value, history |

### Host / Admin Operations

#### Admin Routes (`/api/v1/admin/`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/admin/dashboard` | HOST | Summary counts |
| GET | `/admin/sellers/pending-verification` | HOST | Sellers awaiting KYB |
| POST | `/admin/sellers/:id/verification` | HOST | Set VERIFIED/REJECTED (requires all 4 docs APPROVED for VERIFIED) |
| PATCH | `/admin/seller-documents/:docId/review` | HOST | APPROVED/REJECTED (auto-sets seller to REJECTED if doc rejected) |
| PATCH | `/admin/sellers/:id/status` | HOST | Suspend/activate seller |
| GET | `/admin/requests` | HOST | All requests (oversight) |
| GET | `/admin/orders` | HOST | All orders (oversight) |
| GET | `/admin/offers` | HOST | All offers (oversight) |

#### Host Compatibility Routes (`/api/v1/host/`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/host/dashboard` | HOST | 12-month rolling metrics, charts, audit |
| GET | `/host/reports` | HOST | Date-bounded analytics |
| GET/PATCH | `/host/users` | HOST | User list + suspend (deletes sessions on suspend) |
| GET | `/host/users/:id/registration` | HOST | User registration details |
| GET | `/host/sellers` | HOST | Seller directory |
| PATCH | `/host/sellers/:id/verification` | HOST | Verification action |
| GET | `/host/sellers/:id/documents` | HOST | Seller documents |
| GET | `/host/sellers/:id/documents/:docId/file` | HOST | Download document |
| PATCH | `/host/sellers/:id/documents/:docId/review` | HOST | Review document |
| GET | `/host/requests` | HOST | All requests |
| GET | `/host/offers` | HOST | All offers |
| GET | `/host/orders` | HOST | All orders |
| GET | `/host/transactions` | HOST | GMV ledger |
| GET/POST/PATCH/DELETE | `/host/categories` | HOST | Category CRUD |
| GET | `/host/activity` | HOST | Audit log |
| GET/PATCH | `/host/settings` | HOST | Platform settings (commissionRate, escrowHoldHours, restrictDirectContact, requireSellerVerification, platformName, supportEmail, emailAlerts) |

---

## 12. Feature Catalogue

| Feature | Status | Frontend | Backend | Known Issues |
|---------|--------|----------|---------|-------------|
| Client registration & login | ✅ Implemented | `client/src/pages/LoginPage`, `RegisterPage` | `src/auth/routes.ts` | — |
| Seller registration (4-step) | ✅ Implemented | `seller/src/pages/RegisterPage` | `src/auth/routes.ts` | `representativeRole` and `storeCount` dropped from payload (🔧 bug) |
| Host login | ✅ Implemented | `admin/src/pages/LoginPage` | `src/auth/routes.ts` | — |
| Session management | ✅ Implemented | Zustand store | `src/auth/session.ts` | — |
| Spare-part request creation | ✅ Implemented | `client/src/pages/ClientCreateRequest` | `src/marketplace/request-routes.ts` | Garage autofill not wired (⚠️ partial) |
| Request image upload | ✅ Implemented | Step 4 of create wizard | `src/marketplace/request-image-routes.ts` | — |
| Offer submission | ✅ Implemented | `seller/src/pages/CreateOffer` | `src/marketplace/offer-routes.ts` | — |
| Offer expiration (7-day) | ✅ Implemented | — | `offer-expiration-worker.ts` | — |
| Offer accept/reject | ✅ Implemented | `ClientRequestDetail`, `ClientOffers` | `src/marketplace/offer-routes.ts` | — |
| Order lifecycle | ✅ Implemented | `ClientOrderDetail`, `seller/Orders` | `src/marketplace/order-routes.ts` | — |
| Messaging (conversations) | ✅ Implemented | `ClientMessages`, `seller/Messages` | `src/marketplace/communication-routes.ts` | Seller order conversation creation sends wrong ID (🔧 bug) |
| In-app notifications | ✅ Implemented | `ClientNotifications`, `seller/Notifications` | `communication-routes.ts` | — |
| Seller verification (KYB) | ✅ Implemented | `admin/RegistrationDetailsModal` | `admin-routes.ts`, `host-compat-routes.ts` | — |
| Seller document upload | ✅ Implemented | `seller/pages/RegisterPage` (step 4) | `seller-document-routes.ts` | — |
| Seller inventory management | ✅ Implemented | `seller/src/pages/Inventory` | `seller-business-routes.ts` | No Host UI for inventory |
| Seller analytics / sales | ✅ Implemented | `seller/src/pages/Sales` | `seller-business-routes.ts` | — |
| Admin dashboard | ✅ Implemented | `admin/Overview` | `host-compat-routes.ts` | — |
| Admin user management | ✅ Implemented | `admin/Users`, `admin/Clients` | `host-compat-routes.ts` | — |
| Admin seller verification | ✅ Implemented | `admin/Sellers` | `admin-routes.ts` | — |
| Admin category CRUD | ✅ Implemented | `admin/Categories` | `host-compat-routes.ts` | — |
| Admin platform settings | ✅ Implemented | `admin/Settings` | `host-compat-routes.ts` | Settings are policy-only; no payment integration |
| Admin reports & analytics | ✅ Implemented | `admin/Reports` | `host-compat-routes.ts` | — |
| Audit log | ✅ Implemented | `admin/Activity` | `host-compat-routes.ts` | — |
| Support chat (client ↔ host) | ✅ Implemented | `ClientSupport`, `admin/Support` | `communication-routes.ts` | — |
| Seller dashboard | ✅ Implemented | `seller/Dashboard` | `seller-business-routes.ts` | "Verified Seller" badge renders unconditionally (🔧 bug) |
| Client garage / saved vehicles | ⚠️ Partial | Profile stores vehicles in DB, but create-request form does NOT autofill them | `profile-routes.ts` | Garage autofill not implemented |
| Payment processing | ❌ Not Implemented | Transactions page shows "Not connected" | No payment routes exist | Planned future feature |
| Payout records | ❌ Not Implemented | Explicitly "Not connected" in admin UI | — | Planned future feature |
| Real-time push notifications | ❌ Not Implemented | Polling only (5–8s intervals) | No WebSocket/SSE | Planned future feature |
| VIN lookup | ❌ Not Implemented | — | — | Mentioned in docs |
| Email notifications | ❌ Not Implemented | Settings UI has toggle, but backend does not send emails | — | Planned future feature |
| Anti-virus scanning on uploads | ❌ Not Implemented | — | — | Known security gap |
| Expired offers tab (seller) | ❌ Not Implemented | Missing from `seller/Offers` tabs | — | UI gap |
| Header search bar (client) | 🔧 Known Bug | Decorative — no `onChange` handler, never submits | — | Left from prototype |

---

## 13. Security Architecture

### Authentication & Sessions

```
Registration/Login
   │
   ├─ Password: scrypt(password, salt[16 random bytes], N=32768, r=8, p=1) → 64 bytes
   │            Stored as "salt:key" (hex)
   │
   ├─ Session token: crypto.randomBytes(32) → base64url (43 chars)
   │                 Stored in DB as SHA-256(token) only
   │
   └─ Cookie: talel_session=<token>
              httpOnly=true, path=/api/v1
              sameSite=lax (dev) | none (prod)
              secure=false (dev) | true (prod)
              maxAge=SESSION_TTL_HOURS (default 720h)
```

### Transport & Origin Security

| Mechanism | Implementation |
|-----------|---------------|
| **CORS** | Dynamic allowlist from `ALLOWED_ORIGINS` env; `credentials: true` |
| **CSRF guard** | `createRequireTrustedOrigin` middleware on `/api/v1`: checks `Origin` header for state-changing methods (POST/PUT/PATCH/DELETE) |
| **Security headers** | Helmet 8.1.0 (CSP, HSTS, X-Frame-Options, etc.) |
| **X-Powered-By** | Suppressed |

### Input Security

| Mechanism | Implementation |
|-----------|---------------|
| **Request validation** | Zod schemas on all endpoints |
| **SQL injection** | Prevented via Prisma parameterized queries |
| **Body size limit** | `express.json({ limit: '256kb' })` |
| **File type validation** | MIME type + magic byte check on upload |
| **File size limit** | 5 MiB for documents, 5 MiB for request images |
| **Error responses** | No stack traces in production (`createErrorHandler`) |

### Rate Limiting

> [!WARNING]
> Rate limiting is **in-memory** (not Redis). It does not persist across restarts and does not share state across multiple instances. This is a known limitation for horizontal scaling.

- 10 requests per 15 minutes per IP
- Applied only to auth endpoints

### Known Security Gaps

| Gap | Severity | Notes |
|-----|----------|-------|
| In-memory rate limiting | Medium | Resets on restart; ineffective with multiple instances |
| Local disk file storage | Medium | Not shared across instances; files must be backed up separately |
| No antivirus scanning on uploads | Medium | Uploaded documents and images are not scanned for malware |
| `sameSite=none` in production | Low | Requires careful CORS configuration; needed for cross-origin cookie delivery |

---

## 14. File Storage

Talel uses **local disk storage** for two categories of private files:

| Category | Env Variable | Default Path | Access Control |
|----------|-------------|-------------|----------------|
| Seller KYB documents | `DOCUMENT_STORAGE_DIR` | `./var/private-documents` | Seller (own) or HOST only |
| Client request images | `REQUEST_IMAGE_STORAGE_DIR` | `./var/private-request-images` | Request owner only |

### Storage Details

- Files are stored with **UUID filenames** (not original names) to prevent path traversal
- **SHA-256 integrity check** on every download — corrupt or tampered files are rejected
- Files are served directly by Express (not through a CDN or object storage)
- Upload is **raw binary** (not multipart/form-data) for images; standard form for documents

### Production Limitations

> [!CAUTION]
> Local disk storage is **not suitable for multi-instance production deployments**. Each server instance would have its own disconnected file store. For production, migrate to object storage (e.g., AWS S3, Cloudflare R2, MinIO) and update `private-document-storage.ts`.

---

## 15. Testing

### Coverage by Portal

| Portal | Framework | Tests | Status |
|--------|-----------|-------|--------|
| `server1.1/` | Vitest + Supertest | Unit tests + integration tests | Integration tests require dedicated test DB (`TEST_DATABASE_URL`) |
| `client/` | Vitest | 26 unit tests | ✅ All passing |
| `admin/` | Node.js test runner | 4 tests | ✅ All passing |
| `seller/` | — | Tests exist | Status not confirmed |

### Running Tests

```bash
# Server unit tests
cd server1.1
npm test

# Server integration tests (requires TEST_DATABASE_URL)
npm run test:integration

# Client tests
cd client
npm test

# Admin tests
cd admin
npm test
```

### Coverage Gaps

| Gap | Impact |
|-----|--------|
| No E2E browser tests (no Playwright or Cypress) | Cross-portal workflows untested |
| CI workflow updated, first remote run pending | GitHub Actions has not yet verified the new PostgreSQL roles and integration job |
| Seller integration tests status unknown | Potential regressions |
| No load or performance tests | Scaling characteristics unknown |

---

## 16. Current Project Status

> [!NOTE]
> Status as of 2026-11-28, including local authentication and migration checks. The platform is **not ready for public production launch**.

| Feature Area | Status | Notes |
|-------------|--------|-------|
| Core marketplace flow | 🟢 Working | Request → Offer → Order → Completion cycle implemented |
| Authentication | 🟡 Partial | Central Auth, password sign-in, role-based routing, SSO and session checks are implemented; email is needed for registration activation and password recovery, SMS for optional phone verification and SMS-dependent recovery/sensitive actions, and live cross-app SSO remains unverified |
| Seller KYB verification | 🟢 Working | 4-document upload + admin review workflow complete |
| Messaging & notifications | 🟡 Partial | In-app only; real-time requires polling; no email/push |
| Seller inventory | 🟢 Working | Full CRUD with stock adjustment |
| Admin oversight | 🟢 Working | Full dashboard, reports, audit log |
| Payment processing | 🔴 Not Implemented | TND amounts are agreements only; no payment gateway |
| File storage | 🟡 Partial | Works locally; not production-scalable |
| CI/CD | 🟡 Pending verification | Workflow now covers `server1.1` and Auth/Client/Seller/Admin; no GitHub Actions result yet |
| Rate limiting | 🟡 Partial | Works but in-memory; not scalable |
| Garage autofill | 🔴 Not Implemented | Vehicles saved in profile but not used in request form |
| Email notifications | 🟡 Partial | Provider adapter and outbox exist; no provider is selected/configured and real delivery is unverified |
| VIN lookup | 🔴 Not Implemented | — |
| Anti-virus scanning | 🔴 Not Implemented | — |
| Tunisian legal compliance | 🟡 Planned | Architecture documented; not yet enforced |

---

## 17. Known Issues & Technical Debt

1. **🔧 Seller conversation creation sends wrong ID** (`seller/src/pages/Messages` or order detail) — `requestId` is passed where `offerId` is expected when creating an order-linked conversation. Affects all seller messaging for orders.

2. **🔧 "Verified Seller" badge renders unconditionally** (`seller/src/pages/Dashboard`) — The badge is shown regardless of actual `verificationStatus`. Misleads unverified sellers.

3. **🔧 `representativeRole` and `storeCount` dropped from registration** (`seller/src/pages/RegisterPage`) — Form captures these fields in step 3 but the POST body builder omits them. Data is silently lost.

4. **🔧 Silent messaging failure in seller portal** — The messaging catch block catches errors but does not display them to the user. Failed sends give no feedback.

5. **⚠️ Garage autofill missing** (`client/src/pages/ClientCreateRequest`) — Vehicles saved to `ClientProfile` via PATCH are not available as autofill in the create-request wizard. User must re-enter vehicle details every time.

6. **⚠️ Header search bar is decorative** (`client/`) — The desktop search input in the header has no `onChange` handler and never submits. It is non-functional.

7. **⚠️ CI workflow not yet verified remotely** (`.github/workflows/ci.yml`) — It now targets `server1.1/` and all four frontends, with an isolated PostgreSQL migration/integration job. A successful GitHub Actions run is still required.

8. **⚠️ In-memory rate limiting** (`server1.1/src/auth/rate-limit.ts`) — Does not scale horizontally; resets on restart. Replace with Redis-backed limiting for production.

9. **⚠️ Algerian fallback mock data** (`seller/`) — Prototype mock data contains Algerian addresses (Algiers) and `+213` phone prefixes. Visible if API data fails to load.

10. **⚠️ Expired offers tab missing** (`seller/src/pages/Offers`) — Tabs only show All/Pending/Accepted/Rejected. Expired offers are queryable from the server but not surfaced.

11. **⚠️ `server/` (legacy) still present in repo** — The deprecated Port 4000 server lives alongside `server1.1/`. It should be removed to prevent confusion and accidental use.

12. **⚠️ Zustand store mock mutation methods** (`admin/`) — `acceptOffer`, `rejectOffer`, and similar methods from the prototype era still exist in the admin store but are never called. Tech debt but harmless.

13. **⚠️ Local file storage not production-ready** — Both `DOCUMENT_STORAGE_DIR` and `REQUEST_IMAGE_STORAGE_DIR` write to local disk. Multi-instance deployments will have split file stores.

14. **⚠️ No antivirus scanning** — Uploaded documents and images are validated for type/size but not scanned for malware.

---

## 18. Development Roadmap

### Phase 1 — Bug Fixes & Stability (Immediate)

| Priority | Issue | File |
|----------|-------|------|
| 🔴 Critical | Fix seller order conversation creation (wrong ID) | `seller/src/pages/` |
| 🔴 Critical | Run GitHub Actions and fix any PostgreSQL integration/permission failures | `.github/workflows/ci.yml` |
| 🔴 High | Fix "Verified Seller" badge (check actual status) | `seller/src/pages/Dashboard` |
| 🔴 High | Fix `representativeRole`/`storeCount` dropped from registration | `seller/src/pages/RegisterPage` |
| 🔴 High | Show error feedback on messaging failure | `seller/src/pages/Messages` |
| 🟡 Medium | Remove decorative header search or implement it | `client/src/` |
| 🟡 Medium | Remove Algerian fallback mock data | `seller/src/` |
| 🟡 Medium | Add "Expired" tab to seller offers | `seller/src/pages/Offers` |
| 🟡 Medium | Wire garage autofill in create-request wizard | `client/src/pages/ClientCreateRequest` |

### Phase 2 — Infrastructure Hardening

| Feature | Priority | Notes |
|---------|----------|-------|
| Redis-backed rate limiting | 🔴 High | Required for horizontal scaling |
| Object storage (S3/R2/MinIO) | 🔴 High | Required for multi-instance |
| Email notification service | 🟡 Medium | SMTP integration for order/offer events |
| Redis session store | 🟡 Medium | Replace in-memory sessions |
| Antivirus scanning | 🟡 Medium | ClamAV or cloud equivalent on uploads |
| E2E test suite (Playwright) | 🟡 Medium | Cross-portal workflow testing |

### Phase 3 — Feature Completion

| Feature | Priority | Notes |
|---------|----------|-------|
| Payment gateway integration | 🔴 High | Required for revenue; TND amounts are currently agreements only |
| Real-time messaging (WebSocket/SSE) | 🟡 Medium | Replace 5–8s polling |
| VIN lookup integration | 🟢 Low | Vehicle data autofill from VIN |
| Seller subscription billing | 🟢 Low | Revenue model |
| Mobile app | 🟢 Low | — |

### Phase 4 — Legal & Compliance

| Requirement | Law | Status |
|-------------|-----|--------|
| E-commerce compliance | Law 2000-83 | Planned |
| Data protection (INPDP registration) | Law 2004-63 | Planned |
| Payment operator licensing | Tunisian BCT | Blocked on Phase 3 |

---

## 19. Installation & Setup

### Prerequisites

| Requirement | Version |
|-------------|---------|
| Node.js | ≥ 20.19.0, < 25 |
| PostgreSQL | 17 |
| npm | Included with Node.js |

> [!NOTE]
> The local development database runs on **port 55433** (non-standard). Adjust your PostgreSQL installation or connection string accordingly.

### Step 1: Clone the Repository

```bash
git clone <repository-url>
cd talel
```

### Step 2: Set Up PostgreSQL Databases

Connect to your PostgreSQL 17 instance (port 55433 locally) and create the databases and users:

```sql
-- Development database
CREATE USER talel_dev WITH PASSWORD 'your-dev-password-here';
CREATE DATABASE talel_server_1_1_dev OWNER talel_dev;
GRANT ALL PRIVILEGES ON DATABASE talel_server_1_1_dev TO talel_dev;

-- Test database (optional, for integration tests)
CREATE USER talel_test WITH PASSWORD 'your-test-password-here';
CREATE DATABASE talel_server_1_1_test OWNER talel_test;
GRANT ALL PRIVILEGES ON DATABASE talel_server_1_1_test TO talel_test;
```

### Step 3: Configure the Backend

```bash
cd server1.1
cp .env.example .env
```

Edit `.env` and fill in real values (see [Environment Variables Reference](#20-environment-variables-reference)):

```env
DATABASE_URL=postgresql://talel_dev:your-dev-password-here@127.0.0.1:55433/talel_server_1_1_dev?schema=public
# TEST_DATABASE_URL=postgresql://talel_test:your-test-password-here@127.0.0.1:55433/talel_server_1_1_test?schema=public
```

### Step 4: Install Backend Dependencies & Migrate

```bash
cd server1.1
npm install
npm run db:migrate        # Run Prisma migrations
npm run db:seed           # Seed governorates and categories
```

### Step 5: Create the Initial Host Account

```bash
npm run db:create-host:dev
```

Follow the prompts to set the host email and password. This creates the first `HOST` role user.

### Step 6: Start the Backend

```bash
npm run dev
# Server starts on http://localhost:4101
```

Verify: `curl http://localhost:4101/health` should return `{"status":"ok"}`. For the full one-origin product, use `npm run dev:all` from the repository root and browse to `http://localhost:3000`.

### Step 7: Configure & Start the Client Frontend (standalone development)

```bash
cd ../client
npm install
# Optional: for standalone Vite development only, set VITE_API_BASE_URL=http://localhost:4101/api/v1
npm run dev
# Client portal starts on http://localhost:3001
```

### Step 8: Configure & Start the Seller Frontend

```bash
cd ../seller
npm install
npm run dev
# Seller portal starts on http://localhost:3002
```

### Step 9: Configure & Start the Admin Frontend

```bash
cd ../admin
npm install
npm run dev
# Admin portal starts on http://localhost:3003 (strictPort)
```

---

## 20. Environment Variables Reference

All variables are defined in `server1.1/.env.example`.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NODE_ENV` | Yes | `development` | `development` or `production` |
| `PORT` | No | `4101` | HTTP port for the API server |
| `LOG_LEVEL` | No | `info` | Log verbosity (`debug`, `info`, `warn`, `error`) |
| `SESSION_TTL_HOURS` | No | `720` | Session lifetime in hours (30 days) |
| `ALLOWED_ORIGINS` | Yes | See below | Comma-separated list of allowed CORS origins |
| `DOCUMENT_STORAGE_DIR` | Yes | `./var/private-documents` | Absolute or relative path for seller KYB documents |
| `REQUEST_IMAGE_STORAGE_DIR` | Yes | `./var/private-request-images` | Absolute or relative path for client request photos |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string (Prisma format) |
| `TEST_DATABASE_URL` | Integration tests only | — | Separate test database connection string |

**Origins:** `npm run dev:all` configures `http://localhost:3000` as the one local browser origin. The following example is only for standalone Vite servers:
```
http://localhost:3001,http://localhost:3002,http://localhost:3003,http://127.0.0.1:3001,http://127.0.0.1:3002,http://127.0.0.1:3003
```

**Frontend Variables:**

| Variable | Portal | Default | Description |
|----------|--------|---------|-------------|
| `VITE_API_BASE_URL` | `client/` | Auto-detected | Override API base URL |

---

## 21. Development Commands

### Unified workspace on one port

Run all workspaces and the shared API behind one local browser entry point:

```bash
npm run dev:all
```

Open `http://localhost:3000`. Sign in once at `/` with your identifier and password; the Auth app uses the role returned by `server1.1` to open Client at `/client/`, Seller at `/seller/`, or Host/Admin at `/admin/`. Account creation can proceed before email or SMS delivery is configured, but email activation is required before sign-in. Users may skip the following phone-verification step and use the account with an unverified phone; SMS remains part of SMS-dependent recovery and sensitive account actions. The role is never accepted as an authorization claim from the browser. The command runs the existing Vite apps and API on internal development ports behind a local gateway. Ctrl+C stops the gateway and its child servers.

The individual per-app development commands below remain available. This is a local development topology; production routing, HTTPS and exact SSO callbacks still need explicit deployment configuration.

### Backend (`server1.1/`)

```bash
npm run dev              # Start dev server with hot reload (ts-node / tsx watch)
npm run build            # Compile TypeScript to dist/
npm start                # Run compiled production build
npm test                 # Run unit tests (Vitest)
npm run test:integration # Run integration tests (requires TEST_DATABASE_URL)
npm run test:coverage    # Run tests with coverage report
npm run db:migrate       # Apply Prisma migrations (prisma migrate dev)
npm run db:seed          # Seed reference data (governorates, categories)
npm run db:reset         # Reset database and re-seed (DESTRUCTIVE)
npm run db:studio        # Open Prisma Studio (browser DB GUI)
npm run db:create-host:dev  # Create initial HOST account interactively
npm run lint             # ESLint
npm run typecheck        # TypeScript type checking
```

### Client Portal (`client/`)

```bash
npm run dev              # Vite dev server on port 3001
npm run build            # Production build to dist/
npm run preview          # Preview production build
npm test                 # Vitest unit tests (26 tests)
npm run typecheck        # TypeScript type checking
```

### Seller Portal (`seller/`)

```bash
npm run dev              # Vite dev server on port 3002
npm run build            # Production build to dist/
npm run preview          # Preview production build
npm test                 # Tests
```

### Admin Portal (`admin/`)

```bash
npm run dev              # Vite dev server on port 3003 (strictPort)
npm run build            # Production build to dist/
npm run preview          # Preview production build
npm test                 # Node.js test runner (4 tests)
npm run typecheck        # TypeScript type checking
```

---

## 22. Creating the Initial Host Account

The admin portal requires at least one `HOST` role user. There is no self-registration for HOST accounts — they must be created via the seed script.

```bash
cd server1.1
npm run db:create-host:dev
```

This interactive script will prompt for:
- Email address
- Password (minimum requirements apply)
- Display name

The created user will have the single `HOST` role and can sign in at `http://localhost:3000`; the role routes the authenticated user to `/admin/`.

> [!IMPORTANT]
> Run this only once per environment. TALEL permits exactly one permanent HOST identity; public registration and additional Host creation are disabled.

---

## 23. Troubleshooting

### Cannot connect to PostgreSQL

**Symptom:** `Error: connect ECONNREFUSED 127.0.0.1:55433`

**Solution:** The local PostgreSQL installation uses port **55433** (non-standard). Check that:
1. PostgreSQL is running: `pg_ctl status` or check Services on Windows
2. It is configured to listen on port 55433
3. `DATABASE_URL` in `server1.1/.env` matches exactly

### `/health/ready` returns 503

**Symptom:** `/health/ready` returns `503` with either a database error or `DATABASE_SCHEMA_NOT_READY`.

**Solution:** For a database error, check `DATABASE_URL` and PostgreSQL. For `DATABASE_SCHEMA_NOT_READY`, apply the pending migrations with the guarded environment-specific database command after confirming the migration role owns the required schema objects.

### "Verification required" shown even though seller is verified

**Symptom:** Seller portal shows verification badge but seller cannot perform verified actions.

**Solution:** The Zustand store (with `persist`) may have cached stale state. Clear `localStorage` in the browser and log in again.

### Standalone Admin Vite server won't start on port 3003

**Symptom:** `Error: Port 3003 is already in use`

**Solution:** `strictPort: true` is set in `admin/vite.config.ts`. Find and kill the process using port 3003:

```bash
# Windows
netstat -ano | findstr :3003
taskkill /PID <pid> /F
```

### CORS errors in browser

**Symptom:** `Access-Control-Allow-Origin` errors when frontend calls API

**Solution:** With `npm run dev:all`, the gateway origin `http://localhost:3000` is added automatically. For standalone Vite development only, add the exact frontend origin to `ALLOWED_ORIGINS` in `server1.1/.env`.

### Prisma migration errors

**Symptom:** `Error: Migration failed`

**Solution:** Inspect the failed migration and preserve the database. Use the guarded environment-specific database command and the documented recovery procedure in `server1.1/README.md`; do not reset a database that contains user or marketplace data.

### Integration tests fail

**Symptom:** Integration tests cannot connect to test database

**Solution:** Uncomment and set `TEST_DATABASE_URL` in `server1.1/.env` and ensure the test database exists (see [Setup Step 2](#step-2-set-up-postgresql-databases)).

---

## 24. Production Deployment Notes

> [!CAUTION]
> The platform is **not ready for public production**. The following changes are required before any production launch.

### Required Infrastructure Changes

| Item | Current State | Production Requirement |
|------|--------------|----------------------|
| File storage | Local disk | Object storage (AWS S3, Cloudflare R2, MinIO, etc.) |
| Rate limiting | In-memory | Redis-backed (e.g., `rate-limiter-flexible` + Redis) |
| Session tokens | In-memory / DB only | Consider Redis session store for performance |
| Payment processing | ❌ Not implemented | Integrate Tunisian payment gateway |
| Email notifications | ❌ Not implemented | SMTP or transactional email service |
| TLS/HTTPS | Not configured | Required; set `secure: true` on cookies, `sameSite: none` |
| Reverse proxy | None | Nginx or Cloudflare in front of Express |
| Process manager | None | PM2 or Docker container orchestration |
| Log aggregation | Console only | Structured logging to ELK / Datadog / Cloud Logging |
| Database backups | None configured | Automated pg_dump or managed DB service |
| Antivirus scanning | None | ClamAV or cloud AV on file uploads |

### Environment Differences

| Setting | Development | Production |
|---------|-------------|------------|
| `NODE_ENV` | `development` | `production` |
| Cookie `secure` | `false` | `true` |
| Cookie `sameSite` | `lax` | `none` |
| Stack traces in errors | Shown | Suppressed (already handled by `createErrorHandler`) |
| `LOG_LEVEL` | `debug` or `info` | `warn` or `error` |

### Cookie Configuration for Production

Since `sameSite: none` is required in production (cross-origin cookie delivery between frontends and API), ensure:
1. HTTPS is enforced on all origins
2. `ALLOWED_ORIGINS` lists exact production frontend URLs
3. `secure: true` is set (handled automatically when `NODE_ENV=production`)

### Database

- Use a managed PostgreSQL 17 service (AWS RDS, Supabase, Neon, etc.)
- Remove the non-standard port 55433 — use standard 5432 in production
- Enable connection pooling (PgBouncer or Prisma Accelerate)
- Set `DATABASE_URL` as a secret in your deployment environment

---

## 25. Investigation Report

This README was produced from a systematic code investigation of the entire Talel repository. The following files were inspected:

### Backend (`server1.1/`)

- `src/main.ts`, `src/app.ts`, `src/config/env.ts`
- `src/auth/routes.ts`, `session.ts`, `store.ts`, `authorize.ts`, `password.ts`, `rate-limit.ts`, `context.d.ts`
- `src/marketplace/request-routes.ts`, `offer-routes.ts`, `order-routes.ts`, `communication-routes.ts`, `profile-routes.ts`, `admin-routes.ts`, `seller-document-routes.ts`, `seller-business-routes.ts`, `request-image-routes.ts`, `host-compat-routes.ts`
- `src/marketplace/offer-expiration-worker.ts`
- `src/health/routes.ts`
- `src/http/middleware/error-handler.ts`, `not-found.ts`, `require-origin.ts`
- `src/db/prisma.ts`, `src/domain/email.ts`, `src/domain/money.ts`
- `src/storage/private-document-storage.ts`
- `src/observability/logger.ts`
- `prisma/schema.prisma` (complete — 27 models, all enums, all relations, all indexes)
- `prisma/migrations/20261024120000_initial_foundation/migration.sql`
- `prisma/seed.ts`
- `package.json`, `.env.example`, `tsconfig.json`, `tsconfig.build.json`
- `tests/` (all test files), `vitest.config.ts`, `vitest.integration.config.ts`
- `scripts/` (all scripts including `db:create-host:dev`)

### Client Frontend (`client/`)

- `package.json`, `vite.config.ts`, `.env.example`
- `src/main.tsx`, `src/App.tsx`
- `src/api/client.ts`
- All files in `src/pages/` (13 page components)
- `src/store/` (Zustand store)

### Seller Frontend (`seller/`)

- `package.json`, `vite.config.ts`
- `src/App.tsx`
- All files in `src/pages/` (13+ page components including 4-step registration wizard)
- `src/store/` (Zustand store with persist)

### Admin Frontend (`admin/`)

- `package.json`, `vite.config.ts`
- `src/App.tsx`
- All files in `src/pages/` (14 admin pages)
- `src/store/` (Zustand store with persist + mockData.ts)

### Infrastructure & CI

- `.github/workflows/ci.yml`
- `docs/` directory (product vision, roadmap, technical audit)
- `server/` (deprecated — confirmed as legacy)
- `mdp.txt` (confirmed empty)

### Key Findings

1. The active backend is `server1.1/` (Port 4101). The `server/` directory is a deprecated legacy that must not be used.
2. The CI workflow was corrected to cover the target backend and all four frontends; its first remote run is still pending.
3. No payment gateway has been implemented anywhere in the system.
4. The platform stores real TND values as millimes (BigInt) but no money ever moves — all amounts are order agreement values.
5. The admin frontend is almost entirely connected to real API data, contrary to what the presence of `mockData.ts` might suggest.
6. Several seller portal bugs were found (wrong conversation ID, dropped form fields, unconditional badge, silent errors).
7. File storage is entirely local disk — a production blocker.
8. Rate limiting is in-memory — a production scaling concern.

### Unknowns

- Exact seller test coverage (tests exist but results not confirmed)
- Production deployment history (whether this has been deployed anywhere)
- Actual business registration status and legal entity behind the platform
