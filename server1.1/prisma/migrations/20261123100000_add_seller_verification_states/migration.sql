-- Add the approved Seller verification lifecycle without removing legacy labels.
-- Keeping the aliases allows staged deploys and application rollback.
ALTER TYPE "SellerVerificationStatus" ADD VALUE IF NOT EXISTS 'NOT_SUBMITTED';
ALTER TYPE "SellerVerificationStatus" ADD VALUE IF NOT EXISTS 'PENDING_REVIEW';
ALTER TYPE "SellerVerificationStatus" ADD VALUE IF NOT EXISTS 'UNDER_REVIEW';
ALTER TYPE "SellerVerificationStatus" ADD VALUE IF NOT EXISTS 'ADDITIONAL_INFORMATION_REQUIRED';
ALTER TYPE "SellerVerificationStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "SellerVerificationStatus" ADD VALUE IF NOT EXISTS 'REVOKED';
