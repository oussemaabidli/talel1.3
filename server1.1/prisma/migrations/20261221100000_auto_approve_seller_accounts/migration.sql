ALTER TABLE "SellerProfile"
  ALTER COLUMN "verificationStatus" SET DEFAULT 'APPROVED';

UPDATE "SellerProfile"
SET "verificationStatus" = 'APPROVED',
    "verificationRejectionReason" = NULL
WHERE "verificationStatus" <> 'APPROVED';
