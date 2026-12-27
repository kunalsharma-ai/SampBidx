-- Workflow & Process Guide: own workflows with versions, stages confirmed by hand, and Getting Started. New tables only.
CREATE TABLE "ProcessWorkflow" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "pauses" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "ProcessWorkflow_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcessVersion" (
    "id" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "scope" JSONB NOT NULL DEFAULT '{}',
    "stages" JSONB NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProcessVersion_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcessPin" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "versionId" TEXT,
    "byId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProcessPin_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProcessMark" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "stageKey" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "byId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProcessMark_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "GuideStep" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GuideStep_pkey" PRIMARY KEY ("userId","key")
);
CREATE INDEX "ProcessWorkflow_tenantId_idx" ON "ProcessWorkflow"("tenantId");
CREATE UNIQUE INDEX "ProcessVersion_workflowId_number_key" ON "ProcessVersion"("workflowId", "number");
CREATE INDEX "ProcessPin_rfqId_at_idx" ON "ProcessPin"("rfqId", "at");
CREATE INDEX "ProcessMark_rfqId_at_idx" ON "ProcessMark"("rfqId", "at");
CREATE INDEX "ProcessMark_tenantId_at_idx" ON "ProcessMark"("tenantId", "at");
ALTER TABLE "ProcessVersion" ADD CONSTRAINT "ProcessVersion_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "ProcessWorkflow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcessPin" ADD CONSTRAINT "ProcessPin_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProcessMark" ADD CONSTRAINT "ProcessMark_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GuideStep" ADD CONSTRAINT "GuideStep_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- One process for every bid without a workflow of its own
CREATE UNIQUE INDEX "ProcessWorkflow_one_default" ON "ProcessWorkflow"("tenantId") WHERE "isDefault";
