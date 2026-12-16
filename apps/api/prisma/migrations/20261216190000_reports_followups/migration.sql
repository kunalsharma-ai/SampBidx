-- CreateTable
CREATE TABLE "SavedReport" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "baseKey" TEXT,
    "source" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "SavedReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportExport" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reportKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "structure" TEXT NOT NULL DEFAULT 'SHEETS',
    "params" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "rows" INTEGER,
    "attachmentId" TEXT,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMP(3),
    "downloads" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "scheduleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ReportExport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportSchedule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reportKey" TEXT NOT NULL,
    "savedReportId" TEXT,
    "params" JSONB NOT NULL DEFAULT '{}',
    "format" TEXT NOT NULL DEFAULT 'xlsx',
    "structure" TEXT NOT NULL DEFAULT 'SHEETS',
    "frequency" TEXT NOT NULL,
    "weekday" INTEGER,
    "monthDay" INTEGER,
    "time" TEXT NOT NULL DEFAULT '09:00',
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "recipientIds" TEXT[],
    "delivery" TEXT NOT NULL DEFAULT 'LINK',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "approvedById" TEXT,
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpSequence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "target" TEXT NOT NULL DEFAULT 'CLIENT',
    "bidId" TEXT,
    "targetId" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'AUTO',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "continuous" BOOLEAN NOT NULL DEFAULT false,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "reviewAfter" INTEGER NOT NULL DEFAULT 0,
    "recipients" TEXT[],
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "stopReason" TEXT,
    "pendingDraft" JSONB,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "step" INTEGER,
    "kind" TEXT NOT NULL,
    "note" TEXT,
    "emailLogId" TEXT,
    "byId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FollowUpEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidRemark" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "classification" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "tags" TEXT[],
    "mentions" TEXT[],
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "nextActionAt" TIMESTAMP(3),
    "attachmentIds" TEXT[],
    "revision" INTEGER,
    "clientVisible" BOOLEAN NOT NULL DEFAULT false,
    "byId" TEXT NOT NULL,
    "history" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),

    CONSTRAINT "BidRemark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedReport_tenantId_ownerId_idx" ON "SavedReport"("tenantId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "ReportExport_tokenHash_key" ON "ReportExport"("tokenHash");

-- CreateIndex
CREATE INDEX "ReportExport_tenantId_userId_createdAt_idx" ON "ReportExport"("tenantId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "ReportExport_status_idx" ON "ReportExport"("status");

-- CreateIndex
CREATE INDEX "ReportSchedule_tenantId_idx" ON "ReportSchedule"("tenantId");

-- CreateIndex
CREATE INDEX "ReportSchedule_status_nextRunAt_idx" ON "ReportSchedule"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "FollowUpSequence_tenantId_status_nextAt_idx" ON "FollowUpSequence"("tenantId", "status", "nextAt");

-- CreateIndex
CREATE INDEX "FollowUpSequence_tenantId_bidId_idx" ON "FollowUpSequence"("tenantId", "bidId");

-- CreateIndex
CREATE INDEX "FollowUpEvent_sequenceId_idx" ON "FollowUpEvent"("sequenceId");

-- CreateIndex
CREATE INDEX "BidRemark_tenantId_bidId_idx" ON "BidRemark"("tenantId", "bidId");

-- AddForeignKey
ALTER TABLE "FollowUpEvent" ADD CONSTRAINT "FollowUpEvent_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "FollowUpSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

