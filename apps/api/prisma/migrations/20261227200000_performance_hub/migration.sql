-- Revenue & Performance Hub: relationship owners and their history, revenue entries, commissions, incentives, targets, rankings and recognition.
-- Only adds columns, tables and permissions. Existing bids and clients keep every value and have no owner until a person sets one.
-- AlterTable
ALTER TABLE "Bid" ADD COLUMN     "relationshipOwnerId" TEXT;

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "relationshipOwnerId" TEXT;

-- AlterTable
ALTER TABLE "Rfq" ADD COLUMN     "estimatedValue" DECIMAL(18,2),
ADD COLUMN     "expectedRevenue" DECIMAL(18,2),
ADD COLUMN     "relationshipOwnerId" TEXT;

-- CreateTable
CREATE TABLE "RelationshipOwner" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "designation" TEXT,
    "photoUrl" TEXT,
    "teamIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RelationshipOwner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipChange" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "shares" JSONB NOT NULL,
    "from" DATE,
    "kind" TEXT NOT NULL,
    "reason" TEXT,
    "byId" TEXT,
    "byName" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevenueEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "tax" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdById" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedBy" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "RevenueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "series" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE,
    "createdById" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionStatement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "ruleName" TEXT NOT NULL,
    "periodKind" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT 1,
    "currency" TEXT NOT NULL,
    "eligible" DECIMAL(18,2) NOT NULL,
    "calculated" DECIMAL(18,2) NOT NULL,
    "adjustment" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "breakdown" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "paidAt" DATE,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommissionStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncentiveProgram" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "rule" JSONB NOT NULL,
    "currency" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE,
    "ownerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "conditions" TEXT,
    "needsApproval" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IncentiveProgram_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncentiveAward" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "programId" TEXT,
    "title" TEXT NOT NULL,
    "periodKey" TEXT,
    "from" DATE,
    "to" DATE,
    "achieved" DECIMAL(18,2),
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "adjustment" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "source" TEXT NOT NULL DEFAULT 'AUTO',
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "paidAt" DATE,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IncentiveAward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceTarget" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT,
    "ownerId" TEXT,
    "teamId" TEXT,
    "metric" TEXT NOT NULL,
    "goal" DECIMAL(18,2) NOT NULL,
    "currency" TEXT,
    "periodKind" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE NOT NULL,
    "result" DECIMAL(18,2),
    "notified" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "PerformanceTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankingFormula" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "formula" JSONB NOT NULL,
    "from" DATE NOT NULL,
    "byId" TEXT,
    "byName" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankingFormula_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankingPeriod" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "formulaVersion" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "byId" TEXT,
    "byName" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankingPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BadgeDefinition" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "rule" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BadgeDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecognitionAward" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "periodId" TEXT,
    "periodKind" TEXT,
    "periodKey" TEXT,
    "label" TEXT,
    "value" DECIMAL(18,2),
    "reason" TEXT,
    "byId" TEXT,
    "byName" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,
    "revokeReason" TEXT,

    CONSTRAINT "RecognitionAward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "amount" DECIMAL(18,2),
    "reason" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "byId" TEXT,
    "byName" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PerformanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RelationshipOwner_tenantId_nameKey_key" ON "RelationshipOwner"("tenantId", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "RelationshipOwner_tenantId_userId_key" ON "RelationshipOwner"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "OwnershipChange_tenantId_entityType_entityId_at_idx" ON "OwnershipChange"("tenantId", "entityType", "entityId", "at");

-- CreateIndex
CREATE INDEX "RevenueEntry_tenantId_kind_day_idx" ON "RevenueEntry"("tenantId", "kind", "day");

-- CreateIndex
CREATE INDEX "RevenueEntry_tenantId_dealId_idx" ON "RevenueEntry"("tenantId", "dealId");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionRule_tenantId_series_version_key" ON "CommissionRule"("tenantId", "series", "version");

-- CreateIndex
CREATE INDEX "CommissionStatement_tenantId_status_idx" ON "CommissionStatement"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionStatement_tenantId_ownerId_ruleId_periodKey_seq_key" ON "CommissionStatement"("tenantId", "ownerId", "ruleId", "periodKey", "seq");

-- CreateIndex
CREATE INDEX "IncentiveProgram_tenantId_active_idx" ON "IncentiveProgram"("tenantId", "active");

-- CreateIndex
CREATE INDEX "IncentiveAward_tenantId_status_idx" ON "IncentiveAward"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "IncentiveAward_tenantId_programId_ownerId_periodKey_key" ON "IncentiveAward"("tenantId", "programId", "ownerId", "periodKey");

-- CreateIndex
CREATE INDEX "PerformanceTarget_tenantId_from_to_idx" ON "PerformanceTarget"("tenantId", "from", "to");

-- CreateIndex
CREATE UNIQUE INDEX "RankingFormula_tenantId_version_key" ON "RankingFormula"("tenantId", "version");

-- CreateIndex
CREATE INDEX "RankingPeriod_tenantId_kind_from_idx" ON "RankingPeriod"("tenantId", "kind", "from");

-- CreateIndex
CREATE UNIQUE INDEX "RankingPeriod_tenantId_kind_key_version_key" ON "RankingPeriod"("tenantId", "kind", "key", "version");

-- CreateIndex
CREATE UNIQUE INDEX "BadgeDefinition_tenantId_name_key" ON "BadgeDefinition"("tenantId", "name");

-- CreateIndex
CREATE INDEX "RecognitionAward_tenantId_ownerId_at_idx" ON "RecognitionAward"("tenantId", "ownerId", "at");

-- CreateIndex
CREATE INDEX "RecognitionAward_tenantId_type_periodKey_idx" ON "RecognitionAward"("tenantId", "type", "periodKey");

-- CreateIndex
CREATE INDEX "PerformanceEvent_tenantId_entityType_entityId_at_idx" ON "PerformanceEvent"("tenantId", "entityType", "entityId", "at");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_relationshipOwnerId_idx" ON "Rfq"("tenantId", "relationshipOwnerId");


-- Rules the database keeps whatever the application does
ALTER TABLE "RevenueEntry" ADD CONSTRAINT "RevenueEntry_amount_check" CHECK ("amount" <> 0), ADD CONSTRAINT "RevenueEntry_kind_check" CHECK ("kind" IN ('CONFIRMED','INVOICED','COLLECTED'));
ALTER TABLE "PerformanceTarget" ADD CONSTRAINT "PerformanceTarget_goal_check" CHECK ("goal" > 0);
CREATE UNIQUE INDEX "RankingPeriod_one_current" ON "RankingPeriod"("tenantId", "kind", "key") WHERE "current";

-- A plan that already includes the feature a part builds on also gets the part. Nothing is added to other plans.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('rp','rfqs'),('rp_people','rfqs'),('rp_portfolio','rfqs'),('rp_company','rfqs'),('rp_money','rfqs'),('rp_owners','rfqs'),('rp_ownership','rfqs'),('rp_revenue','rfqs'),('rp_targets','rfqs'),('rp_commissions','rfqs'),('rp_incentives','rfqs'),('rp_ranking','rfqs'),('rp_export','rfqs'),('rp_export_money','rfqs')) AS t(k, base)
  LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.k) WHERE r.base = ANY("features") AND NOT (r.k = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.k) WHERE r.base = ANY("extraFeatures") AND NOT (r.k = ANY("extraFeatures"));
  END LOOP;
END $$;
