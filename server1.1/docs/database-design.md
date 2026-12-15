# Database design and integrity rules

This is the independent PostgreSQL schema in `prisma/schema.prisma`; it does not reuse the legacy database or migration history. IDs are opaque CUID strings, dates are UTC timestamps, state is represented by enums, and important business records use restrictive foreign keys so deletion cannot erase transaction history. User accounts should be deactivated rather than deleted after they own marketplace records.

## Models

- **Identity/access:** `User` with unique normalized email, `UserRoleAssignment`, `UserCredential`, external `AuthIdentity`, and hashed-token `Session`. Roles are rows so one account can later be granted multiple roles. Profile/role alignment and credential creation are transactional service rules.
- **Profiles/reference data:** `ClientProfile` and normalized `ClientVehicle`; `SellerProfile`, `SellerCategory`, `Category`, `Governorate`, and typed JSON `PlatformSetting`. Category and governorate changes should deactivate referenced rows rather than delete them.
- **Seller review:** `SellerDocument` stores private `storageKey`, metadata, hash and review status; it never stores a public file path. `SellerVerificationEvent` records status history and reviewer. Required-document policy remains a service rule and business decision.
- **Marketplace:** `MarketplaceRequest`, `RequestImage` private metadata, append-only `RequestEvent`, `Offer` and `OfferEvent`, and accepted-offer `Order` records. `RequestImage`’s composite foreign key ensures an attached image’s client matches its request owner. Request/category, request/client, and offer/order composite references preserve the intended relationships.
- **Inventory:** `InventoryItem` plus append-only `InventoryEvent`. Inventory is independent of offer acceptance: this phase does not reserve or decrement stock.
- **Communication:** `Conversation`, `ConversationParticipant`, `Message`, `SupportCase`, and `Notification`. New conversations are for Client–Host support only. Historical Client–Seller marketplace conversations remain stored for referential integrity, but have no user-facing APIs or new creation path.
- **Reliability/audit:** `IdempotencyRecord` unique by user, operation scope and key; `AuditEvent` records important actor/action/entity details. Generic audit entity IDs intentionally do not cascade to business rows.

## State vocabulary

- Request: `PUBLISHED → OFFERS_RECEIVED → OFFER_ACCEPTED`; cancellation is an explicit transition from allowed open states. Exact actor/state rules remain in service transactions.
- Offer: `PENDING → ACCEPTED | REJECTED | WITHDRAWN | EXPIRED`. Historical accepted offers remain accepted after their provisional order is cancelled.
- Order: an accepted offer creates a record with the parties, amount, and creation time. Fulfillment progress is not stored on the order.
- Seller verification: `PENDING_VERIFICATION`, `VERIFIED`, `REJECTED`; every change should append a verification event.
- Inventory lifecycle: `ACTIVE`, `ARCHIVED`; stock must never be negative.
- Support: `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`.

## Database constraints

The initial migration adds check constraints for lowercase/trimmed normalized email, positive request/offer quantities, nonnegative request budgets and correct budget order, positive upload sizes, nonnegative offer/order/inventory money, TND currency, nonnegative inventory quantities and valid conversation context. Unique keys cover normalized email, provider identity, seller/SKU, client submission idempotency, `(user, scope, key)` idempotency, offer-to-order, and conversation participants. A partial unique index permits one pending offer per seller/request.

Money is integer `BigInt` millimes (`1 TND = 1,000 millimes`); no floating-point persistence or calculation is allowed. Every API boundary must convert to a decimal string or an explicit integer minor-unit string because JavaScript JSON cannot serialize BigInt directly.

## Application transaction rules

The database cannot enforce all cross-row state semantics with ordinary foreign keys. Services must transactionally:

1. Normalize email before insert and insert the corresponding role/profile consistently.
2. Confirm seller role and verification status before commercial actions; role/profile matching is not encoded as a cross-table check.
3. Claim an open request and pending offer before creating an order, events and notifications. The unique active-order/request index is a final concurrency guard. A cancelled provisional order allows an alternative offer to proceed without rewriting offer history.
4. Validate allowed order/request/offer transitions and update state plus event/audit/notification together, using conditional writes or serializable transactions with bounded conflict handling.
5. Serialize creation and replay of idempotency records; reject a reused key with a different request hash.
6. Update inventory stock and append its event together, using a conditional nonnegative stock update. Offer acceptance does not touch inventory until product policy explicitly requires reservations.
7. Ensure support conversation type/case, participants, sender authorization and role match in service code.

Prisma validation and SQL generation are offline checks. PostgreSQL constraint execution, migration deployment, and transactional integration tests remain unverified until a dedicated disposable database is configured.
