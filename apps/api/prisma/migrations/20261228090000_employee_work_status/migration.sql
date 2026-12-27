-- Employee Work Status: who prepared and revised costings, working days, leave, targets and alerts. Rules: packages/core/src/work.ts
-- AlterTable
ALTER TABLE "RfqAssignment" ADD COLUMN     "openedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "EmailLog" ADD COLUMN     "automatic" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CostingWork" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostingWork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkDay" (
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "tenantId" TEXT NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "lastAt" TIMESTAMP(3) NOT NULL,
    "activeSeconds" INTEGER NOT NULL DEFAULT 0,
    "awaySeconds" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WorkDay_pkey" PRIMARY KEY ("userId","day")
);

-- CreateTable
CREATE TABLE "Absence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromAt" TIMESTAMP(3) NOT NULL,
    "toAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "Absence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkTarget" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "scopeId" TEXT,
    "metric" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedById" TEXT,

    CONSTRAINT "WorkTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkAlert" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "metric" TEXT NOT NULL DEFAULT '',
    "day" DATE NOT NULL,
    "value" INTEGER NOT NULL,
    "threshold" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenById" TEXT,
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "WorkAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CostingWork_tenantId_at_idx" ON "CostingWork"("tenantId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "CostingWork_bidId_round_key" ON "CostingWork"("bidId", "round");

-- CreateIndex
CREATE INDEX "WorkDay_tenantId_day_idx" ON "WorkDay"("tenantId", "day");

-- CreateIndex
CREATE INDEX "Absence_tenantId_toAt_idx" ON "Absence"("tenantId", "toAt");

-- CreateIndex
CREATE INDEX "Absence_userId_toAt_idx" ON "Absence"("userId", "toAt");

-- CreateIndex
CREATE INDEX "WorkTarget_tenantId_endedAt_idx" ON "WorkTarget"("tenantId", "endedAt");

-- CreateIndex
CREATE INDEX "WorkAlert_tenantId_createdAt_idx" ON "WorkAlert"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkAlert_userId_kind_metric_day_key" ON "WorkAlert"("userId", "kind", "metric", "day");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_actorId_at_idx" ON "AuditLog"("tenantId", "actorId", "at");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_createdAt_idx" ON "Rfq"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_closedAt_idx" ON "Rfq"("tenantId", "closedAt");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_submittedAt_idx" ON "Rfq"("tenantId", "submittedAt");

-- CreateIndex
CREATE INDEX "Approval_bidId_createdAt_idx" ON "Approval"("bidId", "createdAt");

-- CreateIndex
CREATE INDEX "Approval_tenantId_decidedAt_idx" ON "Approval"("tenantId", "decidedAt");

-- CreateIndex
CREATE INDEX "Approval_tenantId_createdAt_idx" ON "Approval"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailLog_tenantId_sentAt_idx" ON "EmailLog"("tenantId", "sentAt");

-- CreateIndex
CREATE INDEX "FollowUpEvent_emailLogId_idx" ON "FollowUpEvent"("emailLogId");

-- CreateIndex
CREATE INDEX "BidRemark_tenantId_createdAt_idx" ON "BidRemark"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "RfqAssignment_tenantId_assignedAt_idx" ON "RfqAssignment"("tenantId", "assignedAt");

-- CreateIndex
CREATE INDEX "FollowUpTask_tenantId_completedAt_idx" ON "FollowUpTask"("tenantId", "completedAt");

-- CreateIndex
CREATE INDEX "VendorActivity_tenantId_at_idx" ON "VendorActivity"("tenantId", "at");

-- AddForeignKey
ALTER TABLE "CostingWork" ADD CONSTRAINT "CostingWork_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkDay" ADD CONSTRAINT "WorkDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAlert" ADD CONSTRAINT "WorkAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Follow-ups that a planned sequence sent by itself. Reminders to vendors are only known from now on.
UPDATE "EmailLog" m SET "automatic" = true FROM "FollowUpEvent" e WHERE e."emailLogId" = m.id AND e."byId" IS NULL AND e.kind IN ('SENT', 'FAILED');

-- Costing history of the bids that exist already, read from the approvals and the activity log.
INSERT INTO "CostingWork" ("id", "tenantId", "bidId", "userId", "round", "at")
SELECT gen_random_uuid()::text, x."tenantId", x."bidId", x."userId", x.round, x.at FROM (
  SELECT DISTINCT ON (s."bidId", s.round) s.* FROM (
    SELECT b."tenantId", b.id AS "bidId", l."actorId" AS "userId", l.at, (SELECT count(*)::int FROM "Approval" a WHERE a."bidId" = b.id AND a."createdAt" < l.at) AS round
    FROM "AuditLog" l JOIN "Bid" b ON b.id = l."entityId" AND b."tenantId" = l."tenantId"
    WHERE l."entityType" = 'bid' AND l.action IN ('costing.saved', 'bid.pricing_saved', 'bid.vendor_costs_applied') AND l."actorId" IS NOT NULL
  ) s ORDER BY s."bidId", s.round, s.at
) x ON CONFLICT DO NOTHING;
-- A quotation that was sent for approval had a costing, even when nobody typed it by hand.
INSERT INTO "CostingWork" ("id", "tenantId", "bidId", "userId", "round", "at")
SELECT DISTINCT ON (a."bidId") gen_random_uuid()::text, a."tenantId", a."bidId", a."requestedById", 0, a."createdAt" FROM "Approval" a ORDER BY a."bidId", a."createdAt"
ON CONFLICT DO NOTHING;

-- Everyone who has the requests also gets the new page. The Console and Super Admins can take it away again.
UPDATE "Plan" SET "features" = array_append("features", 'work_status') WHERE 'rfqs' = ANY("features") AND NOT ('work_status' = ANY("features"));
UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", 'work_status') WHERE 'rfqs' = ANY("extraFeatures") AND NOT ('work_status' = ANY("extraFeatures"));
