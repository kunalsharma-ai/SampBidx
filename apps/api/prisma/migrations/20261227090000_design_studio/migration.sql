-- Templates & Design Studio: designed e-mail templates, themes, events, schedules, shared parts, documents,
-- automatic e-mails and the history of all of them. Existing templates stay as they are and stay in use.
-- AlterTable
ALTER TABLE "MailTemplate" ADD COLUMN     "activity" TEXT,
ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "design" TEXT,
ADD COLUMN     "doc" JSONB,
ADD COLUMN     "draft" JSONB,
ADD COLUMN     "editorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "favoriteBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "folder" TEXT,
ADD COLUMN     "publishAt" TIMESTAMP(3),
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "testedAt" TIMESTAMP(3),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "DesignSettings" (
    "tenantId" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignSettings_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "AppTheme" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerId" TEXT,
    "name" TEXT NOT NULL,
    "baseKey" TEXT NOT NULL,
    "spec" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "usedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppTheme_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "key" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT 'WORLD',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "annual" BOOLEAN NOT NULL DEFAULT true,
    "dates" JSONB NOT NULL DEFAULT '{}',
    "before" INTEGER NOT NULL DEFAULT 0,
    "after" INTEGER NOT NULL DEFAULT 0,
    "startTime" TEXT NOT NULL DEFAULT '00:00',
    "endTime" TEXT NOT NULL DEFAULT '00:00',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "effect" TEXT NOT NULL DEFAULT '',
    "animation" BOOLEAN NOT NULL DEFAULT true,
    "look" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignSchedule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "activity" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "yearly" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignComponent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignDocument" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerId" TEXT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "spec" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "favoriteBy" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "uses" INTEGER NOT NULL DEFAULT 0,
    "usedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailAutomation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "activity" TEXT,
    "templateId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "address" TEXT,
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "delayMinutes" INTEGER NOT NULL DEFAULT 0,
    "once" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "lastRunAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailAutomation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailAutomationRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "context" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "detail" TEXT,
    "recipient" TEXT,
    "emailLogId" TEXT,
    "runAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailAutomationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "data" JSONB NOT NULL,
    "byId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AppTheme_tenantId_ownerId_idx" ON "AppTheme"("tenantId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignEvent_tenantId_key_key" ON "DesignEvent"("tenantId", "key");

-- CreateIndex
CREATE INDEX "DesignSchedule_tenantId_kind_idx" ON "DesignSchedule"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "DesignComponent_tenantId_kind_idx" ON "DesignComponent"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "DesignDocument_tenantId_kind_idx" ON "DesignDocument"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "MailAutomation_tenantId_trigger_active_idx" ON "MailAutomation"("tenantId", "trigger", "active");

-- CreateIndex
CREATE INDEX "MailAutomationRun_tenantId_createdAt_idx" ON "MailAutomationRun"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "MailAutomationRun_status_runAt_idx" ON "MailAutomationRun"("status", "runAt");

-- CreateIndex
CREATE INDEX "MailAutomationRun_automationId_subject_idx" ON "MailAutomationRun"("automationId", "subject");

-- CreateIndex
CREATE INDEX "DesignVersion_tenantId_entity_entityId_version_idx" ON "DesignVersion"("tenantId", "entity", "entityId", "version");

-- CreateIndex
CREATE INDEX "DesignVersion_tenantId_at_idx" ON "DesignVersion"("tenantId", "at");

-- CreateIndex
CREATE INDEX "MailTemplate_tenantId_activity_idx" ON "MailTemplate"("tenantId", "activity");

-- CreateIndex
CREATE INDEX "MailTemplate_status_publishAt_idx" ON "MailTemplate"("status", "publishAt");


-- Plans that already include templates, branding or themes get the studio.
UPDATE "Plan" SET "features" = array_append("features", 'design_studio') WHERE "features" && ARRAY['templates','branding','appearance'] AND NOT ('design_studio' = ANY("features"));
UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", 'design_studio') WHERE "extraFeatures" && ARRAY['templates','branding','appearance'] AND NOT ('design_studio' = ANY("extraFeatures"));
-- Templates that were switched off are drafts in the new library.
UPDATE "MailTemplate" SET "status" = 'DRAFT' WHERE NOT "active";
