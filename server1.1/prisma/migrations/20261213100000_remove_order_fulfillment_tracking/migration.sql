-- Remove order fulfillment history and mutable status tracking.
DROP INDEX IF EXISTS "Order_one_active_per_request_key";
DROP TABLE IF EXISTS "OrderEvent";
DROP INDEX IF EXISTS "Order_clientId_status_createdAt_idx";
DROP INDEX IF EXISTS "Order_sellerId_status_createdAt_idx";

ALTER TABLE "Order"
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "deliveryInfo",
  DROP COLUMN IF EXISTS "updatedAt";

DROP TYPE IF EXISTS "OrderStatus";

DELETE FROM "Notification"
WHERE "type" IN ('order_confirmed', 'order_preparing', 'order_ready', 'order_shipped', 'order_completed', 'order_cancelled');

CREATE INDEX "Order_clientId_createdAt_idx" ON "Order"("clientId", "createdAt");
CREATE INDEX "Order_sellerId_createdAt_idx" ON "Order"("sellerId", "createdAt");
