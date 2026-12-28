-- Removes the Client and Vendor Workspaces with their accounts, messages and releases: make a backup first. Requests, bids and quotations stay.
DROP TRIGGER IF EXISTS sbx_ext_rfq ON "Rfq";
ALTER TABLE "Rfq" DROP CONSTRAINT IF EXISTS "Rfq_extWorkspaceId_fkey";
DROP INDEX IF EXISTS "Rfq_extWorkspaceId_idx";
ALTER TABLE "Rfq" DROP COLUMN IF EXISTS "extWorkspaceId", DROP COLUMN IF EXISTS "extUserId";
DROP TABLE IF EXISTS "ExternalAward";
DROP TABLE IF EXISTS "ExternalRelease";
DROP TABLE IF EXISTS "ExternalNotice";
DROP TABLE IF EXISTS "ExternalMessage";
DROP TABLE IF EXISTS "ExternalDraft";
DROP TABLE IF EXISTS "ExternalToken";
DROP TABLE IF EXISTS "ExternalLogin";
DROP TABLE IF EXISTS "ExternalSession";
DROP TABLE IF EXISTS "ExternalUser";
DROP TABLE IF EXISTS "ExternalWorkspace";
DROP FUNCTION IF EXISTS sbx_ext_check();
CREATE OR REPLACE FUNCTION sbx_people_file(scope text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT scope IN ('procurement', 'remark', 'contract', 'rfq', 'vendor_quote', 'submission', 'client_document', 'onboarding', 'company_file', 'note')
$$;
DO $$ DECLARE k TEXT; BEGIN
  FOREACH k IN ARRAY ARRAY['client_workspaces', 'vendor_workspaces', 'external_release', 'external_messages'] LOOP
    UPDATE "Plan" SET "features" = array_remove("features", k);
    UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", k), "removedFeatures" = array_remove("removedFeatures", k), "featureLimits" = "featureLimits" - k;
    UPDATE "User" SET "access" = "access" - k;
    UPDATE "AccessTemplate" SET "access" = "access" - k;
    DELETE FROM "Feature" WHERE "key" = k;
  END LOOP;
END $$;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270110090000_external_workspaces';
