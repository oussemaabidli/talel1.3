-- Remove fulfillment progression from request and order records.
DROP TABLE IF EXISTS "OrderEvent";

ALTER TABLE "Order"
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "deliveryInfo",
  DROP COLUMN IF EXISTS "updatedAt";

DROP TYPE IF EXISTS "OrderStatus";

DELETE FROM "Notification"
WHERE "type" IN ('order_confirmed', 'order_preparing', 'order_ready', 'order_shipped', 'order_completed', 'order_cancelled');

DROP INDEX IF EXISTS "Order_sellerId_status_createdAt_idx";
CREATE INDEX "Order_sellerId_createdAt_idx" ON "Order"("sellerId", "createdAt");

UPDATE "MarketplaceRequest"
SET "status" = 'OFFER_ACCEPTED'
WHERE "status" IN ('IN_PROGRESS', 'COMPLETED');

ALTER TYPE "RequestStatus" RENAME TO "RequestStatus_old";
CREATE TYPE "RequestStatus" AS ENUM ('PUBLISHED', 'OFFERS_RECEIVED', 'OFFER_ACCEPTED', 'CANCELLED');
ALTER TABLE "MarketplaceRequest" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "MarketplaceRequest" ALTER COLUMN "status" TYPE "RequestStatus"
  USING "status"::text::"RequestStatus";
ALTER TABLE "MarketplaceRequest" ALTER COLUMN "status" SET DEFAULT 'PUBLISHED';
DROP TYPE "RequestStatus_old";
