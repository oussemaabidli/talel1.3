-- Retain the legacy order status, delivery information, OrderStatus type, and
-- OrderEvent rows as historical data. Prisma still maps these fields, while
-- application serializers keep them out of marketplace responses.
-- The migration role owns the tables but not the pre-existing enum type, so
-- this migration intentionally leaves enum ownership and stored values intact.

CREATE INDEX "Order_clientId_createdAt_idx" ON "Order"("clientId", "createdAt");
CREATE INDEX "Order_sellerId_createdAt_idx" ON "Order"("sellerId", "createdAt");
