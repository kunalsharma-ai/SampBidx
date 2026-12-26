-- Integration Hub: requests from other applications before they become a bid, keys for other applications, onboarding forms that send
-- straight from the browser, own field rules, and the release of won bids for SampTrek. Only adds; nothing existing changes.
-- AlterTable
ALTER TABLE "IntegrationConnection" ADD COLUMN     "disconnectedAt" TIMESTAMP(3),
ADD COLUMN     "lastFailureAt" TIMESTAMP(3),
ADD COLUMN     "lastFailureCode" INTEGER,
ADD COLUMN     "mapping" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "syncingSince" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OnboardingIntegration" ADD COLUMN     "browserOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "browserToken" TEXT,
ADD COLUMN     "fieldRules" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "ProjectTracking" ADD COLUMN     "pushAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pushError" TEXT,
ADD COLUMN     "pushNextAt" TIMESTAMP(3),
ADD COLUMN     "pushingSince" TIMESTAMP(3),
ADD COLUMN     "releasedAt" TIMESTAMP(3),
ADD COLUMN     "releasedById" TEXT;

-- CreateTable
CREATE TABLE "IncomingRfq" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "externalRef" TEXT,
    "title" TEXT NOT NULL,
    "clientName" TEXT,
    "dueAt" TIMESTAMP(3),
    "payload" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'WAITING',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "rfqId" TEXT,
    "taken" JSONB NOT NULL DEFAULT '{}',
    "files" JSONB NOT NULL DEFAULT '[]',
    "filesAttempts" INTEGER NOT NULL DEFAULT 0,
    "filesNextAt" TIMESTAMP(3),
    "sourceStatus" TEXT,
    "sentStatus" TEXT,
    "sentAt" TIMESTAMP(3),
    "sendError" TEXT,
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "sendNextAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transferredAt" TIMESTAMP(3),
    "transferredBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IncomingRfq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationApiKey" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "scopes" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "callCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "IntegrationApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IncomingRfq_tenantId_state_receivedAt_idx" ON "IncomingRfq"("tenantId", "state", "receivedAt");

-- CreateIndex
CREATE INDEX "IncomingRfq_rfqId_idx" ON "IncomingRfq"("rfqId");

-- CreateIndex
CREATE UNIQUE INDEX "IncomingRfq_tenantId_source_externalId_key" ON "IncomingRfq"("tenantId", "source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationApiKey_keyHash_key" ON "IntegrationApiKey"("keyHash");

-- CreateIndex
CREATE INDEX "IntegrationApiKey_tenantId_idx" ON "IntegrationApiKey"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingIntegration_browserToken_key" ON "OnboardingIntegration"("browserToken");


-- Requests that came from SampForce before this list existed are listed as transferred, so they are never created again.
-- "taken" is what SampForce sent: a bid whose fields differ from it was changed by a person.
INSERT INTO "IncomingRfq" ("id", "tenantId", "source", "externalId", "externalRef", "title", "dueAt", "payload", "state", "attempts", "rfqId", "taken", "sourceStatus", "receivedAt", "transferredAt", "updatedAt")
SELECT gen_random_uuid()::text, r."tenantId", 'SAMPFORCE', r."externalId", r."extracted"->'sampforce'->>'referenceNumber', r."title", r."dueAt", '{}', 'TRANSFERRED', 1, r."id", '{}', r."extracted"->'sampforce'->>'status', r."createdAt", r."createdAt", CURRENT_TIMESTAMP
  FROM "Rfq" r WHERE r."externalSource" = 'SAMPFORCE' AND r."externalId" IS NOT NULL
  ON CONFLICT DO NOTHING;
-- Projects that are in SampTrek already were released then.
UPDATE "ProjectTracking" SET "releasedAt" = COALESCE("pushedAt", "createdAt") WHERE "pushStatus" = 'PUSHED' AND "bidId" IS NOT NULL;
