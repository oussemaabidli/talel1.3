# TALEL Seller Application — Current State Audit

**Investigation date:** 20 November 2026  
**Scope:** `seller/` source and the server routes called by it. Read-only inspection; no application source was changed. The only deliverable created is this report.

**Current-state update (2026-12-14):** The fulfillment status and timeline controls described in this historical snapshot have since been removed from the Client, Seller, and Admin apps, APIs, and Prisma schemas. Current order records represent accepted offers and do not track delivery progress.

## Executive summary

The checked-in Seller frontend is a React 19 + TypeScript + Vite application with real cookie-authenticated integration to `server1.1` (as stated by `seller/README.md` and visible in `seller/src/api/client.ts`). It is not currently an all-mock prototype. Seller registration, login, seller profile, requests, offer submission and price editing/withdrawal, order viewing/status updates, inventory CRUD/stock adjustment, dashboard/sales reports, messaging, notifications, and verification-document upload all have frontend API calls and corresponding server route implementations.

The application nevertheless contains a second, broad mock marketplace model in Zustand. `seller/src/data/mockData.ts` supplies sample requests, offers, orders, transactions, conversation/messages, notifications, inventory, sellers, and statistics; `seller/src/store/useStore.ts` initializes these, persists only `currentRole`, and retains many cross-role mutations that Seller screens do not use for their live operations. Some live pages write fetched data back into this mock-oriented store. Categories in request/inventory filters remain sourced from `mockCategories`; the global header search is inert. Seller identity is initialized from `/auth/me`, but the layout still reads `currentSeller` from seeded/persisted store data until profile/login updates it.

The app runs as a Vite dev server on port 3002. I could not complete browser runtime inspection: the in-app browser reported `ERR_CONNECTION_TIMED_OUT`, and shell HTTP access to local ports was denied by socket permissions. The API server on port 4101 was therefore not runtime-verified in this audit. All page observations below are source verified; route handlers are also source verified, not runtime proof of deployment/database health.

The platform is useful as a core seller portal, but is not yet a complete transactional business system. No seller-controlled payment processing, payout reconciliation, refunds, shipping-label/tracking integration, customer identity details, product image management, account security settings/password reset, staff accounts, invitations, or role permissions are exposed by this app. Registration collects many company fields and verification documents; the profile page only edits a subset. The Seller application is, in fact, configured for `server1.1`; it is not using the older `server/` backend described in the initial context.

## Current application overview

- **Startup:** `seller/src/main.tsx` mounts `App` in React `StrictMode` and imports global CSS.
- **Routing/init:** `seller/src/App.tsx` uses `BrowserRouter`, lazy page imports, a suspense loader, and checks `/auth/me` before rendering routes. A 401 calls local logout; other errors do not. Protected `/seller/*` routes require the in-memory store's `isAuthenticated`. `/seller/status` itself is not protected.
- **Authentication/session:** `seller/src/api/client.ts` uses `fetch`, `credentials: 'include'`, JSON requests, typed `ApiError`, and a default base URL of `http://localhost:4101/api/v1` (or `VITE_API_BASE_URL` / `VITE_API_URL`). No bearer token is stored or attached. Server session is cookie-based.
- **State:** Zustand + `persist` in `seller/src/store/useStore.ts`; persistence key `autoparts-pro-store`, version 2, and partialization to `currentRole` only. Server-backed screens usually keep local component state, sometimes mirroring data into the store.
- **Visual system:** Tailwind CSS 3 utilities and custom theme/classes in `seller/tailwind.config.js` and `seller/src/index.css`; hand-built components in `seller/src/components/ui/index.tsx`; Lucide icons and Recharts.
- **Environment:** `seller/.env.example` contains the local API URL template. No secret values are included in this report.
- **Build/config:** Vite, React plugin, separate TS configs, PostCSS/Tailwind. `package.json` scripts: `dev` (port 3002), `build`, `preview`, `test`.

## Architecture and important files

```text
seller/
├─ index.html                         Vite HTML shell
├─ package.json / package-lock.json  runtime and scripts
├─ vite.config.ts                    React Vite plugin
├─ tsconfig*.json                    app/node TS configuration
├─ tailwind.config.js                design tokens and content scanning
├─ postcss.config.js                 Tailwind/Autoprefixer
├─ .env.example                      API base URL example
├─ public/                           favicon.svg, icons.svg
├─ src/
│  ├─ main.tsx                       React root, StrictMode, CSS import
│  ├─ App.tsx                        session bootstrap, routes, lazy loading
│  ├─ api/client.ts                  fetch wrapper, errors, cookie credentials
│  ├─ layouts/SellerLayout.tsx       shell, sidebar, mobile nav, header, logout
│  ├─ components/ui/index.tsx        toast, modal, confirm modal, badges,
│  │                                  avatar, empty-state/search/tabs/pagination
│  ├─ components/SellerVerificationNotice.tsx verification gate explanation
│  ├─ pages/                         login, registration, pending status
│  │  └─ seller/                     dashboard, requests/detail/offer,
│  │                                   offers, orders/detail, inventory,
│  │                                   sales, messages, notifications, profile
│  ├─ store/useStore.ts              Zustand mock data and UI state/actions
│  ├─ data/mockData.ts               seeded cross-role sample records/charts
│  ├─ types/index.ts                 domain model/enums (includes obsolete
│  │                                  cross-role entities)
│  ├─ utils/helpers.ts               formatting, status labels/colors, helpers
│  ├─ index.css / App.css            Tailwind base/customs and app styles
│  └─ assets/                        Vite/React samples and hero.png
└─ tests/request-budget.test.mjs     shared TND budget formatting tests
```

There is no separate Seller API service layer beyond `api/client.ts`, no dedicated seller hooks directory, no React context provider, no route-level error boundary, no frontend schema library, and no Seller-specific automated UI/integration suite. Validation is primarily browser-native `required`, type/pattern/min/max constraints plus local checks; server Zod validation exists in `server1.1` route code. There is no client-side request cancellation framework or cache besides exact-path concurrent GET deduplication.

## Routing, shell, and navigation

Routes in `seller/src/App.tsx`:

| Path | Page | Access behavior |
|---|---|---|
| `/` | Login | Redirects authenticated store state to dashboard |
| `/register` | Registration | Redirects authenticated store state to dashboard |
| `/seller/status` | Verification pending screen | Public route; page itself has logout only |
| `/seller/dashboard` | Dashboard | Protected by parent `/seller` |
| `/seller/requests` | Request marketplace | Protected |
| `/seller/requests/:id` | Request details | Protected |
| `/seller/requests/:id/offer` | Offer creation | Protected; verified seller required to submit |
| `/seller/offers` | Seller offers | Protected |
| `/seller/orders` | Orders list | Protected |
| `/seller/orders/:id` | Order details | Protected |
| `/seller/inventory` | Inventory | Protected |
| `/seller/sales` | Sales report | Protected |
| `/seller/messages` | Messages | Protected; verification notice for unverified sellers |
| `/seller/notifications` | Notifications | Protected |
| `/seller/profile` | Shop profile | Protected |
| other | redirect `/` | — |

`SellerLayout.tsx` desktop sidebar exposes all nine sections (Dashboard, Requests, My Offers, Orders, Inventory, Sales, Messages, Notifications, Shop Profile); the profile dropdown links to Shop Profile and Logout. On small screens it supplies an overlay drawer with all items plus a fixed bottom bar for Dashboard, Requests, Orders, Inventory, Messages. The header search input (“Search requests, orders…”) has no state or handler. Notification count loads on every pathname change and silently becomes zero on API failure. Logout calls `/auth/logout`; if it fails, it shows an error and keeps local auth state.

## Page-by-page investigation and interaction inventory

### Login — `src/pages/LoginPage.tsx`

- **Purpose/audience:** authenticate a seller by email/password.
- **Interface:** French two-column responsive brand/login screen, email and password fields, message area, submit state, registration link.
- **Data:** typed form values go to `POST /auth/login`; then `GET /auth/me` fetches account/profile. On success, store gets role/verification and profile fields, then navigation goes to dashboard if verified or `/seller/status` otherwise.
- **Interactions:** submit (`handleLogin`) prevents default, sets busy, sends both requests, updates state and navigates; API failures display `ApiError.message` or generic text. “Forgot password” is a local message saying reset is not available; it calls no endpoint. Registration link navigates to `/register`.
- **Status/issues:** login operation is real assuming API is reachable; password reset is missing. No explicit server logout/session cleanup is done if `/auth/login` succeeds but the subsequent `/auth/me` fails. Validation is browser email/required only.

### Registration/onboarding — `src/pages/RegisterPage.tsx`

- **Purpose/audience:** gather representative and business details and submit a seller verification dossier.
- **Interface:** four steps (Compte, Entreprise, Activité, Documents & envoi); contact/email/phone/password confirmation; legal/commercial names, legal form, RNE and tax IDs, address/city/governorate/postal code, company contact/site/multiple outlets; category, stock condition, sales channel, location type, experience, supported brands, description; four document slots (RNE, tax, address, authorization), progress/status and review screen.
- **Data/actions:** values remain in component state between steps. `continueStep` uses native `reportValidity`, compares password confirmation locally, then `POST /auth/register` once. It uploads each selected document using `POST /seller/documents?kind=...`; remove of already uploaded file calls `DELETE /seller/documents/:kind`. Per-file validation checks PDF/JPG/PNG/WebP extension or MIME and <=5MB. It tracks upload fingerprints in component state to avoid repeating same upload during same mount.
- **Success/failure:** success displays submitted state and link to login; account registration and docs are separate operations. If account creation succeeds but document upload fails, accountCreated stays true and submitted also becomes true; review state offers “Revoir le dossier” but there is no sign-in/session bootstrap or robust resume workflow. A refresh loses unsent form, file list, and upload fingerprint. Document deletion errors keep local file selected.
- **Status/issues:** core API workflow is implemented; server implementation handles real state, but runtime not verified. Frontend can’t retrieve existing docs/status after refresh; upload retries and partially completed registration need a server-driven continuation. Terms/consent are not shown in frontend source. Business onboarding captures data not editable later in profile.

### Verification status — `src/pages/SellerStatusPage.tsx`

Static French “verification in progress” message; says commercial features wait for authorized verification and server controls approval. Logout tries `POST /auth/logout` and always clears client state/navigates in `finally`, even when server logout request fails. No current status polling, rejection explanation or document checklist is presented here. Access is not guarded by route, although page is only chosen after pending login.

### Dashboard — `src/pages/seller/SellerDashboard.tsx`

- **Purpose/interface:** at-a-glance seller activity, KPI cards (active requests, pending offers, in-progress/completed orders, revenue as implemented), completed-sales chart, low-stock list, recent requests and recent orders.
- **Data:** parallel `GET /seller/dashboard` and `GET /seller/sales`; server seller-business route derives counts and completed revenue from database orders and inventory, and provides recent requests/orders/low stock. Monthly chart is calculated client-side from sales history. API errors display error and Retry reloads entire page.
- **Interactions:** Browse Requests, Sales details, Manage Inventory, Marketplace, Make Offer, All orders, order row navigation. No dashboard-specific mutations. Empty data messages are present.
- **Status/issues:** data is intended real, subject to API availability. Dashboard badge is hard-coded “Verified Seller”; dashboard route has no explicit unverified gate. Backend dashboard returns `averageResponseTimeHours: null`; UI doesn’t surface it. Revenue naming and range are completed order totals; not payout earnings. Sales API limits history to latest 500 rows, so multi-month chart can omit older data.

### Requests marketplace — `src/pages/seller/SellerRequests.tsx`

- **Purpose/interface:** browse client requests and find leads. Grid cards show request ID/date, vehicle, part/category/condition/reference, quantity, budget, location/delivery method and number of offers; search, category, vehicle make, condition filters.
- **Data:** `GET /seller/requests`, maps server rows into local types and mirrors rows into Zustand. Category options come from `mockCategories`, makes from local constant list, not live categories. Request names and engine are substituted/gap mapped (client name becomes “Marketplace request”; no engine field from API).
- **Interactions:** search matches part, make/model, location; filters are client-side; Details opens detail route. Make Offer opens offer page for verified sellers; otherwise static verification-required label. Loading, error with retry, empty state.
- **Status/issues:** listing is real API-backed; filtering local and page has no implemented pagination despite backend pagination envelope. Filter options can drift from server categories/makes. It filters out draft/cancelled, but does not explicitly hide terminal/completed/accepted statuses.

### Request detail — `src/pages/seller/SellerRequestDetail.tsx`

Fetches `GET /seller/requests/:id` and `GET /seller/offers?requestId=...` in parallel. Displays status, part, vehicle, quantity/condition, buyer budget, location/delivery, description, OEM reference/no-reference flag, marketplace policy note; no images are fetched/rendered. Detects a pending existing offer. Back to marketplace and Submit Offer navigation; submit disabled if pending offer or request status not published/offers_received. Verification notice/guard for unverified seller. Fetch failure is rendered as not found with back button; no retry in detail page. Backend listing/detail is real. No seller/client identity details are provided by mapping.

### Offer creation — `src/pages/seller/SellerCreateOffer.tsx`

Fetches request by ID, prefills part name/reference and requested quantity. Form covers part name, brand, reference, condition; unit TND price, quantity, stock availability, warranty, delivery fee/time and notes; live total preview = `price * quantity + deliveryCost`. `handleSubmit` locally requires nonempty name, selected condition, and positive price, then sends `POST /seller/offers` with mapped fields. On success toast and route to offers; failure toast. Availability, warranty, brand, and quantity have HTML constraints, with backend schemas as final validation. Verified seller required; no photo upload. Note request page disallows duplicate pending offers but create route’s server remains authoritative. Total preview uses requested quantity variable (offered quantity) plus delivery; commercial semantics should be confirmed.

### Offers — `src/pages/seller/SellerOffers.tsx`

Loads `GET /seller/offers`; display table with offer ID/part, related vehicle where request was also loaded into store, brand/condition, price plus delivery, warranty, status, date. Search, status tabs/counts and sort newest/highest price are local. “View Request” navigation. Pending offers only have Edit price and Withdraw controls. Edit price input + Save calls `PUT /seller/offers/:id` with `{price}`; Cancel closes edit. Withdraw calls `PATCH /seller/offers/:id` with `{status:'WITHDRAWN'}`. Success reload/toast; errors are shown with dismiss/retry. API-backed operations and server validation/status rules exist. No edit for other commercial terms, no confirmation on withdrawal, and no offer pagination.

### Orders — `src/pages/seller/SellerOrders.tsx`

Loads `GET /seller/orders` and maps server items into legacy `Order` types; identifiers for client/seller are replaced with blanks and client name with “Marketplace customer.” Search by order ID/part/buyer, tabs All/Needs Action/Shipped/Completed and sort recent/highest value. Order rows navigate to detail. Loading/error retry/empty state. Backend sends pagination but page ignores it; buyer search is ineffective because mapped buyer is constant. Unknown delivery method is hard-coded.

### Order detail — `src/pages/seller/SellerOrderDetail.tsx`

Loads order detail, and for verified sellers loads conversations/current user. Shows order facts, status/timeline and actions to advance status; status update handler posts `POST /seller/orders/:id/events` with next status, then refreshes. Source status map: `offer_accepted → seller_confirmed → preparing → ready → delivery` (API calls this DISPATCHED) → completed; UI supports sequential forward progress rather than cancellation. Backend enforces allowed transitions; event route is real. Associated conversation is found/created/loaded and message form posts to conversation endpoint. Client/order data mapping has the same redactions as list. Errors are surfaced; status update errors via toast. No cancellation/refund, tracking details, proof of delivery, return path, or actual fulfillment-provider link.

### Inventory — `src/pages/seller/SellerInventory.tsx`

- **Interface/data:** API `GET /seller/inventory?limit=100`, table with part/category/brand/reference/price/stock/warranty, compatible vehicle display; local search, category dropdown, sort by name/stock/price. Category data/default selections are mock (`mockCategories`, Bosch/Brake System/Toyota defaults) though saved inventory is real.
- **Add/edit:** modal form for name, category, brand, reference, compatible vehicles (comma list), condition, price, quantity, warranty, description. `handleSaveItem` checks name locally and calls `POST /seller/inventory` or `PATCH /seller/inventory/:id`, then reloads. Payload synthesizes SKU when reference blank, uses `minimumStock:0`; edit removes SKU from patch.
- **Stock/archive:** plus/minus buttons call `POST /seller/inventory/:id/stock` with delta, reload after success; delete icon opens confirmation then `DELETE /seller/inventory/:id` (server soft archives), toast says archived. All show errors via toast; load error has retry.
- **Issues:** no server pagination (limit 100), no images despite type, no archive list/restore, modal has only required name validation while price/quantity constraints are mostly native; double-submit prevention absent. Confirmation text claims “cannot be undone” although endpoint archives. Category names depend on mock IDs/catalog parity. While loading, table can briefly show empty state plus load text.

### Sales — `src/pages/seller/SellerSales.tsx`

`GET /seller/sales` with local date ranges 7/30/90/all (ISO `from`/`to`); server includes completed orders and aggregate totals, capped at 500 rows. UI KPIs completed revenue, count, average value; chart groups returned history by localized month; top 5 part names ranked by gross completed-order revenue; completed order table. Range buttons trigger fetch. Retry reloads whole page. This is backend-derived completed sales, not simulated, but it represents gross completed order total and is not evidence of seller net proceeds/payout because no payment/fee settlement data is integrated. Chart has no zero-fill for months without sales; report does not export/download.

### Messages — `src/pages/seller/SellerMessages.tsx`

Verified sellers load `/seller/conversations` plus `/auth/me`; select a conversation, fetch its `/messages`, compose and send using `POST /seller/conversations/:id/messages`. Conversation and messages are real server-backed; UI substitutes “Marketplace participant” and “You” rather than showing actual names, maps unread counts/read receipts to zero/false, and reloads no polling/websocket. Verified-gated; error panel has retry; history fetch errors toast. Message composer has no evident character counter. Messages are contextualized by order/request but context links/identity details are limited. Backend mounts communication router under `/api/v1/seller` as well as root, so seller-prefixed calls have a route.

### Notifications — `src/pages/seller/SellerNotifications.tsx`

Fetch all from `/seller/notifications`; local tabs/filters and date/time display. Mark one read via `PATCH /seller/notifications/:id/read`; mark all via `PATCH /seller/notifications/read-all`; item click marks read then follows its link (or remains); errors show retry/toast. Store mock notifications are not the source for this page. No delete/retention controls, realtime refresh, or verified-vs-pending behavior is visible. Backend route provides persistent notifications. The layout unread badge performs a separate unread query and silently defaults to zero on failure.

### Profile — `src/pages/seller/SellerProfile.tsx`

Fetches `/seller/profile`, displays shop name, primary contact, email read-only, business phone, city, address, comma-separated specialties, description, verification state and save button. Save PATCH `/seller/profile`, then updates local profile/store and toast; load error has retry. This is real subset editing. Email/phone/account security/password, legal fields, documents, verification decisions and business setup details are not editable here. Phone has no explicit validation pattern; no dirty-state warning or cancel/reset button.

## Business workflow maps

| Workflow | Existing path and true scope | Gaps |
|---|---|---|
| Seller onboarding | Four-step form → `POST /auth/register` → upload verification docs → pending confirmation → login → `/auth/me` → status/dashboard. Server has verification/admin review flows. | No frontend status/doc resumption after refresh; account and docs are separate commits; status page does not poll or expose rejection/document review details; no visible terms consent; no password recovery. |
| Requests | Requests list → client-side filters → detail → create offer. Marketplace request data is API-backed. | No pagination controls; no request image display; public buyer identity intentionally absent; no saved filters/lead assignment. |
| Offers | Submit price/stock/warranty/delivery terms → server stores offer → seller list → edit price or withdraw while pending. Client acceptance/rejection endpoints exist for the marketplace, but are in Client flow, not Seller UI. | Only price editable; no seller view of acceptance/rejection workflow beyond statuses/notification; no negotiating/counter-offer policy. |
| Orders | Client accepts offer on Client side → backend creates order → seller order list/detail → sequential fulfillment status events → completed. | No cancellation, refund, dispute, payment, settlement, tracking, carrier, delivery evidence, returns, or inventory reservation UX. Server allows status policies; Seller UI only offers forward progress. |
| Inventory | Create/edit stock record → adjust stock → archive via delete endpoint. DB-backed and seller scoped. | No product media, bulk import/export, archived list/restore, low-stock threshold editor (new item sets 0), marketplace listing visibility/public catalog controls, or documented link between inventory item and offer/order availability. |
| Sales | Dashboard/sales API computes completed-order gross total, counts/average/history from orders. | Not seller net earnings; no payout, fees, taxes, refunds, export, reconciliation, or accounting statements. Dashboard sales chart bounded by API 500 rows. |
| Communication | Contextual request/order conversations; load/select/send; notifications persisted and mark-read. | No realtime delivery/presence/typing, explicit read receipts, participant profile identity, attachment support, notification preferences, or seller support channel in Seller UI. |
| Account | Profile subset can be changed; registration collects richer business/legal details; server/admin verification docs and review exist. | No team/employee invitations, security/password/change email, account closure, document management/review history screen, notification preferences, payout/bank details. |

## API integration map

Base URL defaults to `http://localhost:4101/api/v1`; requests include cookies. HTTP endpoint source below pairs Seller calls with route files in `server1.1/src` (the actual runtime was unavailable). All implementation labels below mean source-level implementation, not runtime proof.

| Feature | Endpoint(s) | Method | Frontend file | Backend connection | Status |
|---|---|---|---|---|---|
| Session restore | `/auth/me` | GET | `src/App.tsx` | `server1.1/src/auth/routes.ts` | REAL (source) |
| Login/logout | `/auth/login`, `/auth/logout` | POST | `pages/LoginPage.tsx`, `layouts/SellerLayout.tsx`, `pages/SellerStatusPage.tsx` | auth routes | REAL (source) |
| Registration | `/auth/register` | POST | `pages/RegisterPage.tsx` | auth routes with seller schema | REAL (source) |
| Seller documents | `/seller/documents?kind=...`, `/seller/documents/:kind` | POST upload, DELETE | `pages/RegisterPage.tsx` | `seller-document-routes.ts` | REAL (source); recovery UI partial |
| Requests | `/seller/requests`, `/seller/requests/:id` | GET | `SellerRequests.tsx`, `SellerRequestDetail.tsx`, `SellerCreateOffer.tsx` | `offer-routes.ts` | REAL (source) |
| Offers | `/seller/offers`, `/seller/offers?requestId=...` | GET | `SellerOffers.tsx`, request detail | `offer-routes.ts` | REAL (source) |
| Create offer | `/seller/offers` | POST | `SellerCreateOffer.tsx` | `offer-routes.ts` | REAL (source) |
| Edit/withdraw | `/seller/offers/:id` | PUT price; PATCH status | `SellerOffers.tsx` | `offer-routes.ts` | REAL (source), pending-rule dependent |
| Orders | `/seller/orders`, `/seller/orders/:id` | GET | `SellerOrders.tsx`, `SellerOrderDetail.tsx` | `order-routes.ts` | REAL (source) |
| Fulfillment status | `/seller/orders/:id/events` | POST | `SellerOrderDetail.tsx` | order update transition handler | REAL (source); no cancel UI |
| Inventory | `/seller/inventory`, `/:itemId` | GET/POST/PATCH/DELETE | `SellerInventory.tsx` | `seller-business-routes.ts` | REAL (source), archive via soft-delete |
| Stock | `/seller/inventory/:id/stock` | POST | `SellerInventory.tsx` | seller-business routes | REAL (source) |
| Dashboard | `/seller/dashboard` | GET | `SellerDashboard.tsx` | seller-business routes | REAL (source) |
| Sales | `/seller/sales?from=&to=` | GET | `SellerSales.tsx`, dashboard | seller-business routes | REAL (source), completed totals only |
| Profile | `/seller/profile` | GET/PATCH | `SellerProfile.tsx` | `profile-routes.ts` | REAL (source), subset only |
| Conversations | `/seller/conversations`, `/:id/messages` | GET/POST | `SellerMessages.tsx`, order detail | communication router mounted at `/api/v1/seller` in `app.ts` | REAL (source) |
| Notifications | `/seller/notifications`, `/:id/read`, `/read-all` | GET/PATCH | layout, notifications page | communication router mounted at `/api/v1/seller` | REAL (source) |
| Header global search | none | — | `SellerLayout.tsx` | none | MISSING/inert |
| Password reset | none | — | `LoginPage.tsx` | no Seller UI endpoint call | MISSING |
| Product photos | none | — | Inventory | server inventory endpoints support no photo action from page | MISSING in Seller interface |
| Payout/transactions | none | — | Sales/orders | no seller payout endpoint consumed | MISSING |

API wrapper notes (`src/api/client.ts`): concurrent GET deduplication keyed only by path; `finally` removes GET map entry as fetch settles; maps transport failures to status 0 message; parses JSON best-effort; exposes server message/code; sends JSON content type only when `body` is truthy (empty object is truthy); 204 returns undefined. Upload posts raw File bytes, content type and encoded original filename header. No explicit timeout, retry, CSRF token header, response schema validation, or multipart support. `credentials:'include'` requires correct server cookie/CORS/origin configuration. Server origin and authorization remain essential; client route guard is not a substitute for backend role checks.

## Data sources, persistence, and classification

- **Database-backed by intended API:** authentication/session, seller profile subset, verification documents, marketplace requests, offers, orders/events, inventory/stock events, dashboard aggregates, sales aggregates, messages/conversations, notifications.
- **Mock/static:** `mockData.ts` sample users, requests, offers, orders, transaction rows/platform fees, messages, notifications, inventory, categories and charts/stats. Those samples are largely legacy; core current Seller pages instead call live endpoints. Mock categories still feed inventory and request dropdowns. Store models still expose mock operations across client/host domains.
- **Local component state:** filters, search/sort, modal state/forms, registration values/files and selected conversation. Refresh clears these.
- **Persistent browser state:** only `currentRole` via Zustand persistence. Authenticated flag/profile/data are not persisted by this middleware; auth re-established from server session cookie on app load. No Seller business records are intentionally saved to localStorage by Zustand partialization.
- **Test coverage:** `tests/request-budget.test.mjs` verifies shared TND budget normalization/formatting only. It does not test pages, API, auth, fulfillment, inventory, accessibility or integration.

## Authentication, verification, roles, and permissions

Seller routes are protected at the frontend nested route and API requests use server sessions. App initialization treats only 401 as definite logout; API failure of another status leaves state untouched but initial store auth is false on fresh load. Server route handlers use role checks; sensitive seller operations generally require verified seller (`requireRole(...verifiedSeller:true)` in business routes/offer routes); verification document routes allow authenticated seller. Verification is not an app-defined role, and “Business Owner / Manager / Employee” distinctions do not exist in Seller frontend source. Registration has a representative job-title choice but does not create distinct permissions. No invitations/team management/audit-log UI exists. Backend admin/host verification handlers exist separately, outside Seller app.

## UX, responsive behavior, and accessibility

- A coherent shared navy/green/blue Tailwind theme, cards, badges, forms and icon language is present. Auth screens are French; most operational Seller pages are English, creating a notable localization inconsistency. Layout branding says “AutoParts Pro” while auth says “Talel Seller.”
- Desktop uses fixed 240px sidebar and header; mobile uses drawer plus bottom nav. Tables use horizontal overflow; grids collapse to one column. Several pages have loading/error/empty states, but others (request detail, order detail) have weaker retry/error handling. Dashboard retry full-reloads.
- Global header search looks active but does nothing. Mobile bottom nav omits offers, sales, notifications, profile (still available in drawer). No global page title breadcrumbs or visible settings/security navigation.
- Forms use labels and native required/type constraints in many places, but modal labels in Inventory are not consistently linked by `htmlFor`; icon-only controls lack consistent accessible names; order rows are clickable `div`s rather than keyboard-native links/buttons. Dialog component does not show focus trap, Escape handling, or focus restoration. Toast live-region semantics are absent; drawer overlay semantics/focus management are absent. These are source-level concerns, not a formal screen-reader test.
- Color contrast, keyboard flows, screen reader announcements, and actual narrow-screen rendering were not runtime-tested. The source uses responsive Tailwind breakpoints but that alone does not verify usability.

## Security and data integrity observations

**Frontend risks/limits:** client-side route and verification gating are UX controls only. Components map raw API objects through `Record<string, unknown>` and casts, often without runtime schema checks, allowing silent shape/unit/status errors. Search/filter pagination runs locally over a limited fetched page. Offer submission UI permits seller-provided amount/terms but relies on backend for authoritative validation. Inventory modal allows zero for price and quantity in UI; server validation must decide validity. Login error messages directly display server-provided message. Registration includes sensitive business identifiers/documents and sends them to the configured API; values are not logged by this frontend in inspected paths. Session cookies are not exposed to JS by this client, but cookie flags are backend configuration outside frontend.

**Backend controls observed in source:** route-level role/verified seller guards; Zod request schemas in seller inventory/profile/offer/documents; ownership scoping in DB queries; amount conversion to minor units; document upload MIME/size/storage and private-content routes; seller documents cannot be deleted after reviewed status (only pending/rejected per route). These reduce risks but do not certify deployed configuration or security correctness. CSRF/trusted-origin/session cookie settings live in server and require deployment verification. No frontend authorization should be relied upon as the security boundary.

## Runtime verification

| Check | Result | Evidence/status |
|---|---|---|
| Start Seller dev server | Started successfully; Vite reported `http://localhost:3002/` | Runtime verified at process startup |
| Render/open app in in-app browser | Failed with `net::ERR_CONNECTION_TIMED_OUT` | UI not observed |
| Shell HTTP request to localhost:3002 | Denied by local socket permissions | No HTTP response verified |
| API `localhost:4101` | Local socket access denied; no runtime response | Backend availability/database/session not verified |
| Authenticated workflow/pages | Not tested | No user credentials/session were used; no destructive or transactional actions performed |
| Source comparisons | Route/page behavior and API mappings inspected | Source verified only |

## Dependencies, integrations, screens, and components

Runtime dependencies: React/React DOM, React Router, Zustand, Recharts, Lucide React. Dev/build: Vite + React plugin, TypeScript, Tailwind, PostCSS, Autoprefixer; Rollup WASM node dependency is declared. External app integration is same-origin/cookie API to server1.1; no third-party payment, analytics, messaging, maps, shipping, or image CDN SDK appears in Seller package/source.

Screen inventory: Login, Register (four stages), verification status, Dashboard, Request Marketplace, Request Detail, Create Offer, Offers, Orders, Order Detail, Inventory, Sales, Messages, Notifications, Shop Profile. Shared UI: ToastContainer, Modal, ConfirmModal, StatusBadge, Avatar, EmptyState, SearchInput, Tabs, Pagination, plus `SellerVerificationNotice`. Some exported generic UI pieces may not be used by Seller pages. Assets include SVG favicon/icons, hero PNG and unused Vite/React logos.

## Capability classification

### Working in implementation (source level; runtime unverified)

Cookie session bootstrap/login/logout; seller registration; verification document upload/remove; read marketplace requests; submit offer; list/edit offer price/withdraw; read orders and advance fulfillment stages; inventory create/edit/stock adjust/archive; read dashboard and sales summaries; edit profile subset; read/send contextual messages; read/mark notifications.

### Partial

Onboarding and document handling (no durable resume/status center); request discovery (limited local filter options and no pagination/images); offers (price-only edit, no negotiation UI); orders (forward statuses without cancellation, delivery tracking or payment); inventory (no media/bulk/archive restore/catalog controls); sales (gross completed order data but no accounting/payout); messages (no realtime/read state/actual participant details); profile (subset); verification flow (status screen only).

### Mock/local

Legacy store entities/actions and initial data in `mockData.ts`; mock categories powering filters/form choices; some display defaults and hardcoded presentation text; local filters/search/sort/form state; layout identity sourced from mock-seeded `currentSeller` until refreshed from `/auth/me` or profile save.

### Broken or misleading

Global header search is inert. Seller landing route `/seller/status` does not itself enforce auth. Inventory delete confirmation says irreversible while backend archives. Request and inventory categories are static/mock. Orders search by buyer cannot work because buyer name maps to constant. Dashboard calls a “Verified Seller” banner without checking status. Build may surface compile issues; build was not run because brief asked for investigation only (no tests/build requested by user except runtime if possible).

### Missing

Seller password reset/security settings, teams and permissions, notification preferences, full legal/business profile/document center, document review/status history, product photos/bulk catalog tools, inventory archive recovery, pagination controls across paginated APIs, payment processing and seller payouts/reconciliation/refunds, shipping/tracking/returns/disputes, marketplace listing visibility/analytics exports, realtime messaging/notifications, support/contact escalation, accessibility/runtime QA, comprehensive UI/API tests.

## Issue register

Severity reflects seller impact based on current implementation, not measured production incidents.

| ID | Page | Problem | Evidence | Severity | Impact |
|---|---|---|---|---|---|
| S-01 | Header | Global search has no state/handler | `src/layouts/SellerLayout.tsx` search `<input>` | Medium | Search affordance promises functionality but returns no result/action. |
| S-02 | Requests/Inventory | Category filters/options use static mock catalog | `SellerRequests.tsx`, `SellerInventory.tsx` import `mockCategories` | Medium | Categories can be stale or differ from backend accepted values. |
| S-03 | Requests/Orders/Inventory | APIs return pagination but pages do not expose/use it; requests/orders/inventory capped at current page/100 | corresponding page fetch/mapping; backend paginated route | High | Sellers can miss records beyond fetched page. |
| S-04 | Orders | Buyer search target is constant placeholder | `SellerOrders.tsx` maps `clientName:'Marketplace customer'` | Low | Buyer search produces no meaningful matches. |
| S-05 | Dashboard | “Verified Seller” hard-coded | `SellerDashboard.tsx` banner | Medium | Misstates verification status if an unverified seller reaches page. |
| S-06 | Inventory | Confirmation says delete irreversible while backend archives | `SellerInventory.tsx` text vs server `seller-business-routes.ts` DELETE status ARCHIVED | Low | Misleading consequence; archive recovery UI is absent. |
| S-07 | Onboarding | Registration and documents are separate requests; partial failure/reload has no server-driven resume | `RegisterPage.tsx` `accountCreated`, local `documents/uploadedDocuments` | High | Seller may have created account but be unsure how to finish verification. |
| S-08 | Registration | Frontend shows no terms/consent checkpoint in inspected form | `RegisterPage.tsx` step fields and submit flow | High | Product/legal consent requirements cannot be confirmed from UI. |
| S-09 | Request Detail | Error renders as “not found” without retry even for network/server errors | `SellerRequestDetail.tsx` catch and null rendering | Medium | Transient outage appears as missing request. |
| S-10 | Sales/Dashboard | Latest-500 completed orders used to form history/chart | backend `seller-business-routes.ts` sales query `take:500`; dashboard consumes it | Medium | Long-range dashboard chart/history can undercount older orders. |
| S-11 | UX localization | French auth/onboarding and English operating portal; branding inconsistency | Login/Register vs Seller pages/layout | Medium | Mixed-language experience reduces polish and comprehension. |
| S-12 | Accessibility | Non-semantic clickable order rows, unlabeled icon controls, modal/drawer focus behavior not evident | `SellerOrders.tsx`, `SellerInventory.tsx`, `components/ui/index.tsx`, layout | Medium | Keyboard/screen-reader access may be impaired. |
| S-13 | Orders | No cancellation/refund/dispute or tracking UI | route/page inventory; detail controls | High | Seller cannot manage exceptions or provide delivery trace in portal. |
| S-14 | Financials | Sales is gross completed order amount, without payout/fee settlement view | sales route returns order totals; no payout frontend endpoints | High | Seller cannot use page as ledger of money actually due/paid. |
| S-15 | Profile | Business details captured at registration are not available in profile editor | registration vs `SellerProfile.tsx` fields and profile PATCH | Medium | Legal/business records may become stale without a management path. |
| S-16 | Communication | No realtime refresh and participant identity/read-state are placeholders | `SellerMessages.tsx` mapping/polling absence | Medium | Delayed context, reduced trust and duplicated communication. |
| S-17 | Routing | Pending status route is not guarded by auth | `App.tsx` standalone `/seller/status` route | Low | Direct navigation displays status text to unauthenticated visitor. |
| S-18 | Store architecture | Broad cross-role mock model/actions coexist with live API/local page state | `store/useStore.ts`, `data/mockData.ts` | Medium | Confusing source of truth and accidental stale data coupling. |
| S-19 | Test coverage | Only money formatting test exists | `seller/tests/request-budget.test.mjs` | High | Core seller flows/regressions are not covered by checked-in tests. |
| S-20 | Runtime confidence | UI/API could not be exercised in browser/local HTTP environment | runtime results above | Medium | Deployment, API health, CORS, cookie, and actual visual behavior remain unknown. |

## CURRENT SELLER APPLICATION CAPABILITY MAP

| Seller need | Current capability | Can/cannot today |
|---|---|---|
| Create seller account | Multi-step company application and document uploads | Can submit; cannot reliably resume a partial dossier after refresh |
| Sign in/out | Cookie session endpoints | Can, assuming server available; cannot reset password |
| Verification | Status is server-controlled; admin route exists | Seller can submit docs and see pending page; cannot see review history or manage team access |
| Discover requests | API-backed request cards and local filters | Can browse current fetched page; cannot paginate or view request images |
| Quote requests | Create API offer and see own offers | Can submit/edit price/withdraw pending offer; cannot edit all terms or negotiate in portal |
| Fulfill orders | Read API order data and progress status stages | Can progress order; cannot manage cancel/refund/tracking/disputes/payment |
| Manage inventory | API create/edit/stock/archive | Can manage basic text/stock records; cannot add images, bulk import, restore archived records, or manage listing publication |
| Track performance | API dashboard and completed sales totals | Can review gross completed sales; cannot see payout/net proceeds/accounting exports |
| Communicate | API contextual conversations and message sending | Can read/send; cannot rely on realtime/read receipts or see meaningful counterparty profile |
| Manage account | Edit basic shop profile subset | Can edit name/contact/shop summary; cannot change credentials, legal dossier, documents, preferences, or staff permissions |

## SELLER USER JOURNEY MAP

1. Seller opens login and selects account creation.
2. Seller fills representative credentials, business registration/contact details, trading profile, and document files across four client-side steps.
3. Frontend creates account, then uploads documents individually; a partial failure can leave an account created without all documents.
4. Seller returns to login; authenticates; `/auth/me` populates basic seller state.
5. If not verified, login navigates to the static status screen. If verified, dashboard loads operational aggregates.
6. Daily use: browse client requests, inspect details, prepare and submit quote; monitor pending offers and edit price/withdraw; receive accepted offer as order; update order fulfillment status; manage stock; message client; review notifications; inspect gross completed order reports; edit basic shop profile.
7. End session through profile dropdown logout.

Key journey breaks: no durable onboarding resume/rejection resolution screen, no password recovery, no way to fully handle an order exception or payment lifecycle, and no team access model.

## TECHNICAL DEBT MAP

- **Two overlapping data models:** the store's old client/seller/host marketplace graph and `mockData.ts` seed data remain despite live API-backed screens. Reduce source-of-truth ambiguity when future work is planned.
- **Legacy type coupling:** page components map server response shapes into legacy `Order`, `Offer`, `SparePartRequest`, `Conversation` types; several mappings insert empty IDs, placeholders, unknown delivery method, or cast statuses. A Seller-specific API DTO boundary is absent.
- **Repeated endpoint mapping/error state:** every page defines its own response shape, fetch lifecycle, error handling, and local transforms; mapping conventions vary.
- **Pagination mismatch:** backend pagination exists while UI commonly ignores it; some pages request a large limit instead of paging.
- **Static lookups and fake header search:** mock categories and an inert global search create stale/confusing affordances.
- **Session/UI state coupling:** navigation/auth relies on a global store plus `/auth/me`; route guard is not a dedicated protected-route component and pending state route is standalone/public.
- **Validation split:** browser-native/local checks, loose casts and backend Zod validation are not tied to shared schemas/types; visible constraints can diverge from server rules.
- **Large all-in-one files:** UI components combined in `components/ui/index.tsx`; store combines many unrelated domain actions; mock dataset is a large cross-role module.
- **Sparse tests:** one formatting test; no API contracts, route/page behaviors, visual snapshots, accessibility checks, or end-to-end seller workflow.
- **No runtime evidence in this audit:** local sandbox prevented app/browser/API request, so build/deployed CORS, secure cookie, DB, and visual breakpoints are not confirmed.

## COMPLETION GAP ANALYSIS

### Essential for a reliable Seller platform

1. Product decisions on payment and money semantics, then seller ledger/payout/reconciliation, fees, refunds, invoices/exports and clear gross-vs-net reporting.
2. Complete order exception handling: cancellation authority, returns/disputes, shipping provider/tracking/proof, fulfillment rules and status transition/reason controls.
3. Durable onboarding continuation, upload status/list/replace/delete rules, rejection reasons, resubmission and verification progress; finalize any required consent/legal steps.
4. Credential lifecycle and security controls (password reset/change, session expiry/revocation feedback); team/owner/staff and permissions only if product requires multi-user businesses.
5. Product catalog completeness: photos, category source, compatibility data, listing visibility, archive restore, bulk operations and explicit inventory-to-marketplace availability rules.
6. Server-driven pagination/filter/sort, loading/error/retry consistency, API schema validation and stable DTOs.
7. Full runtime verification against supported browsers/mobile, seller and unverified accounts, server/database, cookies/CORS/CSRF, authorization and failure scenarios.
8. Automated coverage for registration/resume, offer/order transitions, inventory ownership/stock, notifications/messages, financial calculations and accessibility basics.

### Optional improvements after product decisions

- Saved searches, request matching preferences and response-time analytics.
- Realtime message delivery, presence, notification preferences and push/email channels.
- Bulk inventory import/export, barcode/SKU tools, pricing history and low-stock threshold controls.
- Seller storefront analytics, conversion funnel and market/category trends.
- Rich media/attachments, multilingual (Arabic/French/English) content, polished onboarding guidance.
- Keyboard shortcuts, advanced tables, stronger empty-state education and focused mobile layouts.

## QUESTIONS FOR PRODUCT ARCHITECT

1. Is the target Seller platform explicitly `server1.1` (the actual configured integration), and is `server/` out of Seller scope?
2. Are sellers individuals, registered businesses, or both? Which legal fields/documents are mandatory by entity type and geography?
3. What exact verification states, SLAs, rejection reasons, resubmission rules, and commercial feature gates should Seller see?
4. Must a seller accept terms/privacy/marketplace policies at registration? Which version/audit evidence is required?
5. Can one business have multiple locations, owners, managers, or employees? What permissions and invite lifecycle apply?
6. What does “offer quantity” mean when less than requested quantity; can partial quantities generate partial orders? Is delivery fee per order or per unit?
7. Which offer fields are editable after submission, until what event/time, and can sellers counter-offer? What do accepted/rejected/expired offers allow?
8. Which order transitions are permitted, who may cancel, and what evidence is required for dispatch, delivery and completion?
9. Does Talel process payment, escrow, cash on delivery, or off-platform payment? Who bears fees, taxes, refunds, chargebacks, and payout timing?
10. Should sales report gross order amount, seller net, collected money, or settled money? Which time basis governs reports (created, completed, paid, settled)?
11. Is inventory just seller bookkeeping or does it publish searchable products and reserve stock on orders? What is the category/vehicle compatibility source of truth?
12. Are images and documents mandatory? Which formats, size limits, retention, download permissions, and replacement/deletion rules apply?
13. Which buyer identity/contact details may be shown to sellers and at which stage? What messaging moderation/retention/read receipt expectations apply?
14. Which notification events/channels and read/unread semantics are required? Should notifications be deletable or retained for audit?
15. Which Tunisian languages/currency conventions, date formats, and number formats are required for each seller-facing screen?
16. What operational support/escalation route should Seller have when a buyer, order, payment, document review, or account is blocked?
17. What data retention, account closure, privacy export, audit logging, and seller document access policies apply?
18. Which browsers/devices, accessibility target, response-time expectations, and service availability levels define production acceptance?

## Evidence index

Primary Seller files: `seller/src/App.tsx`, `main.tsx`, `api/client.ts`, `layouts/SellerLayout.tsx`, `store/useStore.ts`, `data/mockData.ts`, `types/index.ts`, `components/ui/index.tsx`, `pages/LoginPage.tsx`, `pages/RegisterPage.tsx`, `pages/SellerStatusPage.tsx`, `pages/seller/*.tsx`, `utils/helpers.ts`, `index.css`, `tailwind.config.js`, `package.json`, `.env.example`, `README.md`, `tests/request-budget.test.mjs`.

Backend route files inspected to map API calls: `server1.1/src/app.ts`, `src/auth/routes.ts`, `src/marketplace/offer-routes.ts`, `order-routes.ts`, `seller-business-routes.ts`, `profile-routes.ts`, `seller-document-routes.ts`, and `communication-routes.ts`. Important points above are tied to these source locations; line numbers were not embedded because no line-numbered capture was performed. Runtime behavior remains unverified where stated.
