CREATE TYPE "RequestImageKind" AS ENUM ('PART_PHOTO', 'REGISTRATION_PHOTO');

ALTER TABLE "ClientVehicle"
ADD COLUMN "vin" TEXT;

ALTER TABLE "MarketplaceRequest"
ADD COLUMN "vin" TEXT,
ADD COLUMN "registrationPhotoSharedAt" TIMESTAMP(3);

ALTER TABLE "RequestImage"
ADD COLUMN "kind" "RequestImageKind" NOT NULL DEFAULT 'PART_PHOTO';
