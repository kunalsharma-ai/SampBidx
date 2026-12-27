-- Back to the plain notepad: make a backup first. The words of every note stay; titles become their first line, archived notes and the
-- recycle bin show again. Formatting, folders, tags, links, reminders, earlier versions, files in notes and sharing are removed.
UPDATE "QuickNote" SET "text" = "title" || E'\n' || "text" WHERE "title" <> '';
DELETE FROM "Attachment" WHERE "scope" = 'note';
DROP TABLE IF EXISTS "NoteShare", "NoteLink", "NoteReminder", "NoteVersion", "NoteEvent", "NoteFile";
ALTER TABLE "QuickNote" DROP COLUMN "folderId", DROP COLUMN "archivedAt", DROP COLUMN "category", DROP COLUMN "color", DROP COLUMN "deletedAt", DROP COLUMN "doc", DROP COLUMN "draft", DROP COLUMN "favourite",
  DROP COLUMN "position", DROP COLUMN "priority", DROP COLUMN "reviewAt", DROP COLUMN "reviewKind", DROP COLUMN "reviewSentAt", DROP COLUMN "search", DROP COLUMN "starred", DROP COLUMN "tags", DROP COLUMN "tasksAll", DROP COLUMN "tasksDone",
  DROP COLUMN "tenantId", DROP COLUMN "title", DROP COLUMN "updatedById", ALTER COLUMN "updatedAt" DROP DEFAULT;
DROP TABLE IF EXISTS "NoteFolder";
CREATE OR REPLACE FUNCTION sbx_people_file(scope text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT scope IN ('procurement', 'remark', 'contract', 'rfq', 'vendor_quote', 'submission', 'client_document', 'onboarding', 'company_file')
$$;
DELETE FROM "Notification" WHERE "category" = 'notes';
UPDATE "Plan" SET "features" = array_remove(array_remove("features", 'notes_share'), 'notes_files');
UPDATE "Tenant" SET "extraFeatures" = array_remove(array_remove("extraFeatures", 'notes_share'), 'notes_files'), "removedFeatures" = array_remove(array_remove("removedFeatures", 'notes_share'), 'notes_files'), "featureLimits" = "featureLimits" - 'notes_share' - 'notes_files';
UPDATE "User" SET "access" = "access" - 'notes_share' - 'notes_files';
UPDATE "AccessTemplate" SET "access" = "access" - 'notes_share' - 'notes_files';
DELETE FROM "Feature" WHERE "key" IN ('notes_share', 'notes_files');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261231120000_my_notes';
