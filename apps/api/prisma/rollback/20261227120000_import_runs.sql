-- Back to a history of client imports only. Records that were imported stay; the history of other kinds is removed.
DELETE FROM "ImportRun" WHERE "kind" <> 'clients' OR "status" <> 'DONE';
DROP INDEX IF EXISTS "ImportRun_tenantId_kind_fileHash_idx";
ALTER TABLE "ImportRun" DROP COLUMN "kind", DROP COLUMN "list", DROP COLUMN "fileHash", DROP COLUMN "status", DROP COLUMN "progress", DROP COLUMN "error", DROP COLUMN "updatedAt", DROP COLUMN "finishedAt";
ALTER TABLE "ImportRun" ALTER COLUMN "added" DROP DEFAULT, ALTER COLUMN "updated" DROP DEFAULT, ALTER COLUMN "contacts" DROP DEFAULT, ALTER COLUMN "skipped" DROP DEFAULT, ALTER COLUMN "failed" DROP DEFAULT;
ALTER TABLE "ImportRun" RENAME COLUMN "updated" TO "filled";
ALTER TABLE "ImportRun" RENAME COLUMN "failed" TO "problems";
ALTER TABLE "ImportRun" RENAME CONSTRAINT "ImportRun_pkey" TO "ClientImport_pkey";
ALTER TABLE "ImportRun" RENAME CONSTRAINT "ImportRun_tenantId_fkey" TO "ClientImport_tenantId_fkey";
ALTER INDEX "ImportRun_tenantId_createdAt_idx" RENAME TO "ClientImport_tenantId_createdAt_idx";
ALTER TABLE "ImportRun" RENAME TO "ClientImport";
UPDATE "Plan" SET "features" = array_remove(array_remove(array_remove(array_remove("features", 'client_import'), 'bid_import'), 'master_data'), 'master_import');
UPDATE "Tenant" SET "extraFeatures" = array_remove(array_remove(array_remove(array_remove("extraFeatures", 'client_import'), 'bid_import'), 'master_data'), 'master_import'),
  "removedFeatures" = array_remove(array_remove(array_remove(array_remove("removedFeatures", 'client_import'), 'bid_import'), 'master_data'), 'master_import');
UPDATE "User" SET "access" = "access" - ARRAY['client_import', 'bid_import', 'master_data', 'master_import'];
UPDATE "Tenant" t SET "roleAccess" = (SELECT jsonb_object_agg(l.key, l.value - ARRAY['client_import', 'bid_import', 'master_data', 'master_import']) FROM jsonb_each(t."roleAccess") AS l(key, value))
  WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb;
DELETE FROM "Feature" WHERE "key" IN ('client_import', 'bid_import', 'master_data', 'master_import');
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261227120000_import_runs';
