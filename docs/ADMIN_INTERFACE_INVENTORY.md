# Talel Admin Interface Inventory

**Scope:** Current Admin/Host React app under `admin/`, with API behavior cross-checked against the supported `server1.1/` implementation.

**Evidence boundary:** This is a source inspection. No authenticated browser session or live marketplace database was used, so rendered data and end-to-end behavior were not exercised.

## Access and navigation

The Admin app is mounted at `/admin/`. On entry, `admin/src/App.tsx` completes the shared Talel SSO callback or checks `/host/auth/me`, then hydrates the page store from Host API endpoints. Unauthenticated visitors are redirected into the central Auth app. A `LoginPage.tsx` component exists but is not routed by the current `App.tsx`.

The desktop header groups links into Overview, Accounts, Marketplace, Taxonomy, Support, and Audit Logs. The Accounts group contains Users, Account closures, Clients, and Sellers. Marketplace contains Requests, Offers, Orders, Transactions, and Reports. Mobile navigation exposes all 14 routes. The profile menu links to Settings and signs out across Talel applications.

## Page inventory

| Route | Page | What it displays and does | Data/API and limits |
|---|---|---|---|
| `/admin/overview` | Overview | Summary cards for users, clients, sellers, requests, orders, and recorded order value; monthly order-value chart; category request chart; recent orders and audit events. Buttons open Transactions, Reports, Orders, and Activity. | Loads `GET /host/dashboard`. The backend seller count includes all Sellers, while the card is labelled “Verified Sellers.” The chart titled “Most Requested Parts” is populated with category counts. Values are order records, not payment revenue. |
| `/admin/users` | Users | Combined Client/Seller directory with role filters and search by display name, email, or ID. Each row can activate or suspend the account after confirmation. | Uses hydrated Client and Seller arrays. Status changes call `PATCH /host/users/:userId/status`. The UI sends only `isActive`, but the current API requires a nonempty `reason`; suspend/activate therefore fails validation. The Client list is capped at 50 by the default API page size and the Seller list at 100; the filters search only those loaded rows. |
| `/admin/account-reviews` | Account closures | Lists pending Seller business-closure requests, owner reason and current blockers. Host enters a required decision reason and can approve closure or reject. Includes refresh. | `GET /host/account-closures` and `POST /host/account-closures/:requestId/review`. API lists at most 100. Approval can close the identity and revoke sessions; changed/active Seller offers or orders can block the decision and require a fresh review. Page copy says active inventory is archived, but the current closure handler does not archive inventory. |
| `/admin/clients` | Client directory | Search by client name, email, or city; displays city, saved-vehicle count, order count, and account status. “View registration” opens a detail modal. Activate/suspend asks for confirmation. | Registration detail uses `GET /host/users/:userId/registration`. It shows account contact details, address, city, vehicles, and explicitly states there is no Client identity-verification workflow. Status mutation has the same missing-required-reason issue as Users. |
| `/admin/sellers` | Seller directory | Search by shop, owner, or city; displays verification and account status. Registration modal shows business details and submitted documents. Host can download pending documents, approve/reject each (rejection reason required), start review, approve, request more information, reject, revoke approval, and activate/suspend the account. | `GET /host/sellers` (up to 100), registration/documents/file routes, document review route, verification route, and user-status route. Seller review requires all four document kinds to be submitted before review and the latest version of each approved before approval. User activation/suspension has the missing-reason issue. |
| `/admin/requests` | Requests | Read-only request table. Search by request ID, part, buyer, or vehicle make; filter by lifecycle status and category. Displays buyer, offer count, part/reference and stage. | Hydrated from `GET /host/requests`; API defaults to 50 records. No pagination or request moderation controls are present. |
| `/admin/offers` | Offers | Read-only offer table with search by offer ID, shop, or part and status filter. Shows request reference, seller, quoted amount, delivery cost, warranty, date, and status. | Hydrated from `GET /host/offers`; API returns the latest 100. No offer actions or pagination. |
| `/admin/orders` | Orders | Read-only list searchable by order ID, buyer, seller shop, or part. Shows participants, item, quantity, date, and recorded total. | Hydrated from `GET /host/orders`; API returns the latest 100. No order timeline modal or fulfillment controls are present in the current page component. |
| `/admin/transactions` | Transactions | Calls the records “Marketplace Order Values.” Shows total recorded order value and order count, search, a paged table, and Previous/Next controls. Payment and payout columns explicitly say “Not connected.” | `GET /host/transactions?page=…&limit=50`; this is a paged view of order totals, not a payment ledger. Search applies to the currently loaded page only. There are no payment, commission, payout, refund, or reconciliation actions. |
| `/admin/reports` | Reports | Date range presets of 30 days, 90 days, or one year. Four tabs show recorded order value, order volume, request share by category, and top requested parts. | Each date choice requests `GET /host/reports?from=…&to=…`. Monetary totals are order value, not collected revenue. Reports are read-only and have no export action. |
| `/admin/categories` | Categories / Taxonomy | Search categories; create/edit name and description; enable/disable; delete confirmation. Cards show active state and listed-part count. | Loads categories during store hydration. Create and update use `POST/PATCH /host/categories`; delete is implemented by the API as deactivation (`isActive=false`), preserving existing references. The form does not expose an icon field and cards display a fixed gear icon. |
| `/admin/activity` | Activity Logs | Search audit actor, action, and details; filter by All, Client, or Seller. Shows action, actor, role, entity context, and timestamp. | Hydrated from `GET /host/activity`; API returns latest 100. There is no refresh or pagination. Hydration currently assigns every audit row the role `host`, so selecting Client or Seller filters out the loaded real audit events. |
| `/admin/support` | Client Support | Inbox of client conversations, “Needs reply” indicator, selected conversation history, and a reply form (up to 4,000 characters). Manual refresh available. | Inbox polls `GET /host/support/conversations` every 8 seconds; selected messages poll every 5 seconds; replies use `POST /host/support/conversations/:id/messages`. It is Client–Host support only. |
| `/admin/settings` | Settings | Editable platform name, support email, commission percent, escrow policy hours, direct-contact policy checkbox, and seller-verification policy checkbox. Save writes values. | Loads settings and patches each key through `/host/settings`. `currency` and `emailAlerts` are loaded and re-saved from hidden component state but have no controls. In the current `server1.1` source these settings are accepted/stored, but I found no runtime consumers for the settings; the page also labels financial settings as policy-only and says payment/notification integrations are disconnected. Seller verification itself is enforced by the authorization code, regardless of the hidden `requireSellerVerification` setting. |

## Shared behavior and data flow

- After Host session validation, the app hydrates users, sellers, requests, offers, orders, transactions, categories, and activity together via `Promise.all`. A hydration endpoint failure prevents the protected app from loading and is shown as a Host-session availability error.
- Most directory pages filter in memory after hydration. The users, requests, offers, orders, and activity lists are therefore limited to the rows initially returned by their endpoints. Transactions is the exception with explicit server pagination.
- API requests include credentials and parse the standard `{ data: ... }` response. The server enforces Host access on these routes.
- Seller document and verification decisions, category changes, settings updates, account-status changes, closure decisions, and support replies are submitted to APIs. Requests, offers, orders, activity, and report pages are observational.
- The Zustand store starts with mock fixtures but is replaced by API hydration after a successful Host session. Its older offer mutation methods are not used by the current Admin pages.

## Notable gaps found in source

1. **Account status actions are incompatible with the API contract.** Users, Clients, and Sellers send `{ isActive }`; `server1.1/src/marketplace/host-compat-routes.ts` requires `{ isActive, reason }`. These buttons surface an API validation error until the UI collects/sends a reason or the API contract changes.
2. **Directory coverage is incomplete for larger datasets.** Clients show at most 50 and Sellers, Requests, Offers, Orders, and Activity at most 100. These pages have no pagination, so their “total” or search results can describe only a partial directory.
3. **Activity role filter does not match hydrated roles.** All rows are mapped to `host`, while available filters are `all`, `client`, and `seller`.
4. **Settings presentation and runtime effect do not line up.** Currency and email-alert values lack UI controls. `server1.1` stores settings but does not read them in the current marketplace runtime paths; commission, escrow, contact restriction, and notification integrations are not activated by saving the form.
5. **Overview labels can mislead.** “Verified Sellers” counts every seller role, and “Most Requested Parts” plots request counts by category.
6. **The closure review description overstates current behavior.** The UI promises active inventory archival, but the current review route closes the Seller identity after checking blockers and does not archive inventory.

## Source map

- Routes/session: `admin/src/App.tsx`
- Header/navigation and sign-out: `admin/src/layouts/AdminLayout.tsx`
- API client, store hydration, document and support helpers: `admin/src/api/host.ts`
- Page components: `admin/src/pages/admin/Host*.tsx`
- Registration and document workflow: `admin/src/components/RegistrationDetailsModal.tsx`
- Host API behavior: `server1.1/src/marketplace/host-compat-routes.ts`, `server1.1/src/marketplace/communication-routes.ts`, and `server1.1/src/auth/central-routes.ts`
