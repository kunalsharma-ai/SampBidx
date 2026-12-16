-- AlterTable
ALTER TABLE "Bid" ADD COLUMN     "awardLines" JSONB,
ADD COLUMN     "outcome" JSONB;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'normal';

-- CreateTable
CREATE TABLE "EscalationRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "afterHours" INTEGER NOT NULL,
    "notify" TEXT NOT NULL,
    "userIds" TEXT[],
    "priority" TEXT NOT NULL DEFAULT 'high',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EscalationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EscalationEvent" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "notified" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EscalationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackupRun" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "fileName" TEXT,
    "sizeBytes" BIGINT,
    "sha256" TEXT,
    "tables" INTEGER,
    "rows" INTEGER,
    "error" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifyOk" BOOLEAN,
    "verifyNote" TEXT,
    "startedById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "BackupRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EscalationRule_tenantId_enabled_idx" ON "EscalationRule"("tenantId", "enabled");

-- CreateIndex
CREATE INDEX "EscalationEvent_tenantId_createdAt_idx" ON "EscalationEvent"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EscalationEvent_ruleId_entityId_key" ON "EscalationEvent"("ruleId", "entityId");

-- CreateIndex
CREATE INDEX "BackupRun_startedAt_idx" ON "BackupRun"("startedAt");

-- CreateIndex
CREATE INDEX "BidStatusHistory_at_idx" ON "BidStatusHistory"("at");

-- AddForeignKey
ALTER TABLE "EscalationEvent" ADD CONSTRAINT "EscalationEvent_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "EscalationRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

