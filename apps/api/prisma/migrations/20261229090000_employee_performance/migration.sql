-- Responsibilities per bid, reasons for delays, kept performance records, appraisals, notes and performance alerts.
-- CreateTable
CREATE TABLE "BidDuty" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "duty" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedById" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3),
    "note" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedById" TEXT,
    "endReason" TEXT,

    CONSTRAINT "BidDuty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DelayReason" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dealId" TEXT,
    "taskId" TEXT,
    "userId" TEXT NOT NULL,
    "cause" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "fromAt" TIMESTAMP(3) NOT NULL,
    "toAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "DelayReason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "firstDay" DATE NOT NULL,
    "lastDay" DATE NOT NULL,
    "label" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "data" JSONB NOT NULL,
    "policy" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PerformanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appraisal" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "firstDay" DATE NOT NULL,
    "lastDay" DATE NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "data" JSONB,
    "policy" JSONB,
    "self" JSONB NOT NULL DEFAULT '{}',
    "selfRating" INTEGER,
    "selfAt" TIMESTAMP(3),
    "review" JSONB NOT NULL DEFAULT '{}',
    "rating" INTEGER,
    "reviewAt" TIMESTAMP(3),
    "sharedAt" TIMESTAMP(3),
    "answer" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appraisal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "appraisalId" TEXT,
    "visibility" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PerformanceNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceAlert" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "dealId" TEXT,
    "value" DOUBLE PRECISION NOT NULL,
    "external" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "PerformanceAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BidDuty_tenantId_dealId_idx" ON "BidDuty"("tenantId", "dealId");

-- CreateIndex
CREATE INDEX "BidDuty_tenantId_userId_endedAt_idx" ON "BidDuty"("tenantId", "userId", "endedAt");

-- CreateIndex
CREATE INDEX "DelayReason_tenantId_dealId_idx" ON "DelayReason"("tenantId", "dealId");

-- CreateIndex
CREATE INDEX "DelayReason_tenantId_userId_createdAt_idx" ON "DelayReason"("tenantId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "PerformanceRecord_tenantId_kind_firstDay_idx" ON "PerformanceRecord"("tenantId", "kind", "firstDay");

-- CreateIndex
CREATE UNIQUE INDEX "PerformanceRecord_tenantId_userId_kind_firstDay_key" ON "PerformanceRecord"("tenantId", "userId", "kind", "firstDay");

-- CreateIndex
CREATE INDEX "Appraisal_tenantId_userId_firstDay_idx" ON "Appraisal"("tenantId", "userId", "firstDay");

-- CreateIndex
CREATE INDEX "Appraisal_tenantId_reviewerId_status_idx" ON "Appraisal"("tenantId", "reviewerId", "status");

-- CreateIndex
CREATE INDEX "PerformanceNote_tenantId_userId_createdAt_idx" ON "PerformanceNote"("tenantId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "PerformanceNote_appraisalId_idx" ON "PerformanceNote"("appraisalId");

-- CreateIndex
CREATE INDEX "PerformanceAlert_tenantId_endedAt_idx" ON "PerformanceAlert"("tenantId", "endedAt");

-- CreateIndex
CREATE INDEX "PerformanceAlert_tenantId_userId_createdAt_idx" ON "PerformanceAlert"("tenantId", "userId", "createdAt");


-- One open row for each person and responsibility, one open alert for each cause, one running appraisal for a person and period
CREATE UNIQUE INDEX "BidDuty_open_key" ON "BidDuty"("dealId", "duty", "userId") WHERE "endedAt" IS NULL;
CREATE UNIQUE INDEX "PerformanceAlert_open_key" ON "PerformanceAlert"("tenantId", "kind", "targetId", "userId") WHERE "endedAt" IS NULL;
CREATE UNIQUE INDEX "Appraisal_running_key" ON "Appraisal"("tenantId", "userId", "kind", "firstDay") WHERE "status" <> 'CANCELLED';

-- Every plan and organisation with bids gets the new features. The Console can take each of them away.
UPDATE "Plan" SET "features" = "features" || ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential'] WHERE 'work_status' = ANY("features") AND NOT ('emp_perf' = ANY("features"));
UPDATE "Tenant" SET "extraFeatures" = "extraFeatures" || ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential'] WHERE 'work_status' = ANY("extraFeatures") AND NOT ('emp_perf' = ANY("extraFeatures"));
