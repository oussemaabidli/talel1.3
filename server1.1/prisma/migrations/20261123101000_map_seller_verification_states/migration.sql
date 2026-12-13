-- Change the default before updating any rows. PostgreSQL can reject ALTER TABLE
-- after UPDATE when FK constraint triggers are still queued in the migration
-- transaction (SellerVerificationEvent references SellerProfile).
ALTER TABLE "SellerProfile" ALTER COLUMN "verificationStatus" SET DEFAULT 'NOT_SUBMITTED';

-- Map existing profiles conservatively. Sellers without submissions are not yet
-- queued for review; submitted applications retain their review eligibility.
UPDATE "SellerProfile" AS profile
SET "verificationStatus" = CASE
  WHEN profile."verificationStatus" = 'VERIFIED' THEN 'APPROVED'::"SellerVerificationStatus"
  WHEN profile."verificationStatus" = 'PENDING_VERIFICATION' AND EXISTS (
    SELECT 1 FROM "SellerDocument" document WHERE document."sellerId" = profile."userId"
  ) THEN 'PENDING_REVIEW'::"SellerVerificationStatus"
  WHEN profile."verificationStatus" = 'PENDING_VERIFICATION' THEN 'NOT_SUBMITTED'::"SellerVerificationStatus"
  ELSE profile."verificationStatus"
END
WHERE profile."verificationStatus" IN ('VERIFIED', 'PENDING_VERIFICATION');
