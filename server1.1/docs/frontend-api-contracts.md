# Frontend API contracts and compatibility plan

Audited from `client/src/api/client.ts` and its callers, `seller/src/api/client.ts` and its callers, `admin/src/api/host.ts` and its callers, the three `src/types/index.ts` files, and the root legacy handlers in `server/src/app.ts`, `server/src/routes/client.ts`, and `server/src/routes/host.ts`. The frontends are the contract source; the legacy backend is a reference implementation only. All paths below are relative to `/api/v1`.

## Cross-portal transport and envelope behavior

| Portal | API base | Success handling | Credentials/session | Errors |
|---|---|---|---|---|
| Client | `VITE_API_BASE_URL`, then `VITE_API_URL`, default host-matched `http://<localhost-or-127.0.0.1>:4101/api/v1` | `clientApi` returns `payload.data`; status 204 returns `undefined`; photo read returns a `Blob` | `credentials: include`; API expects the shared HTTP-only `talel_session` cookie | Reads `error.message`, `error.code`, HTTP status |
| Seller | `VITE_API_BASE_URL`, then `VITE_API_URL`, default host-matched `http://<localhost-or-127.0.0.1>:4101/api/v1` | `apiRequest` returns the **whole payload**; page callers destructure `{data}`. Status 204 returns `undefined`; upload expects a JSON envelope | `credentials: include`; shared `talel_session` cookie | Reads `error.message`, `error.code`, HTTP status; network failure is translated to status 0 |
| Admin/Host | `VITE_API_BASE_URL`, then `VITE_API_URL`, default host-matched `http://<localhost-or-127.0.0.1>:4101/api/v1` | `hostApi` returns `body.data`; status 204 returns `undefined`; document read returns a `Blob` | `credentials: include`; same cookie name and API origin | Reads `error.message` and status; `HostApiError` does not expose the backend error code |

The Client is supported only with `server1.1/` on port 4101. Its API client rejects configured bases using port 4000, which belongs to the separate legacy `server/` backend. Keep Client `.env.local` values aligned with the server1.1 API.

The compatible common JSON shape is `{ "data": ... }`; errors are `{ "error": { "code": "...", "message": "...", "details"?: ... } }`. Use 200 for reads/updates, 201 for creations, 204 for no-content success, 400/422 for invalid input, 401/403 for auth/role/verification, 404 for hidden or absent resources, and 409 for state/concurrency conflicts. The current clients mostly display `message`; only Client and Seller consume `code`. The API must not return raw Prisma `BigInt` values: serialize integer TND millimes as a stable decimal-string contract (for example `"12.345"` TND) or introduce versioned explicit `amountMinor` string fields.

The existing clients send cookies cross-origin. A future same-site deployment can use a shared API hostname and `SameSite=Strict` or `Lax`; a genuinely cross-site arrangement requires `SameSite=None; Secure`, an explicit origin allowlist, credentialed CORS and CSRF/Origin protections. Cookie domain, HTTPS and trusted proxy configuration must be decided for the deployed hostnames. No frontend currently uses WebSocket/SSE; messaging and notifications are fetched over HTTP.

## Client portal

All business routes except registration/login require a `CLIENT` session. Authenticated calls must be scoped to the session owner. The legacy implementation mounts Client routes at `server/src/routes/client.ts`. It normally returns `{data:...}`; the Client wrapper unwraps it.

| Method and path | Request | Expected success fields/shape | Legacy? / schema support |
|---|---|---|---|
| `POST /client/auth/register` | `{email,password,name,phone?}` | 201 `{data:{user, ...}}`; account/session cookie | New API returns a legacy-compatible `user` field alongside normalized user fields. |
| `POST /client/auth/login` | `{email,password}` | 200 `{data:{user,...}}`; sets cookie | New API returns the same compatible Client response shape. |
| `POST /client/auth/logout` | no body | 204 | Yes. Session supports revocation. |
| `GET /client/auth/me` | cookie | `{id,email,clientProfile:{name,phone,address,city,vehicles}}` inside `data` | Yes. Profile and ClientVehicle support it; serialize vehicles as the legacy array. |
| `PATCH /client/profile` | `{name,phone,city,address,vehicles}` | profile fields and vehicle array in `data` | Yes. ClientProfile/ClientVehicle support it; replacing a vehicle array requires an app transaction. |
| `GET /client/categories` | none | array of `{id,name,description,icon}` | Yes. Category supports it. |
| `GET /client/governorates` | none | array of governorate display-name strings | Yes. Governorate supports it; initial rows require the guarded development seed. |
| `GET /client/requests` | none | array of requests, status, part/vehicle/location/budget, `_count.offers`, image ids | Yes. Request/category/governorate/image models support it. |
| `POST /client/requests` | request fields: `partName,category,oemReference?,referenceUnavailable,vehicleMake,vehicleModel,vehicleEngine?,vehicleYear?,governorate,location,photoIds,condition,quantity,description,minBudget,maxBudget,deliveryMethod`; `Idempotency-Key` header | 201 request data including id/status/timestamps and image/count fields | Yes. Request, request events, photos and IdempotencyRecord support it; resolve category/governorate names and replay semantics in service transaction. |
| `GET /client/requests/:requestId` | path id | owner-scoped request with offers/images/count | Yes. Same schema support. |
| `PATCH /client/requests/:requestId` | partial request fields; form sends part/category/reference/vehicle/description/budgets | updated request in `data` | Yes. Must reject edits once offers exist and validate reference/budget consistency. |
| `POST /client/requests/:requestId/cancel` | `{reason?}` | `{id,status,cancellationReason?}` | Yes. RequestEvent and OfferEvent support history; rejecting pending offers and notifications must be atomic. |
| `POST /client/request-photos` | raw bytes; `Content-Type`, `X-File-Name` | 201 `{id,originalName,mimeType,size}` | Yes. RequestImage stores private storage key/metadata; storage access control is outside this phase. |
| `DELETE /client/request-photos/:imageId` | path id | 204 | Yes. Must be uploader-owned and unattached or otherwise policy-authorized. |
| `GET /client/requests/:requestId/images/:imageId` | path ids and cookie | image bytes (`Blob`) | Yes. RequestImage supports metadata/ownership; private storage service and auth route are future work. |
| `GET /client/offers` | none | array with `seller.profile`, `request`, status, price/fee, expiry and optional linked order | Yes. Offer supports it; serialize nested records and money fields. |
| `POST /client/offers/:offerId/accept` | no body | 201 order `{id,status,requestId,...}` | Yes. Order unique offer and one-active-order-per-request constraints support it; request claim, offer transition, order/event/conversation/notifications require one transaction. |
| `POST /client/offers/:offerId/reject` | no body | updated `{id,status}` | Yes. OfferEvent supports reason/history; actor and ownership checked in service. |
| `POST /client/offers/:offerId/conversation` | no body | `{id,type,createdAt}` | Yes. Conversation and participants support it. |
| `GET /client/orders`, `GET /client/orders/:orderId` | path id for detail | orders include request, offer, seller, events/timeline; amounts currently consumed as number/string by UI | Yes. Order relations/events support it. Convert dispatch status to UI `delivery` only at API boundary if that legacy spelling is retained. |
| `POST /client/orders/:orderId/cancel` | no body | order result plus `requestStatus` consumed by UI | Yes. Must allow only defined early states and atomically reopen alternatives; do not delete accepted-offer history. |
| `GET /client/conversations`, `GET /client/conversations/:conversationId/messages` | path id for history | conversation summaries with participants/latest message; messages `{id,senderId,body,createdAt}` | Yes. Participant/message models support it. Legacy caps at 100 summaries/500 history messages; add pagination without breaking the first page. |
| `POST /client/conversations/:conversationId/messages` | `{body}` | 201 message | Yes. Enforce participant ownership, validation and any contact policy in service. |
| `GET /client/notifications` | none | array with `{id,type,title,message,link,readAt,createdAt}` | Yes. Notification supports it. |
| `PATCH /client/notifications/:notificationId/read`, `PATCH /client/notifications/read-all` | none | 204 for one / `{updated}` for all | Yes. Owner-scoped updates. |
| `GET /client/support/conversation`, `POST /client/support/conversation` | create has no body | nullable summary / `{id,type:'SUPPORT',createdAt}` | Yes. SupportCase and support Conversation support it; create is idempotent per Client at application/database boundary. |
| `GET /client/support/conversation/messages`, `POST /client/support/conversation/messages` | send `{body}` | array / created message | Yes. Messages and support participants support it. |

## Seller portal

All Seller routes use the `SELLER` session. Verified status is required for commercial routes and marketplace conversations. Shared wrapper returns the entire `{data:...}` payload, and pages destructure `data`.

| Method and path | Request | Expected success fields/shape | Legacy? / schema support |
|---|---|---|---|
| `POST /auth/register` | `{email,phone,password,name,shopName,...businessProfile}` (legal/business names, address, categories, products, sales type, location type, makes, description) | 201 `{data:{user,verificationStatus,profile}}`; cookie | New API accepts the current form's `categories` field and preserves selected values as seller specialties. |
| `POST /auth/login` | `{email,password}` | `{data:{user,verificationStatus,profile}}`; cookie | New API returns lowercase portal-compatible verification status and a `profile` field. |
| `POST /auth/logout`, `GET /auth/me` | cookie | 204 / user plus profile and verification status in `data` | Yes. Same shared cookie contract. |
| `GET /seller/documents` | cookie | document metadata array: id, kind, originalName, mimeType, size, status, reason, timestamps | Yes. SellerDocument supports metadata, private key stays server-only. |
| `POST /seller/documents?kind=...`, `DELETE /seller/documents/:kind` | raw bytes with MIME and `X-File-Name`; deletion path kind | metadata / 204 | New API accepts the current POST upload contract and stores files privately. |
| `GET /seller/dashboard`, `GET /seller/sales` | optional sales `from,to` query | dashboard counts/revenue; sales `{completedSales,revenueTnd,averageOrderValueTnd,history}` | Yes. Derive from orders. This is order value, not collected money. |
| `GET /seller/profile`, `PATCH /seller/profile` | profile update fields: name/shop/legal/tax/address/city/governorate/business contact/hours/makes/specialties/payment terms/description | seller profile plus user email and contact fields | New API returns account email and lowercase portal-compatible verification status. |
| `GET /seller/inventory` | optional `page,limit,search,category` | `{items,pagination}` in legacy shape (Seller UI expects `data` array for `?limit=100`) | Yes. InventoryItem supports it. Keep expected list shape and add pagination compatibly. |
| `POST /seller/inventory` | `{partName,sku,oemReference,brand,category,description,compatibleVehicles,condition,price,stock,minimumStock,warranty}` | 201 item | Yes. InventoryItem/InventoryEvent; price is integer TND millimes in storage. |
| `GET|PATCH|DELETE /seller/inventory/:id`, `POST /seller/inventory/:id/stock` | patch fields; stock `{delta}` integer | item / 204 archived / updated stock item | Yes. Enforce ownership, nonnegative stock and append stock event atomically. |
| `GET /seller/requests`, `GET /seller/requests/:id` | optional search; path id | open request fields including `_count.offers`, category/vehicle/budget/status | Yes. Request supports it; only published/offer-receiving requests visible. |
| `GET /seller/offers` | optional `requestId` | array including request/order context | Yes. |
| `POST /seller/offers` | `{requestId,partName,brand,referenceNumber,condition,price,quantity,warranty,deliveryFee,estimatedDelivery,description}` | 201 offer | Yes. Enforce verified seller, open request, quantity match, one pending offer per seller/request, expiry and money conversion. |
| `PATCH /seller/offers/:id` | `{status:'WITHDRAWN'}` | updated offer | Yes. OfferEvent supports history. |
| `GET /seller/orders`, `GET /seller/orders/:id` | optional page/filter; path id | order/request/offer/events, fields mapped into Seller UI statuses | Yes. |
| `POST /seller/orders/:id/events` | `{status}` in legal next-state set | updated order/status/timestamp | Yes. OrderEvent supports history; conditional transition, competing-offer closure, request status and notifications require transaction. UI maps `DISPATCHED` to `delivery`. |
| `GET /seller/conversations`, `GET /seller/conversations/:id/messages`, `POST /seller/conversations/:id/messages` | send `{body}` | summaries/messages; 201 message | Yes. Participant-scoped access and private support separation required. |
| `GET /seller/notifications`, `PATCH /seller/notifications/:id/read`, `PATCH /seller/notifications/read-all` | optional `unread=true`; no body (current pages send `{}` on PATCH) | array / 204 / `{updated}` | Yes. Owner-scoped. |

## Admin/Host portal

Host authentication requires a Host role/session; public Host registration is not part of the existing product. `admin/src/api/host.ts` unwraps `data`. HostApiError currently drops error codes. The Admin layout calls the shared `POST /auth/logout` route, while login uses `/host/auth/login`.

| Method and path | Request | Expected success fields/shape | Legacy? / schema support |
|---|---|---|---|
| `POST /host/auth/login`, `GET /host/auth/me`, `POST /auth/logout` | login `{email,password}`; session cookie | user `{id,email,role:'HOST'}` | Yes. Host role assignment/session/credential schema supports it. |
| `GET /host/dashboard`, `GET /host/reports` | optional date/report query filters | aggregate counts/value series, request/category metrics | Yes. Derive from normalized tables; must not label order value as payments. |
| `GET /host/users` | `role,search,page,limit` | paged user list, profiles, counts | Yes. Role/profile/order/offer relations support it. Legacy wrapper hydration currently requests users only for Clients. |
| `GET /host/users/:id/registration` | path id | full Client/Seller registration profile | Yes. Must select/redact fields intentionally. |
| `PATCH /host/users/:id/status` | `{isActive}` | `{id,isActive}` | Yes. Session revocation and AuditEvent should commit together. |
| `GET /host/sellers` | `status,search` | Seller rows with profile, active state, counts and completed order-value summary | Yes. Ratings/reviews and real last-active time have no trusted source today; do not synthesize them. |
| `PATCH /host/sellers/:id/verification` | `{status,rejectionReason?}` | `{userId,verificationStatus}` | Yes. SellerVerificationEvent must be written in the same transaction; document policy controls required files. |
| `GET /host/sellers/:id/documents`, `GET /host/sellers/:sellerId/documents/:documentId/file`, `PATCH /host/sellers/:sellerId/documents/:documentId/review` | review `{status:'approved'|'rejected',rejectionReason?}` | metadata / private binary / reviewed metadata | Yes. SellerDocument and verification events support metadata and audit; storage and secure streaming are future work. |
| `GET /host/requests`, `/host/offers`, `/host/orders` | none | bounded arrays with user/profile and event context | Yes. Use query pagination in new API without breaking initial view. |
| `GET /host/transactions` | `page,limit,status` | `{items,pagination,totals}`; rows derive from orders | Yes as an order summary. No payment transaction/ledger model exists or is planned in this phase. |
| `GET /host/activity` | none | audit rows `{actor,action,entityType,entityId,createdAt}` | Yes. AuditEvent supports it. |
| `GET /host/categories`, `POST /host/categories`, `PATCH /host/categories/:id`, `DELETE /host/categories/:id` | `{name,description,icon}` create/update; `{isActive}` toggle | category records / 204 | Yes. Prefer deactivation over hard-delete when requests/inventory reference a category. |
| `GET /host/settings`, `PATCH /host/settings/:key` | update `{value}` | array `{key,value}` / updated value | Yes. PlatformSetting supports JSON, editor ID and timestamp; validate each setting key in service. |
| `GET /host/support/conversations`, `GET /host/support/conversations/:id/messages`, `POST /host/support/conversations/:id/messages` | reply `{body}` | conversation summaries/messages; 201 message | Yes. SupportCase/ConversationParticipant/Message support it; role and case access required. |

## Important gaps and compatibility decisions

1. No Phase 3 business routes are implemented. Every endpoint above remains outstanding; the schema is enabling data storage, not claiming API compatibility.
2. Seller unwraps differently from Client/Admin: all new route responses need a `{data}` envelope, while Seller callers consume that whole envelope. Changing Seller to unwrap would be an out-of-scope frontend edit.
3. Monetary inputs are JavaScript numbers/legacy decimal values today. New storage is integer millimes. Introduce shared serializers and validated decimal-to-integer conversion; never use floating point for persistence or totals. UI response values can remain decimal strings, and types currently frequently use `any`.
4. UI enum spelling differs: `DISPATCHED` becomes `delivery`; Client/Seller/Admin status unions also include `draft` where the current DB lifecycle does not. Choose one API canonical spelling and adapt at response boundary or schedule explicit UI types change later.
5. Admin UI types contain ratings, reviews, avatar and status fields unsupported by trustworthy backend data. `lastActiveAt` is nullable in the new schema; it becomes meaningful only after authenticated activity writes. No seller-review/rating subsystem is present.
6. Admin “transactions” are currently derived from orders; no payment processor, refunds, collected funds, payout, commission or ledger exists. Do not fabricate `platformFee`, `sellerAmount`, payment status, or `refunded` semantics.
7. The legacy OpenAPI route is a manually maintained route list with generic responses; it is not sufficient to establish body/response contracts. Current form code and page usage were cross-checked against handlers.

## Staged frontend transition (later phase only)

1. **Client:** add an explicit API base URL targeting port 4101 `/api/v1`, keep `credentials: include`, and retain `data` unwrapping. Implement and contract-test Client auth/session, categories/governorates, request/photo lifecycle, offers, orders, messaging/support, and notifications first. Keep photo responses binary and preserve error codes/messages.
2. **Seller:** point the Seller Vite API base at the same `/api/v1`; preserve full-envelope behavior and `data` destructuring. Implement auth, Seller document metadata/private download/upload, verification, dashboard/sales, inventory, open requests/offers, fulfillment, messaging and notifications. Verify seller approval gating and `DISPATCHED` mapping.
3. **Admin/Host:** point the Admin Vite API base at the new API, preserve `data` unwrapping, shared cookie credentials, Host login/session, user moderation, document review, summaries, settings/categories and support inbox. Keep order-derived summary labels explicit and remove unsupported synthetic ratings/activity values only in a separately approved UI compatibility phase.

The portals now target `server1.1` by default. Before relying on a deployment, require contract and integration coverage on a dedicated database, verify cookie behavior at the deployed hostnames, configure the exact CORS allowlist, and pass complete real-data workflows without mocks. `server/` is not needed to run the portals against a provisioned `server1.1` database, but should remain available as a rollback until the new workflows and any required legacy-data migration have been validated.
