-- Takes the Templates & Design Studio out again. Designed templates keep their finished HTML in "MailTemplate" and go on working as text templates.
DROP TABLE IF EXISTS "DesignVersion", "MailAutomationRun", "MailAutomation", "DesignDocument", "DesignComponent", "DesignSchedule", "DesignEvent", "AppTheme", "DesignSettings";
DROP INDEX IF EXISTS "MailTemplate_tenantId_activity_idx", "MailTemplate_status_publishAt_idx";
ALTER TABLE "MailTemplate" DROP COLUMN IF EXISTS "doc", DROP COLUMN IF EXISTS "design", DROP COLUMN IF EXISTS "activity", DROP COLUMN IF EXISTS "folder", DROP COLUMN IF EXISTS "tags", DROP COLUMN IF EXISTS "favoriteBy", DROP COLUMN IF EXISTS "editorIds", DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "draft", DROP COLUMN IF EXISTS "version", DROP COLUMN IF EXISTS "publishAt", DROP COLUMN IF EXISTS "publishedAt", DROP COLUMN IF EXISTS "testedAt", DROP COLUMN IF EXISTS "archivedAt";
UPDATE "Plan" SET "features" = array_remove("features", 'design_studio');
UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", 'design_studio');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261227090000_design_studio';
