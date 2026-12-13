-- Additive authentication foundation. Apply only after resolving reported role conflicts.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "UserRoleAssignment" GROUP BY "userId" HAVING COUNT(*) > 1) THEN
    RAISE EXCEPTION 'Unified auth migration blocked: multi-role identities require manual resolution; no role was changed.';
  END IF;
  IF (SELECT COUNT(*) FROM "UserRoleAssignment" WHERE "role" = 'HOST') > 1 THEN
    RAISE EXCEPTION 'Unified auth migration blocked: multiple HOST identities require manual resolution.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "UserRoleAssignment" r
    JOIN "ClientProfile" c ON c."userId" = r."userId"
    WHERE r."role" <> 'CLIENT'
  ) OR EXISTS (
    SELECT 1 FROM "UserRoleAssignment" r
    JOIN "SellerProfile" s ON s."userId" = r."userId"
    WHERE r."role" <> 'SELLER'
  ) THEN
    RAISE EXCEPTION 'Unified auth migration blocked: profile/role conflicts require manual resolution.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "User" u
    LEFT JOIN "UserRoleAssignment" r ON r."userId" = u."id"
    LEFT JOIN "ClientProfile" c ON c."userId" = u."id"
    LEFT JOIN "SellerProfile" s ON s."userId" = u."id"
    WHERE r."userId" IS NULL
       OR (r."role" = 'CLIENT' AND (c."userId" IS NULL OR s."userId" IS NOT NULL))
       OR (r."role" = 'SELLER' AND (s."userId" IS NULL OR c."userId" IS NOT NULL))
       OR (r."role" = 'HOST' AND (c."userId" IS NOT NULL OR s."userId" IS NOT NULL))
  ) THEN
    RAISE EXCEPTION 'Unified auth migration blocked: identity role/profile relationships require manual resolution.';
  END IF;
END $$;

-- Legacy single-factor sessions are not compatible with the new MFA policy.
UPDATE "Session" SET "revokedAt" = CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL;

CREATE TYPE "IdentityStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'RESTRICTED', 'SUSPENDED', 'CLOSED');
CREATE TYPE "AuthChallengePurpose" AS ENUM ('VERIFY_EMAIL', 'VERIFY_PHONE', 'LOGIN_OTP', 'PASSWORD_RESET', 'SENSITIVE_ACTION', 'CONTACT_CHANGE');
CREATE TYPE "AuthChallengeStatus" AS ENUM ('CREATED', 'SENT', 'VERIFIED', 'CONSUMED', 'DELIVERY_FAILED', 'EXPIRED', 'LOCKED');
CREATE TYPE "SessionKind" AS ENUM ('SSO', 'APPLICATION');
CREATE TYPE "ApplicationId" AS ENUM ('CLIENT', 'SELLER', 'ADMIN');
CREATE TYPE "AccountClosureStatus" AS ENUM ('BLOCKED', 'PENDING_HOST_REVIEW', 'APPROVED', 'REJECTED', 'COMPLETED');
CREATE TYPE "AccountAppealStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED');
CREATE TYPE "IdentifierKind" AS ENUM ('EMAIL', 'PHONE');
CREATE TYPE "RecoveryRequestStatus" AS ENUM ('EMAIL_VERIFICATION_PENDING', 'PENDING_HOST_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'APPROVED_PHONE_PENDING', 'REJECTED', 'COMPLETED');

ALTER TABLE "SellerDocument" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
DROP INDEX "SellerDocument_sellerId_kind_key";
CREATE UNIQUE INDEX "SellerDocument_sellerId_kind_version_key" ON "SellerDocument"("sellerId", "kind", "version");

ALTER TABLE "User"
  ADD COLUMN "phoneNormalized" TEXT,
  ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "identityStatus" "IdentityStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
  ADD COLUMN "pendingExpiresAt" TIMESTAMP(3),
  ADD COLUMN "closedAt" TIMESTAMP(3),
  ADD COLUMN "emailReservedUntil" TIMESTAMP(3),
  ADD COLUMN "phoneReservedUntil" TIMESTAMP(3);

DO $$
DECLARE duplicate_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO duplicate_count FROM (
    SELECT regexp_replace("phone", '[[:space:]().-]', '', 'g') AS normalized
    FROM "User"
    WHERE "phone" IS NOT NULL
      AND regexp_replace("phone", '[[:space:]().-]', '', 'g') ~ '^[+][1-9][0-9]{7,14}$'
    GROUP BY regexp_replace("phone", '[[:space:]().-]', '', 'g')
    HAVING COUNT(*) > 1
  ) conflicts;
  IF duplicate_count > 0 THEN
    RAISE EXCEPTION 'Unified auth migration blocked: % duplicate normalized E.164 phone identifier groups require manual review.', duplicate_count;
  END IF;
END $$;

UPDATE "User"
SET "phoneNormalized" = regexp_replace("phone", '[[:space:]().-]', '', 'g')
WHERE "phone" IS NOT NULL
  AND regexp_replace("phone", '[[:space:]().-]', '', 'g') ~ '^[+][1-9][0-9]{7,14}$';

ALTER TABLE "Session"
  ADD COLUMN "kind" "SessionKind" NOT NULL DEFAULT 'APPLICATION',
  ADD COLUMN "application" "ApplicationId",
  ADD COLUMN "ssoSessionId" TEXT,
  ADD COLUMN "deviceId" TEXT,
  ADD COLUMN "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "absoluteExpiresAt" TIMESTAMP(3);

ALTER TABLE "AuditEvent"
  ADD COLUMN "ipAddress" TEXT,
  ADD COLUMN "userAgent" TEXT,
  ADD COLUMN "correlationId" TEXT;

CREATE TABLE "AuthChallenge" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "purpose" "AuthChallengePurpose" NOT NULL,
  "status" "AuthChallengeStatus" NOT NULL DEFAULT 'CREATED',
  "identifier" TEXT NOT NULL,
  "codeHash" TEXT,
  "tokenHash" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "resendCount" INTEGER NOT NULL DEFAULT 0,
  "resendWindowStartedAt" TIMESTAMP(3),
  "actionScope" TEXT,
  "recoveryRequestId" TEXT,
  "lastSentAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthChallenge_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SsoSession" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "absoluteExpiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "deviceId" TEXT,
  CONSTRAINT "SsoSession_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SsoAuthorizationCode" (
  "id" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "clientId" "ApplicationId" NOT NULL,
  "redirectUri" TEXT NOT NULL,
  "codeChallenge" TEXT NOT NULL,
  "stateHash" TEXT NOT NULL,
  "nonce" TEXT,
  "ssoSessionId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SsoAuthorizationCode_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Device" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "fingerprintHash" TEXT NOT NULL,
  "label" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PasswordHistory" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordHistory_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AccountClosureRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" "AccountClosureStatus" NOT NULL,
  "reason" TEXT,
  "blockers" JSONB NOT NULL DEFAULT '[]',
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "reviewerId" TEXT,
  CONSTRAINT "AccountClosureRequest_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AccountAppeal" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" "AccountAppealStatus" NOT NULL DEFAULT 'SUBMITTED',
  "decision" TEXT,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewerId" TEXT,
  CONSTRAINT "AccountAppeal_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ReservedIdentifier" (
  "id" TEXT NOT NULL,
  "kind" "IdentifierKind" NOT NULL,
  "normalized" TEXT NOT NULL,
  "ownerId" TEXT,
  "releaseAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReservedIdentifier_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "RecoveryRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "newPhoneNormalized" TEXT NOT NULL,
  "evidenceSummary" TEXT NOT NULL,
  "status" "RecoveryRequestStatus" NOT NULL DEFAULT 'EMAIL_VERIFICATION_PENDING',
  "decision" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "emailVerifiedAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "reviewerId" TEXT,
  CONSTRAINT "RecoveryRequest_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "NotificationOutbox" (
  "id" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "template" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "challengeId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "processingAt" TIMESTAMP(3),
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_phoneNormalized_key" ON "User"("phoneNormalized");
CREATE INDEX "User_identityStatus_emailReservedUntil_phoneReservedUntil_idx" ON "User"("identityStatus", "emailReservedUntil", "phoneReservedUntil");
CREATE UNIQUE INDEX "UserRoleAssignment_userId_key" ON "UserRoleAssignment"("userId");
CREATE UNIQUE INDEX "UserRoleAssignment_single_host_key" ON "UserRoleAssignment"("role") WHERE "role" = 'HOST';
CREATE UNIQUE INDEX "AuthChallenge_tokenHash_key" ON "AuthChallenge"("tokenHash");
CREATE UNIQUE INDEX "SsoSession_tokenHash_key" ON "SsoSession"("tokenHash");
CREATE UNIQUE INDEX "SsoAuthorizationCode_codeHash_key" ON "SsoAuthorizationCode"("codeHash");
CREATE UNIQUE INDEX "Device_userId_fingerprintHash_key" ON "Device"("userId", "fingerprintHash");
CREATE UNIQUE INDEX "NotificationOutbox_dedupeKey_key" ON "NotificationOutbox"("dedupeKey");
CREATE UNIQUE INDEX "ReservedIdentifier_normalized_key" ON "ReservedIdentifier"("normalized");
CREATE INDEX "AuthChallenge_userId_purpose_status_createdAt_idx" ON "AuthChallenge"("userId", "purpose", "status", "createdAt");
CREATE INDEX "AuthChallenge_identifier_purpose_createdAt_idx" ON "AuthChallenge"("identifier", "purpose", "createdAt");
CREATE INDEX "AuthChallenge_expiresAt_status_idx" ON "AuthChallenge"("expiresAt", "status");
CREATE INDEX "SsoSession_userId_revokedAt_expiresAt_idx" ON "SsoSession"("userId", "revokedAt", "expiresAt");
CREATE INDEX "SsoAuthorizationCode_expiresAt_consumedAt_idx" ON "SsoAuthorizationCode"("expiresAt", "consumedAt");
CREATE INDEX "SsoAuthorizationCode_ssoSessionId_createdAt_idx" ON "SsoAuthorizationCode"("ssoSessionId", "createdAt");
CREATE INDEX "Device_userId_revokedAt_lastSeenAt_idx" ON "Device"("userId", "revokedAt", "lastSeenAt");
CREATE INDEX "PasswordHistory_userId_createdAt_idx" ON "PasswordHistory"("userId", "createdAt");
CREATE INDEX "AccountClosureRequest_userId_requestedAt_idx" ON "AccountClosureRequest"("userId", "requestedAt");
CREATE INDEX "AccountClosureRequest_status_requestedAt_idx" ON "AccountClosureRequest"("status", "requestedAt");
CREATE INDEX "AccountAppeal_userId_submittedAt_idx" ON "AccountAppeal"("userId", "submittedAt");
CREATE INDEX "AccountAppeal_status_submittedAt_idx" ON "AccountAppeal"("status", "submittedAt");
CREATE INDEX "ReservedIdentifier_releaseAt_idx" ON "ReservedIdentifier"("releaseAt");
CREATE INDEX "RecoveryRequest_status_createdAt_idx" ON "RecoveryRequest"("status", "createdAt");
CREATE INDEX "RecoveryRequest_userId_createdAt_idx" ON "RecoveryRequest"("userId", "createdAt");
CREATE INDEX "NotificationOutbox_status_availableAt_idx" ON "NotificationOutbox"("status", "availableAt");
CREATE INDEX "NotificationOutbox_challengeId_idx" ON "NotificationOutbox"("challengeId");

ALTER TABLE "AuthChallenge" ADD CONSTRAINT "AuthChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SsoSession" ADD CONSTRAINT "SsoSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SsoSession" ADD CONSTRAINT "SsoSession_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SsoAuthorizationCode" ADD CONSTRAINT "SsoAuthorizationCode_ssoSessionId_fkey" FOREIGN KEY ("ssoSessionId") REFERENCES "SsoSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Session" ADD CONSTRAINT "Session_ssoSessionId_fkey" FOREIGN KEY ("ssoSessionId") REFERENCES "SsoSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Session" ADD CONSTRAINT "Session_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Device" ADD CONSTRAINT "Device_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PasswordHistory" ADD CONSTRAINT "PasswordHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountClosureRequest" ADD CONSTRAINT "AccountClosureRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountClosureRequest" ADD CONSTRAINT "AccountClosureRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountAppeal" ADD CONSTRAINT "AccountAppeal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountAppeal" ADD CONSTRAINT "AccountAppeal_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReservedIdentifier" ADD CONSTRAINT "ReservedIdentifier_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RecoveryRequest" ADD CONSTRAINT "RecoveryRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RecoveryRequest" ADD CONSTRAINT "RecoveryRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuthChallenge" ADD CONSTRAINT "AuthChallenge_recoveryRequestId_fkey" FOREIGN KEY ("recoveryRequestId") REFERENCES "RecoveryRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NotificationOutbox" ADD CONSTRAINT "NotificationOutbox_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "AuthChallenge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION prevent_role_assignment_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Identity roles are permanent and role assignment history cannot be changed.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "UserRoleAssignment_immutable_update_delete"
  BEFORE UPDATE OR DELETE ON "UserRoleAssignment"
  FOR EACH ROW EXECUTE FUNCTION prevent_role_assignment_mutation();

CREATE FUNCTION prevent_audit_event_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Security audit events are append-only.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "AuditEvent_immutable_update_delete"
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation();

CREATE FUNCTION enforce_identity_role_profile_consistency() RETURNS trigger AS $$
DECLARE
  target_user_id TEXT;
  target_role "UserRole";
  has_client BOOLEAN;
  has_seller BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN target_user_id := OLD."userId"; ELSE target_user_id := NEW."userId"; END IF;
  SELECT "role" INTO target_role FROM "UserRoleAssignment" WHERE "userId" = target_user_id;
  SELECT EXISTS (SELECT 1 FROM "ClientProfile" WHERE "userId" = target_user_id) INTO has_client;
  SELECT EXISTS (SELECT 1 FROM "SellerProfile" WHERE "userId" = target_user_id) INTO has_seller;
  IF target_role IS NULL
     OR (target_role = 'CLIENT' AND (NOT has_client OR has_seller))
     OR (target_role = 'SELLER' AND (NOT has_seller OR has_client))
     OR (target_role = 'HOST' AND (has_client OR has_seller)) THEN
    RAISE EXCEPTION 'Identity role/profile relationship is inconsistent for user %.', target_user_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "UserRoleAssignment_profile_consistency"
  AFTER INSERT OR UPDATE OR DELETE ON "UserRoleAssignment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_identity_role_profile_consistency();
CREATE CONSTRAINT TRIGGER "ClientProfile_role_consistency"
  AFTER INSERT OR UPDATE OR DELETE ON "ClientProfile"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_identity_role_profile_consistency();
CREATE CONSTRAINT TRIGGER "SellerProfile_role_consistency"
  AFTER INSERT OR UPDATE OR DELETE ON "SellerProfile"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_identity_role_profile_consistency();

CREATE FUNCTION enforce_reserved_identifier_user_write() RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "ReservedIdentifier" r
    WHERE r."releaseAt" > CURRENT_TIMESTAMP
      AND r."ownerId" IS DISTINCT FROM NEW."id"
      AND r."normalized" IN (NEW."emailNormalized", COALESCE(NEW."phoneNormalized", ''))
  ) THEN
    RAISE EXCEPTION 'Contact identifier is reserved.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "User_reserved_identifier_guard"
  BEFORE INSERT OR UPDATE OF "emailNormalized", "phoneNormalized" ON "User"
  FOR EACH ROW EXECUTE FUNCTION enforce_reserved_identifier_user_write();

CREATE FUNCTION enforce_reserved_identifier_record_write() RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "User" u
    WHERE u."id" IS DISTINCT FROM NEW."ownerId"
      AND (u."emailNormalized" = NEW."normalized" OR u."phoneNormalized" = NEW."normalized")
  ) THEN
    RAISE EXCEPTION 'Reserved identifier is still assigned to another identity.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ReservedIdentifier_user_guard"
  BEFORE INSERT OR UPDATE ON "ReservedIdentifier"
  FOR EACH ROW EXECUTE FUNCTION enforce_reserved_identifier_record_write();
