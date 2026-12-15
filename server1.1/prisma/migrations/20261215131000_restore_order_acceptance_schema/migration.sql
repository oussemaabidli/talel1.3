-- Restore the order columns and event table removed by the older migration.
-- This migration only adds missing schema objects and fills missing timestamps
-- from the existing order creation time; it does not delete or rewrite orders.
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "status" "OrderStatus" NOT NULL DEFAULT 'OFFER_ACCEPTED',
  ADD COLUMN IF NOT EXISTS "deliveryInfo" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3);

UPDATE "Order"
SET "updatedAt" = "createdAt"
WHERE "updatedAt" IS NULL;

ALTER TABLE "Order" ALTER COLUMN "updatedAt" SET NOT NULL;

CREATE TABLE IF NOT EXISTS "OrderEvent" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "actorId" TEXT,
  "fromState" "OrderStatus",
  "toState" "OrderStatus" NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderEvent_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = '"OrderEvent"'::regclass AND conname = 'OrderEvent_orderId_fkey'
  ) THEN
    ALTER TABLE "OrderEvent"
      ADD CONSTRAINT "OrderEvent_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = '"OrderEvent"'::regclass AND conname = 'OrderEvent_actorId_fkey'
  ) THEN
    ALTER TABLE "OrderEvent"
      ADD CONSTRAINT "OrderEvent_actorId_fkey"
      FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS "Order_clientId_status_createdAt_idx"
  ON "Order"("clientId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "Order_sellerId_status_createdAt_idx"
  ON "Order"("sellerId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "OrderEvent_orderId_createdAt_idx"
  ON "OrderEvent"("orderId", "createdAt");

-- Preserve the database-level one-active-order-per-request invariant. If the
-- database already contains duplicate active orders, index creation fails
-- without removing or changing those records so they can be reviewed safely.
CREATE UNIQUE INDEX IF NOT EXISTS "Order_one_active_per_request_key"
  ON "Order"("requestId") WHERE "status" <> 'CANCELLED';
