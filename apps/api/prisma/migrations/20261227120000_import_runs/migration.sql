-- One history for files of every kind. The client imports of before stay in it.
ALTER TABLE "ClientImport" RENAME TO "ImportRun";
ALTER TABLE "ImportRun" RENAME CONSTRAINT "ClientImport_pkey" TO "ImportRun_pkey";
ALTER TABLE "ImportRun" RENAME CONSTRAINT "ClientImport_tenantId_fkey" TO "ImportRun_tenantId_fkey";
ALTER INDEX "ClientImport_tenantId_createdAt_idx" RENAME TO "ImportRun_tenantId_createdAt_idx";
ALTER TABLE "ImportRun" RENAME COLUMN "filled" TO "updated";
ALTER TABLE "ImportRun" RENAME COLUMN "problems" TO "failed";
ALTER TABLE "ImportRun" ALTER COLUMN "added" SET DEFAULT 0, ALTER COLUMN "updated" SET DEFAULT 0, ALTER COLUMN "contacts" SET DEFAULT 0, ALTER COLUMN "skipped" SET DEFAULT 0, ALTER COLUMN "failed" SET DEFAULT 0;
ALTER TABLE "ImportRun"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'clients',
  ADD COLUMN "list" TEXT,
  ADD COLUMN "fileHash" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'DONE',
  ADD COLUMN "progress" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "error" TEXT,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "finishedAt" TIMESTAMP(3);
ALTER TABLE "ImportRun" ALTER COLUMN "kind" DROP DEFAULT;
UPDATE "ImportRun" SET "progress" = "rows", "finishedAt" = "createdAt", "updatedAt" = "createdAt";
CREATE INDEX "ImportRun_tenantId_kind_fileHash_idx" ON "ImportRun"("tenantId", "kind", "fileHash");

-- The new rights are part of every plan and organisation that has the feature they belong to.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('client_import','clients'),('bid_import','rfqs'),('master_data','rfqs'),('master_data','bids'),('master_data','clients'),('master_data','vendors'),('master_import','master_data')) AS t(k, base)
  LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.k) WHERE r.base = ANY("features") AND NOT (r.k = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.k) WHERE r.base = ANY("extraFeatures") AND NOT (r.k = ANY("extraFeatures"));
  END LOOP;
END $$;
-- Importing bids was part of Bulk Bid Operations: whoever lost or received that keeps the same right to import.
UPDATE "Tenant" SET "removedFeatures" = array_append("removedFeatures", 'bid_import') WHERE 'bulk_operations' = ANY("removedFeatures") AND NOT ('bid_import' = ANY("removedFeatures"));
UPDATE "User" SET "access" = "access" || jsonb_build_object('bid_import', "access"->'bulk_operations') WHERE "access" ? 'bulk_operations' AND NOT ("access" ? 'bid_import');
UPDATE "User" SET "access" = "access" || jsonb_build_object('client_import', "access"->'clients') WHERE "access" ? 'clients' AND NOT ("access" ? 'client_import');
UPDATE "Tenant" t SET "roleAccess" = (
  SELECT jsonb_object_agg(l.key, l.value
    || CASE WHEN l.value ? 'bulk_operations' AND NOT (l.value ? 'bid_import') THEN jsonb_build_object('bid_import', l.value->'bulk_operations') ELSE '{}'::jsonb END
    || CASE WHEN l.value ? 'clients' AND NOT (l.value ? 'client_import') THEN jsonb_build_object('client_import', l.value->'clients') ELSE '{}'::jsonb END)
  FROM jsonb_each(t."roleAccess") AS l(key, value))
WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_each(t."roleAccess") AS x(key, value) WHERE jsonb_typeof(x.value) <> 'object');
UPDATE "Feature" SET "description" = 'Assign or move many bids at once, and export lists.' WHERE "key" = 'bulk_operations' AND "description" = 'Import bids from Excel or CSV, assign or move many at once, and export lists.';
