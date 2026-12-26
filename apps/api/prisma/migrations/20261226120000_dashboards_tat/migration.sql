-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "audiences" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "availability" TEXT NOT NULL DEFAULT 'AVAILABLE',
ADD COLUMN     "city" TEXT,
ADD COLUMN     "panelSize" INTEGER,
ADD COLUMN     "preferredChannel" TEXT,
ADD COLUMN     "priorityLocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sampleCapabilities" TEXT,
ADD COLUMN     "specializations" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "vendorPriority" INTEGER,
ADD COLUMN     "vendorStatus" TEXT NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "ProjectTracking" ADD COLUMN     "bidRef" TEXT,
ADD COLUMN     "clientName" TEXT,
ADD COLUMN     "externalCreatedAt" TIMESTAMP(3),
ADD COLUMN     "externalKey" TEXT,
ADD COLUMN     "externalRef" TEXT,
ADD COLUMN     "externalUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "externalUrl" TEXT,
ADD COLUMN     "lastSyncAt" TIMESTAMP(3),
ADD COLUMN     "projectManager" TEXT,
ADD COLUMN     "state" TEXT NOT NULL DEFAULT 'NEW',
ALTER COLUMN "bidId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Rfq" ADD COLUMN     "tatBasis" TEXT,
ADD COLUMN     "tatDeadline" TIMESTAMP(3),
ADD COLUMN     "tatEndedAt" TIMESTAMP(3),
ADD COLUMN     "tatManual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tatMinutes" INTEGER,
ADD COLUMN     "tatOriginalAt" TIMESTAMP(3),
ADD COLUMN     "tatResult" TEXT,
ADD COLUMN     "tatRuleId" TEXT,
ADD COLUMN     "tatRuleName" TEXT,
ADD COLUMN     "tatStartedAt" TIMESTAMP(3),
ADD COLUMN     "tatWarnAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VendorInvite" ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'EMAIL',
ADD COLUMN     "dueAt" TIMESTAMP(3),
ADD COLUMN     "phase" TEXT,
ADD COLUMN     "phaseAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VendorQuote" ADD COLUMN     "additionalCharges" DECIMAL(18,2),
ADD COLUMN     "feasibilityNote" TEXT,
ADD COLUMN     "sampleAvailable" INTEGER,
ADD COLUMN     "taxes" DECIMAL(18,2),
ADD COLUMN     "totalCost" DECIMAL(18,2);

-- AlterTable
ALTER TABLE "VendorRfq" ADD COLUMN     "methodology" TEXT,
ADD COLUMN     "requestedCosting" TEXT;

-- CreateTable
CREATE TABLE "TatEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromDeadline" TIMESTAMP(3),
    "toDeadline" TIMESTAMP(3) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "ruleName" TEXT,
    "reason" TEXT,
    "byId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TatEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TatNotice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "key" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TatNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorActivity" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "bidId" TEXT,
    "inviteId" TEXT,
    "byId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "since" TIMESTAMP(3),
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TatEvent_rfqId_at_idx" ON "TatEvent"("rfqId", "at");

-- CreateIndex
CREATE INDEX "TatEvent_tenantId_at_idx" ON "TatEvent"("tenantId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "TatNotice_scope_targetId_deadline_key_key" ON "TatNotice"("scope", "targetId", "deadline", "key");

-- CreateIndex
CREATE INDEX "VendorActivity_tenantId_vendorId_at_idx" ON "VendorActivity"("tenantId", "vendorId", "at");

-- CreateIndex
CREATE INDEX "SyncRun_tenantId_provider_startedAt_idx" ON "SyncRun"("tenantId", "provider", "startedAt");

-- CreateIndex
CREATE INDEX "Company_tenantId_type_vendorStatus_vendorPriority_idx" ON "Company"("tenantId", "type", "vendorStatus", "vendorPriority");

-- CreateIndex
CREATE INDEX "ProjectTracking_tenantId_state_expectedCompletion_idx" ON "ProjectTracking"("tenantId", "state", "expectedCompletion");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTracking_tenantId_externalKey_key" ON "ProjectTracking"("tenantId", "externalKey");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_tatResult_tatDeadline_idx" ON "Rfq"("tenantId", "tatResult", "tatDeadline");


-- ---------------------------------------------------------------- History that nobody can rewrite
CREATE TRIGGER tat_event_no_change BEFORE UPDATE OR DELETE ON "TatEvent" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();
CREATE TRIGGER vendor_activity_no_change BEFORE UPDATE OR DELETE ON "VendorActivity" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();

-- ---------------------------------------------------------------- Existing projects
UPDATE "ProjectTracking" p SET "externalKey" = p."externalId" FROM (SELECT DISTINCT ON ("tenantId", "externalId") id FROM "ProjectTracking" WHERE COALESCE("externalId", '') <> '' ORDER BY "tenantId", "externalId", "createdAt") first WHERE first.id = p.id;
UPDATE "ProjectTracking" SET "state" = CASE
  WHEN "projectStatus" ~* 'cancel' THEN 'CANCELLED' WHEN "closedAt" IS NOT NULL OR "projectStatus" ~* '^closed' THEN 'CLOSED' WHEN "projectStatus" ~* 'complete|delivered|finished' OR "progress" = 100 THEN 'COMPLETED'
  WHEN "projectStatus" ~* 'hold|paused' THEN 'ON_HOLD' WHEN "projectStatus" ~* 'await|waiting|pending|blocked' THEN 'AWAITING_ACTION'
  WHEN "projectStatus" IS NULL AND COALESCE("progress", 0) = 0 THEN 'NEW' ELSE 'IN_PROGRESS' END;
-- Bids received before this version have no TAT: nobody promised them one. Their clock can be set by hand.

-- ---------------------------------------------------------------- New features for existing plans
-- A plan that already includes the feature this one builds on also gets the new one. Nothing is added to other plans.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('bid_dashboard','rfqs'),('vendor_dashboard','vendors'),('pm_dashboard','bids'),('tat','rfqs'),('vendor_import','vendors'),('dashboard_export','dashboard')) AS t(k, base)
  LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.k) WHERE r.base = ANY("features") AND NOT (r.k = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.k) WHERE r.base = ANY("extraFeatures") AND NOT (r.k = ANY("extraFeatures"));
  END LOOP;
END $$;

-- SAMPTREK's proposed health address changed. Connections that work with the old one keep it.
UPDATE "IntegrationConnection" SET "endpoints" = "endpoints" || '{"health":"/api/v1/health"}'::jsonb WHERE "provider" = 'samptrek' AND NOT ("endpoints" ? 'health');
