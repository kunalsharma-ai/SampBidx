-- AlterTable
ALTER TABLE "EmailLog" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "bodyEnc" TEXT,
ADD COLUMN     "bouncedAt" TIMESTAMP(3),
ADD COLUMN     "configId" TEXT,
ADD COLUMN     "configScope" TEXT,
ADD COLUMN     "copiedFromId" TEXT,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "events" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "fromEmail" TEXT,
ADD COLUMN     "fromName" TEXT,
ADD COLUMN     "html" TEXT,
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "openedAt" TIMESTAMP(3),
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "replyTo" TEXT,
ADD COLUMN     "scheduledAt" TIMESTAMP(3),
ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "signatureHtml" TEXT,
ADD COLUMN     "smtpResponse" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "templateId" TEXT,
ADD COLUMN     "text" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "workspaceId" TEXT,
ALTER COLUMN "tenantId" DROP NOT NULL,
ALTER COLUMN "sentById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "OAuthState" ADD COLUMN     "configId" TEXT;

-- AlterTable
-- Existing single organisation connections become the organisation's default connection.
ALTER TABLE "SmtpConfig" ADD COLUMN "id" TEXT;
UPDATE "SmtpConfig" SET "id" = gen_random_uuid()::text;
ALTER TABLE "SmtpConfig" ALTER COLUMN "id" SET NOT NULL;

ALTER TABLE "SmtpConfig" DROP CONSTRAINT "SmtpConfig_pkey",
ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "defaultBcc" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "defaultCc" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "eventTokenEnc" TEXT,
ADD COLUMN     "eventTokenHash" TEXT,
ADD COLUMN     "fallbackOrder" INTEGER,
ADD COLUMN     "isDefault" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "name" TEXT NOT NULL DEFAULT 'Organisation SMTP',
ADD COLUMN     "ownerUserId" TEXT,
ADD COLUMN     "providerDailyLimit" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "providerPerMinute" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "scope" TEXT NOT NULL DEFAULT 'ORG',
ADD COLUMN     "signatureHtml" TEXT,
ADD COLUMN     "workspaceId" TEXT,
ALTER COLUMN "tenantId" DROP NOT NULL,
ADD CONSTRAINT "SmtpConfig_pkey" PRIMARY KEY ("id");

-- CreateTable
CREATE TABLE "EmailPolicy" (
    "tenantId" TEXT NOT NULL,
    "managerMode" TEXT NOT NULL DEFAULT 'ORG_ONLY',
    "executiveMode" TEXT NOT NULL DEFAULT 'ORG_ONLY',
    "managerCanEdit" BOOLEAN NOT NULL DEFAULT true,
    "managerCanDelete" BOOLEAN NOT NULL DEFAULT true,
    "executiveCanEdit" BOOLEAN NOT NULL DEFAULT true,
    "executiveCanDelete" BOOLEAN NOT NULL DEFAULT true,
    "showOrgDetails" BOOLEAN NOT NULL DEFAULT false,
    "userOverrides" JSONB NOT NULL DEFAULT '{}',
    "workspaceOverrides" JSONB NOT NULL DEFAULT '{}',
    "features" JSONB NOT NULL DEFAULT '{}',
    "dailyLimit" INTEGER NOT NULL DEFAULT 0,
    "monthlyLimit" INTEGER NOT NULL DEFAULT 0,
    "perUserDailyLimit" INTEGER NOT NULL DEFAULT 0,
    "perWorkspaceDailyLimit" INTEGER NOT NULL DEFAULT 0,
    "perMinuteLimit" INTEGER NOT NULL DEFAULT 0,
    "maxRecipients" INTEGER NOT NULL DEFAULT 50,
    "maxAttachmentMb" INTEGER NOT NULL DEFAULT 20,
    "maxScheduled" INTEGER NOT NULL DEFAULT 100,
    "suspended" BOOLEAN NOT NULL DEFAULT false,
    "suspendedUntil" TIMESTAMP(3),
    "suspendReason" TEXT,
    "loginAlerts" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailPolicy_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "MailTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "key" TEXT,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'ORG',
    "ownerUserId" TEXT,
    "workspaceId" TEXT,
    "sharedWith" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailUserSettings" (
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'ORG',
    "signatureHtml" TEXT,
    "replyTo" TEXT,
    "confirmBeforeSend" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailUserSettings_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "MailTemplate_tenantId_key_idx" ON "MailTemplate"("tenantId", "key");

-- CreateIndex
CREATE INDEX "EmailLog_tenantId_status_idx" ON "EmailLog"("tenantId", "status");

-- CreateIndex
CREATE INDEX "EmailLog_status_nextAttemptAt_idx" ON "EmailLog"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "EmailLog_messageId_idx" ON "EmailLog"("messageId");

-- CreateIndex
CREATE UNIQUE INDEX "EmailLog_sentById_idempotencyKey_key" ON "EmailLog"("sentById", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SmtpConfig_eventTokenHash_key" ON "SmtpConfig"("eventTokenHash");

-- CreateIndex
CREATE INDEX "SmtpConfig_tenantId_scope_idx" ON "SmtpConfig"("tenantId", "scope");

-- CreateIndex
CREATE INDEX "SmtpConfig_ownerUserId_idx" ON "SmtpConfig"("ownerUserId");


UPDATE "SmtpConfig" SET "isDefault" = true, "scope" = 'ORG', "createdById" = "updatedById";

-- At most one default connection per organisation, per workspace and per person.
CREATE UNIQUE INDEX "SmtpConfig_one_org_default" ON "SmtpConfig"("tenantId") WHERE "scope" = 'ORG' AND "isDefault";
CREATE UNIQUE INDEX "SmtpConfig_one_workspace_default" ON "SmtpConfig"("workspaceId") WHERE "scope" = 'WORKSPACE' AND "isDefault";
CREATE UNIQUE INDEX "SmtpConfig_one_user_default" ON "SmtpConfig"("ownerUserId") WHERE "scope" = 'USER' AND "isDefault";
CREATE UNIQUE INDEX "SmtpConfig_one_platform" ON "SmtpConfig"("scope") WHERE "scope" = 'PLATFORM';

-- Earlier rows: accepted messages keep their time as the sent time.
UPDATE "EmailLog" SET "sentAt" = "createdAt" WHERE "status" = 'SENT';

-- Plans that already include Email and SMTP keep everything they had: personal connections and e-mail analytics are part of it.
UPDATE "Plan" SET "features" = array_append("features", 'smtp_personal') WHERE 'smtp' = ANY("features") AND NOT ('smtp_personal' = ANY("features"));
UPDATE "Plan" SET "features" = array_append("features", 'email_analytics') WHERE 'smtp' = ANY("features") AND NOT ('email_analytics' = ANY("features"));
