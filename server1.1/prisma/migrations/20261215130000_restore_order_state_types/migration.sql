-- Restore the enum types needed by the current order model. The historical
-- removal migration could already have been applied before it was corrected.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'OrderStatus' AND t.typtype = 'e'
  ) THEN
    CREATE TYPE "OrderStatus" AS ENUM (
      'OFFER_ACCEPTED', 'SELLER_CONFIRMED', 'PREPARING', 'READY',
      'DISPATCHED', 'COMPLETED', 'CANCELLED'
    );
  END IF;
END
$$;

-- Keep the Prisma RequestStatus enum compatible with databases where the
-- earlier narrowing migration was already applied.
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'IN_PROGRESS';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';
