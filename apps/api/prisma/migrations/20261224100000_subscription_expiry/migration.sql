-- CreateTable
CREATE TABLE "SubscriptionState" (
    "tenantId" TEXT NOT NULL,
    "endsAt" TIMESTAMP(3),
    "phase" TEXT NOT NULL DEFAULT 'NONE',
    "lockAt" TIMESTAMP(3),
    "renewedAt" TIMESTAMP(3),
    "overrides" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionState_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "SubscriptionNotice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "stage" TEXT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionNotice_tenantId_endsAt_stage_key" ON "SubscriptionNotice"("tenantId", "endsAt", "stage");

-- Clients whose subscription had already ended are locked today. They stay locked (no new grace period) and are not e-mailed.
INSERT INTO "SubscriptionState" ("tenantId", "endsAt", "phase", "lockAt", "updatedAt")
SELECT e."id", e."end", 'LOCKED', e."end", CURRENT_TIMESTAMP
FROM (SELECT "id", LEAST("validUntil", CASE WHEN "status" = 'TRIAL' THEN "trialEndsAt" END) AS "end" FROM "Tenant") e
WHERE e."end" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC');

INSERT INTO "SubscriptionNotice" ("id", "tenantId", "endsAt", "stage", "detail")
SELECT gen_random_uuid()::text, "tenantId", "endsAt", 'LOCKED@' || to_char("lockAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '{"migrated": true}' FROM "SubscriptionState";
