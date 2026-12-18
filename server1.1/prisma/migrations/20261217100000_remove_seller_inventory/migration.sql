-- Seller part-stock has been removed from the product.
-- This permanently deletes stock records and stock adjustment history.
DROP TABLE IF EXISTS "InventoryEvent";
DROP TABLE IF EXISTS "InventoryItem";
DROP TYPE IF EXISTS "InventoryStatus";
