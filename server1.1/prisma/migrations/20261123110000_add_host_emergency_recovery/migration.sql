CREATE TYPE "HostEmergencyChallengeStatus" AS ENUM ('PENDING', 'CONSUMED', 'LOCKED', 'EXPIRED');

CREATE TABLE "HostEmergencyChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nonceHash" TEXT NOT NULL,
    "status" "HostEmergencyChallengeStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    CONSTRAINT "HostEmergencyChallenge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HostEmergencyChallenge_userId_status_expiresAt_idx"
    ON "HostEmergencyChallenge"("userId", "status", "expiresAt");
CREATE INDEX "HostEmergencyChallenge_expiresAt_status_idx"
    ON "HostEmergencyChallenge"("expiresAt", "status");

ALTER TABLE "HostEmergencyChallenge"
    ADD CONSTRAINT "HostEmergencyChallenge_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
