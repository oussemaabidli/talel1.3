# TALEL Stitch implementation checklist

## Source and audit

- Visual source: **Talel Automotive Design System** (`projects/4650944877280324790`), updated 2026-12-10.
- Audited all 133 screen HTML files: 68 desktop and 65 mobile. Three `Editorial —` screens are alternate compositions for existing client routes.
- Design tokens: ink `#101010`, elevated ink `#181818`, paper `#F4F4F4`, white `#FFFFFF`, Corsa red `#DC2626`, hairlines `#D4D4D4` / `#2E2E2E`; Syne display, Plus Jakarta Sans body, JetBrains Mono technical text; square geometry and no gradients.
- Older Seller Platform and Authentication projects were reviewed as overlapping references. The newer 133-screen project is the implementation source.
- Implementation must preserve app-owned state, APIs, authentication, validation, lifecycle rules and mobile behavior. No backend or legacy `server/` edits.

## Client

| Existing route | Stitch references | Design | Functionality | Responsive |
| --- | --- | --- | --- | --- |
| `/client/dashboard` | Client Dashboard; Client Dashboard (Mobile); Editorial — Client Dashboard | [ ] | [ ] | [ ] |
| `/client/requests` | Client — My Requests; Client — My Requests (Mobile) | [ ] | [ ] | [ ] |
| `/client/requests/new` | Client — New Request; Client — New Request (Mobile); Editorial — New Spare-Part Request | [ ] | [ ] | [ ] |
| `/client/requests/:id` | Client — Request Details; Client — Request Details (Mobile); Editorial — Request Details | [ ] | [ ] | [ ] |
| `/client/offers` | Client — Received Offers; Client — Received Offers (Mobile) | [ ] | [ ] | [ ] |
| `/client/offers/:id` | Client — Offer Details; Client — Offer Details (Mobile) | [ ] | [ ] | [ ] |
| `/client/orders` | Client — Orders; Client — Orders (Mobile) | [ ] | [ ] | [ ] |
| `/client/orders/:id` | Client — Order Details; Client — Order Details (Mobile) | [ ] | [ ] | [ ] |
| `/client/messages` | Client — Messages; Client — Messages (Mobile) | [ ] | [ ] | [ ] |
| `/client/notifications` | Client — Notifications; Client — Notifications (Mobile) | [ ] | [ ] | [ ] |
| `/client/profile` | Client — Profile & Garage; Client — Profile & Garage (Mobile) | [ ] | [ ] | [ ] |
| `/client/support` | Client — Talel Support; Client — Talel Support (Mobile) | [ ] | [ ] | [ ] |
| `/client/search` | Client — Search Results; Client — Search Results (Mobile) | [ ] | [ ] | [ ] |

## Seller

| Existing route | Stitch references | Design | Functionality | Responsive |
| --- | --- | --- | --- | --- |
| `/seller/dashboard` | Seller — Dashboard; Seller — Dashboard (Mobile) | [ ] | [ ] | [ ] |
| `/seller/status` | Seller — Business Verification; Seller — Business Verification (Mobile); Auth — Seller Pending; Auth — Seller Rejected | [ ] | [ ] | [ ] |
| `/seller/requests` | Seller — Buyer Request Marketplace; Seller — Buyer Request Marketplace (Mobile) | [ ] | [ ] | [ ] |
| `/seller/requests/:id` | Seller — Request Details; Seller — Request Details (Mobile) | [ ] | [ ] | [ ] |
| `/seller/requests/:id/offer` | Seller — Create Offer; Seller — Create Offer (Mobile) | [ ] | [ ] | [ ] |
| `/seller/offers` | Seller — My Sent Offers; Seller — My Sent Offers (Mobile) | [ ] | [ ] | [ ] |
| `/seller/orders` | Seller — Orders to Fulfill; Seller — Orders to Fulfill (Mobile) | [ ] | [ ] | [ ] |
| `/seller/orders/:id` | Seller — Order Details; Seller — Order Details (Mobile) | [ ] | [ ] | [ ] |
| `/seller/inventory` | Seller — Inventory Management; Seller — Inventory Management (Mobile) | [ ] | [ ] | [ ] |
| `/seller/sales` | Seller — Sales & Revenue Reports; Seller — Sales & Revenue Reports (Mobile) | [ ] | [ ] | [ ] |
| `/seller/messages` | Seller — Customer Messages; Seller — Customer Messages (Mobile) | [ ] | [ ] | [ ] |
| `/seller/notifications` | Seller — Supplier Notifications; Seller — Supplier Notifications (Mobile) | [ ] | [ ] | [ ] |
| `/seller/profile` | Seller — Shop Profile & Settings; Seller — Shop Profile & Settings (Mobile) | [ ] | [ ] | [ ] |

## Admin

| Existing route | Stitch references | Design | Functionality | Responsive |
| --- | --- | --- | --- | --- |
| `/admin/overview` | Admin — Platform Overview; Admin — Platform Overview (Mobile) | [ ] | [ ] | [ ] |
| `/admin/users` | Admin — User Management; Admin — User Management (Mobile) | [ ] | [ ] | [ ] |
| `/admin/account-reviews` | Admin — Account Appeals and Closures; Admin — Account Appeals and Closures (Mobile) | [ ] | [ ] | [ ] |
| `/admin/clients` | Admin — Client Directory; Admin — Client Directory (Mobile) | [ ] | [ ] | [ ] |
| `/admin/sellers` | Admin — Seller & Supplier Directory; Admin — Seller & Supplier Directory (Mobile) | [ ] | [ ] | [ ] |
| `/admin/requests` | Admin — Request Lifecycle Inspector; Admin — Request Lifecycle Inspector (Mobile) | [ ] | [ ] | [ ] |
| `/admin/offers` | Admin — Offer Supervision; Admin — Offer Supervision (Mobile) | [ ] | [ ] | [ ] |
| `/admin/orders` | Admin — Order Lifecycle Control; Admin — Order Lifecycle Control (Mobile) | [ ] | [ ] | [ ] |
| `/admin/transactions` | Admin — Order Value Summary; Admin — Order Value Summary (Mobile) | [ ] | [ ] | [ ] |
| `/admin/reports` | Admin — Platform Analytics & Intelligence; Admin — Platform Analytics & Intelligence (Mobile) | [ ] | [ ] | [ ] |
| `/admin/categories` | Admin — Vehicle Parts Taxonomy; Admin — Vehicle Parts Taxonomy (Mobile) | [ ] | [ ] | [ ] |
| `/admin/activity` | Admin — Platform Activity Audit Logs; Admin — Platform Activity Audit Logs (Mobile) | [ ] | [ ] | [ ] |
| `/admin/settings` | Admin — Platform Settings & Policies; Admin — Platform Settings & Policies (Mobile) | [ ] | [ ] | [ ] |
| `/admin/support` | Admin — Client Support; Admin — Client Support (Mobile) | [ ] | [ ] | [ ] |

## Central authentication references

These screens map to the existing central `auth/` state flow and `/seller/status`; there are no separate React routes for each state. Preserve the current API calls and state transitions.

| Existing state / route | Stitch references | Design | Existing behavior |
| --- | --- | --- | --- |
| Credentials / role selection / registration | Auth — Sign In, Sign Up Role, Client Registration, Seller Registration (desktop and mobile) | [ ] | [ ] |
| Email and phone verification | Auth — Verify Email, Verify Phone, Confirm Email Change (desktop and mobile) | [ ] | [ ] |
| Password recovery | Auth — Forgot Password, Reset Password, Reset Success (desktop and mobile) | [ ] | [ ] |
| Account access and appeals | Auth — Account Locked, Account Suspended, Account Appeal, Session Expired (desktop and mobile) | [ ] | [ ] |
| Security and account management | Auth — Account Closure (desktop and mobile), plus existing session/security views | [ ] | [ ] |
| Phone recovery | Existing `/recover-phone` and `/host-emergency-recovery` states | [ ] | [ ] |

## Known capability gaps and interpretation

- The Stitch-only Google OAuth consent, staff-invite activation, 2FA setup/challenge/recovery, and magic-link screens have no matching frontend/backend flow in the current workspace. Do not add fake buttons or endpoints; keep these marked incomplete.
- New-device confirmation is not a user-facing flow today. Existing device/session tracking and revocation must remain intact.
- Stitch sample names, counts, prices and IDs are visual content only. Bind screens to live app data; never copy sample values into the app as demonstration data.
- The three `Editorial —` client references are treated as alternate visual references for the matching existing dashboard, request-create and request-detail routes.

## Implementation status

- [x] Read-only audit of routes, layouts, component package, stores/API adapters and all Stitch screen HTML.
- [x] Shared Stitch palette, Syne / Plus Jakarta Sans / JetBrains Mono typography, square paper surfaces, controls, and horizontal role-navigation shells applied across Client, Seller, and Admin.
- [x] Dashboard-level Stitch updates implemented for `/client/dashboard`, `/seller/dashboard`, and `/admin/overview`; they keep live app data and existing route actions.
- [x] Client request and order tables now follow Stitch's records layouts; the request composer uses Stitch's single-page section order, and request detail includes a live-data timeline.
- [x] Seller marketplace filters, offer/inventory/order lists, and business verification route updated to the shared Stitch layout while retaining existing API interactions.
- [x] Admin user/request/offer/order/client/seller records reorganized toward Stitch's table structures; existing moderation and lifecycle controls remain connected.
- [x] Central Auth light-paper styling and Stitch typography applied without changing its state flow.
- [ ] No route row is marked complete yet: protected-page visual comparison, interaction review, and responsive screenshots remain pending.
- [x] Client, Seller, Admin, and central Auth TypeScript/build verification passed with `tsc -b` and `vite build --configLoader runner`.
- [x] Existing frontend test suites: Client 29/29, Seller 2/2, Admin 4/4, Auth 8/8 (43 total).
- [x] `git diff --check` reported no whitespace errors; Git emitted line-ending conversion notices for already-dirty files.
- [ ] Manual route interaction, responsive, and Stitch visual-difference review.

### Verification notes

- Client, Seller, Admin, and central Auth production builds passed after the latest UI edits; TypeScript project checks also passed.
- Existing frontend tests passed: Client 29, Seller 2, Admin 4, Auth 8 (43 total).
- `git diff --check` passed; Git only reported existing LF/CRLF conversion notices in the dirty workspace.
- A local `/client/dashboard` preview redirected to central Auth because this browser has no client session. No sign-in was attempted; protected-page screenshots and interaction checks remain open.
- Route rows remain unchecked until their Stitch layout, live behavior, responsive view, and interactions have each been checked.

### Product-data limits found during mapping

- Client profile records expose a city but no governorate field. The directory shows the actual city instead of relabeling it as a governorate.
- Seller list state does not include an RNE number. Registration details can still be opened through the existing detail modal.
- Request data exposes creation/update timestamps and received offers, but not supplier-routing telemetry. The request timeline uses only those live timestamps and omits unsupported routing events.
- Activity log records expose actor, action, details, and timestamp, but no severity, target entity, or raw event payload.
- The Admin order-value view exposes paginated order transactions and totals, but no governorate aggregation or payment/payout ledger. It continues to show the available records without inventing regional or payment data.
