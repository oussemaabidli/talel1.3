# Talel Admin Interface Inventory

**Scope:** Current Admin/Host React app under `admin/`, with API behavior cross-checked against the supported `server1.1/` implementation.

**Evidence boundary:** This is a source inspection. No authenticated browser session or live marketplace database was used, so rendered data and end-to-end behavior were not exercised.

## Access and navigation

The Admin app is mounted at `/admin/`. On entry, `admin/src/App.tsx` completes the shared Talel SSO callback or checks `/host/auth/me`, then hydrates the page store from Host API endpoints. Unauthenticated visitors are redirected into the central Auth app. A `LoginPage.tsx` component exists but is not routed by the current `App.tsx`.

The desktop header groups links into Overview, Accounts, Marketplace, Taxonomy, Support, and Seller Logs. The Accounts group contains Users, Clients, and Sellers. Marketplace contains Requests, Offers, Orders, and Reports. Mobile navigation exposes all 12 routes. The profile menu links to Settings and signs out across Talel applications.

## Page inventory

| Route | Page | What it displays and does | Data/API and limits |
|---|---|---|---|
| `/admin/overview` | Overview | Summary cards for users, clients, sellers, requests, orders, and recorded order value; monthly order-value chart; category request chart; recent orders and Seller activity. Buttons open Reports, Orders, and Activity. | Loads `GET /host/dashboard`. The backend seller count includes all Sellers, while the card is labelled “Verified Sellers.” The chart titled “Most Requested Parts” is populated with category counts. Values are order records, not payment revenue. |
| `/admin/users` | Users | Combined Client/Seller directory with role filters and search by display name, email, or ID. Each row can activate or suspend the account after confirmation. | Uses hydrated Client and Seller arrays. Status changes call `PATCH /host/users/:userId/status`. The UI sends only `isActive`, but the current API requires a nonempty `reason`; suspend/activate therefore fails validation. The Client list is capped at 50 by the default API page size and the Seller list at 100; the filters search only those loaded rows. |
| `/admin/clients` | Client directory | Search by client name, email, or city; displays city, saved-vehicle count, order count, and account status. “View registration” opens a detail modal. Activate/suspend asks for confirmation. | Registration detail uses `GET /host/users/:userId/registration`. It shows account contact details, address, city, vehicles, and explicitly states there is no Client identity-verification workflow. Status mutation has the same missing-required-reason issue as Users. |
| `/admin/sellers` | Seller directory | Search by shop, owner, or city; displays automatic seller approval and account status. Registration modal shows business details. Host can inspect each seller’s requests, offers, and orders, and activate/suspend the account. | `GET /host/sellers` (up to 100), registration, account activity, and user-status routes. Seller document upload and review routes are removed. |
| `/admin/requests` | Requests | Read-only request table. Search by request ID, part, buyer, or vehicle make; filter by lifecycle status and category. Displays buyer, offer count, part/reference and stage. | Hydrated from `GET /host/requests`; API defaults to 50 records. No pagination or request moderation controls are present. |
| `/admin/offers` | Offers | Read-only offer table with search by offer ID, shop, or part and status filter. Shows request reference, seller, quoted amount, delivery cost, warranty, date, and status. | Hydrated from `GET /host/offers`; API returns the latest 100. No offer actions or pagination. |
| `/admin/orders` | Orders | Read-only list searchable by order ID, buyer, seller shop, or part. Shows participants, item, quantity, date, and recorded total. | Hydrated from `GET /host/orders`; API returns the latest 100. No order timeline modal or fulfillment controls are present in the current page component. |
| `/admin/reports` | Reports | Date range presets of 30 days, 90 days, or one year. Four tabs show recorded order value, order volume, request share by category, and top requested parts. | Each date choice requests `GET /host/reports?from=…&to=…`. Monetary totals are order value, not collected revenue. Reports are read-only and have no export action. |
| `/admin/categories` | Categories / Taxonomy | Search categories; create/edit name and description; enable/disable; delete confirmation. Cards show active state and listed-part count. | Loads categories during store hydration. Create and update use `POST/PATCH /host/categories`; delete is implemented by the API as deactivation (`isActive=false`), preserving existing references. The form does not expose an icon field and cards display a fixed gear icon. |
| `/admin/activity` | Seller Activity Logs | Search Seller audit actor, action, and details. A seller inactivity timeline has 7-day, 30-day, and 90-day cutoffs plus a custom date; matching active Sellers show shop, email, last login, and days inactive. Audit rows show action, Seller, context, and timestamp. | `GET /host/activity` returns up to 100 latest Seller-actor events. `GET /host/sellers/inactivity?before=…` filters by each Seller’s latest `LOGIN_SUCCEEDED` audit event and returns matching Sellers in pages of 50; Sellers with no recorded login are included as never logged in. |
| `/admin/support` | Client Support | Inbox of client conversations, “Needs reply” indicator, selected conversation history, and a reply form (up to 4,000 characters). Manual refresh available. | Inbox polls `GET /host/support/conversations` every 8 seconds; selected messages poll every 5 seconds; replies use `POST /host/support/conversations/:id/messages`. It is Client–Host support only. |
| `/admin/settings` | Settings | Editable platform name, support email, commission percent, escrow policy hours, and direct-contact policy checkbox. Save writes values. | Loads settings and patches each key through `/host/settings`. `currency` and `emailAlerts` are loaded and re-saved from hidden component state but have no controls. Financial settings are policy-only and payment/notification integrations are disconnected. |

## Shared behavior and data flow

- After Host session validation, the app hydrates users, sellers, requests, offers, orders, categories, and Seller activity together via `Promise.all`. A hydration endpoint failure prevents the protected app from loading and is shown as a Host-session availability error.
- Most directory pages filter in memory after hydration. The users, requests, offers, orders, and activity lists are therefore limited to the rows initially returned by their endpoints.
- API requests include credentials and parse the standard `{ data: ... }` response. The server enforces Host access on these routes.
- Category changes, settings updates, account-status changes, and support replies are submitted to APIs. Registration, requests, offers, orders, seller activity, and report pages are observational.
- The Zustand store starts with mock fixtures but is replaced by API hydration after a successful Host session. Its older offer mutation methods are not used by the current Admin pages.

## Notable gaps found in source

1. **Account status actions are incompatible with the API contract.** Users, Clients, and Sellers send `{ isActive }`; `server1.1/src/marketplace/host-compat-routes.ts` requires `{ isActive, reason }`. These buttons surface an API validation error until the UI collects/sends a reason or the API contract changes.
2. **Directory coverage is incomplete for larger datasets.** Clients show at most 50 and Sellers, Requests, Offers, Orders, and Activity at most 100. These pages have no pagination, so their “total” or search results can describe only a partial directory.
3. **Seller activity is role-scoped.** The Activity API returns audit events for which the actor is a Seller, and the page has a single Seller-only view.
4. **Settings presentation and runtime effect do not line up.** Currency and email-alert values lack UI controls. `server1.1` stores settings but does not read them in the current marketplace runtime paths; commission, escrow, contact restriction, and notification integrations are not activated by saving the form.
5. **Overview labels can mislead.** “Verified Sellers” counts every seller role, and “Most Requested Parts” plots request counts by category.

## Source map

- Routes/session: `admin/src/App.tsx`
- Header/navigation and sign-out: `admin/src/layouts/AdminLayout.tsx`
- API client, store hydration, account activity and support helpers: `admin/src/api/host.ts`
- Page components: `admin/src/pages/admin/Host*.tsx`
- Registration details: `admin/src/components/RegistrationDetailsModal.tsx`
- Host API behavior: `server1.1/src/marketplace/host-compat-routes.ts`, `server1.1/src/marketplace/communication-routes.ts`, and `server1.1/src/auth/central-routes.ts`
