-- Follow-Up Center, e-mail chains and Email Center. Existing follow-up plans keep running as they are.
-- AlterTable
ALTER TABLE "ScheduledSend" ADD COLUMN     "chain" TEXT,
ADD COLUMN     "followUp" JSONB;

-- AlterTable
ALTER TABLE "Bid" ADD COLUMN     "conversationId" TEXT;

-- AlterTable
ALTER TABLE "EmailLog" ADD COLUMN     "archivedBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "conversationId" TEXT,
ADD COLUMN     "followUp" JSONB,
ADD COLUMN     "followUpAt" TIMESTAMP(3),
ADD COLUMN     "inReplyTo" TEXT,
ADD COLUMN     "purpose" TEXT,
ADD COLUMN     "references" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sequenceId" TEXT,
ADD COLUMN     "starredBy" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "FollowUpSequence" ADD COLUMN     "category" TEXT,
ADD COLUMN     "conversationId" TEXT,
ADD COLUMN     "emailLogId" TEXT,
ADD COLUMN     "origin" TEXT NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "policyVersion" INTEGER,
ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'NORMAL',
ADD COLUMN     "purpose" TEXT,
ADD COLUMN     "replySeenAt" TIMESTAMP(3),
ADD COLUMN     "ruleName" TEXT;

-- AlterTable
ALTER TABLE "FollowUpTask" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "emailLogId" TEXT,
ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "number" INTEGER,
ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'NORMAL',
ADD COLUMN     "remindedAt" TIMESTAMP(3),
ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "sequenceId" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "templateId" TEXT;

-- AlterTable
ALTER TABLE "MailTemplate" ADD COLUMN     "stage" TEXT,
ADD COLUMN     "teamIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "MailUserSettings" ADD COLUMN     "copyToMe" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "FollowUpPolicy" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "existing" TEXT NOT NULL DEFAULT 'KEEP',
    "appliedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FollowUpPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailConversation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT,
    "bidId" TEXT,
    "clientId" TEXT,
    "subject" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "messageId" TEXT,
    "references" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "providerId" TEXT,
    "fromEmail" TEXT,
    "fromName" TEXT,
    "to" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cc" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sentAt" TIMESTAMP(3),
    "text" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailConversation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FollowUpPolicy_appliedAt_effectiveFrom_idx" ON "FollowUpPolicy"("appliedAt", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "FollowUpPolicy_tenantId_version_key" ON "FollowUpPolicy"("tenantId", "version");

-- CreateIndex
CREATE INDEX "MailConversation_tenantId_bidId_idx" ON "MailConversation"("tenantId", "bidId");

-- CreateIndex
CREATE INDEX "MailConversation_tenantId_rfqId_idx" ON "MailConversation"("tenantId", "rfqId");

-- CreateIndex
CREATE INDEX "MailConversation_tenantId_clientId_idx" ON "MailConversation"("tenantId", "clientId");

-- CreateIndex
CREATE INDEX "EmailLog_conversationId_sentAt_idx" ON "EmailLog"("conversationId", "sentAt");

-- CreateIndex
CREATE INDEX "EmailLog_bidId_idx" ON "EmailLog"("bidId");

-- CreateIndex
CREATE INDEX "FollowUpTask_sequenceId_idx" ON "FollowUpTask"("sequenceId");

-- CreateIndex
CREATE INDEX "FollowUpTask_clientId_idx" ON "FollowUpTask"("clientId");

-- AddForeignKey
ALTER TABLE "FollowUpTask" ADD CONSTRAINT "FollowUpTask_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "FollowUpSequence"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A bid has at most one running client plan, and a plan at most one open follow-up.
-- Older plans may overlap: the newest stays, the others are stopped and say why.
UPDATE "FollowUpSequence" s SET "status" = 'STOPPED', "nextAt" = NULL, "pendingDraft" = NULL, "stopReason" = 'A newer plan for the same bid replaced this one', "updatedAt" = now()
WHERE s."target" = 'CLIENT' AND s."bidId" IS NOT NULL AND s."status" IN ('ACTIVE','AWAITING_APPROVAL','PAUSED')
  AND EXISTS (SELECT 1 FROM "FollowUpSequence" n WHERE n."tenantId" = s."tenantId" AND n."bidId" = s."bidId" AND n."target" = 'CLIENT' AND n."status" IN ('ACTIVE','AWAITING_APPROVAL','PAUSED') AND (n."createdAt", n."id") > (s."createdAt", s."id"));
CREATE UNIQUE INDEX "FollowUpSequence_one_open_per_bid" ON "FollowUpSequence"("tenantId", "bidId") WHERE "target" = 'CLIENT' AND "bidId" IS NOT NULL AND "status" IN ('ACTIVE','AWAITING_APPROVAL','PAUSED');
CREATE UNIQUE INDEX "FollowUpTask_one_open_per_plan" ON "FollowUpTask"("sequenceId") WHERE "sequenceId" IS NOT NULL AND "status" IN ('PENDING','RESCHEDULED','PAUSED');
CREATE INDEX "EmailLog_starred_idx" ON "EmailLog" USING GIN ("starredBy");

-- Mail sent before this version never starts follow-ups by itself.
UPDATE "EmailLog" SET "followUpAt" = now() WHERE "status" IN ('SENT','DELIVERED','BOUNCED');

-- Plans with follow-ups get the new parts; the Console and Super Admins can take them away again.
UPDATE "Plan" SET "features" = "features" || ARRAY['follow_up_policy','follow_up_templates','follow_up_control'] WHERE 'follow_ups' = ANY("features") AND NOT ('follow_up_policy' = ANY("features"));
UPDATE "Tenant" SET "extraFeatures" = "extraFeatures" || ARRAY['follow_up_policy','follow_up_templates','follow_up_control'] WHERE "planId" IS NULL OR 'follow_ups' = ANY("extraFeatures");
